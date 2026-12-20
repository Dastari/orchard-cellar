import {
  AUTHORITY_TICKS_PER_DAY,
  TILE_SIZE_FIXED,
  type ContentRegistry,
} from '@orchard/sim';
import type { Works } from '@orchard/sim/automation';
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
import { residentRoster } from './residents.js';
import {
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
    workshopUpdate?: { readonly row: WorkshopRow; readonly works: Works },
  ): void;
}

export interface EnterprisePlayerStore extends EnterpriseStore {
  readonly walletBronze: bigint;
  /** Synchronous adjustment to caller's private player_wallet (negative = debit, positive = credit). */
  applyWalletDelta(deltaBronze: bigint): void;
}

/** Private owner-only projection returned by the parent-wired `own_enterprise` view. */
export interface OwnEnterpriseSnapshot {
  readonly spaceId: number;
  readonly owner: string;
  readonly state: EnterpriseState;
  readonly availableBronze: number;
  readonly works: Works;
  readonly candidates: readonly EnterpriseCandidate[];
}

export interface EnterpriseWorkerTarget {
  readonly contractId: string;
  readonly residentId: string;
  readonly spaceId: number;
  readonly machineId: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly shiftStartTick: number;
  readonly shiftEndTick: number;
}

const ROLE_CRAFT_PROFILES: Readonly<Record<string, { readonly craftFit: number; readonly wageFloorBronze: number }>> = {
  carpenter: { craftFit: 92, wageFloorBronze: 12 },
  smith: { craftFit: 90, wageFloorBronze: 12 },
  furnisher: { craftFit: 86, wageFloorBronze: 11 },
  resident_orchard: { craftFit: 82, wageFloorBronze: 10 },
  resident_farmer: { craftFit: 80, wageFloorBronze: 10 },
  resident_gardener: { craftFit: 78, wageFloorBronze: 10 },
  cook: { craftFit: 72, wageFloorBronze: 10 },
  resident_reader: { craftFit: 68, wageFloorBronze: 9 },
  harbour_guide: { craftFit: 70, wageFloorBronze: 10 },
  archivist: { craftFit: 64, wageFloorBronze: 11 },
  storekeeper: { craftFit: 66, wageFloorBronze: 11 },
  innkeeper: { craftFit: 60, wageFloorBronze: 12 },
};

const MAX_STATE_JSON_BYTES = 131_072;
const ATTENDANCE_REACH_FIXED = Math.floor(TILE_SIZE_FIXED * 1.6);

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
    const onVillageDuty = plan ? timeOfDay >= plan.start && timeOfDay < plan.end : false;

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
    observations[contract.residentId] = {
      residentId: contract.residentId,
      atWorkstation,
    };
  }

  return observations;
}

/** Returns desired physical workstation destinations for contracted residents whose shift window is active.
 * Parent resident movement router can direct idle off-duty residents to these workshop tiles. */
export function activeEnterpriseTargets(
  state: EnterpriseState,
  works: Works,
  calendarTick: bigint,
): EnterpriseWorkerTarget[] {
  if (state.paused) return [];
  const timeOfDay = safeNumberFromBigInt(calendarTick % BigInt(AUTHORITY_TICKS_PER_DAY), 'calendarTick');
  const targets: EnterpriseWorkerTarget[] = [];
  for (const contract of state.contracts) {
    if (contract.status !== 'active') continue;
    const depart = Math.max(0, contract.shiftStartTick - contract.commuteTicks);
    if (timeOfDay < depart || timeOfDay >= contract.shiftEndTick) continue;
    const machine = works.machines.find((m) => m.id === contract.machineId);
    if (!machine) continue;
    targets.push({
      contractId: contract.id,
      residentId: contract.residentId,
      spaceId: state.spaceId,
      machineId: machine.id,
      tileX: machine.tileX,
      tileY: machine.tileY,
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
    ...(result.decision ? { decision: result.decision } : {}),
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
  const works = loadWorkshop(store.workshop);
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
        row: workshopRow(result.works, tick, store.workshop.row?.receipt ?? '', false),
        works: result.works,
      }
    : undefined;

  const nextRow = enterpriseRow(result.state, tick, row.receipt, sleeping);
  store.commitEnterprise(nextRow, result.state, workshopUpdate);

  return { stepped: true, state: result.state, settlements: result.settlements };
}

/** Strictly owner-isolated private view for `own_enterprise`. Non-owners always receive null. */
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
    candidates,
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
