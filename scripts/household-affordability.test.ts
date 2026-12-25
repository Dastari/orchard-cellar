import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  AUTHORITY_TICKS_PER_DAY as day,
  bootstrapContentRegistry,
  runtimeSpacePortalPlans,
  hearthInteriorCollision,
  hearthLobbyCollision,
  roomPlanCollisionForSpace,
  activeSpaceGroundWalkableTiles,
  compileMapDocument,
  collisionMapForCompiledMapDocument,
  parseMapDocumentV3,
  terrainDocumentForMapV3,
  TILE_SIZE_FIXED,
  type CollisionMap,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { residentRoster } from '../packages/world/src/residents.js';
import { tickResidentEconomy } from '../packages/world/src/resident-economy.js';
import type { InnState } from '../packages/world/src/inn-orders.js';
import { villageHousing } from '../packages/sim/src/living/harbour.js';

const registry = bootstrapContentRegistry();
const plans = residentRoster(registry);
const portals = runtimeSpacePortalPlans(registry);
const lookup = (id: number) => {
  const p = portals.find((row) => row.runtimeId === id);
  return p ? { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId } : null;
};
const fixture = process.env.ORCHARD_RESIDENT_MAP;
function island(): CollisionMap {
  if (!fixture)
    return {
      width: 512,
      height: 512,
      blocked: new Uint8Array(512 * 512),
      elevations: new Int16Array(512 * 512),
    };
  const doc = parseMapDocumentV3(readFileSync(fixture, 'utf8'));
  const ground = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(doc)));
  // Studio's island compiler opens the authored dock planks over water.
  for (const { tileX, tileY } of activeSpaceGroundWalkableTiles(registry, 0, doc.landmarks)) {
    ground.blocked[tileY * ground.width + tileX] = 0;
  }
  return {
    ...ground,
    obstacles: liveMapObjectCollisionObstacles(doc).filter(
      (o) =>
        o.left < 512 * TILE_SIZE_FIXED &&
        o.right > 64 * TILE_SIZE_FIXED &&
        o.top < 490 * TILE_SIZE_FIXED &&
        o.bottom > 285 * TILE_SIZE_FIXED,
    ),
  };
}
function spawn(p: (typeof plans)[number]) {
  return {
    ...p.home!.position,
    id: p.id,
    health: 100,
    moving: false,
    facing: 'down',
    wanderDirection: 'idle',
  };
}
const ground = island();
type Row = { key: string; state: string; npcId: bigint };
type Checkpoint = {
  actors: Map<bigint, ReturnType<typeof spawn>>;
  saves: Map<string, Row>;
  snapshot: string;
};
function world(initial?: Checkpoint) {
  const content = { ...registry };
  const served = new Set<bigint>();
  // Read the same persisted need levels used by the scheduler. A sample
  // every twelve game minutes includes commutes and the middle of shifts.
  const distress = new Map<
    bigint,
    { samples: number; hungry: number; thirsty: number; empty: number; minHealth: number }
  >();
  const actors = initial?.actors ?? new Map(plans.map((p) => [p.id, spawn(p)]));
  const maps = new Map<number, CollisionMap>([[0, ground]]);
  const collision = (space: number) => {
    if (!maps.has(space))
      maps.set(space, hearthLobbyCollision(registry, space) ?? hearthInteriorCollision(registry, space) ?? roomPlanCollisionForSpace(registry, space)!);
    return maps.get(space)!;
  };
  const saves = initial?.saves ?? new Map<string, Row>();
  const save = (r: Row) => saves.set(r.key, r);
  let snapshot = initial?.snapshot;

  const store = (r: { snapshot: string }) => {
    snapshot = r.snapshot;
  };

  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
      town_routine: { key: { find: (id: string) => saves.get(id) ?? null, update: save }, insert: save },
      resident_routine: { role: { find: () => null } },
      active_dialogue: { by_npc: { filter: () => [] } },
      space_portal: { id: { find: lookup } },
      inn_supply: { town: { find: () => (snapshot ? { snapshot } : null), update: store }, insert: store },
    },
  } as unknown as Parameters<typeof tickResidentEconomy>[0];
  const tick = (t: number) => {
    tickResidentEconomy(
      ctx,
      content,
      BigInt(t),
      BigInt(t),
      collision,
      (n) => {
        actors.set(n.id, n);
        if (n.wanderDirection === 'working') served.add(n.id);
      },
      true,
      false,
    );
    if (t % 150 !== 149) return;
    for (const row of saves.values()) {
      const { satiety, hydration, health } = JSON.parse(row.state).person.levels;
      const d = distress.get(row.npcId) ?? { samples: 0, hungry: 0, thirsty: 0, empty: 0, minHealth: 1000 };
      d.samples++;
      if (satiety < 150) d.hungry++;
      if (hydration < 150) d.thirsty++;
      if (!satiety || !hydration) d.empty++;
      d.minHealth = Math.min(d.minHealth, health);
      distress.set(row.npcId, d);
    }
  };
  return {
    distress,
    served,
    saves,
    tick,
    checkpoint: () => structuredClone({ actors, saves, snapshot: snapshot! }),
    state: (): InnState => JSON.parse(snapshot!),
  };
}
function coins(s: InnState) {
  const accounts = [
    ...s.fish.accounts,
    ...s.farm.ledger.accounts,
    ...s.economy!.merchant.accounts,
    ...s.economy!.households,
    ...(s.economy!.payroll?.employers ?? []),
  ];
  expect(accounts.every((a) => Number.isSafeInteger(a.bronze) && a.bronze >= 0)).toBe(true);
  return accounts.reduce((sum, a) => sum + a.bronze, 0);
}
const homes = villageHousing(registry).assignments;
function report(w: ReturnType<typeof world>) {
  const s = w.state();
  expect(coins(s)).toBe(550);
  const e = s.economy!;
  return plans.map((p) => {
    const row = [...w.saves.values()].find((a) => a.npcId === p.id)!;
    const { satiety, hydration, health, hygiene } = JSON.parse(row.state).person.levels;
    const id = homes.find((a) => a.runtimeId === String(p.id))?.household;
    const h = e.households.find((h) => h.id === id);
    return {
      role: p.role,
      paid: id !== undefined,
      earned: h?.earned ?? 0,
      bronze: h?.bronze ?? 0,
      meals: h?.meals ?? 0,
      drinks: h?.drinks ?? 0,
      sponsored: h?.sponsored ?? 0,
      satiety,
      hydration,
      health,
      hygiene,
      worked: w.served.has(p.id),
      ...w.distress.get(p.id)!,
    };
  });
}

// Supply ORCHARD_RESIDENT_MAP for the full archived geography and fortnight.
// Keep the ordinary CI rehearsal bounded to the opening and first renewal.
it('sustains autonomous purchases, needs and staffing across a cold restart', () => {
  const days = fixture ? 14 : 3;
  let w = world();
  // Sixteen live on their wages. The five of the bakery and the school eat at home and have no part in that economy.
  expect(plans).toHaveLength(21);
  expect(homes).toHaveLength(16);
  const history: ReturnType<typeof report>[] = [];
  for (let d = 0; d < days; d++) {
    w.served.clear();
    w.distress.clear();
    for (let t = d * day; t < (d + 1) * day; t++) {
      if (t === Math.floor(days / 2) * day + 2400) {
        const restored = world(w.checkpoint());
        for (let i = 0; i < 1200; i++) {
          w.tick(t + i);
          restored.tick(t + i);
        }
        expect(restored.checkpoint()).toEqual(w.checkpoint());
        for (const [id, stats] of w.distress) restored.distress.set(id, stats);
        for (const id of w.served) restored.served.add(id);
        w = restored;
        t += 1199;
      } else w.tick(t);
    }
    const rows = report(w);
    history.push(rows);
    const e = w.state().economy!;
    const funded = e.payroll!.employers.filter((p) => p.funded).length;
    expect(funded, 'funded posts on day ' + (d + 1)).toBe(13);
    expect(e.provisions!.meal).toBeLessThanOrEqual(128);
    expect(e.provisions!.drink).toBeLessThanOrEqual(160);
    if (fixture) console.log(JSON.stringify({ day: d + 1, funded, stock: e.provisions, rows }));
  }
  for (const rows of history)
    for (const r of rows) {
      expect(r.samples, r.role).toBe(day / 150);
      expect(r.empty, r.role).toBe(0);
      expect(r.minHealth, r.role).toBeGreaterThan(0);
      expect(r.worked, r.role).toBe(true);
      expect(r.satiety, r.role).toBeGreaterThan(0);
      expect(r.hydration, r.role).toBeGreaterThan(0);
    }
  // The archived commute previously required 152 neighbour purchases (72 after
  // fractional wages). With commute-adjusted shift denominators, discretionary
  // reserves and market-priced fare, mutual aid is limited to day-one startup.
  if (fixture) {
    const dayOneSponsored = history[0]!.reduce((sum, r) => sum + r.sponsored, 0);
    const sponsored = history.at(-1)!.reduce((sum, r) => sum + r.sponsored, 0);
    expect(sponsored).toBeLessThan(20);
    expect(sponsored - dayOneSponsored).toBe(0);
  }
  for (const [i, r] of history.at(-1)!.entries()) {
    if (!r.paid) {
      expect([r.earned, r.bronze, r.meals, r.drinks], r.role).toEqual([0, 0, 0, 0]);
      continue;
    }
    const before = history.at(-3)![i]!;
    expect(r.earned, r.role).toBeGreaterThan(before.earned);
    expect(r.meals, r.role).toBeGreaterThan(before.meals);
    expect(r.drinks, r.role).toBeGreaterThan(before.drinks);
  }
}, 900000);
