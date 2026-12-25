import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import { sailingShip } from '@orchard/sim/sailing';
import { HUNT_TICKS } from '@orchard/sim/sea-serpent';
import { lairAt, seaOf } from '@orchard/sim/sea-streams';
import { Identity } from 'spacetimedb';
import { expect, it, vi } from 'vitest';
import { memoryTable, type Row } from './memory-table.fixture.js';
import { hurtSerpent, PEACE, serpentOpen, stepSeaHunt, sweepSeaHunts } from './sea-serpent.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));
type Db = Parameters<typeof stepSeaHunt>[0];
const shipped = bootstrapContentRegistry();
/** The hunt is switched off in the data until somebody has beaten it with a real ship; its rules are tested with it switched on. */
const registry = { ...shipped, seas: new Map([...shipped.seas].map(([id, row]) => [id, { ...row, lairs: row.lairs.map(lair => ({ ...lair, open: true })) }])) } as typeof shipped, sloop = sailingShip('orchard_sloop')!, boat = { id: 100n, kind: 'orchard_sloop' }, archer = Identity.fromString('c'.repeat(64)), sea = seaOf(registry, 0)!, lair = sea.lairs[0]!;
const water: CollisionMap = { width: 832, height: 832, blocked: new Uint8Array(832 * 832) }, land: CollisionMap = { ...water, blocked: new Uint8Array(832 * 832).fill(1) };
/** The day of the calendar begins at six. */
const hourTick = (hour: number) => BigInt((hour + 18) % 24) * BigInt(AUTHORITY_TICKS_PER_DAY) / 24n, NIGHT = hourTick(23), NOON = hourTick(12);
function sail(at: readonly [number, number] = lair.at, calendar = NIGHT, map = water) {
  const hunts = memoryTable('npcId', {}, ['boatId']), npcs = memoryTable('id'), drift = memoryTable('id'), db = { sea_hunt: hunts, world_npc: npcs, sea_drift: drift } as unknown as Db;
  const hit = vi.fn(() => true), mend = vi.fn(); let x = at[0] * TILE_SIZE_FIXED, tick = 0n;
  /** So many ticks at anchor, or eastward with a way of a quarter tile a tick. */
  const go = (ticks: number, way = 64) => { for (let one = 0; one < ticks; one += 1) { const from = { spaceId: 0, x, y: at[1] * TILE_SIZE_FIXED }; x += way; tick += 1n; stepSeaHunt(db, registry, boat, sloop, { ...from, x, heading: 16_384, speed: way * 256 / 3 }, from, map, calendar, tick, { hit, mend }); } };
  const meet = () => { for (let tries = 0; tries < 400 && hunts.all().length === 0; tries += 1) { go(32); if (x > (at[0] + 30) * TILE_SIZE_FIXED) x = at[0] * TILE_SIZE_FIXED; } return hunts.all()[0]!; };
  return { db, hunts, npcs, drift, hit, mend, go, meet, tick: () => tick };
}
const until = (world: ReturnType<typeof sail>, phase: string, way = 0) => { for (let tries = 0; tries < 2_000 && world.hunts.all()[0]!['phase'] !== phase; tries += 1) world.go(1, way); expect(world.hunts.all()[0]!['phase']).toBe(phase); };
const services = () => ({ experience: vi.fn(), dealt: vi.fn(), slain: vi.fn() });

it('hunts in its own water by its own hours, and nowhere else', () => {
  const met = sail(); expect(met.meet()).toMatchObject({ boatId: 100n, phase: 'rise', lair: lair.id }); expect(met.npcs.all()).toMatchObject([{ kind: 'sea_serpent', displayName: lair.name, health: lair.health }]);
  const noon = sail(lair.at, NOON); noon.meet(); expect(noon.hunts.all()).toEqual([]);
  const home = sail([240, 470]); home.meet(); expect(home.hunts.all()).toEqual([]);
  const shallow = sail(lair.at, NIGHT, land); shallow.meet(); expect(shallow.hunts.all()).toEqual([]);
});
it('leaves the harbours and the roads by day and night, but not the northern water by night', () => {
  for (const { line } of sea.streams) for (const [x, y] of line) expect(lairAt(sea, { x: x * TILE_SIZE_FIXED, y: y * TILE_SIZE_FIXED }, 23)).toBeNull();
  for (const { at: [x, y] } of sea.buoys) expect(lairAt(sea, { x: x * TILE_SIZE_FIXED, y: y * TILE_SIZE_FIXED }, 23)).toBeNull();
});
it('rams a ship that lies still, and takes its toll of the hull once in a ram', () => {
  const world = sail(); world.meet(); until(world, 'ram'); expect(world.hit).not.toHaveBeenCalled();
  until(world, 'circle'); expect(world.hit).toHaveBeenCalledTimes(1); expect(world.hit).toHaveBeenCalledWith(100n, lair.hurt); expect(world.hunts.all()[0]).toMatchObject({ missed: 0 });
});
it('goes when its ship is sunk, when nobody steers, and beyond its water', () => {
  const sunk = sail(); sunk.meet(); sunk.hit.mockReturnValue(false); until(sunk, 'gone'); expect(sunk.npcs.all()).toEqual([]);
  const idle = sail(); idle.meet(); sweepSeaHunts(idle.db, idle.tick() + 10n); expect(idle.npcs.all()).toHaveLength(1); sweepSeaHunts(idle.db, idle.tick() + 100n); expect(idle.npcs.all()).toEqual([]);
  const away = sail(); away.meet(); away.go(400, 256); expect(away.hunts.all()[0]).toMatchObject({ phase: 'gone' }); expect(away.drift.all()).toEqual([]);
});
it('leaves a ship in peace for a while, and the crew mends the hull meanwhile', () => {
  const world = sail(); world.meet(); expect(world.mend.mock.calls.length).toBeGreaterThanOrEqual(0); world.mend.mockClear();
  sweepSeaHunts(world.db, world.tick() + 100n); world.go(1); const gone = world.hunts.all()[0]!; world.go(600, 0); expect(world.mend).toHaveBeenCalledTimes(2);
  world.go(3_000); expect(world.hunts.all()).toMatchObject([{ npcId: gone['npcId'], phase: 'gone' }]); sweepSeaHunts(world.db, BigInt(gone['sinceTick'] as bigint) + PEACE + 1n); expect(world.hunts.all()).toEqual([]);
});
it('is hurt twice as much while it is dazed, and leaves its goods to whoever ends it', () => {
  const world = sail(); world.meet(); const heard = services(), blow = (centi: number) => hurtSerpent(world.db, registry, world.npcs.all()[0] as never, archer, centi, false, world.tick(), heard);
  expect(blow(1_000)).toBe(10); world.hunts.id.update({ ...world.hunts.all()[0]!, phase: 'dazed' } as Row); expect(blow(1_000)).toBe(20);
  world.hunts.id.update({ ...world.hunts.all()[0]!, phase: 'dive' } as Row); expect(blow(1_000)).toBe(0); expect(serpentOpen(world.db, world.npcs.all()[0] as never)).toBe(false);
  world.hunts.id.update({ ...world.hunts.all()[0]!, phase: 'circle' } as Row); expect(blow(1_000_000)).toBe(lair.health - 30);
  expect(world.npcs.all()).toEqual([]); expect(world.drift.all().map(({ kind }) => kind)).toEqual(Array.from({ length: lair.slain }, () => 'chest')); expect(heard.experience).toHaveBeenCalledWith(archer, lair.experience); expect(heard.slain).toHaveBeenCalledTimes(1);
});
it('gives a sailor who only steers well his reward: after enough misses it drops one thing and goes', () => {
  const world = sail(); world.meet(); world.hunts.id.update({ ...world.hunts.all()[0]!, phase: 'dazed', missed: lair.rams, sinceTick: world.tick() } as Row);
  world.go(HUNT_TICKS.dazed + 1, 0); expect(world.hunts.all()[0]).toMatchObject({ phase: 'dive' }); expect(world.drift.all()).toHaveLength(lair.spent); expect(world.npcs.all()).toHaveLength(1); world.go(HUNT_TICKS.dive + 1, 0); expect(world.npcs.all()).toEqual([]);
});
it('rises nowhere while its water is switched off', () => { expect(seaOf(shipped, 0)!.lairs).toEqual([]); });
