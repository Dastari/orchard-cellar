import {
  FIRST_HOMESTEAD_SPACE_ID,
  positionCollides,
  type CollisionMap,
  type ContentRegistry,
} from '@orchard/sim';
import { machineCatalogue, staffable, type Works } from '@orchard/sim/automation';
import { travelPace } from '@orchard/sim/travel-pace';
import {
  parseEnterpriseCommand,
  type EnterpriseState,
} from '../../sim/src/living/enterprise.js';
import { activateEconomy, household } from './economy.js';
import {
  activeEnterpriseTargets,
  applyEnterpriseWorldCommand,
  buildEnterpriseCandidates,
  estimateEnterpriseCommuteTicks,
  homesteadPortalPair,
  homesteadSiteSafeForResident,
  loadEnterprise,
  ownEnterpriseWireSnapshot,
  resolveEnterpriseWorkpoint,
  stepEnterpriseWorld,
  type EnterprisePlayerStore,
  type EnterpriseRosterReader,
  type EnterpriseRow,
  type EnterpriseStore,
  type OwnEnterpriseWireSnapshot,
} from './enterprise.js';
import type { WorldReducerContext } from './index.js';
import { openInn, type InnState } from './inn-orders.js';
import type { EnterpriseResidentTarget } from './resident-autonomy.js';
import { site } from './resident-route.js';
import { residentRoster } from './residents.js';
import { readResidentWellbeing } from './town-authority.js';
import { loadWorkshop, type WorkshopStore } from './workshop.js';
import { accountOf, sameAccount } from './account-characters.js';

const INN_TOWN = 'willowharbour';
const MAX_WALLET_BRONZE = 0xffff_ffff_ffff_ffffn;

type HomesteadLookup = NonNullable<ReturnType<WorldReducerContext['db']['homestead']['spaceId']['find']>>;
type MembershipLookup = ReturnType<WorldReducerContext['db']['membership']['identity']['find']>;
type PlayerPositionLookup = NonNullable<ReturnType<WorldReducerContext['db']['player_position']['identity']['find']>>;

export interface EnterpriseViewDeps {
  readonly memberAllowed: (member: MembershipLookup) => boolean;
  readonly homesteadForSpace: (ctx: WorldReducerContext, spaceId: number) => HomesteadLookup | null;
  readonly homesteadCollision: (spaceId: number) => CollisionMap | null;
  readonly calendarTick: () => bigint;
}

export interface EnterpriseAuthorityDeps extends EnterpriseViewDeps {
  readonly workshopStore: (spaceId: number, position?: PlayerPositionLookup) => WorkshopStore | null;
  readonly topsideCollision?: () => CollisionMap | null;
}

export interface EnterpriseCommandDeps extends EnterpriseAuthorityDeps {
  readonly requireAuthorizedSender: () => void;
  readonly requirePlayerReady: (position: PlayerPositionLookup) => void;
  readonly requireWorldModificationAuthorized: (position: PlayerPositionLookup) => void;
}

/** Reconcile the private `workshop_enterprise_worker` index with `state.contracts` in the same transaction.
 * Enforces exclusive single-workshop employment by primary key `residentId`. */
export function syncEnterpriseWorkers(
  ctx: WorldReducerContext,
  spaceId: number,
  owner: string,
  state: EnterpriseState,
): void {
  const desired = new Map(
    state.contracts
      .filter((contract) => contract.status !== 'dismissed')
      .map((contract) => [contract.residentId, contract] as const),
  );
  for (const row of [...ctx.db.workshop_enterprise_worker.by_space.filter(spaceId)]) {
    if (!desired.has(row.residentId)) {
      ctx.db.workshop_enterprise_worker.residentId.delete(row.residentId);
    }
  }
  for (const [residentId, contract] of desired) {
    const existing = ctx.db.workshop_enterprise_worker.residentId.find(residentId);
    if (existing && existing.spaceId !== spaceId) {
      throw new Error('Resident already employed by another workshop');
    }
    const next = {
      residentId,
      spaceId,
      owner,
      contractId: contract.id,
      status: contract.status,
    };
    if (existing) ctx.db.workshop_enterprise_worker.residentId.update(next);
    else ctx.db.workshop_enterprise_worker.insert(next);
  }
}

/** Atomically credit earned wages to a Willowharbour resident's household wallet inside `inn_supply`. */
export function creditEnterpriseHousehold(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  householdId: string,
  amountBronze: number,
): void {
  if (!Number.isSafeInteger(amountBronze) || amountBronze <= 0) {
    throw new Error('Invalid household wage credit');
  }
  const row = ctx.db.inn_supply.town.find(INN_TOWN);
  const innState: InnState = row ? (JSON.parse(row.snapshot) as InnState) : openInn(registry);
  const econ = activateEconomy(innState);
  const acct = household(econ, householdId);
  if (!Number.isSafeInteger(acct.bronze + amountBronze) || !Number.isSafeInteger(acct.earned + amountBronze)) {
    throw new Error('Household wallet overflow');
  }
  acct.bronze += amountBronze;
  acct.earned += amountBronze;
  const next = { town: INN_TOWN, snapshot: JSON.stringify(innState) };
  if (row) ctx.db.inn_supply.town.update(next);
  else ctx.db.inn_supply.insert(next);
}

/** Indexed point lookups (no full-table `.iter()` scans) for residents currently employed in other spaces. */
export function occupiedResidentsForOtherSpaces(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  spaceId: number,
): Set<string> {
  const occupied = new Set<string>();
  for (const plan of residentRoster(registry)) {
    const residentId = String(plan.id);
    const assignment = ctx.db.workshop_enterprise_worker.residentId.find(residentId);
    if (assignment && assignment.spaceId !== spaceId) {
      occupied.add(residentId);
    }
  }
  return occupied;
}

function buildEnterpriseWorldReader(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  spaceId: number,
  options: {
    readonly includeWellbeing: boolean;
    readonly homesteadCollision: CollisionMap | null;
    readonly topsideCollision?: CollisionMap | null;
    readonly works: Works;
    readonly targetMachineId?: number;
  },
): EnterpriseRosterReader {
  const machines = machineCatalogue(registry);
  const portals = homesteadPortalPair(spaceId, (id) => ctx.db.space_portal.id.find(id));
  const safety = portals
    ? homesteadSiteSafeForResident(registry, portals)
    : { safe: false, crossIsland: false };
  const roster = residentRoster(registry);
  const planById = new Map(roster.map((plan) => [plan.id, plan] as const));
  const occupiedResidentIds = occupiedResidentsForOtherSpaces(ctx, registry, spaceId);

  let siteReachable = false;
  if (portals && safety.safe && options.homesteadCollision) {
    const enterLanding = site(spaceId, portals.enter.toTileX, portals.enter.toTileY);
    const exitThreshold = site(spaceId, portals.exit.fromTileX, portals.exit.fromTileY);
    const enterFrom = site(0, portals.enter.fromTileX, portals.enter.fromTileY);
    const exitTo = site(0, portals.exit.toTileX, portals.exit.toTileY);
    const topsideClear =
      !options.topsideCollision ||
      (!positionCollides(enterFrom, options.topsideCollision) &&
        !positionCollides(exitTo, options.topsideCollision));
    const plotPortalsClear =
      !positionCollides(enterLanding, options.homesteadCollision) &&
      !positionCollides(exitThreshold, options.homesteadCollision);
    if (topsideClear && plotPortalsClear) {
      if (options.targetMachineId !== undefined) {
        siteReachable =
          resolveEnterpriseWorkpoint(
            options.works,
            machines,
            options.targetMachineId,
            options.homesteadCollision,
            enterLanding,
            exitThreshold,
          ) !== null;
      } else {
        const workplaces = options.works.machines.filter((m) => staffable(machines.machines.get(m.kind)));
        siteReachable =
          workplaces.length === 0 ||
          workplaces.some(
            (m) =>
              resolveEnterpriseWorkpoint(
                options.works,
                machines,
                m.id,
                options.homesteadCollision!,
                enterLanding,
                exitThreshold,
              ) !== null,
          );
      }
    }
  }

  return {
    readNpc(npcId) {
      const npc = ctx.db.world_npc.id.find(npcId);
      if (!npc) return null;
      return {
        id: npc.id,
        spaceId: npc.spaceId,
        x: npc.x,
        y: npc.y,
        health: npc.health,
        moving: npc.moving,
        wanderDirection: npc.wanderDirection,
        rider: npc.rider,
      };
    },
    inDialogue(npcId) {
      return [...ctx.db.active_dialogue.by_npc.filter(npcId)].length > 0;
    },
    ...(options.includeWellbeing
      ? {
          readWellbeing: (role: string, npcId: bigint) => readResidentWellbeing(ctx, role, npcId),
        }
      : {}),
    routeReachable: (_npcId, targetSpaceId) => targetSpaceId === spaceId && siteReachable,
    commuteTicks(npcId) {
      const plan = planById.get(npcId);
      const homeEnter = plan?.home ? { tileX: plan.home.enter.fromTileX, tileY: plan.home.enter.fromTileY } : null;
      const portalTile = portals
        ? { tileX: portals.enter.fromTileX, tileY: portals.enter.fromTileY }
        : { tileX: 0, tileY: 0 };
      return estimateEnterpriseCommuteTicks(homeEnter, portalTile, safety.crossIsland, travelPace(registry));
    },
    occupiedResidentIds,
  };
}

function buildEnterpriseStore(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  workshop: WorkshopStore,
  tick: bigint,
  calendarTick: bigint,
): EnterpriseStore {
  const { spaceId } = workshop;
  const row = ctx.db.workshop_enterprise.spaceId.find(spaceId);
  return {
    spaceId,
    claim: workshop.claim,
    site: workshop.site,
    machines: workshop.machines,
    tick,
    calendarTick,
    row,
    workshop,
    creditHousehold(householdId, amountBronze) {
      creditEnterpriseHousehold(ctx, registry, householdId, amountBronze);
    },
    commitEnterprise(nextRow: EnterpriseRow, nextState: EnterpriseState, workshopUpdate) {
      syncEnterpriseWorkers(ctx, spaceId, nextRow.owner, nextState);
      const existing = ctx.db.workshop_enterprise.spaceId.find(spaceId);
      if (existing) ctx.db.workshop_enterprise.spaceId.update(nextRow);
      else ctx.db.workshop_enterprise.insert(nextRow);
      if (workshopUpdate) {
        workshop.commit(workshopUpdate.row, workshopUpdate.works, undefined, { made: workshopUpdate.made });
      }
    },
  };
}

/** Strictly owner-authorized, indexed projection for SpacetimeDB `own_enterprise` view.
 * Never reads or forwards private resident need scores or another player's enterprise. */
export function buildOwnEnterpriseViewSnapshot(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  deps: EnterpriseViewDeps,
): OwnEnterpriseWireSnapshot | null {
  const position = ctx.db.player_position.identity.find(ctx.sender);
  if (!position || !deps.memberAllowed(ctx.db.membership.identity.find(accountOf(ctx.sender)))) return null;
  const { spaceId } = position;
  if (spaceId < FIRST_HOMESTEAD_SPACE_ID) return null;
  const home = deps.homesteadForSpace(ctx, spaceId);
  if (!home || !sameAccount(home.owner, ctx.sender) || spaceId !== home.spaceId) return null;

  const owner = home.owner.toHexString();
  const claim = { owner, type: 'plot' as const, id: String(spaceId) };
  const workshopRow = ctx.db.workshop.spaceId.find(spaceId);
  const tick = ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
  const workshopScope: Pick<WorkshopStore, 'claim' | 'spaceId' | 'row' | 'machines' | 'tick'> = {
    claim,
    spaceId,
    row: workshopRow,
    machines: machineCatalogue(registry),
    tick,
  };
  const wallet = ctx.db.player_wallet.identity.find(ctx.sender);
  const calendarTick = deps.calendarTick();
  const works = loadWorkshop(workshopScope);
  const reader = buildEnterpriseWorldReader(ctx, registry, spaceId, {
    includeWellbeing: false,
    homesteadCollision: deps.homesteadCollision(spaceId),
    works,
  });
  const candidates = buildEnterpriseCandidates(registry, spaceId, reader);
  const row = ctx.db.workshop_enterprise.spaceId.find(spaceId);
  return ownEnterpriseWireSnapshot(
    owner,
    {
      spaceId,
      claim,
      row,
      tick,
      calendarTick,
      walletBronze: wallet?.balanceBronze ?? 0n,
      workshop: workshopScope as WorkshopStore,
    },
    candidates,
  );
}

/** Strictly owner-authorized reducer entrypoint for `enterpriseCommand({ commandJson })`. */
export function runEnterpriseCommand(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  commandJson: string,
  deps: EnterpriseCommandDeps,
) {
  deps.requireAuthorizedSender();
  const position = ctx.db.player_position.identity.find(ctx.sender);
  if (!position) throw new Error('enterprise_unavailable');
  const { spaceId } = position;
  const home = deps.homesteadForSpace(ctx, spaceId);
  if (!home || !sameAccount(home.owner, ctx.sender) || spaceId !== home.spaceId) {
    throw new Error('enterprise_unavailable');
  }
  deps.requirePlayerReady(position);
  deps.requireWorldModificationAuthorized(position);

  const wallet = ctx.db.player_wallet.identity.find(ctx.sender);
  if (!wallet) throw new Error('wallet_unavailable');
  const workshop = deps.workshopStore(spaceId, position);
  if (!workshop) throw new Error('enterprise_space');

  const cmd = parseEnterpriseCommand(commandJson);
  const tick = ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
  const calendarTick = deps.calendarTick();
  const works = loadWorkshop(workshop);
  const reader = buildEnterpriseWorldReader(ctx, registry, spaceId, {
    includeWellbeing: true,
    homesteadCollision: deps.homesteadCollision(spaceId),
    topsideCollision: deps.topsideCollision?.() ?? null,
    works,
    ...(cmd.op === 'offer_shift' ? { targetMachineId: cmd.machineId } : {}),
  });
  const candidates = buildEnterpriseCandidates(registry, spaceId, reader);
  const baseStore = buildEnterpriseStore(ctx, registry, workshop, tick, calendarTick);
  const playerStore: EnterprisePlayerStore = {
    ...baseStore,
    walletBronze: wallet.balanceBronze,
    applyWalletDelta(deltaBronze: bigint) {
      const current = ctx.db.player_wallet.identity.find(ctx.sender);
      if (!current) throw new Error('wallet_unavailable');
      const nextBalance = current.balanceBronze + deltaBronze;
      if (nextBalance < 0n || nextBalance > MAX_WALLET_BRONZE) {
        throw new Error('wallet_balance_out_of_range');
      }
      ctx.db.player_wallet.identity.update({ ...current, balanceBronze: nextBalance });
    },
  };

  return applyEnterpriseWorldCommand(playerStore, commandJson, candidates);
}

/** Collect surface homestead spaces that currently hold active enterprise contracts. */
export function activeEnterpriseSpaces(ctx: WorldReducerContext): Set<number> {
  const spaces = new Set<number>();
  for (const worker of ctx.db.workshop_enterprise_worker.iter()) {
    if (worker.status === 'active' && worker.spaceId >= FIRST_HOMESTEAD_SPACE_ID) {
      spaces.add(worker.spaceId);
    }
  }
  return spaces;
}

/** Resolve physical reachable workpoints for residents whose active enterprise shift window is open.
 * Called right before `tickResidentEconomy` so `residentStep` walks them through real surface portals. */
export function resolveEnterpriseResidentTargets(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  authorityTick: bigint,
  calendarTick: bigint,
  deps: Pick<EnterpriseAuthorityDeps, 'memberAllowed' | 'homesteadCollision'> & { readonly dayMinutes?: number },
): (npcId: bigint) => EnterpriseResidentTarget | undefined {
  const spaces = activeEnterpriseSpaces(ctx);
  const targetsByNpc = new Map<bigint, EnterpriseResidentTarget>();
  if (!spaces.size) return (npcId) => targetsByNpc.get(npcId);
  const machines = machineCatalogue(registry);

  for (const spaceId of spaces) {
    const home = ctx.db.homestead.spaceId.find(spaceId);
    if (!home || !deps.memberAllowed(ctx.db.membership.identity.find(home.owner))) continue;
    const row = ctx.db.workshop_enterprise.spaceId.find(spaceId);
    if (!row) continue;
    const portals = homesteadPortalPair(spaceId, (id) => ctx.db.space_portal.id.find(id));
    if (!portals || !homesteadSiteSafeForResident(registry, portals).safe) continue;

    const owner = home.owner.toHexString();
    const claim = { owner, type: 'plot' as const, id: String(spaceId) };
    let state: EnterpriseState;
    try {
      state = loadEnterprise({ claim, spaceId, row, tick: authorityTick });
    } catch {
      continue;
    }
    const workshopRow = ctx.db.workshop.spaceId.find(spaceId);
    const works = loadWorkshop({ claim, spaceId, row: workshopRow, machines, tick: authorityTick });
    const targets = activeEnterpriseTargets(state, works, calendarTick, authorityTick, deps.dayMinutes);
    if (!targets.length) continue;

    const collision = deps.homesteadCollision(spaceId);
    if (!collision) continue;
    const enterLanding = site(spaceId, portals.enter.toTileX, portals.enter.toTileY);
    const exitThreshold = site(spaceId, portals.exit.fromTileX, portals.exit.fromTileY);
    const reservedTiles = new Set<string>();

    for (const target of targets) {
      const assignment = ctx.db.workshop_enterprise_worker.residentId.find(target.residentId);
      if (!assignment || assignment.spaceId !== spaceId || assignment.status !== 'active') continue;
      const wp = resolveEnterpriseWorkpoint(
        works,
        machines,
        target.machineId,
        collision,
        enterLanding,
        exitThreshold,
        reservedTiles,
      );
      if (!wp) continue;
      reservedTiles.add(`${wp.tileX}:${wp.tileY}`);
      targetsByNpc.set(BigInt(target.residentId), {
        spaceId,
        workpoint: wp.point,
        facing: wp.facing,
        departTick: target.departTick,
        startTick: target.shiftStartTick,
        endTick: target.shiftEndTick,
      });
    }
  }

  return (npcId) => targetsByNpc.get(npcId);
}

/** Step all active/occupied surface homestead enterprises using observed physical NPC presence only.
 * Never enables simulated workers (`allowSimulatedCommute` is always omitted/false). */
export function stepWorldEnterprises(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  authorityTick: bigint,
  calendarTick: bigint,
  occupiedSpaces: ReadonlySet<number>,
  deps: Pick<EnterpriseAuthorityDeps, 'workshopStore' | 'homesteadCollision' | 'topsideCollision'> & { readonly dayMinutes?: number },
): void {
  const candidateSpaces = new Set<number>();
  for (const worker of ctx.db.workshop_enterprise_worker.iter()) {
    if (worker.spaceId >= FIRST_HOMESTEAD_SPACE_ID) candidateSpaces.add(worker.spaceId);
  }
  for (const spaceId of occupiedSpaces) {
    if (spaceId >= FIRST_HOMESTEAD_SPACE_ID) candidateSpaces.add(spaceId);
  }

  for (const spaceId of candidateSpaces) {
    const row = ctx.db.workshop_enterprise.spaceId.find(spaceId);
    if (!row || row.sleeping || authorityTick <= row.lastTick) continue;
    const home = ctx.db.homestead.spaceId.find(spaceId);
    if (!home || spaceId !== home.spaceId) continue;
    const workshop = deps.workshopStore(spaceId);
    if (!workshop) continue;

    const works = loadWorkshop(workshop);
    const store = buildEnterpriseStore(ctx, registry, workshop, authorityTick, calendarTick);
    const reader = buildEnterpriseWorldReader(ctx, registry, spaceId, {
      includeWellbeing: true,
      homesteadCollision: deps.homesteadCollision(spaceId),
      topsideCollision: deps.topsideCollision?.() ?? null,
      works,
    });
    stepEnterpriseWorld(store, { registry, reader, ...(deps.dayMinutes === undefined ? {} : { dayMinutes: deps.dayMinutes }) });
  }
}
