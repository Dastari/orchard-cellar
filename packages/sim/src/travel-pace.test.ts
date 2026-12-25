import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { combatSkillEffects } from './combat-skills.js';
import { deckLayer } from './deck.js';
import { explorerSkillEffects, pathfinderPermille } from './explorer-skills.js';
import { hearthEnemyStepDistance } from './hearth-enemy-behavior.js';
import { PLAYER_HITBOX_FOOT_OFFSET, movePlayerAtSpeedPermille } from './movement.js';
import { boatSpeedPermille, movePlayerMounted, sailingSkillEffects } from './sailing-skills.js';
import { SHIP_DATA, sailingShip } from './sailing.js';
import { SIM_STEPS_PER_AUTHORITY_TICK } from './net-timing.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type Direction, type PlayerState } from './state.js';
import {
  HUNTERS_STRIDE_PERCENT, USUAL_TRAVEL_PACE as pace, besideWalkers, footPermille, horsePermille, limitedBonus, mountedPermille, pacedShip,
  tilesPerSecond, travelPace, warningTicks, type OnFoot,
} from './travel-pace.js';

const registry = bootstrapContentRegistry();
const open: CollisionMap = { width: 400, height: 400, blocked: new Uint8Array(160_000) };
const from = (x = 10_003, y = 10_007): PlayerState => ({ position: { x, y }, facing: 'right', moving: false, location: 'estate' });
const foot = (over: Partial<OnFoot> = {}) => footPermille(pace, { running: null, low: false, ...over });
const run = (permille = 1_250) => ({ permille, plain: 1_250 });
/** The way of each single step, in fixed units along x. */
const strides = (permille: number, direction: Direction = 'right', steps = 600) => {
  let player = from(); const out: { x: number; y: number }[] = [];
  for (let i = 0; i < steps; i += 1) { const next = movePlayerAtSpeedPermille(player, direction, open, permille); out.push({ x: next.position.x - player.position.x, y: next.position.y - player.position.y }); player = next; }
  return out;
};
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

describe('the base speeds', () => {
  it('come from the content, and a missing or wild row counts as the usual number', () => {
    expect(travelPace(registry)).toEqual(pace);
    expect(travelPace({ balances: new Map() })).toEqual(pace);
    const withWalk = (value: unknown, retired = false) => travelPace({ balances: new Map([['balance:travel_walk_permille', { value, retired }]]) as never }).walk;
    expect([withWalk(1_000), withWalk(500), withWalk(3_000)]).toEqual([1_000, 500, 3_000]);
    expect([withWalk(0), withWalk(499), withWalk(3_001), withWalk(800.5), withWalk('900'), withWalk(900, true)]).toEqual(Array(6).fill(875));
  });
  it('make everybody a little slower than before, in tiles a second', () => {
    expect(tilesPerSecond(1_000)).toBe(3.75);
    expect(tilesPerSecond(foot())).toBeCloseTo(3.28, 2);
    expect(tilesPerSecond(foot({ running: run() }))).toBeCloseTo(4.1, 2);
    expect(tilesPerSecond(foot({ low: true }))).toBeCloseTo(1.64, 2);
    expect(tilesPerSecond(mountedPermille(pace, 'horse'))).toBeCloseTo(6.375, 2);
    expect(tilesPerSecond(mountedPermille(pace, 'orchard_sloop'))).toBeCloseTo(8.44, 2);
    expect(tilesPerSecond(mountedPermille(pace, 'boat'))).toBeCloseTo(5.25, 2);
  });
  it('leave a rowing boat slower than the slowest ship and quicker than a run', () => {
    const ships = Object.keys(SHIP_DATA).map(kind => mountedPermille(pace, kind));
    expect(mountedPermille(pace, 'boat')).toBeLessThan(Math.min(...ships) * .9);
    expect(mountedPermille(pace, 'boat')).toBeGreaterThan(foot({ running: run() }));
  });
});

describe('even steps', () => {
  it('walks exactly 14 parts of a point in every step', () => { expect(new Set(strides(foot()).map(step => step.x))).toEqual(new Set([14])); });
  it.each([['run', foot({ running: run() })], ['low walk', foot({ low: true })], ['horse', mountedPermille(pace, 'horse')], ['rowing boat', mountedPermille(pace, 'boat')],
    ['everything learnt', foot({ running: run(1_375), skillPermille: 300 })]] as const)('a %s never varies by more than one part, and is right over the whole way', (_, permille) => {
    const steps = strides(permille).map(step => step.x);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(1);
    expect(sum(steps) / steps.length / FIXED_UNITS_PER_PIXEL * 1_000).toBeCloseTo(permille, -1.4);
  });
  it('keeps a slanting way straight', () => { for (const permille of [foot(), foot({ running: run() }), mountedPermille(pace, 'horse', horsePermille(1))]) for (const { x, y } of strides(permille, 'downRight')) expect(x).toBe(y); });
  it('gives the prediction and the world the same step from the same place', () => {
    for (const [kind, permille] of [['horse', horsePermille(2)], ['boat', 1_150], ['orchard_sloop', 1_120]] as const) {
      let world = from(), client = from();
      for (let i = 0; i < 240; i += 1) {
        world = movePlayerMounted(world, i % 90 < 45 ? 'upRight' : 'down', open, kind, permille, pace);
        client = movePlayerAtSpeedPermille(client, i % 90 < 45 ? 'upRight' : 'down', open, mountedPermille(pace, kind, permille));
      }
      expect(client.position).toEqual(world.position);
    }
  });
});

describe('a deck above the ground', () => {
  /** A bridge of three rows, fourteen tiles from bank to bank, three steps above the road below it. */
  const rows = ['##############', ...Array<string>(3).fill('..............'), '##############'];
  const bridged: CollisionMap = { ...open, elevations: new Int16Array(160_000), decks: deckLayer([{ id: 'way', tileX: 10, tileY: 10, height: 3, rows, ends: [] }])! };
  const tile = (at: number) => Math.round((at + .5) * TILE_SIZE_FIXED);
  const way = (map: CollisionMap, kind: string | undefined, permille: number, up: boolean) => {
    let one: PlayerState = { ...from(tile(11), tile(12) + PLAYER_HITBOX_FOOT_OFFSET + 48), ...(up ? { deck: true as const } : {}) }; const steps: number[] = [];
    for (let i = 0; i < 60; i += 1) { const next = kind === undefined ? movePlayerAtSpeedPermille(one, 'right', map, permille) : movePlayerMounted(one, 'right', map, kind, permille, pace); steps.push(next.position.x - one.position.x); one = next; }
    return { steps, up: one.deck === true };
  };
  it.each([
    ['a walk', undefined, foot()], ['a run', undefined, foot({ running: run() })], ['a low walk', undefined, foot({ low: true })], ['a walk with every skill', undefined, foot({ skillPermille: 150 })],
    ['a horse', 'horse', horsePermille(3)],
  ] as const)('is crossed, and passed below, step for step as open ground is: %s', (_, kind, permille) => {
    const plain = way(open, kind, permille, false), over = way(bridged, kind, permille, true), under = way(bridged, kind, permille, false);
    expect(plain.steps.every(step => step > 0)).toBe(true);
    expect(over).toEqual({ steps: plain.steps, up: true }); expect(under).toEqual({ steps: plain.steps, up: false });
  });
});

describe('speed that is earned', () => {
  const ranks = (id: string, rank: number) => ({ [id]: rank });
  const learnt = (id: string) => [0, 1, 2, 3].map(rank => ranks(id, rank));
  it("Hunter's Stride: walking and running 5% faster per rank, at the end as quick as every walk was before", () => {
    const at = learnt('hunters_stride').map(map => foot({ skillPermille: combatSkillEffects(registry, map).huntersStride * HUNTERS_STRIDE_PERCENT * 10 }));
    expect(at.map(permille => Math.round(permille / at[0]! * 100))).toEqual([100, 105, 110, 115]);
    expect(at[3]).toBeGreaterThanOrEqual(1_000); expect(at[3]).toBeLessThan(1_010);
  });
  it('Soft Step: only the low walk, 10% faster per rank', () => {
    const at = learnt('soft_step').map(map => combatSkillEffects(registry, map).softStep);
    expect(at.map(softStep => Math.round(foot({ low: true, softStep }) / foot({ low: true }) * 100))).toEqual([100, 110, 120, 130]);
    expect(foot({ softStep: 3 })).toBe(foot());
  });
  it('Horsemanship: a horse 6% faster per rank, at the end as quick as every horse was before', () => {
    const at = learnt('horsemanship').map(map => mountedPermille(pace, 'horse', horsePermille(explorerSkillEffects(registry, map).horsemanship)));
    expect(at.map(permille => Math.round(permille / at[0]! * 100))).toEqual([100, 106, 112, 118]);
    expect(at[3]).toBeGreaterThanOrEqual(2_000); expect(at[3]).toBeLessThan(2_050);
  });
  it('has one limit for skills, food and gear together, on foot, on a horse and on the water', () => {
    const most = 1 + pace.bonusLimitPercent / 100;
    expect(limitedBonus(pace, 299)).toBe(299); expect(limitedBonus(pace, 2_000)).toBe(300);
    for (const low of [false, true]) for (const running of [null, run(2_500)]) {
      const plain = foot({ low, running: running && run() });
      expect(foot({ low, running, skillPermille: 5_000, softStep: 50 }) / plain).toBeCloseTo(most, 2);
    }
    for (const kind of ['horse', 'boat', 'orchard_sloop']) expect(mountedPermille(pace, kind, 9_000) / mountedPermille(pace, kind)).toBeCloseTo(most, 2);
  });
  it('is never cut for what the skill trees alone can teach', () => {
    const all = Object.fromEntries(['hunters_stride', 'soft_step', 'horsemanship', 'pathfinder', 'trailblazer', 'sail_legs', 'sail_trim'].map(id => [id, 3]));
    const combat = combatSkillEffects(registry, all), explorer = explorerSkillEffects(registry, all), limit = pace.bonusLimitPercent * 10;
    const onRoad = combat.huntersStride * HUNTERS_STRIDE_PERCENT * 10 + pathfinderPermille(explorer.pathfinder, 'paving');
    expect(onRoad).toBeLessThanOrEqual(limit);
    expect(horsePermille(explorer.horsemanship) - 1_000).toBeLessThanOrEqual(limit);
    expect(boatSpeedPermille(sailingSkillEffects(registry, all), 'orchard_sloop', [1, 0], 'up') - 1_000).toBeLessThanOrEqual(limit);
  });
  it('lets a boon of the Delve stand outside the limit, for it ends with the visit', () => {
    expect(foot({ skillPermille: 900, boonPermille: 100 })).toBe(Math.round(pace.walk * 1.4));
  });
});

describe('a fight is as hard as before', () => {
  const chase = (permille: number, walk: number) => { let way = 0; for (let tick = 0; tick < 1_000; tick += 1) way += hearthEnemyStepDistance(BigInt(tick), besideWalkers({ ...pace, walk }, permille)); return way; };
  it.each([650, 1_000, 1_400, 2_600])('an enemy of %i thousandths keeps its share of a walk', permille => {
    const walk = (permille: number) => 1_000 * SIM_STEPS_PER_AUTHORITY_TICK * FIXED_UNITS_PER_PIXEL * permille / 1_000;
    const before = chase(permille, 1_000) / walk(1_000), now = chase(permille, pace.walk) / walk(pace.walk);
    expect(now / before).toBeCloseTo(1, 2);
  });
  it('stands still when it is held', () => { expect(besideWalkers(pace, 0)).toBe(0); expect(besideWalkers(pace, 1)).toBe(1); });
  it('warns long enough to get as far out of the way', () => {
    for (const ticks of [6, 10, 14, 24, 40]) {
      expect(warningTicks(pace, ticks) * pace.walk).toBeGreaterThanOrEqual(ticks * 1_000);
      expect((warningTicks(pace, ticks) - 1) * pace.walk).toBeLessThan(ticks * 1_000);
    }
    expect(warningTicks(pace, 0)).toBe(0);
    expect(warningTicks({ ...pace, walk: 1_000 }, 14)).toBe(14);
  });
});

describe('a ship under sail', () => {
  const sloop = sailingShip('orchard_sloop')!, now = pacedShip(sloop, pace);
  it('makes its share of its speed and handles as it always did', () => {
    expect(now.topSpeed / sloop.topSpeed).toBeCloseTo(.75, 3);
    for (const rate of ['speedUp', 'slowDown'] as const) expect(now.topSpeed / now[rate] / (sloop.topSpeed / sloop[rate])).toBeCloseTo(1, 1);
    expect({ ...now, topSpeed: 0, speedUp: 0, slowDown: 0, steeringSpeed: 0 }).toEqual({ ...sloop, topSpeed: 0, speedUp: 0, slowDown: 0, steeringSpeed: 0 });
  });
  it('is the same ship at a thousand', () => { expect(pacedShip(sloop, { ...pace, sailing: 1_000 })).toBe(sloop); });
});
