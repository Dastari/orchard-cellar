import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY,
  REAL_QUARTER_TICKS,
  bootstrapContentRegistry,
  runtimeSpacePortalPlans,
  hearthInteriorCollision,
  compileMapDocument,
  collisionMapForCompiledMapDocument,
  parseMapDocumentV3,
  terrainDocumentForMapV3,
  TILE_SIZE_FIXED,
  PLAYER_HITBOX_FOOT_OFFSET,
  type CollisionMap,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { residentRoster } from '../packages/world/src/residents.js';

import { fishingActivity, tickResidentEconomy } from '../packages/world/src/resident-economy.js';
import { advanceEconomy, openInn, runInn, type InnState } from '../packages/world/src/inn-orders.js';
import { authoredNpcTickLifecyclePlan } from '../packages/world/src/behaviour/npc.js';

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
  return {
    ...collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(doc))),
    obstacles: liveMapObjectCollisionObstacles(doc).filter(
      (o) =>
        o.left < 230 * TILE_SIZE_FIXED &&
        o.right > 90 * TILE_SIZE_FIXED &&
        o.top < 490 * TILE_SIZE_FIXED &&
        o.bottom > 340 * TILE_SIZE_FIXED,
    ),
  };
}
function spawn(p: (typeof plans)[number]) {
  return {
    ...p.post,
    y: p.post.y - PLAYER_HITBOX_FOOT_OFFSET,
    id: p.id,
    health: 100,
    moving: false,
    facing: 'down',
    wanderDirection: 'idle',
  };
}
const reader = plans.find((p) => p.role === 'resident_reader')!;
const farmer = plans.find((p) => p.role === 'resident_farmer')!;
const cook = plans.find((p) => p.role === 'cook')!;
const ground = island();
function world(initial?: InnState) {
  const actors = new Map([reader, farmer, cook].map((p) => [p.id, spawn(p)]));
  const maps = new Map<number, CollisionMap>([[0, ground]]);
  const collision = (space: number) => {
    if (!maps.has(space)) maps.set(space, hearthInteriorCollision(registry, space)!);
    return maps.get(space)!;
  };
  type Row = { key: string; state: string; npcId: bigint };
  const saves = new Map<string, Row>();
  const save = (r: Row) => saves.set(r.key, r);
  let snapshot = initial && JSON.stringify(initial);
  let writes = 0;
  const store = (r: { snapshot: string }) => {
    snapshot = r.snapshot;
    writes++;
  };
  const held = new Set<bigint>();
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
      town_routine: { key: { find: (id: string) => saves.get(id) ?? null, update: save }, insert: save },
      resident_routine: { role: { find: () => null } },
      area_pursuit: { npcId: { find: () => null } }, town_heard: { npcId: { find: () => null } },
      active_dialogue: { by_npc: { filter: (id: bigint) => (held.has(id) ? [{}] : []) } },
      space_portal: { id: { find: lookup } },
      inn_supply: { town: { find: () => (snapshot ? { snapshot } : null), update: store }, insert: store },
    },
  } as unknown as Parameters<typeof tickResidentEconomy>[0];
  const tick = (t: number) =>
    tickResidentEconomy(
      ctx,
      registry,
      BigInt(t),
      BigInt(t),
      collision,
      (n) => actors.set(n.id, n),
      true,
      false,
    );
  return { actors, held, saves, tick, writes: () => writes, state: (): InnState => JSON.parse(snapshot!) };
}
function coins(s: InnState) {
  return [
    ...s.fish.accounts,
    ...s.farm.ledger.accounts,
    ...s.economy!.merchant.accounts,
    ...s.economy!.households,
    ...(s.economy!.payroll?.employers ?? []),
  ].reduce((sum, a) => sum + a.bronze, 0);
}
const player = {
  actor: 'alice',
  tick: reader.start,
  learned: false,
  at: () => true,
  debit: () => {
    throw Error('unexpected debit');
  },
};
it('migrates a legacy inn and walks from the landing through the inn door for one paid delivery', () => {
  const w = world(openInn(registry));
  for (let i = reader.start; i < reader.end; i++) w.tick(i);
  const s = w.state();
  expect(s.last).toMatchObject({ worker: 'resident/' + reader.definition, wage: 30, quantity: 3 });
  // Ellis also covers an absent inn worker. Only the delivery pays 30.
  const relief = s
    .economy!.payroll!.employers.flatMap((e) => e.credits)
    .filter((c) => c.household === reader.definition)
    .reduce((n, c) => n + c.paid, 0);
  expect(relief).toBeGreaterThan(0);
  expect(s.economy!.households.find((h) => h.id === reader.definition)?.earned).toBe(30 + relief);
  // On a 46-minute day, 08:00-18:00 spans 19.2 real minutes: the 2 farm plots finish growing in real time and are harvested.
  expect(s.economy!.shifts.farmJobs).toBe(3);
  expect(s.farm.ledger.bins.find((b) => b.id === 'item:potato')?.units).toBeGreaterThan(0);
  expect(s.economy!.orders.length).toBeGreaterThan(0);
  expect(
    s.fish.bins.reduce((n, b) => n + b.units, 0) +
      s.cooked +
      s.served +
      s.economy!.merchant.bins.find((b) => b.item === 'raw_fish')!.units,
  ).toBe(12);
  expect(coins(s)).toBe(550);
  // Each confirmed food or drink sale changes stock and cash once. Preserve the
  // original per-real-minute bound on all other revisions (tea batches, farm jobs, payroll) and clock-only writes.
  const sales = s.economy!.households.reduce((n, h) => n + h.meals + (h.drinks ?? 0), 0);
  const revisionBudget = Math.ceil(20 * (AUTHORITY_TICKS_PER_DAY / REAL_QUARTER_TICKS));
  expect(s.economy!.provisions!.sold).toBeGreaterThan(0);
  expect(s.revision - sales).toBeLessThan(revisionBudget);
  expect(w.writes() - sales).toBeLessThan(revisionBudget + Math.ceil((reader.end - reader.start) / AUTHORITY_HZ));
  w.tick(reader.end - 1);
  expect(w.state()).toEqual(s);
  const restart = world(s);
  restart.tick(reader.end);
  expect(restart.state()).toEqual(s);
}, 60000);

it('leaves a player assignment intact and cannot pay anyone held in dialogue', () => {
  const claimed = runInn(registry, openInn(registry), 0, 'accept', player).state;
  const w = world(claimed);
  w.held.add(farmer.id);
  for (let i = reader.start; i < reader.start + 1000; i++) w.tick(i);
  const s = w.state();
  expect(s.fish.jobs[0]).toEqual(claimed.fish.jobs[0]);
  expect(s.economy!.households).toEqual([]);
  expect(coins(s)).toBe(550);
  // An unblocked worker can cover a vacancy, and the 07:00-21:00 kitchen brews orchard tea during the 50s morning window.
  expect(s.tea).toBe(4);
  expect(s.revision).toBeLessThanOrEqual(claimed.revision + 5);
  expect(w.writes()).toBeLessThanOrEqual(2 + Math.ceil(1000 / AUTHORITY_HZ));
  expect(
    s.economy!.payroll?.employers.flatMap((e) => e.credits).some((c) => c.household === farmer.definition),
  ).not.toBe(true);
});

it.each(['satiety', 'hydration'] as const)(
  'settles %s only after an attended, funded purchase and never on replay',
  (need) => {
    const tick = cook.start;
    let s = advanceEconomy(registry, openInn(registry), { town: 'willowharbour', tick, revision: 0 });
    // Transfer an existing allowance and three fish into a pre-cooked fixture.
    s.fish.accounts[0]!.bronze -= 30;
    s.economy!.households.push({ id: 'nell', bronze: 30, earned: 30, spent: 0, meals: 0 });
    if (need === 'hydration') {
      let debited = 0;
      s = runInn(registry, s, s.revision, 'stock/tea', {
        ...player,
        tick,
        debit: (item, count) => {
          expect(item).toBe('orchard_tea');
          debited += count;
        },
      }).state;
      expect(debited).toBe(1);
    } else {
      s.fish.bins[0]!.units -= 3;
      s.cooked = 3;
    }
    for (const scenario of ['unfunded', 'allowance', 'wage'] as const) {
      if (scenario === 'wage' && need !== 'satiety') continue;
      const funded = scenario !== 'unfunded';
      const initial: InnState = JSON.parse(JSON.stringify(s));
      // A ready batch earns a shift wage. Mark it settled when testing
      // a genuinely empty purse, then cover the earned-wage route separately.
      if (scenario !== 'wage') initial.economy!.shifts.kitchen = initial.cooked + initial.served;
      if (scenario !== 'allowance') {
        initial.economy!.households[0]!.bronze = 0;
        initial.economy!.households[0]!.earned = 0;
        initial.fish.accounts[0]!.bronze += 30;
      }
      const w = world(initial);
      w.actors.delete(reader.id);
      w.actors.delete(farmer.id);
      w.tick(tick);
      const save = [...w.saves.values()][0]!;
      const state = JSON.parse(save.state);
      state.person.levels[need] = 100;
      save.state = JSON.stringify(state);
      for (let i = 1; i <= 600; i++) w.tick(tick + i);
      const after = w.state();
      const h = after.economy!.households[0]!;
      if (scenario === 'wage') expect(h.earned).toBe(12);
      expect(h.spent > 0).toBe(funded);
      expect(JSON.parse([...w.saves.values()][0]!.state).person.levels[need] > 100).toBe(funded);
      expect(need === 'hydration' ? after.tea : after.cooked).toBe(
        (need === 'hydration' ? 1 : 3) - Number(funded),
      );
      expect(coins(after)).toBe(550);
      w.tick(tick + 600);
      expect(w.state()).toEqual(after);
    }
  },
);
it('leaves every position and movement field under scheduler control for resident Fin', () => {
  const fin = registry.npcs.get('npc:fisherman_fin')!;
  const plan = authoredNpcTickLifecyclePlan(fin, [
    { setState: { activity: 'fish_reel', nextDecisionTick: 321 } },
    { animation: 'fish_reel' },
    { say: 'A bite!' },
  ])!;
  expect(plan.speech).toBe('A bite!');
  expect(fishingActivity(fin, true, plan)).toEqual({ wanderDirection: 'fish_reel', nextDecisionTick: 321n });
  expect(fishingActivity(fin, false, plan)).toMatchObject({
    moving: false,
    facing: fin.facing,
    x: (fin.home.tileX + 0.5) * TILE_SIZE_FIXED,
  });
});
