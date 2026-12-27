import { bootstrapMachineCatalogue } from '@orchard/sim/automation';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AUTHORITY_TICKS_PER_DAY,
  HOMESTEAD_ENTRY_TILE,
  HOMESTEAD_EXIT_TILE,
  TILE_SIZE_FIXED,
  bootstrapContentRegistry,
  dayProgressAtClockTime,
  hearthInteriorCollision,
  runtimeSpacePortalPlans,
  type CollisionMap,
} from '@orchard/sim';
import type { ContainerSnapshot } from '@orchard/sim/item-containers';
import { townKey } from '@orchard/sim/living/towns';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { initialWellbeing } from '../../sim/src/living/needs.js';
import {
  buildOwnEnterpriseViewSnapshot,
  resolveEnterpriseResidentTargets,
  runEnterpriseCommand,
  stepWorldEnterprises,
  type EnterpriseCommandDeps,
} from './enterprise-authority.js';
import {
  loadEnterprise,
  resolveEnterpriseWorkpoint,
  withWorkshopCollision,
  type EnterpriseRow,
  type OwnEnterpriseWireSnapshot,
} from './enterprise.js';
import type { WorldReducerContext } from './index.js';
import type { InnState } from './inn-orders.js';
import { tickResidentEconomy } from './resident-economy.js';
import { site } from './resident-route.js';
import { newRoutine, residentRoster } from './residents.js';
import { applyWorkshopCommand, loadWorkshop, type WorkshopPlayer, type WorkshopRow } from './workshop.js';

const atHour = (hour: number, minute = 0) =>
  Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);

interface MockIdentity {
  readonly hex: string;
  readonly __identity__: bigint;
  toHexString(): string;
  isEqual(other: MockIdentity): boolean;
}

function makeIdentity(hex: string): MockIdentity {
  return {
    hex,
    // An account: a character's number starts with its own marker.
    __identity__: 1n,
    toHexString: () => hex,
    isEqual: (other) => other.hex === hex,
  };
}

interface HomesteadFixtureRow {
  spaceId: number;
  owner: MockIdentity;
  overworldTileX: number;
  overworldTileY: number;
  residenceSpaceId: number;
}

interface WorkerAssignmentRow {
  residentId: string;
  spaceId: number;
  owner: string;
  contractId: string;
  status: string;
}

interface PortalFixtureRow {
  id: number;
  kind: string;
  fromSpace: number;
  toSpace: number;
  fromTileX: number;
  fromTileY: number;
  toTileX: number;
  toTileY: number;
}

interface NpcFixtureRow {
  id: bigint;
  spaceId: number;
  x: number;
  y: number;
  chunkX: number;
  chunkY: number;
  health: number;
  moving: boolean;
  facing: string;
  wanderDirection: string;
  rider?: unknown;
  residentAction?: string;
  residentMood?: string;
  authorityTick?: bigint;
}

function flatMap(width: number, height: number): CollisionMap {
  return {
    width,
    height,
    blocked: new Uint8Array(width * height),
    elevations: new Int16Array(width * height),
    obstacles: [],
  };
}

function createEnterpriseWorldHarness(options: {
  readonly plotTileX?: number;
  readonly plotTileY?: number;
  readonly secondPlotTileX?: number;
  readonly secondPlotTileY?: number;
} = {}) {
  const registry = bootstrapContentRegistry();
  const roster = residentRoster(registry);
  const housing = villageHousing(registry);
  const alice = makeIdentity('owner-alice');
  const bob = makeIdentity('owner-bob');
  const guest = makeIdentity('guest-carol');

  const aliceSpace = 10_000;
  const bobSpace = 10_001;
  const alicePlotX = options.plotTileX ?? 120;
  const alicePlotY = options.plotTileY ?? 390;
  const bobPlotX = options.secondPlotTileX ?? 132;
  const bobPlotY = options.secondPlotTileY ?? 390;

  let authorityTick = 100n;
  let calendarTick = BigInt(atHour(18, 0));

  const memberships = new Map<string, { identity: MockIdentity; role: string; blocked: boolean; revokedAt?: bigint }>([
    [alice.hex, { identity: alice, role: 'member', blocked: false }],
    [bob.hex, { identity: bob, role: 'member', blocked: false }],
    [guest.hex, { identity: guest, role: 'member', blocked: false }],
  ]);

  const wallets = new Map<string, { identity: MockIdentity; balanceBronze: bigint }>([
    [alice.hex, { identity: alice, balanceBronze: 300n }],
    [bob.hex, { identity: bob, balanceBronze: 300n }],
    [guest.hex, { identity: guest, balanceBronze: 100n }],
  ]);

  const positions = new Map<string, { identity: MockIdentity; spaceId: number; x: number; y: number }>([
    [alice.hex, { identity: alice, spaceId: aliceSpace, x: 64 * TILE_SIZE_FIXED, y: 74 * TILE_SIZE_FIXED }],
    [bob.hex, { identity: bob, spaceId: bobSpace, x: 64 * TILE_SIZE_FIXED, y: 74 * TILE_SIZE_FIXED }],
    [guest.hex, { identity: guest, spaceId: aliceSpace, x: 64 * TILE_SIZE_FIXED, y: 75 * TILE_SIZE_FIXED }],
  ]);

  const homesteads = new Map<number, HomesteadFixtureRow>([
    [aliceSpace, { spaceId: aliceSpace, owner: alice, overworldTileX: alicePlotX, overworldTileY: alicePlotY, residenceSpaceId: 20_000 }],
    [bobSpace, { spaceId: bobSpace, owner: bob, overworldTileX: bobPlotX, overworldTileY: bobPlotY, residenceSpaceId: 20_002 }],
  ]);

  const portals = new Map<number, PortalFixtureRow>();
  for (const plan of runtimeSpacePortalPlans(registry)) {
    portals.set(plan.runtimeId, {
      id: plan.runtimeId,
      kind: plan.portalKind,
      fromSpace: plan.fromSpaceId,
      toSpace: plan.toSpaceId,
      fromTileX: plan.fromTileX,
      fromTileY: plan.fromTileY,
      toTileX: plan.toTileX,
      toTileY: plan.toTileY,
    });
  }
  const registerHomesteadPortals = (home: HomesteadFixtureRow) => {
    portals.set(home.spaceId * 2, {
      id: home.spaceId * 2,
      kind: `homestead_enter:${home.owner.hex}`,
      fromSpace: 0,
      toSpace: home.spaceId,
      fromTileX: home.overworldTileX,
      fromTileY: home.overworldTileY + 1,
      toTileX: HOMESTEAD_ENTRY_TILE.tileX,
      toTileY: HOMESTEAD_ENTRY_TILE.tileY,
    });
    portals.set(home.spaceId * 2 + 1, {
      id: home.spaceId * 2 + 1,
      kind: `homestead_exit:${home.owner.hex}`,
      fromSpace: home.spaceId,
      toSpace: 0,
      fromTileX: HOMESTEAD_EXIT_TILE.tileX,
      fromTileY: HOMESTEAD_EXIT_TILE.tileY,
      toTileX: home.overworldTileX,
      toTileY: home.overworldTileY + 2,
    });
  };
  for (const home of homesteads.values()) registerHomesteadPortals(home);

  const workshops = new Map<number, WorkshopRow & { spaceId: number; automated: boolean }>();
  const enterprises = new Map<number, EnterpriseRow>();
  const workers = new Map<string, WorkerAssignmentRow>();
  const innSupplies = new Map<string, { town: string; snapshot: string }>();
  const townRoutines = new Map<string, { key: string; town: string; npcId: bigint; lastTick: bigint; calendarTick: bigint; state: string }>();
  const legacyRoutines = new Map<string, { role: string; npcId: bigint; lastTick: bigint; calendarTick: bigint; state: string }>();
  const dialogueNpcs = new Set<bigint>();
  const npcs = new Map<bigint, NpcFixtureRow>();

  for (const plan of roster) {
    if (!plan.home) continue;
    const pos = plan.home.position;
    npcs.set(plan.id, {
      id: plan.id,
      spaceId: pos.spaceId,
      x: pos.x,
      y: pos.y,
      chunkX: 0,
      chunkY: 0,
      health: 100,
      moving: false,
      facing: 'down',
      wanderDirection: 'home',
    });
  }

  const topsideMap = flatMap(1024, 1024);
  const homesteadMaps = new Map<number, CollisionMap>([
    [aliceSpace, flatMap(128, 128)],
    [bobSpace, flatMap(128, 128)],
  ]);
  const interiorMaps = new Map<number, CollisionMap | null>();

  const collisionFor = (spaceId: number): CollisionMap | null => {
    if (spaceId === 0) return topsideMap;
    if (homesteadMaps.has(spaceId)) return homesteadMaps.get(spaceId)!;
    if (!interiorMaps.has(spaceId)) interiorMaps.set(spaceId, hearthInteriorCollision(registry, spaceId));
    return interiorMaps.get(spaceId) ?? null;
  };

  let activeSender = alice;

  const makeCtx = (): WorldReducerContext =>
    ({
      get sender() {
        return activeSender;
      },
      senderAuth: { jwt: {} },
      db: {
        world_clock: { id: { find: (id: number) => (id === 0 ? { id: 0, authorityTick } : null) } },
        membership: { identity: { find: (id: MockIdentity) => memberships.get(id.hex) ?? null } },
        player_wallet: {
          identity: {
            find: (id: MockIdentity) => wallets.get(id.hex) ?? null,
            update: (row: { identity: MockIdentity; balanceBronze: bigint }) => {
              wallets.set(row.identity.hex, { ...row });
            },
          },
        },
        player_position: { identity: { find: (id: MockIdentity) => positions.get(id.hex) ?? null } },
        homestead: {
          spaceId: { find: (spaceId: number) => homesteads.get(spaceId) ?? null },
          by_residence_space: {
            filter: (spaceId: number) =>
              [...homesteads.values()].filter((h) => h.residenceSpaceId === spaceId),
          },
        },
        space_portal: { id: { find: (id: number) => portals.get(id) ?? null } },
        workshop: {
          spaceId: {
            find: (spaceId: number) => workshops.get(spaceId) ?? null,
            update: (row: WorkshopRow & { spaceId: number; automated: boolean }) => {
              workshops.set(row.spaceId, { ...row });
            },
          },
          insert: (row: WorkshopRow & { spaceId: number; automated: boolean }) => {
            workshops.set(row.spaceId, { ...row });
          },
        },
        workshop_enterprise: {
          spaceId: {
            find: (spaceId: number) => enterprises.get(spaceId) ?? null,
            update: (row: EnterpriseRow) => {
              enterprises.set(row.spaceId, { ...row });
            },
          },
          insert: (row: EnterpriseRow) => {
            enterprises.set(row.spaceId, { ...row });
          },
        },
        workshop_enterprise_worker: {
          residentId: {
            find: (residentId: string) => workers.get(residentId) ?? null,
            update: (row: WorkerAssignmentRow) => {
              workers.set(row.residentId, { ...row });
            },
            delete: (residentId: string) => {
              workers.delete(residentId);
            },
          },
          by_space: {
            filter: (spaceId: number) => [...workers.values()].filter((w) => w.spaceId === spaceId),
          },
          insert: (row: WorkerAssignmentRow) => {
            workers.set(row.residentId, { ...row });
          },
          iter: () => workers.values(),
        },
        area_pursuit: { npcId: { find: () => null } }, town_heard: { npcId: { find: () => null } },
        inn_supply: {
          town: {
            find: (town: string) => innSupplies.get(town) ?? null,
            update: (row: { town: string; snapshot: string }) => {
              innSupplies.set(row.town, { ...row });
            },
          },
          insert: (row: { town: string; snapshot: string }) => {
            innSupplies.set(row.town, { ...row });
          },
        },
        town_routine: {
          key: {
            find: (k: string) => townRoutines.get(k) ?? null,
            update: (row: { key: string; town: string; npcId: bigint; lastTick: bigint; calendarTick: bigint; state: string }) => {
              townRoutines.set(row.key, { ...row });
            },
          },
          insert: (row: { key: string; town: string; npcId: bigint; lastTick: bigint; calendarTick: bigint; state: string }) => {
            townRoutines.set(row.key, { ...row });
            return row;
          },
        },
        resident_routine: {
          role: {
            find: (role: string) => legacyRoutines.get(role) ?? null,
          },
        },
        world_npc: {
          id: {
            find: (id: bigint) => npcs.get(id) ?? null,
          },
        },
        active_dialogue: {
          by_npc: {
            filter: (id: bigint) => (dialogueNpcs.has(id) ? [{}] : []),
          },
        },
      },
    }) as unknown as WorldReducerContext;

  const carriedByOwner = new Map<string, ContainerSnapshot>([
    [
      alice.hex,
      {
        id: 'carried-alice',
        capacity: 8,
        slots: [{ itemKind: 'wood', quantity: 24 }, null, null, null, null, null, null, null],
      },
    ],
    [
      bob.hex,
      {
        id: 'carried-bob',
        capacity: 8,
        slots: [{ itemKind: 'wood', quantity: 24 }, null, null, null, null, null, null, null],
      },
    ],
  ]);

  const makeWorkshopStore = (spaceId: number, actorIdentity?: MockIdentity): WorkshopPlayer | null => {
    const home = homesteads.get(spaceId);
    if (!home) return null;
    const owner = home.owner.hex;
    const actor = actorIdentity?.hex ?? owner;
    const claim = { owner, type: 'plot' as const, id: String(spaceId) };
    return {
      spaceId,
      claim,
      machines: bootstrapMachineCatalogue(),
      get tick() {
        return authorityTick;
      },
      get row() {
        return workshops.get(spaceId) ?? null;
      },
      site: {
        actor,
        automated: true,
        loaded: (id) => id === spaceId,
        reachable: (t) => t.spaceId === spaceId,
        claim: (t) => (t.spaceId === spaceId ? claim : null),
        terrain: () => 'floor' as const,
      },
      loadCarried: () => carriedByOwner.get(owner)!,
      commit(nextRow, _works, inventory) {
        workshops.set(spaceId, { ...nextRow, spaceId, automated: true });
        if (inventory) carriedByOwner.set(owner, inventory);
      },
    };
  };

  const deps: EnterpriseCommandDeps = {
    memberAllowed: (m) => m !== null && !m.blocked && m.revokedAt === undefined,
    homesteadForSpace: ((_ctx: WorldReducerContext, spaceId: number) => {
      if (homesteads.has(spaceId)) return homesteads.get(spaceId)!;
      for (const h of homesteads.values()) {
        if (h.residenceSpaceId === spaceId || h.residenceSpaceId + 1 === spaceId) return h;
      }
      return null;
    }) as unknown as EnterpriseCommandDeps['homesteadForSpace'],
    workshopStore: (spaceId, pos) => makeWorkshopStore(spaceId, pos?.identity as unknown as MockIdentity | undefined),
    homesteadCollision: (spaceId) => homesteadMaps.get(spaceId) ?? null,
    topsideCollision: () => topsideMap,
    calendarTick: () => calendarTick,
    requireAuthorizedSender: () => {
      const m = memberships.get(activeSender.hex);
      if (!m || m.blocked || m.revokedAt !== undefined) throw new Error('unauthorized');
    },
    requirePlayerReady: () => {},
    requireWorldModificationAuthorized: () => {},
  };

  const placeAndStockHandMill = (owner: MockIdentity, spaceId: number, tileX = 64, tileY = 72, wood = 4) => {
    const store = makeWorkshopStore(spaceId, owner)!;
    let rev = loadWorkshop(store).revision;
    applyWorkshopCommand(store, JSON.stringify({ revision: rev, op: 'place', kind: 'hand_mill', tileX, tileY, direction: 'east' }));
    rev = loadWorkshop(store).revision;
    applyWorkshopCommand(store, JSON.stringify({ revision: rev, op: 'deposit', id: 1, kind: 'wood', count: wood }));
  };

  const viewFor = (who: MockIdentity): OwnEnterpriseWireSnapshot | null => {
    activeSender = who;
    return buildOwnEnterpriseViewSnapshot(makeCtx(), registry, deps);
  };

  const sendCommand = (who: MockIdentity, requestId: string, op: string, params: object = {}, revision?: number) => {
    activeSender = who;
    const pos = positions.get(who.hex);
    const spaceId = pos?.spaceId ?? aliceSpace;
    const home = homesteads.get(spaceId);
    const rev =
      revision ??
      (home
        ? loadEnterprise({
            claim: { owner: home.owner.hex, type: 'plot', id: String(spaceId) },
            spaceId,
            row: enterprises.get(spaceId) ?? null,
            tick: authorityTick,
          }).revision
        : 0);
    return runEnterpriseCommand(
      makeCtx(),
      registry,
      JSON.stringify({ requestId, revision: rev, op, ...params }),
      deps,
    );
  };

  const stepWorld = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      authorityTick += 1n;
      calendarTick += 1n;
      const ctx = makeCtx();
      const targetForNpc = resolveEnterpriseResidentTargets(ctx, registry, authorityTick, calendarTick, deps);
      tickResidentEconomy(
        ctx,
        registry,
        authorityTick,
        calendarTick,
        (spaceId) => {
          const base = collisionFor(spaceId);
          if (!base) return null;
          if (homesteads.has(spaceId)) {
            const home = homesteads.get(spaceId);
            const wRow = workshops.get(spaceId) ?? null;
            if (home && wRow) {
              return withWorkshopCollision(
                base,
                loadWorkshop({ claim: { owner: home.owner.hex, type: 'plot', id: String(spaceId) }, spaceId, row: wRow, machines: bootstrapMachineCatalogue(), tick: authorityTick }),
                bootstrapMachineCatalogue(),
              );
            }
          }
          return base;
        },
        (row) => {
          npcs.set(row.id, { ...row } as unknown as NpcFixtureRow);
        },
        true,
        false,
        undefined,
        undefined,
        targetForNpc,
      );
      stepWorldEnterprises(ctx, registry, authorityTick, calendarTick, new Set([aliceSpace, bobSpace]), deps);
    }
  };

  const householdBalance = (householdId: string) => {
    const raw = innSupplies.get('willowharbour');
    if (!raw) return 0;
    const inn = JSON.parse(raw.snapshot) as InnState;
    return inn.economy?.households.find((h) => h.id === householdId)?.bronze ?? 0;
  };

  const householdEarned = (householdId: string) => {
    const raw = innSupplies.get('willowharbour');
    if (!raw) return 0;
    const inn = JSON.parse(raw.snapshot) as InnState;
    return inn.economy?.households.find((h) => h.id === householdId)?.earned ?? 0;
  };

  /** Simulate full process restart by cloning persisted DB rows into fresh JSON strings and clearing memory. */
  const serializeAndReloadDb = () => {
    for (const [k, v] of enterprises) enterprises.set(k, JSON.parse(JSON.stringify(v, (_key, val) => (typeof val === 'bigint' ? val.toString() : val)), (key, val) => (key === 'lastTick' ? BigInt(val) : val)));
    for (const [k, v] of workshops) workshops.set(k, JSON.parse(JSON.stringify(v, (_key, val) => (typeof val === 'bigint' ? val.toString() : val)), (key, val) => (key === 'lastTick' ? BigInt(val) : val)));
    for (const [k, v] of townRoutines) townRoutines.set(k, { ...v, state: String(v.state) });
    for (const [k, v] of innSupplies) innSupplies.set(k, { ...v, snapshot: String(v.snapshot) });
  };

  return {
    registry,
    roster,
    housing,
    alice,
    bob,
    guest,
    aliceSpace,
    bobSpace,
    positions,
    wallets,
    memberships,
    homesteads,
    portals,
    workshops,
    enterprises,
    workers,
    townRoutines,
    npcs,
    dialogueNpcs,
    homesteadMaps,
    topsideMap,
    makeWorkshopStore,
    placeAndStockHandMill,
    viewFor,
    sendCommand,
    stepWorld,
    householdBalance,
    householdEarned,
    serializeAndReloadDb,
    setClock(tick: bigint, cal: bigint) {
      authorityTick = tick;
      calendarTick = cal;
    },
    get authorityTick() {
      return authorityTick;
    },
    get calendarTick() {
      return calendarTick;
    },
  };
}

describe('player enterprise world backend integration', () => {
  it('enforces owner isolation, wire decimal strings, privacy redaction, and private schema invariants', () => {
    const h = createEnterpriseWorldHarness();
    h.placeAndStockHandMill(h.alice, h.aliceSpace);

    const gardener = h.roster.find((p) => p.role === 'resident_gardener')!;
    const carpenter = h.roster.find((p) => p.role === 'carpenter')!;
    // Give Gardener an urgent private need ("toilet") and low mood in server-side town_routine.
    const urgentState = newRoutine(gardener.id);
    urgentState.person.levels.toilet = 10;
    urgentState.person.levels.satiety = 40;
    urgentState.person.urgent = ['toilet'];
    urgentState.person.mood = 18;
    urgentState.person.happiness = 22;
    h.townRoutines.set(townKey('willowharbour', 'resident', String(gardener.id)), {
      key: townKey('willowharbour', 'resident', String(gardener.id)),
      town: 'willowharbour',
      npcId: gardener.id,
      lastTick: h.authorityTick,
      calendarTick: h.calendarTick,
      state: JSON.stringify(urgentState),
    });

    // 1. Owner gets single wire snapshot with decimal string tick/calendarTick/walletBronze and REDACTED private needs.
    const aliceSnap = h.viewFor(h.alice);
    expect(aliceSnap).not.toBeNull();
    expect(aliceSnap!.spaceId).toBe(h.aliceSpace);
    expect(aliceSnap!.owner).toBe(h.alice.hex);
    expect(aliceSnap!.walletBronze).toBe('300');
    expect(aliceSnap!.tick).toBe(String(h.authorityTick));
    expect(aliceSnap!.calendarTick).toBe(String(h.calendarTick));
    expect(aliceSnap!.statusMessage).toBeNull();
    // The machines come with the workshop's own rows; here they would be sent again on every beat.
    expect(aliceSnap).not.toHaveProperty('works');

    const projectedGardener = aliceSnap!.candidates.find((c) => c.residentId === String(gardener.id))!;
    expect(projectedGardener.wellbeing).toEqual(initialWellbeing());
    expect(projectedGardener.wellbeing.urgent).toEqual([]);
    expect(projectedGardener.wellbeing.levels.toilet).toBe(800);
    expect(projectedGardener.wellbeing.mood).toBe(80);

    // 2. Non-owners (guest standing inside Alice's plot, or Bob outside) receive null from own_enterprise and cannot execute commands.
    expect(h.viewFor(h.guest)).toBeNull();
    expect(() => h.sendCommand(h.guest, 'g1', 'fund', { amountBronze: 10 }, 0)).toThrow('enterprise_unavailable');

    // Cellar space is not a surface homestead plot -> own_enterprise returns null and commands are rejected.
    h.positions.set(h.alice.hex, { identity: h.alice, spaceId: 20_001, x: 512 * TILE_SIZE_FIXED, y: 499 * TILE_SIZE_FIXED });
    expect(h.viewFor(h.alice)).toBeNull();
    expect(() => h.sendCommand(h.alice, 'c1', 'fund', { amountBronze: 10 }, 0)).toThrow('enterprise_unavailable');
    h.positions.set(h.alice.hex, { identity: h.alice, spaceId: h.aliceSpace, x: 64 * TILE_SIZE_FIXED, y: 74 * TILE_SIZE_FIXED });

    // 3. Shopkeeper Carpenter keeps 07:00-21:00 shop hours (World-D4), and Gardener refuses urgent need WITHOUT leaking "toilet"!
    h.sendCommand(h.alice, 'f1', 'fund', { amountBronze: 100 });
    const shopRefused = h.sendCommand(h.alice, 'o0', 'offer_shift', {
      residentId: String(carpenter.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(shopRefused.decision?.accepted).toBe(false);
    expect(shopRefused.decision?.reason).toBe('village_duty_overlap');
    const refused = h.sendCommand(h.alice, 'o1', 'offer_shift', {
      residentId: String(gardener.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(refused.decision?.accepted).toBe(false);
    expect(refused.decision?.reason).toBe('urgent_need');
    expect(refused.decision?.explanation.toLowerCase()).not.toContain('toilet');
    expect(refused.decision?.explanation.toLowerCase()).not.toContain('satiety');

    const afterRefusal = h.viewFor(h.alice)!;
    expect(JSON.stringify(afterRefusal.state).toLowerCase()).not.toContain('toilet');
    expect(JSON.stringify(afterRefusal.state).toLowerCase()).not.toContain('satiety');
    expect(afterRefusal.candidates.find((c) => c.residentId === String(gardener.id))?.wellbeing).toEqual(
      initialWellbeing(),
    );

    // 4. Schema static assertions: tables are private, view/reducer names match client contract, no full-table iter in ownEnterprise.
    const indexSrc = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    const entTables = indexSrc.slice(indexSrc.indexOf('const workshop_enterprise = table('), indexSrc.indexOf('const rail_network = table('));
    expect(entTables).toContain("name: 'workshop_enterprise'");
    expect(entTables).toContain("name: 'workshop_enterprise_worker'");
    expect(entTables).not.toContain('public: true');
    expect(indexSrc).toContain("name: 'own_enterprise', public: true");
    expect(indexSrc).toContain('export const enterpriseCommand = spacetimedb.reducer({ commandJson: t.string() }');
    const ownViewBody = indexSrc.slice(indexSrc.indexOf('export const ownEnterprise ='), indexSrc.indexOf('export const enterpriseCommand ='));
    expect(ownViewBody).not.toContain('.iter()');
  });

  it('walks a hired resident through surface homestead portals to a reachable workpoint, produces real planks, pays household, and walks back home', () => {
    const h = createEnterpriseWorldHarness({ plotTileX: 120, plotTileY: 390 });
    h.placeAndStockHandMill(h.alice, h.aliceSpace, 64, 72, 4);

    const carpenter = h.roster.find((p) => p.role === 'resident_gardener')!;
    const householdId = h.housing.assignments.find((a) => a.runtimeId === String(carpenter.id))!.household;

    // 1. Fund treasury from player_wallet (300 -> 220) and test replay idempotency.
    h.sendCommand(h.alice, 'fund-1', 'fund', { amountBronze: 80 });
    expect(h.wallets.get(h.alice.hex)!.balanceBronze).toBe(220n);
    const replayFund = h.sendCommand(h.alice, 'fund-1', 'fund', { amountBronze: 80 }, 0);
    expect(replayFund.duplicate).toBe(true);
    expect(h.wallets.get(h.alice.hex)!.balanceBronze).toBe(220n);

    // Reusing requestId with altered payload throws and does not touch wallet.
    expect(() => h.sendCommand(h.alice, 'fund-1', 'fund', { amountBronze: 120 }, 0)).toThrow(
      'Request ID reused with altered payload',
    );
    expect(h.wallets.get(h.alice.hex)!.balanceBronze).toBe(220n);

    // 2. Refuses village duty overlap (10:00-12:00).
    const dutyRefusal = h.sendCommand(h.alice, 'offer-duty', 'offer_shift', {
      residentId: String(carpenter.id),
      machineId: 1,
      shiftStartTick: atHour(10),
      shiftEndTick: atHour(12),
      wageBronze: 48,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(dutyRefusal.decision?.accepted).toBe(false);
    expect(dutyRefusal.decision?.reason).toBe('village_duty_overlap');

    // 3. Accepts off-duty evening shift (18:30-20:30).
    const accepted = h.sendCommand(h.alice, 'offer-eve', 'offer_shift', {
      residentId: String(carpenter.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8, // 8 cranks = 2 wood -> 8 planks
      workCadenceTicks: 1,
    });
    expect(accepted.decision?.accepted).toBe(true);
    expect(h.workers.get(String(carpenter.id))).toMatchObject({
      spaceId: h.aliceSpace,
      owner: h.alice.hex,
      status: 'active',
    });

    // 4. Exclusive worker assignment: Bob sees resident as alreadyEmployedElsewhere and cannot hire!
    h.placeAndStockHandMill(h.bob, h.bobSpace, 64, 72, 4);
    h.sendCommand(h.bob, 'bob-fund', 'fund', { amountBronze: 80 });
    const bobView = h.viewFor(h.bob)!;
    expect(bobView.candidates.find((c) => c.residentId === String(carpenter.id))?.alreadyEmployedElsewhere).toBe(true);
    const bobRefused = h.sendCommand(h.bob, 'bob-hire', 'offer_shift', {
      residentId: String(carpenter.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 54,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(bobRefused.decision?.accepted).toBe(false);
    expect(bobRefused.decision?.reason).toBe('already_employed');

    // 5. Start just before shift departure window (18:10). Carpenter starts in home interior.
    const homeSpace = carpenter.home!.position.spaceId;
    expect(h.npcs.get(carpenter.id)!.spaceId).toBe(homeSpace);
    h.setClock(200n, BigInt(atHour(18, 10)));

    let sawTopside = false;
    let sawHomestead = false;
    let sawWorkingInHomestead = false;
    let sawRestartedMidShift = false;
    let settled = false;

    for (let step = 0; step < 1200; step++) {
      h.stepWorld(1);
      const npc = h.npcs.get(carpenter.id)!;
      if (npc.spaceId === 0) sawTopside = true;
      if (npc.spaceId === h.aliceSpace) {
        sawHomestead = true;
        if (npc.wanderDirection === 'working') sawWorkingInHomestead = true;
      }
      const ent = loadEnterprise({
        claim: { owner: h.alice.hex, type: 'plot', id: String(h.aliceSpace) },
        spaceId: h.aliceSpace,
        row: h.enterprises.get(h.aliceSpace) ?? null,
        tick: h.authorityTick,
      });
      // Mid-shift save & reload test once 3 work units have accrued.
      if (!sawRestartedMidShift && (ent.contracts[0]?.currentShift?.workUnits ?? 0) >= 3) {
        h.serializeAndReloadDb();
        sawRestartedMidShift = true;
      }
      if (ent.receipts.length > 0) {
        settled = true;
        break;
      }
    }

    expect(sawTopside).toBe(true);
    expect(sawHomestead).toBe(true);
    expect(sawWorkingInHomestead).toBe(true);
    expect(sawRestartedMidShift).toBe(true);
    expect(settled).toBe(true);

    // Real workshop goods produced & real household payment credited atomically with exact bronze conservation!
    const works = loadWorkshop(h.makeWorkshopStore(h.aliceSpace)!);
    expect(works.machines[0]!.input).toEqual([{ kind: 'wood', count: 2 }]);
    expect(works.machines[0]!.output).toEqual([{ kind: 'plank', count: 8 }]);
    expect(h.householdBalance(householdId)).toBe(48);
    expect(h.householdEarned(householdId)).toBe(48);

    const entAfter = loadEnterprise({
      claim: { owner: h.alice.hex, type: 'plot', id: String(h.aliceSpace) },
      spaceId: h.aliceSpace,
      row: h.enterprises.get(h.aliceSpace) ?? null,
      tick: h.authorityTick,
    });
    expect(entAfter.operatingBronze).toBe(32);
    expect(entAfter.reservedBronze).toBe(0);
    expect(Number(h.wallets.get(h.alice.hex)!.balanceBronze) + entAfter.operatingBronze + h.householdBalance(householdId)).toBe(300);

    // 6. After target_complete settlement, Carpenter walks BACK out of Alice's homestead portal to Willowharbour home!
    let exitedHomestead = false;
    let returnedHome = false;
    for (let step = 0; step < 1200; step++) {
      h.stepWorld(1);
      const npc = h.npcs.get(carpenter.id)!;
      if (npc.spaceId === 0) exitedHomestead = true;
      if (npc.spaceId === homeSpace) {
        returnedHome = true;
        break;
      }
    }
    expect(exitedHomestead).toBe(true);
    expect(returnedHome).toBe(true);

    // 7. Save/reload after settlement + jump clock forward -> no duplicate payment and no offline catch-up!
    h.serializeAndReloadDb();
    h.setClock(h.authorityTick + 50_000n, h.calendarTick + 10n);
    h.stepWorld(5);
    expect(h.householdBalance(householdId)).toBe(48);
  });

  it('walks an Orchard-island commuter across the ferry and back home after mid-shift dismissal, releasing exclusivity', () => {
    // Orchard island surface homestead (outside Willowharbour [64..223, 320..479], near Orchard ferry dock!).
    const h = createEnterpriseWorldHarness({ plotTileX: 392, plotTileY: 300 });
    h.placeAndStockHandMill(h.alice, h.aliceSpace, 64, 72, 4);

    const smith = h.roster.find((p) => p.role === 'resident_orchard')!;
    const householdId = h.housing.assignments.find((a) => a.runtimeId === String(smith.id))!.household;
    const homeSpace = smith.home!.position.spaceId;

    h.sendCommand(h.alice, 'f1', 'fund', { amountBronze: 80 });
    const hired = h.sendCommand(h.alice, 'h1', 'offer_shift', {
      residentId: String(smith.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(hired.decision?.accepted).toBe(true);
    const contractId = hired.state.contracts[0]!.id;

    // Walk Smith across the Willowharbour -> Orchard ferry and into Alice's Orchard homestead!
    h.setClock(200n, BigInt(atHour(18, 5)));
    let reachedPartialWork = false;
    for (let step = 0; step < 2400; step++) {
      h.stepWorld(1);
      const ent = loadEnterprise({
        claim: { owner: h.alice.hex, type: 'plot', id: String(h.aliceSpace) },
        spaceId: h.aliceSpace,
        row: h.enterprises.get(h.aliceSpace) ?? null,
        tick: h.authorityTick,
      });
      if ((ent.contracts[0]?.currentShift?.workUnits ?? 0) >= 4) {
        reachedPartialWork = true;
        break;
      }
    }
    expect(reachedPartialWork).toBe(true);
    expect(h.npcs.get(smith.id)!.spaceId).toBe(h.aliceSpace);

    // Dismiss mid-shift: exact pro-rata wage (24b for 4/8 work) settles to household wallet and releases worker exclusivity.
    const dismissed = h.sendCommand(h.alice, 'd1', 'dismiss_worker', { contractId });
    expect(dismissed.settlements).toHaveLength(1);
    expect(dismissed.settlements[0]!.paidBronze).toBe(24);
    expect(h.householdBalance(householdId)).toBe(24);
    expect(h.workers.get(String(smith.id))).toBeUndefined();

    // Replay dismissal -> zero extra payment!
    const replayDismiss = h.sendCommand(h.alice, 'd1', 'dismiss_worker', { contractId }, dismissed.state.revision - 1);
    expect(replayDismiss.duplicate).toBe(true);
    expect(h.householdBalance(householdId)).toBe(24);

    // Smith walks OUT of Alice's Orchard homestead, crosses ferry BACK to Willowharbour, and returns home!
    let returnedToWillowharbour = false;
    let returnedHome = false;
    for (let step = 0; step < 2400; step++) {
      h.stepWorld(1);
      const npc = h.npcs.get(smith.id)!;
      if (npc.spaceId === 0 && npc.x >= 64 * TILE_SIZE_FIXED && npc.x <= 223 * TILE_SIZE_FIXED) {
        returnedToWillowharbour = true;
      }
      if (npc.spaceId === homeSpace) {
        returnedHome = true;
        break;
      }
    }
    expect(returnedToWillowharbour).toBe(true);
    expect(returnedHome).toBe(true);

    // Exclusivity released: Bob can now hire resident!
    h.placeAndStockHandMill(h.bob, h.bobSpace, 64, 72, 4);
    h.sendCommand(h.bob, 'bob-f', 'fund', { amountBronze: 80 });
    const bobHire = h.sendCommand(h.bob, 'bob-h', 'offer_shift', {
      residentId: String(smith.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(bobHire.decision?.accepted).toBe(true);
  });

  it('refuses walled-off machines and hostile Cinderwake plots, and preserves village duty without unpaid or simulated labour', () => {
    const h = createEnterpriseWorldHarness({ plotTileX: 120, plotTileY: 390 });
    h.placeAndStockHandMill(h.alice, h.aliceSpace, 64, 72, 4);
    h.sendCommand(h.alice, 'f1', 'fund', { amountBronze: 80 });

    const carpenter = h.roster.find((p) => p.role === 'resident_gardener')!;
    const map = h.homesteadMaps.get(h.aliceSpace)!;

    // Wall off all 4 tiles around machine (64, 72) -> workpoint is unreachable -> offer refused with route_unreachable!
    const savedBlocked = new Uint8Array(map.blocked);
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      map.blocked[(72 + dy) * map.width + (64 + dx)] = 1;
    }
    const works = loadWorkshop(h.makeWorkshopStore(h.aliceSpace)!);
    expect(
      resolveEnterpriseWorkpoint(
        works,
        bootstrapMachineCatalogue(),
        1,
        map,
        site(h.aliceSpace, HOMESTEAD_ENTRY_TILE.tileX, HOMESTEAD_ENTRY_TILE.tileY),
        site(h.aliceSpace, HOMESTEAD_EXIT_TILE.tileX, HOMESTEAD_EXIT_TILE.tileY),
      ),
    ).toBeNull();
    const walledRefusal = h.sendCommand(h.alice, 'o-walled', 'offer_shift', {
      residentId: String(carpenter.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8,
    });
    expect(walledRefusal.decision?.accepted).toBe(false);
    expect(walledRefusal.decision?.reason).toBe('route_unreachable');

    // Restore map, then move Alice's homestead portal into hostile Cinderwake -> also refused with route_unreachable!
    map.blocked.set(savedBlocked);
    const enterPortal = h.portals.get(h.aliceSpace * 2)!;
    const exitPortal = h.portals.get(h.aliceSpace * 2 + 1)!;
    h.portals.set(h.aliceSpace * 2, { ...enterPortal, fromTileX: 650, fromTileY: 200 });
    h.portals.set(h.aliceSpace * 2 + 1, { ...exitPortal, toTileX: 650, toTileY: 201 });
    const cinderRefusal = h.sendCommand(h.alice, 'o-cinder', 'offer_shift', {
      residentId: String(carpenter.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8,
    });
    expect(cinderRefusal.decision?.accepted).toBe(false);
    expect(cinderRefusal.decision?.reason).toBe('route_unreachable');

    // Restore valid Willowharbour portals and hire resident for evening shift.
    h.portals.set(h.aliceSpace * 2, enterPortal);
    h.portals.set(h.aliceSpace * 2 + 1, exitPortal);
    const hired = h.sendCommand(h.alice, 'o-ok', 'offer_shift', {
      residentId: String(carpenter.id),
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(hired.decision?.accepted).toBe(true);

    // Block entrance portal so Carpenter physically CANNOT enter -> zero simulated work, zero wages accrued!
    map.blocked[HOMESTEAD_ENTRY_TILE.tileY * map.width + HOMESTEAD_ENTRY_TILE.tileX] = 1;
    h.setClock(300n, BigInt(atHour(18, 30)));
    h.stepWorld(60);
    const entBlocked = loadEnterprise({
      claim: { owner: h.alice.hex, type: 'plot', id: String(h.aliceSpace) },
      spaceId: h.aliceSpace,
      row: h.enterprises.get(h.aliceSpace) ?? null,
      tick: h.authorityTick,
    });
    expect(entBlocked.contracts[0]!.currentShift?.workUnits ?? 0).toBe(0);
    expect(entBlocked.contracts[0]!.currentShift?.accruedBronze ?? 0).toBe(0);
    expect(loadWorkshop(h.makeWorkshopStore(h.aliceSpace)!).machines[0]!.output).toEqual([]);

    // Village duty preservation: during village duty hours (10:00), Carpenter is NEVER targeted for enterprise even if
    // somehow left inside Alice's homestead; instead Carpenter walks out to attend village duty!
    map.blocked.set(savedBlocked);
    h.npcs.set(carpenter.id, {
      ...h.npcs.get(carpenter.id)!,
      spaceId: h.aliceSpace,
      x: 64 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
      y: 73 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
      moving: false,
      wanderDirection: 'working',
    });
    h.setClock(500n, BigInt(atHour(10, 0)));
    let leftHomesteadForDuty = false;
    for (let i = 0; i < 300; i++) {
      h.stepWorld(1);
      if (h.npcs.get(carpenter.id)!.spaceId !== h.aliceSpace) {
        leftHomesteadForDuty = true;
        break;
      }
    }
    expect(leftHomesteadForDuty).toBe(true);
  });
});
