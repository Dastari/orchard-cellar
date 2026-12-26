vi.mock('spacetimedb/server', () => {
  const column: object = new Proxy({}, { get: () => () => column });
  return { table: () => ({}), t: new Proxy({}, { get: () => () => column }), SenderError: class SenderError extends Error {} };
});
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import { memoryTable, type Row } from './memory-table.fixture.js';
import { startCoating } from './blade-flasks.js';
import { beginDrag, beginQuiet, coatedBlow, dragsSomebody, endQuiet, stepQuietTools, type QuietServices } from './quiet-tools.js';
import { launchDart, nearDartRows } from './quiet-darts.js';
import { stepStatuses } from './combat-status.js';
import { endSpellStates, enemyHeld, isAsleep, rouse } from './spell-state.js';

const registry = bootstrapContentRegistry(), T = TILE_SIZE_FIXED, GUARD = BigInt(registry.npcs.get('npc:town_guard_east')!.runtimeId);
/** A camp on the road with one swordhand, a mate who looks the same way, and their captain; and a player behind the first. */
function camp() {
  const db = {
    quiet_dart: memoryTable('id', { by_space: row => row['spaceId'] }), quiet_source: memoryTable('id'),
    blade_coating: memoryTable('identity'),
    player_position: memoryTable('identity'), world_clock: memoryTable('id'), world_npc: memoryTable('id'), spell_state: memoryTable('id', { by_space: row => row['spaceId'] }), npc_doubt: memoryTable('npcId'), enemy_alarm: memoryTable('npcId'),
    outdoor_enemy_profile: memoryTable('npcId', { by_encounter: row => row['encounterId'] }), quiet_work: memoryTable('identity'), quiet_rest: memoryTable('identity'), town_guard: memoryTable('npcId'), town_deed: memoryTable('id'),
  };
  const me = { toHexString: () => 'me', isEqual: (other: unknown) => other === me }, bag: string[] = [], hurt: number[] = [], launched: { item: string; ticks: number }[] = [], fallen: bigint[] = [];
  let tick = 100n, hand = 'cosh', sees = false;
  const person = (id: bigint, x: number, y: number, enemyKind?: string) => {
    db.world_npc.insert({ id, spaceId: 0, x: x * T, y: y * T, deck: false, chunkX: 0, chunkY: 0, facing: 'down', moving: false, health: 40, kind: 'x', wanderDirection: 'watching', authorityTick: 0n });
    if (enemyKind !== undefined) db.outdoor_enemy_profile.insert({ npcId: id, enemyKind, encounterId: 'encounter:road_camp', generation: 1n, elite: '' });
  };
  person(1n, 10, 10, 'enemy:road_swordhand'); person(2n, 10, 4, 'enemy:road_spearhand'); person(3n, 16, 10, 'enemy:road_captain'); person(GUARD, 30, 10);
  db.world_clock.insert({ id: 0, authorityTick: tick });
  db.player_position.insert({ identity: me, spaceId: 0, x: 10 * T, y: 9 * T, deck: false, low: true, moving: false, facing: 'down', actionKind: 'none', actionStartedTick: 0n });
  const services: QuietServices = {
    blade: () => 'broadsword',
    registry: () => registry, requireReady: () => undefined, inHand: () => hand, has: (_ctx, _who, item) => bag.includes(item), spend: (_ctx, _who, item) => { bag.splice(bag.indexOf(item), 1); },
    mayFight: () => true, clear: () => true, hurt: (_ctx, _npc, _who, centi) => { hurt.push(centi); }, fell: (_ctx, npc) => { fallen.push(npc.id); }, intelligence: () => 10, mayLie: (_ctx, _npc, to) => to.x < 14 * T, write: (_ctx, npc) => { db.world_npc.id.update(npc as never); }, launch: (_ctx, _from, _to, item, _tick, ticks) => { launched.push({ item, ticks }); },
  };
  const ctx = { db, sender: me, databaseIdentity: { toHexString: () => 'world', isEqual: (other: typeof me) => other.toHexString() === 'world' } } as never, open: CollisionMap = { width: 64, height: 64, blocked: new Uint8Array(64 * 64) };
  const step = (count = 1) => { for (let n = 0; n < count; n += 1) {
    tick += 1n; db.world_clock.id.update({ id: 0, authorityTick: tick });
    if (tick % 20n === 0n) endSpellStates(db as never, tick);
    stepQuietTools(ctx, services, { tick, players: db.player_position.all() as never, watch: { finds: () => sees } as never, collision: () => open });
  } };
  const player = () => db.player_position.id.find('me')!, npc = (id = 1n) => db.world_npc.id.find(id)!, move = (more: Row) => { db.player_position.id.update({ ...player(), ...more }); };
  return { db, ctx, services, bag, hurt, launched, fallen, step, player, npc, move, hold: (item: string) => { hand = item; }, see: (on: boolean) => { sees = on; }, now: () => tick,
    use: (id = 1n, item = '', knows?: () => boolean) => beginQuiet(ctx, services, id, item, knows), drag: (id = 1n) => beginDrag(ctx, services, id), letGo: () => endQuiet(ctx, me as never), asleep: (id = 1n) => isAsleep(db as never, id, tick), drags: () => dragsSomebody(db as never, me as never) };
}

describe('blade flasks', () => {
  it('keeps the vial on interruption and spends the coating on exactly twenty eligible hits', () => {
    const f = camp();
    f.bag.push('vial_numbing');
    const coat = () => startCoating(f.ctx, registry, f.player() as never, 'vial_numbing', [{ itemKind: 'broadsword' }], f.now());
    coat(); f.step(39); f.move({ moving: true }); f.step();
    expect(f.bag).toEqual(['vial_numbing']);
    f.move({ moving: false }); coat(); f.step(40);
    expect(f.bag).toEqual([]);
    const hit = (id: bigint) => coatedBlow(f.ctx, f.services, registry, f.player() as never, 'broadsword', id, f.now());
    expect(hit(GUARD)).toBeNull();
    for (let i = 0; i < 20; i++) hit(1n)!();
    expect(hit(1n)).toBeNull();
    expect(f.db.spell_state.id.find('npc:1|slowed')).toMatchObject({ amount: 40, until: f.now() + 80n });
  });
});

describe('the cosh', () => {
  it('puts somebody to sleep for a minute, and they look round when they wake', () => {
    const it = camp(); it.use();
    expect(it.asleep()).toBe(true); expect(it.npc()).toMatchObject({ wanderDirection: 'asleep' }); expect(enemyHeld(it.db as never, 1n, it.now())).toBe(true); expect(it.player()).toMatchObject({ actionKind: 'quiet_cosh' });
    it.step(1_199); expect(it.asleep()).toBe(true);
    it.step(); expect(it.asleep()).toBe(false); expect(it.npc()).toMatchObject({ wanderDirection: 'suspicious' }); expect(it.db.npc_doubt.id.find(1n)).not.toBeNull();
  });
  it('needs the back of somebody who knows of nobody', () => {
    const it = camp(); it.move({ y: 11 * T }); expect(() => it.use()).toThrow('quiet_out_of_reach');
    it.move({ y: 9 * T, low: false }); expect(() => it.use()).toThrow('quiet_out_of_reach');
    it.move({ low: true }); it.db.enemy_alarm.insert({ npcId: 1n, seenTick: 0n, x: 0, y: 0 }); expect(() => it.use()).toThrow('quiet_no_use');
  });
  it('only wakes the anger of somebody strong', () => {
    const it = camp(); it.move({ x: 16 * T }); it.use(3n);
    expect(it.asleep(3n)).toBe(false); expect(it.db.enemy_alarm.id.find(3n)).not.toBeNull();
  });
  it('ends with the first blow', () => { const it = camp(); it.use(); rouse(it.db as never, 1n); expect(it.asleep()).toBe(false); });
  it.each(['cosh', 'sleeping_cloth', 'blowpipe'])('asks for witnesses once when a %s actually puts a guard to sleep', tool => {
    const it = camp(), dart = tool === 'blowpipe';
    it.hold(tool); it.bag.push(dart ? 'dart_sleep' : tool);
    it.move({ x: 30 * T, y: (dart ? 16 : 9) * T, low: !dart });
    it.use(GUARD, dart ? 'dart_sleep' : '');
    if (tool !== 'cosh') expect(it.db.town_deed.all()).toEqual([]);
    it.step(40);
    expect(it.asleep(GUARD)).toBe(true);
    expect(it.db.town_deed.all()).toMatchObject([{ identity: it.player()['identity'], kind: 'struck_guard', except: GUARD }]);
  });
  it('does not ask for witnesses to a blow on a road enemy', () => {
    const it = camp(); it.use(); it.step(40);
    expect(it.asleep()).toBe(true);
    expect(it.db.town_deed.all()).toEqual([]);
  });
  it('works on a guard once in half an hour', () => {
    const it = camp(); it.move({ x: 30 * T }); it.use(GUARD); expect(it.asleep(GUARD)).toBe(true);
    it.step(1_201); expect(it.asleep(GUARD)).toBe(false); expect(() => it.use(GUARD)).toThrow('quiet_no_use');
    expect(it.db.spell_state.id.find(`npc:${GUARD}|steady`)?.['owner']).not.toBe(it.player()['identity']);
    it.step(34_798); expect(() => it.use(GUARD)).toThrow('quiet_no_use');
    it.step(); it.use(GUARD); expect(it.asleep(GUARD)).toBe(true);
  });
});
describe('the blowpipe', () => {
  const armed = () => { const it = camp(); it.hold('blowpipe'); it.move({ y: 16 * T, low: false }); return it; };
  it('only shows flight to nearby viewers in the same space and attributes it to nobody', () => {
    const it = armed();
    const from = { ...it.player(), x: 10 * T, y: 16 * T, deck: false, spaceId: 0 };
    launchDart(it.ctx, from, { x: 10 * T, y: 10 * T }, 'dart_sleep', 100n, 6);
    const flight = [{ id: 1n, spaceId: 0, deck: false, item: 'dart_sleep', fromX: 10 * T, fromY: 16 * T, x: 10 * T, y: 10 * T, thrownTick: 100n, landsTick: 106n }];
    expect(nearDartRows(it.ctx)).toEqual(flight);
    const viewer = { db: it.db, sender: 'other' } as never;
    expect(nearDartRows(viewer)).toEqual([]);
    it.db.player_position.insert({ identity: 'other', spaceId: 1, x: 10 * T, y: 10 * T });
    expect(nearDartRows(viewer)).toEqual([]);
    it.db.player_position.id.update({ identity: 'other', spaceId: 0, x: 34 * T + 1, y: 10 * T });
    expect(nearDartRows(viewer)).toEqual([]);
    it.db.player_position.id.update({ identity: 'other', spaceId: 0, x: 34 * T, y: 10 * T });
    expect(nearDartRows(viewer)).toEqual(flight);
    it.step(14); expect(nearDartRows(viewer)).toEqual([]);
  });
  it('takes a second of aim, and works when the dart arrives', () => {
    const it = armed(); expect(() => it.use(1n, 'dart_sleep')).toThrow('quiet_no_dart');
    it.bag.push('dart_sleep'); it.use(1n, 'dart_sleep'); it.step(19); expect(it.asleep()).toBe(false);
    it.step(); expect(it.bag).toEqual([]); expect(it.launched).toEqual([{ item: 'dart_sleep', ticks: 6 }]); expect(it.asleep()).toBe(false);
    // Whoever blew may walk on; the dart flies all the same, and nothing else goes at the same time.
    expect(() => it.use(1n, 'dart_sleep')).toThrow('action_in_progress'); it.letGo(); it.move({ moving: true, actionKind: 'none' }); it.step(5); expect(it.asleep()).toBe(false); it.step(); expect(it.asleep()).toBe(true); expect(it.db.quiet_work.all()).toEqual([]);
    expect(it.db.spell_state.id.find('npc:1|asleep')?.['owner']).not.toBe(it.player()['identity']);
  });
  it('keeps the dart of somebody who takes a step', () => {
    const it = armed(); it.bag.push('dart_sleep'); it.use(1n, 'dart_sleep'); it.move({ moving: true }); it.step(30);
    expect(it.asleep()).toBe(false); expect(it.bag).toEqual(['dart_sleep']); expect(it.player()).toMatchObject({ actionKind: 'none' });
  });
  it('hurts a little, or poisons for four seconds', () => {
    const it = armed(); it.bag.push('dart_plain', 'dart_poison'); it.use(1n, 'dart_plain'); it.step(26); expect(it.hurt).toEqual([300]);
    it.use(1n, 'dart_poison'); it.step(26); expect(it.db.spell_state.id.find('npc:1|poisoned')).toMatchObject({ amount: 150, until: it.now() + 80n }); expect(it.db.enemy_alarm.id.find(1n)).not.toBeNull();
  });
  it('credits poison privately until it expires', () => {
    const it = armed(); it.bag.push('dart_poison'); it.use(1n, 'dart_poison'); it.step(40);
    expect(it.db.spell_state.id.find('npc:1|poisoned')?.['owner']).not.toBe(it.player()['identity']);
    const hurtEnemy = vi.fn();
    stepStatuses(it.ctx, it.now(), { hurtEnemy, hurtPlayer: vi.fn() });
    expect(hurtEnemy).toHaveBeenCalledWith(1n, it.player()['identity'], 150);
    it.step(80); expect(it.db.quiet_source.all()).toEqual([]);
  });
  it('only slows somebody who noticed in time', () => {
    const it = armed(); it.bag.push('dart_sleep'); it.use(1n, 'dart_sleep'); it.step(22); it.db.enemy_alarm.insert({ npcId: 1n, seenTick: 0n, x: 0, y: 0 }); it.step(4);
    expect(it.asleep()).toBe(false); expect(it.db.spell_state.id.find('npc:1|slowed')).toMatchObject({ amount: 40 });
  });
});
describe('the moves that have to be learned', () => {
  const learned = () => true;
  it('can be done by nobody yet', () => { const it = camp(); it.hold('bowstring'); expect(() => it.use()).toThrow('quiet_no_tool'); it.hold('blowpipe'); it.bag.push('dart_waxed'); expect(() => it.use(1n, 'dart_waxed')).toThrow('quiet_no_tool'); });
  it('uses up a bowstring in two seconds, and rests for a minute and a half', () => {
    const it = camp(); it.hold('bowstring'); it.bag.push('bowstring', 'bowstring'); it.use(1n, '', learned); it.step(39); expect(it.fallen).toEqual([]);
    it.step(); expect(it.fallen).toEqual([1n]); expect(it.bag).toEqual(['bowstring']); expect(() => it.use(1n, '', learned)).toThrow('quiet_not_again_yet'); it.step(1_800); it.use(1n, '', learned);
    expect(() => camp().use(GUARD, '', learned)).toThrow();
  });
  it('lets somebody fall three seconds after the dart, who does nothing until then', () => {
    const it = camp(); it.hold('blowpipe'); it.move({ y: 15 * T }); it.bag.push('dart_waxed'); it.use(1n, 'dart_waxed', learned); it.step(40); expect(it.launched).toEqual([{ item: 'dart_waxed', ticks: 5 }]); expect(enemyHeld(it.db as never, 1n, it.now())).toBe(false); it.step(5); expect(it.bag).toEqual([]); expect(it.fallen).toEqual([]); expect(enemyHeld(it.db as never, 1n, it.now())).toBe(true);
    it.step(59); expect(it.fallen).toEqual([]); it.step(); expect(it.fallen).toEqual([1n]);
  });
});
it('uses up a cloth', () => { const it = camp(); it.hold('sleeping_cloth'); it.bag.push('sleeping_cloth'); it.use(); it.step(20); expect(it.asleep()).toBe(true); expect(it.bag).toEqual([]); });
describe('a sleeper', () => {
  it('is noticed by a friend, who comes and wakes them', () => {
    const it = camp(); it.use(); it.see(true); it.step(6);
    expect(it.db.npc_doubt.id.find(2n)).toMatchObject({ seen: false, y: 10 * T }); expect(it.asleep()).toBe(true);
    it.db.world_npc.id.update({ ...it.npc(2n), y: 9 * T }); it.step(6); expect(it.asleep()).toBe(false);
  });
  it('trails behind whoever drags them, and slips out of the hands at the edge of the camp', () => {
    const it = camp(); expect(() => it.drag()).toThrow('quiet_no_use'); it.use(); it.drag();
    expect(it.drags()).toBe(true); expect(it.db.spell_state.id.find('player:me|dragging')).toMatchObject({ amount: 67 }); expect(it.player()).toMatchObject({ actionKind: 'quiet_drag' });
    it.move({ x: 12 * T, moving: true }); it.step(); expect(Number(it.npc()['x'])).toBeGreaterThan(11 * T); expect(it.npc()).toMatchObject({ wanderDirection: 'asleep' });
    it.move({ x: 17 * T }); it.step(); expect(it.drags()).toBe(false); expect(it.db.spell_state.id.find('player:me|dragging')).toBeNull(); expect(it.player()).toMatchObject({ actionKind: 'none' });
  });
  it('is let go by hand', () => { const it = camp(); it.use(); it.drag(); it.letGo(); expect(it.drags()).toBe(false); expect(it.asleep()).toBe(true); });
});
