import {
  AUTHORITY_TICKS_PER_DAY,
  FIRST_HOMESTEAD_SPACE_ID,
  HEARTH_ISLANDS,
  TILE_SIZE_FIXED,
  positionCollides,
  type CollisionMap,
  type ContentRegistry,
} from '@orchard/sim';
import { footprint, type Made, type MachineCatalogue, type Works } from '@orchard/sim/automation';
import { DAY_MINUTES } from '@orchard/sim/calendar-pace';
import type { TravelPace } from '@orchard/sim/travel-pace';
import {
  ENTERPRISE_LIMITS,
  applyEnterpriseCommand,
  availableOperatingBronze,
  createEnterprise,
  enterpriseIsSleeping,
  enterprisePublicSummary,
  parseEnterpriseCommand,
  recomputeReservedBronze,
  stepEnterprise,
  type AttendancePhase,
  type EnterpriseCandidate,
  type EnterprisePublicSummary,
  type EnterpriseState,
  type OfferDecision,
  type PhysicalPresence,
  type WageSettlementReceipt,
} from '../../sim/src/living/enterprise.js';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { initialWellbeing, type Wellbeing } from '../../sim/src/living/needs.js';
import { rentalFerry } from './resident-housing.js';
import { route, same, site, type Site } from './resident-route.js';
import { residentRoster } from './residents.js';
import {
  caughtUp,
  loadWorkshop,
  workshopRow,
  workshopSite,
  type WorkshopRow,
  type WorkshopScope,
  type WorkshopStore,
} from './workshop.js';

/** One private row per authoritative homestead plot or cellar spaceId.
 * Retain empty/dismissed rows as replay fences, mirroring WorkshopRow. */
export interface EnterpriseRow {
  readonly spaceId: number;
  readonly owner: string;
  readonly stateJson: string;
  readonly receipt: string;
  readonly lastTick: bigint;
  readonly sleeping: boolean;
}

export interface EnterpriseNpcObservation {
  readonly id: bigint;
  readonly spaceId: number;
  readonly x: number;
  readonly y: number;
  readonly health: number;
  readonly moving: boolean;
  readonly wanderDirection: string;
  readonly rider?: unknown;
}

export interface EnterpriseRosterReader {
  readonly readNpc: (npcId: bigint) => EnterpriseNpcObservation | null;
  readonly inDialogue: (npcId: bigint) => boolean;
  readonly readWellbeing?: (role: string, npcId: bigint) => Wellbeing | null;
  readonly routeReachable?: (npcId: bigint, spaceId: number) => boolean;
  readonly commuteTicks?: (npcId: bigint, spaceId: number) => number;
  readonly occupiedResidentIds?: ReadonlySet<string>;
}

export interface EnterpriseStore extends WorkshopScope {
  readonly tick: bigint;
  readonly calendarTick: bigint;
  readonly row: EnterpriseRow | null;
  readonly workshop: WorkshopStore;
  /** Atomic credit to a resident's household wallet inside the same reducer transaction. */
  creditHousehold(householdId: string, amountBronze: number, receipt: WageSettlementReceipt): void;
  /** Synchronous reducer transaction. Any thrown error must roll back all writes. */
  commitEnterprise(
    row: EnterpriseRow,
    state: EnterpriseState,
    workshopUpdate?: { readonly row: WorkshopRow; readonly works: Works; readonly made: readonly Made[] },
  ): void;
}

export interface EnterprisePlayerStore extends EnterpriseStore {
  readonly walletBronze: bigint;
  /** Synchronous adjustment to caller's private player_wallet (negative = debit, positive = credit). */
  applyWalletDelta(deltaBronze: bigint): void;
}

export interface EnterprisePortalRow {
  readonly fromSpace: number;
  readonly toSpace: number;
  readonly fromTileX: number;
  readonly fromTileY: number;
  readonly toTileX: number;
  readonly toTileY: number;
}

export interface EnterpriseWorkpoint {
  readonly point: Site;
  readonly facing: 'up' | 'down' | 'left' | 'right';
  readonly tileX: number;
  readonly tileY: number;
}

/** Private owner-only projection returned by `ownEnterpriseSnapshot`. */
export interface OwnEnterpriseSnapshot {
  readonly spaceId: number;
  readonly owner: string;
  readonly state: EnterpriseState;
  readonly availableBronze: number;
  readonly works: Works;
  readonly candidates: readonly EnterpriseCandidate[];
}

/** Wire payload serialized into `own_enterprise` view's `{ snapshotJson: string }`.
 * `tick`, `calendarTick`, and `walletBronze` are decimal strings for lossless u64 transport.
 * `candidates` never include private resident need scores or urgent need details.
 * The machines are not in it: the owner has them from `visited_workshop` and `visited_machine`, and this row would
 * send them all again with every beat of the workshop. */
export interface OwnEnterpriseWireSnapshot {
  readonly spaceId: number;
  readonly owner: string;
  readonly state: EnterpriseState;
  readonly availableBronze: number;
  readonly walletBronze: string;
  readonly tick: string;
  readonly calendarTick: string;
  readonly candidates: readonly EnterpriseCandidate[];
  readonly statusMessage: string | null;
}

export interface EnterpriseWorkerTarget {
  readonly contractId: string;
  readonly residentId: string;
  readonly spaceId: number;
  readonly machineId: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly departTick: number;
  readonly shiftStartTick: number;
  readonly shiftEndTick: number;
}

const ROLE_CRAFT_PROFILES: Readonly<Record<string, { readonly craftFit: number; readonly wageFloorBronze: number }>> = {
  carpenter: { craftFit: 92, wageFloorBronze: 36 },
  smith: { craftFit: 90, wageFloorBronze: 36 },
  furnisher: { craftFit: 86, wageFloorBronze: 33 },
  resident_orchard: { craftFit: 82, wageFloorBronze: 30 },
  resident_farmer: { craftFit: 80, wageFloorBronze: 30 },
  resident_gardener: { craftFit: 78, wageFloorBronze: 30 },
  cook: { craftFit: 72, wageFloorBronze: 30 },
  resident_reader: { craftFit: 68, wageFloorBronze: 27 },
  harbour_guide: { craftFit: 70, wageFloorBronze: 30 },
  archivist: { craftFit: 64, wageFloorBronze: 33 },
  storekeeper: { craftFit: 66, wageFloorBronze: 33 },
  innkeeper: { craftFit: 60, wageFloorBronze: 36 },
};

const MAX_STATE_JSON_BYTES = 131_072;
const ATTENDANCE_REACH_FIXED = Math.floor(TILE_SIZE_FIXED * 1.6);
const VILLAGE_DUTY_COMMUTE_BUFFER_TICKS = 600;
const WORKPOINT_OFFSETS: readonly (readonly [number, number, 'up' | 'down' | 'left' | 'right'])[] = [
  [0, 1, 'up'],
  [1, 0, 'left'],
  [-1, 0, 'right'],
  [0, -1, 'down'],
];

function inIslandBounds(
  tileX: number,
  tileY: number,
  bounds: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number },
): boolean {
  return tileX >= bounds.minX && tileX <= bounds.maxX && tileY >= bounds.minY && tileY <= bounds.maxY;
}

/** Validate both directions of a surface homestead's topside portal pair. */
export function homesteadPortalPair(
  spaceId: number,
  lookup: (id: number) => EnterprisePortalRow | null,
): { readonly enter: EnterprisePortalRow; readonly exit: EnterprisePortalRow } | null {
  if (!Number.isInteger(spaceId) || spaceId < FIRST_HOMESTEAD_SPACE_ID) return null;
  const enter = lookup(spaceId * 2);
  const exit = lookup(spaceId * 2 + 1);
  if (!enter || !exit) return null;
  if (enter.fromSpace !== 0 || enter.toSpace !== spaceId) return null;
  if (exit.fromSpace !== spaceId || exit.toSpace !== 0) return null;
  return { enter, exit };
}

/** Residents only commute to surface homesteads in sanctuary regions reachable
 * directly in Willowharbour or across the Willowharbour <-> Orchard ferry. */
export function homesteadSiteSafeForResident(
  registry: ContentRegistry,
  portals: { readonly enter: EnterprisePortalRow; readonly exit: EnterprisePortalRow },
): { readonly safe: boolean; readonly crossIsland: boolean } {
  const { enter, exit } = portals;
  if (
    inIslandBounds(enter.fromTileX, enter.fromTileY, HEARTH_ISLANDS.cinderwake) ||
    inIslandBounds(exit.toTileX, exit.toTileY, HEARTH_ISLANDS.cinderwake)
  ) {
    return { safe: false, crossIsland: false };
  }
  const enterInHarbour = inIslandBounds(enter.fromTileX, enter.fromTileY, HEARTH_ISLANDS.willowharbour);
  const exitInHarbour = inIslandBounds(exit.toTileX, exit.toTileY, HEARTH_ISLANDS.willowharbour);
  if (enterInHarbour !== exitInHarbour) return { safe: false, crossIsland: true };
  if (!enterInHarbour && !rentalFerry(registry)) return { safe: false, crossIsland: true };
  return { safe: true, crossIsland: !enterInHarbour };
}

/** Bounded realistic commute estimate from a resident's village home door to a surface homestead portal. */
export function estimateEnterpriseCommuteTicks(
  homeEnterTile: { readonly tileX: number; readonly tileY: number } | null,
  portalFromTile: { readonly tileX: number; readonly tileY: number },
  crossIsland: boolean,
  { walk }: Pick<TravelPace, 'walk'>,
): number {
  const dist = homeEnterTile
    ? Math.abs(homeEnterTile.tileX - portalFromTile.tileX) + Math.abs(homeEnterTile.tileY - portalFromTile.tileY)
    : 20;
  // 4 ticks per tile at a pace of a thousand, longer for a slower walk; clamp so valid off-duty shifts keep safe village/sleep buffers.
  const walkTicks = Math.ceil(dist * 4_000 / walk);
  return crossIsland
    ? Math.max(60, Math.min(240, walkTicks + 40))
    : Math.max(20, Math.min(160, walkTicks + 12));
}

/** Overlay solid workshop machine footprints onto a space collision map so residents walk around machines. */
export function withWorkshopCollision(map: CollisionMap, works: Works, machines: MachineCatalogue): CollisionMap {
  if (!works.machines.length) return map;
  const extra = works.machines.flatMap((machine) =>
    footprint(machine, machines).map((tile) => ({
      left: tile.tileX * TILE_SIZE_FIXED,
      top: tile.tileY * TILE_SIZE_FIXED,
      right: (tile.tileX + 1) * TILE_SIZE_FIXED - 1,
      bottom: (tile.tileY + 1) * TILE_SIZE_FIXED - 1,
    })),
  );
  if (!extra.length) return map;
  return { ...map, obstacles: [...(map.obstacles ?? []), ...extra] };
}

/** Find a clear, path-reachable standing workpoint beside a workshop machine inside a surface homestead.
 * Verifies round-trip reachability from `entryLanding` and back to `exitThreshold` when provided. */
export function resolveEnterpriseWorkpoint(
  works: Works,
  machines: MachineCatalogue,
  machineId: number,
  collision: CollisionMap,
  entryLanding: Site,
  exitThreshold?: Site,
  reservedTiles?: ReadonlySet<string>,
): EnterpriseWorkpoint | null {
  const machine = works.machines.find((m) => m.id === machineId);
  if (!machine) return null;
  const map = withWorkshopCollision(collision, works, machines);
  if (positionCollides(entryLanding, map)) return null;
  if (exitThreshold && positionCollides(exitThreshold, map)) return null;

  const occupied = new Set(works.machines.flatMap((m) => footprint(m, machines)).map((t) => `${t.tileX}:${t.tileY}`));
  const machineCenterX = (machine.tileX + 0.5) * TILE_SIZE_FIXED;
  const machineCenterY = (machine.tileY + 0.5) * TILE_SIZE_FIXED;

  const candidates: (EnterpriseWorkpoint & { readonly dist: number; readonly order: number })[] = [];
  for (const [order, [dx, dy, facing]] of WORKPOINT_OFFSETS.entries()) {
    const tileX = machine.tileX + dx;
    const tileY = machine.tileY + dy;
    const tileKey = `${tileX}:${tileY}`;
    if (occupied.has(tileKey) || reservedTiles?.has(tileKey)) continue;
    const point = site(machine.spaceId, tileX, tileY);
    if (Math.hypot(point.x - machineCenterX, point.y - machineCenterY) > ATTENDANCE_REACH_FIXED) continue;
    if (positionCollides(point, map)) continue;
    const dist = Math.abs(point.x - entryLanding.x) + Math.abs(point.y - entryLanding.y);
    candidates.push({ point, facing, tileX, tileY, dist, order });
  }
  candidates.sort((a, b) => a.dist - b.dist || a.order - b.order);

  for (const candidate of candidates) {
    const canEnter = same(entryLanding, candidate.point) || route(map, entryLanding, candidate.point).length > 0;
    if (!canEnter) continue;
    if (exitThreshold && !same(candidate.point, exitThreshold) && route(map, candidate.point, exitThreshold).length === 0) {
      continue;
    }
    return {
      point: candidate.point,
      facing: candidate.facing,
      tileX: candidate.tileX,
      tileY: candidate.tileY,
    };
  }
  return null;
}

/** Strip private resident need scores, mood, happiness, and urgent need lists before client projection. */
export function sanitizeEnterpriseCandidate(candidate: EnterpriseCandidate): EnterpriseCandidate {
  return {
    ...candidate,
    wellbeing: initialWellbeing(),
  };
}

/** Replace private need names in `urgent_need` refusal explanations with a coarse public-safe message. */
export function sanitizeOfferDecision(decision: OfferDecision, residentName?: string): OfferDecision {
  if (decision.reason !== 'urgent_need') return decision;
  const who = residentName?.trim() || 'Resident';
  return {
    ...decision,
    explanation: `${who} is busy with personal matters right now and cannot take an extra shift.`,
  };
}

function requireValid(condition: unknown, message = 'Invalid enterprise state'): asserts condition {
  if (!condition) throw new Error(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUint(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function safeNumberFromBigInt(value: bigint, label: string): number {
  requireValid(value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER), `Invalid ${label}`);
  return Number(value);
}

export function loadEnterprise(
  store: Pick<EnterpriseStore, 'claim' | 'spaceId' | 'row' | 'tick'>,
): EnterpriseState {
  if (!store.row) {
    return createEnterprise(store.claim.owner, store.spaceId, {
      tick: safeNumberFromBigInt(store.tick, 'tick'),
    });
  }
  const error = 'Invalid saved enterprise';
  requireValid(store.row.owner === store.claim.owner && store.row.spaceId === store.spaceId, error);
  requireValid(store.row.stateJson.length <= MAX_STATE_JSON_BYTES, error);
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.row.stateJson) as unknown;
  } catch {
    throw new Error(error);
  }
  requireValid(
    isRecord(parsed) &&
      parsed.version === 1 &&
      parsed.owner === store.claim.owner &&
      parsed.spaceId === store.spaceId &&
      isUint(parsed.revision) &&
      typeof parsed.paused === 'boolean' &&
      isUint(parsed.operatingBronze) &&
      isUint(parsed.reservedBronze) &&
      isUint(parsed.spentBronze) &&
      isUint(parsed.totalSpendCapBronze) &&
      isUint(parsed.mandateExpiresTick) &&
      Array.isArray(parsed.contracts) &&
      parsed.contracts.length <= ENTERPRISE_LIMITS.maxContracts &&
      Array.isArray(parsed.receipts) &&
      Array.isArray(parsed.settledShiftKeys) &&
      Array.isArray(parsed.activity) &&
      Array.isArray(parsed.requests),
    error,
  );
  const state = parsed as unknown as EnterpriseState;
  const computedReserved = recomputeReservedBronze(state);
  requireValid(
    computedReserved === state.reservedBronze && state.reservedBronze <= state.operatingBronze,
    error,
  );
  return state;
}

export function enterpriseRow(
  state: EnterpriseState,
  tick: bigint,
  receipt: string,
  sleeping = enterpriseIsSleeping(state, safeNumberFromBigInt(tick, 'tick')),
): EnterpriseRow {
  const stateJson = JSON.stringify(state);
  requireValid(stateJson.length <= MAX_STATE_JSON_BYTES, 'Enterprise state too large');
  return {
    spaceId: state.spaceId,
    owner: state.owner,
    stateJson,
    receipt,
    lastTick: tick,
    sleeping,
  };
}

/** Build candidate list from the authoritative Willowharbour resident roster and housing assignments.
 * Village duty windows come directly from residentRoster(registry) so shifts never overlap town duties. */
export function buildEnterpriseCandidates(
  registry: ContentRegistry,
  spaceId: number,
  reader: EnterpriseRosterReader,
): EnterpriseCandidate[] {
  const housing = villageHousing(registry);
  const households = new Map(housing.assignments.map((a) => [a.runtimeId, a.household]));
  const roster = residentRoster(registry);
  const candidates: EnterpriseCandidate[] = [];

  for (const plan of roster) {
    if (!plan.home) continue;
    const residentId = String(plan.id);
    const householdId = households.get(residentId);
    if (!householdId) continue;
    const actor = registry.npcs.get(plan.definition);
    if (!actor || actor.retired || actor.mount) continue;
    const npc = reader.readNpc(plan.id);
    const alive = npc ? npc.health > 0 : true;
    const profile = ROLE_CRAFT_PROFILES[plan.role] ?? { craftFit: 72, wageFloorBronze: 10 };
    const wellbeing = reader.readWellbeing?.(plan.role, plan.id) ?? initialWellbeing();
    const reachable = alive && (reader.routeReachable ? reader.routeReachable(plan.id, spaceId) : true);
    const commuteTicks = Math.max(1, reader.commuteTicks ? reader.commuteTicks(plan.id, spaceId) : 20);

    candidates.push({
      residentId,
      definitionId: plan.definition,
      name: actor.displayName,
      role: plan.role,
      householdId,
      villageDuty: { startTick: plan.start, endTick: plan.end },
      wageFloorBronze: profile.wageFloorBronze,
      craftFit: profile.craftFit,
      commuteTicks,
      routeReachable: reachable,
      alreadyEmployedElsewhere: reader.occupiedResidentIds?.has(residentId) ?? false,
      wellbeing,
      seed: Number(plan.id),
    });
  }

  return candidates;
}

/** Verify actual physical attendance at the assigned workshop machine.
 * Schedule alone NEVER supplies labour: the NPC must be alive, free, in spaceId,
 * stationary, and standing beside the assigned machine tile. */
export function observeEnterprisePresence(
  state: EnterpriseState,
  works: Works,
  registry: ContentRegistry,
  calendarTick: bigint,
  reader: EnterpriseRosterReader,
): Record<string, PhysicalPresence> {
  const timeOfDay = safeNumberFromBigInt(calendarTick % BigInt(AUTHORITY_TICKS_PER_DAY), 'calendarTick');
  const roster = residentRoster(registry);
  const observations: Record<string, PhysicalPresence> = {};

  for (const contract of state.contracts) {
    if (contract.status !== 'active') continue;
    const npcId = BigInt(contract.residentId);
    const npc = reader.readNpc(npcId);
    const machine = works.machines.find((m) => m.id === contract.machineId);
    const plan = roster.find((p) => p.id === npcId);
    const wellbeing = plan ? reader.readWellbeing?.(plan.role, npcId) : null;
    const onVillageDuty = plan
      ? timeOfDay >= Math.max(0, plan.start - VILLAGE_DUTY_COMMUTE_BUFFER_TICKS) && timeOfDay < plan.end
      : false;

    if (!npc || npc.health <= 0 || npc.rider !== undefined) {
      observations[contract.residentId] = {
        residentId: contract.residentId,
        atWorkstation: false,
        routeBlocked: true,
      };
      continue;
    }
    if (wellbeing && wellbeing.urgent.length > 0) {
      observations[contract.residentId] = {
        residentId: contract.residentId,
        atWorkstation: false,
        urgentNeed: true,
      };
      continue;
    }
    if (reader.inDialogue(npcId) || onVillageDuty) {
      observations[contract.residentId] = {
        residentId: contract.residentId,
        atWorkstation: false,
        busy: true,
      };
      continue;
    }
    if (!machine) {
      observations[contract.residentId] = {
        residentId: contract.residentId,
        atWorkstation: false,
      };
      continue;
    }
    const machineCenterX = (machine.tileX + 0.5) * TILE_SIZE_FIXED;
    const machineCenterY = (machine.tileY + 0.5) * TILE_SIZE_FIXED;
    const dist = Math.hypot(npc.x - machineCenterX, npc.y - machineCenterY);
    const atWorkstation = npc.spaceId === state.spaceId && !npc.moving && dist <= ATTENDANCE_REACH_FIXED;
    if (!atWorkstation && reader.routeReachable && !reader.routeReachable(npcId, state.spaceId)) {
      observations[contract.residentId] = {
        residentId: contract.residentId,
        atWorkstation: false,
        routeBlocked: true,
      };
      continue;
    }
    observations[contract.residentId] = {
      residentId: contract.residentId,
      atWorkstation,
    };
  }

  return observations;
}

/** Returns desired physical workstation destinations for contracted residents whose shift window is active.
 * Excludes paused/expired mandates, already-settled shifts for today, and unfunded shifts. */
export function activeEnterpriseTargets(
  state: EnterpriseState,
  works: Works,
  calendarTick: bigint,
  tick?: bigint,
  dayMinutes = DAY_MINUTES,
): EnterpriseWorkerTarget[] {
  if (state.paused) return [];
  if (tick !== undefined && safeNumberFromBigInt(tick, 'tick') >= state.mandateExpiresTick) return [];
  const calNum = safeNumberFromBigInt(calendarTick, 'calendarTick');
  const timeOfDay = calNum % AUTHORITY_TICKS_PER_DAY;
  const calendarDay = Math.floor(calNum / AUTHORITY_TICKS_PER_DAY);
  const targets: EnterpriseWorkerTarget[] = [];
  for (const contract of state.contracts) {
    if (contract.status !== 'active') continue;
    const departTick = Math.max(0, contract.shiftStartTick - contract.commuteTicks);
    if (timeOfDay < departTick || timeOfDay >= contract.shiftEndTick) continue;
    if (!contract.currentShift) {
      // On a longer day the hand waits at the machine for the next round of the same shift.
      if (contract.lastShiftCalendarDay >= calendarDay && dayMinutes <= DAY_MINUTES) continue;
      if (availableOperatingBronze(state) < contract.wageBronze) continue;
      if (state.spentBronze + state.reservedBronze + contract.wageBronze > state.totalSpendCapBronze) continue;
    } else if (contract.currentShift.settled) {
      continue;
    }
    const machine = works.machines.find((m) => m.id === contract.machineId);
    if (!machine) continue;
    targets.push({
      contractId: contract.id,
      residentId: contract.residentId,
      spaceId: state.spaceId,
      machineId: machine.id,
      tileX: machine.tileX,
      tileY: machine.tileY,
      departTick,
      shiftStartTick: contract.shiftStartTick,
      shiftEndTick: contract.shiftEndTick,
    });
  }
  return targets;
}

/** Authoritative player command reducer adapter.
 * Enforces owner-only isolation, replay fences, atomic player_wallet debits/credits,
 * and atomic settlement to resident household wallets on pause/dismissal. */
export function applyEnterpriseWorldCommand(
  store: EnterprisePlayerStore,
  json: string,
  candidates: readonly EnterpriseCandidate[] = [],
): {
  readonly duplicate: boolean;
  readonly state: EnterpriseState;
  readonly settlements: readonly WageSettlementReceipt[];
  readonly decision?: OfferDecision;
} {
  const site = workshopSite(store);
  requireValid(site.actor === store.claim.owner && site.loaded(store.spaceId), 'Enterprise access denied');
  requireValid(store.workshop.spaceId === store.spaceId && store.workshop.claim.owner === store.claim.owner, 'Workshop scope mismatch');

  const cmd = parseEnterpriseCommand(json);
  const receipt = JSON.stringify(cmd);
  const state = loadEnterprise(store);
  const works = loadWorkshop(store.workshop);
  const tickNum = safeNumberFromBigInt(store.tick, 'tick');
  const walletCap = store.walletBronze > BigInt(Number.MAX_SAFE_INTEGER)
    ? Number.MAX_SAFE_INTEGER
    : safeNumberFromBigInt(store.walletBronze, 'walletBronze');

  const result = applyEnterpriseCommand(state, cmd, {
    actor: store.claim.owner,
    tick: tickNum,
    walletBronze: walletCap,
    works,
    machines: store.workshop.machines,
    candidates,
  });

  if (result.duplicate) {
    return {
      duplicate: true,
      state: result.state,
      settlements: result.settlements,
      ...(result.decision ? { decision: result.decision } : {}),
    };
  }

  let finalDecision = result.decision;
  if (cmd.op === 'offer_shift' && finalDecision?.reason === 'urgent_need') {
    const candidateName = candidates.find((c) => c.residentId === cmd.residentId)?.name;
    finalDecision = sanitizeOfferDecision(finalDecision, candidateName);
    const lastActivity = result.state.activity.at(-1);
    if (lastActivity && lastActivity.kind === 'offer_refused' && lastActivity.residentId === cmd.residentId) {
      result.state.activity[result.state.activity.length - 1] = {
        ...lastActivity,
        summary: finalDecision.explanation,
      };
    }
    const lastRequest = result.state.requests.at(-1);
    if (lastRequest && lastRequest.id === cmd.requestId && lastRequest.decision?.reason === 'urgent_need') {
      result.state.requests[result.state.requests.length - 1] = {
        ...lastRequest,
        decision: finalDecision,
      };
    }
  }

  if (result.walletDeltaBronze !== 0) {
    store.applyWalletDelta(BigInt(result.walletDeltaBronze));
  }
  for (const settlement of result.settlements) {
    if (settlement.paidBronze > 0) {
      store.creditHousehold(settlement.householdId, settlement.paidBronze, settlement);
    }
  }
  const nextRow = enterpriseRow(result.state, store.tick, receipt);
  store.commitEnterprise(nextRow, result.state);

  return {
    duplicate: false,
    state: result.state,
    settlements: result.settlements,
    ...(finalDecision ? { decision: finalDecision } : {}),
  };
}

/** Authoritative tick stepper for one loaded player workshop enterprise.
 * At most one step per authority tick, no offline catch-up, skips sleeping rows. */
export function stepEnterpriseWorld(
  store: EnterpriseStore,
  options: {
    readonly registry?: ContentRegistry;
    readonly reader?: EnterpriseRosterReader;
    readonly presence?: Readonly<Record<string, PhysicalPresence>>;
    readonly allowSimulatedCommute?: boolean;
    readonly wake?: boolean;
    readonly dayMinutes?: number;
  } = {},
): {
  readonly stepped: boolean;
  readonly state: EnterpriseState | null;
  readonly settlements: readonly WageSettlementReceipt[];
} {
  const { row, tick, calendarTick, spaceId } = store;
  if (!row || tick <= row.lastTick || (row.sleeping && !options.wake) || !store.site.loaded(spaceId)) {
    return { stepped: false, state: null, settlements: [] };
  }

  const state = loadEnterprise(store);
  const { works, made } = caughtUp(store.workshop);
  const tickNum = safeNumberFromBigInt(tick, 'tick');
  const calNum = safeNumberFromBigInt(calendarTick, 'calendarTick');

  const presence =
    options.presence ??
    (options.registry && options.reader
      ? observeEnterprisePresence(state, works, options.registry, calendarTick, options.reader)
      : undefined);

  const result = stepEnterprise(state, works, workshopSite(store.workshop), {
    tick: tickNum,
    calendarTick: calNum,
    ...(options.dayMinutes === undefined ? {} : { dayMinutes: options.dayMinutes }),
    ...(presence ? { presence } : {}),
    ...(options.allowSimulatedCommute ? { allowSimulatedCommute: true } : {}),
  });

  const sleeping = enterpriseIsSleeping(result.state, tickNum);
  if (!result.changed && !result.workshopChanged && sleeping && row.sleeping) {
    return { stepped: false, state: result.state, settlements: [] };
  }

  for (const settlement of result.settlements) {
    if (settlement.paidBronze > 0) {
      store.creditHousehold(settlement.householdId, settlement.paidBronze, settlement);
    }
  }

  const workshopUpdate = result.workshopChanged
    ? {
        row: workshopRow(result.works, store.workshop.row?.receipt ?? ''),
        works: result.works,
        made: [...made, ...result.made],
      }
    : undefined;

  const nextRow = enterpriseRow(result.state, tick, row.receipt, sleeping);
  store.commitEnterprise(nextRow, result.state, workshopUpdate);

  return { stepped: true, state: result.state, settlements: result.settlements };
}

/** Strictly owner-isolated private view for `own_enterprise`. Non-owners always receive null.
 * Strips private resident wellbeing from candidates so private needs are never disclosed. */
export function ownEnterpriseSnapshot(
  viewer: string,
  store: Pick<EnterpriseStore, 'claim' | 'spaceId' | 'row' | 'tick' | 'workshop'>,
  candidates: readonly EnterpriseCandidate[] = [],
): OwnEnterpriseSnapshot | null {
  if (viewer !== store.claim.owner) return null;
  const state = loadEnterprise(store);
  const works = loadWorkshop(store.workshop);
  return {
    spaceId: store.spaceId,
    owner: store.claim.owner,
    state,
    availableBronze: availableOperatingBronze(state),
    works,
    candidates: candidates.map(sanitizeEnterpriseCandidate),
  };
}

/** Wire-format projection for SpacetimeDB `own_enterprise` view (`{ snapshotJson: string }`).
 * Serializes u64 `tick`, `calendarTick`, and `walletBronze` as decimal strings and redacts private needs. */
export function ownEnterpriseWireSnapshot(
  viewer: string,
  store: Pick<EnterprisePlayerStore, 'claim' | 'spaceId' | 'row' | 'tick' | 'calendarTick' | 'walletBronze' | 'workshop'>,
  candidates: readonly EnterpriseCandidate[] = [],
): OwnEnterpriseWireSnapshot | null {
  const base = ownEnterpriseSnapshot(viewer, store, candidates);
  if (!base) return null;
  return {
    spaceId: base.spaceId,
    owner: base.owner,
    state: base.state,
    availableBronze: base.availableBronze,
    candidates: base.candidates,
    walletBronze: store.walletBronze.toString(10),
    tick: store.tick.toString(10),
    calendarTick: store.calendarTick.toString(10),
    statusMessage: null,
  };
}

/** Public-safe projection exposing only physical worker attendance, never private treasury or receipts. */
export function publicEnterpriseSnapshot(
  store: Pick<EnterpriseStore, 'claim' | 'spaceId' | 'row' | 'tick'>,
): EnterprisePublicSummary {
  const state = loadEnterprise(store);
  return enterprisePublicSummary(state);
}

/** Parent integration contract for wiring into packages/world/src/index.ts, schema, and bindings. */
export interface EnterpriseWorldHookContract {
  readonly tableName: 'workshop_enterprise';
  readonly viewName: 'own_enterprise';
  readonly publicViewName: 'public_enterprise';
  readonly reducerName: 'enterpriseCommand';
  readonly rowColumns: readonly ['spaceId', 'owner', 'stateJson', 'receipt', 'lastTick', 'sleeping'];
  readonly tickCadenceHz: 10 | 20;
  readonly attendancePhases: readonly AttendancePhase[];
}

export const ENTERPRISE_WORLD_HOOK_CONTRACT: EnterpriseWorldHookContract = Object.freeze({
  tableName: 'workshop_enterprise',
  viewName: 'own_enterprise',
  publicViewName: 'public_enterprise',
  reducerName: 'enterpriseCommand',
  rowColumns: ['spaceId', 'owner', 'stateJson', 'receipt', 'lastTick', 'sleeping'] as const,
  tickCadenceHz: 10,
  attendancePhases: ['off_shift', 'commuting_to_work', 'attending', 'working', 'blocked', 'commuting_home'] as const,
});
