vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, spellBook, spellWorldNumbers, TILE_SIZE_FIXED as T, TOPSIDE_SPACE_ID, type ContentRegistry } from '@orchard/sim';
import type { MagicServices, WorldReducerContext } from './index.js';
import { elementsMeet, fireFalls, stepElements } from './spell-elements.js';
import { inMist, shotStopped, struckBy } from './spell-guards.js';
import { SPELL_BEHAVIOURS, type SpellCast, type SpellMoment } from './spell-kinds.js';
import { drawGoods } from './spell-services.js';
import { enemyHeld, setSpellState, spellState, throughWard, type SpellState } from './spell-state.js';

/** A small world in memory: the tables that these spells read and write, and services that write down what they were asked. */
const who = (name: string) => ({ toHexString: () => name.repeat(64).slice(0, 64), isEqual: (other: { toHexString(): string }) => other.toHexString() === name.repeat(64).slice(0, 64) });
function world(changed: (registry: ContentRegistry) => ContentRegistry = registry => registry) {
  const registry = changed(bootstrapContentRegistry()), me = who('a');
  const person = (identity: ReturnType<typeof who>, x: number, y = T * 20) => ({ identity, spaceId: TOPSIDE_SPACE_ID, x, y, chunkX: 0, chunkY: 0, facing: 'right' });
  const people = [person(me, T * 20)], stats = new Map([[me.toHexString(), { identity: me, healthCenti: 1000 }]]);
  const npcs: { id: bigint; kind: string; x: number; y: number; spaceId: number; health: number; moving: boolean }[] = [], tame = new Set<bigint>(), wardens = new Set<bigint>();
  const states = new Map<string, SpellState>(), casts = new Map<bigint, SpellCast>(), sky = { rain: false }, grass = new Set<string>();
  const save = (row: SpellState) => { states.set(row.id, row); return row; };
  const fires: { id: bigint; kind: string; tileX: number; tileY: number; spaceId: number; lit: boolean; definitionId: string; stateJson: string; open: boolean }[] = [];
  const ctx = { sender: me, db: {
    world_placeable: { by_chunk: { filter: ([space, x, y]: number[]) => fires.filter(row => row.spaceId === space && Math.floor(row.tileX / 16) === x && Math.floor(row.tileY / 16) === y) },
      id: { update: (row: object & { id: bigint }) => Object.assign(fires.find(({ id }) => id === row.id)!, row) } },
    world_campfire_state: { id: { find: () => null } }, station_fire: { placeableId: { find: () => null } },
    spell_state: { insert: save, iter: () => states.values(), by_space: { filter: (space: number) => [...states.values()].filter(row => row.spaceId === space) }, id: { find: (id: string) => states.get(id) ?? null, update: save, delete: (id: string) => states.delete(id) } },
    magic_cast: { id: { find: (id: bigint) => casts.get(id) ?? null, update: (row: SpellCast) => { casts.set(row.id, row); return row; }, delete: (id: bigint) => casts.delete(id) } },
    world_npc: { id: { find: (id: bigint) => npcs.find(npc => npc.id === id) ?? null, update: (row: object & { id: bigint }) => Object.assign(npcs.find(npc => npc.id === row.id)!, row) },
      by_chunk: { filter: ([space, x, y]: number[]) => npcs.filter(npc => npc.spaceId === space && Math.floor(npc.x / T / 16) === x && Math.floor(npc.y / T / 16) === y) } },
    outdoor_enemy_profile: { npcId: { find: (id: bigint) => tame.has(id) || !npcs.some(npc => npc.id === id) ? null : { enemyKind: 'ember_slime' } } },
    rogue_enemy_profile: { npcId: { find: () => null } },
    world_wildlife_profile: { npcId: { find: (id: bigint) => tame.has(id) ? {} : null } },
    player_position: { identity: { find: (id: ReturnType<typeof who>) => people.find(row => row.identity.isEqual(id)) ?? null }, by_chunk: { filter: () => people } },
    player_public: { identity: { find: () => ({ online: true }) } },
    player_stats: { identity: { find: (id: ReturnType<typeof who>) => stats.get(id.toHexString()), update: (row: { identity: ReturnType<typeof who>; healthCenti: number }) => stats.set(row.identity.toHexString(), row) } },
  } } as unknown as WorldReducerContext;
  const damage = vi.fn<(...args: unknown[]) => number>((_ctx, _npc, _by, centi) => centi as number), giveEffect = vi.fn(), draw = vi.fn<(...args: unknown[]) => number>(() => 0);
  const s = {
    contentRegistry: () => registry, activeSpaceDefinition: () => ({ environment: 'outdoor' }), instanceForSpace: () => null, outdoorEnemyDamageAllowed: () => true, rainFallsIn: () => sky.rain,
    damageOutdoorEnemy: damage, haltEnemy: (_ctx: unknown, id: bigint) => !wardens.has(id), pushEnemy: vi.fn(), giveEffect, drawGoods: draw,
    tallGrassAt: (_ctx: unknown, _space: number, x: number, y: number) => grass.has(`${x},${y}`),
    advancePlayerStats: (_ctx: unknown, id: ReturnType<typeof who>) => stats.get(id.toHexString()), resolvedStatsForRow: () => ({ maxHealthCenti: 5000, attributes: { int: 10 } }),
    settleProcessorPlaceable: (_ctx: unknown, row: object) => row, mutableFarmTileAuthorized: () => true,
  } as unknown as MagicServices;
  const practise = vi.fn<(targets?: readonly string[]) => void>();
  /** The moment of a spell from the content, aimed so many tiles to the right. */
  const cast = (slug: string, { tiles = 4, tick = 100n, impact = tick, ...more }: { tiles?: number; tick?: bigint; impact?: bigint } & Partial<SpellCast> = {}): SpellMoment => {
    const row = spellBook(registry).spells.get(slug)!, player = people[0]!;
    const one = { id: 7n, owner: me, spaceId: TOPSIDE_SPACE_ID, chunkX: 0, chunkY: 0, spell: slug, focus: 'staff_orb', x: player.x, y: player.y, aimX: player.x + tiles * T, aimY: player.y,
      start: 0n, release: impact, impact, expires: impact + 9999n, target: 0n, power: 0, cells: 0, subject: '', ...more } as unknown as SpellCast;
    casts.set(7n, one);
    return { ctx, s, tick, cast: one, player, row, numbers: { ...Object.fromEntries(['slowTicks', 'dries', 'lightsFires', 'undeadOnly', 'pushTiles', 'fallTicks', 'fells'].map(key => [key, 0])), ...row.numbers } as never, practise, onceToday: () => true, onceASeason: () => true } as unknown as SpellMoment;
  };
  const enemy = (id: bigint, tiles: number, kind = 'ember_slime') => { const npc = { id, kind, x: T * (20 + tiles), y: T * 20, spaceId: TOPSIDE_SPACE_ID, health: 9, moving: false }; npcs.push(npc); return npc; };
  const put = (subject: string, kind: SpellState['kind'], amount = 0, until = 10_000n) => setSpellState(ctx.db, { subject, kind: kind as never, spaceId: TOPSIDE_SPACE_ID, owner: me as never, amount, since: 100n, until });
  const has = (subject: string, kind: string, tick = 101n) => spellState(ctx.db, subject, kind as never, tick);
  return { registry, ctx, s, me, people, person, stats, npcs, tame, wardens, states, casts, sky, grass, fires, damage, giveEffect, draw, practise, cast, enemy, put, has };
}
const run = (moment: SpellMoment, kind = moment.row.spellKind): void => SPELL_BEHAVIOURS[kind].tick!(moment);

describe('when elements meet', () => {
  it('freezes a wet enemy that cold strikes, once, and only a wet one', () => {
    const w = world(), npc = w.enemy(5n, 4);
    elementsMeet(w.cast('frost_shard'), npc as never); expect(w.has('npc:5', 'frozen')).toBeNull();
    w.put('npc:5', 'wet'); elementsMeet(w.cast('frost_shard'), npc as never);
    expect(w.has('npc:5', 'frozen')?.until).toBe(100n + BigInt(spellWorldNumbers(w.registry).freezeTicks)); expect(enemyHeld(w.ctx.db, 5n, 101n)).toBe(true);
    elementsMeet(w.cast('frost_shard', { tick: 200n }), npc as never); expect(enemyHeld(w.ctx.db, 5n, 201n)).toBe(false);
    elementsMeet(w.cast('frost_shard', { tick: 301n }), npc as never); expect(enemyHeld(w.ctx.db, 5n, 302n)).toBe(true);
  });
  it('fells one that lightning strikes in the rain, but never a warden', () => {
    const w = world(), npc = w.enemy(5n, 4), warden = w.enemy(6n, 5); w.sky.rain = true; w.wardens.add(6n);
    elementsMeet(w.cast('spark'), npc as never); elementsMeet(w.cast('spark'), warden as never);
    expect([w.has('npc:5', 'jolted') !== null, enemyHeld(w.ctx.db, 6n, 101n), w.has('npc:6', 'weathered')]).toEqual([true, false, null]);
    elementsMeet(w.cast('fire'), npc as never); expect(w.has('npc:5', 'frozen')).toBeNull();
  });
  it('holds an enemy for less that resists it, down to nothing', () => {
    const resist = (chilled: number) => world(registry => { const id = 'enemy:ember_slime' as const; return { ...registry, enemies: new Map([...registry.enemies].map(([key, row]) => [key, row.runtimeKind === 'ember_slime' || key === id ? { ...row, resist: { chilled } } as never : row])) }; });
    for (const [chilled, ticks] of [[500, 15], [1000, 0]] as const) {
      const w = resist(chilled), npc = w.enemy(5n, 4); w.put('npc:5', 'wet'); elementsMeet(w.cast('frost_shard'), npc as never);
      expect(Number((w.has('npc:5', 'frozen')?.until ?? 100n) - 100n)).toBe(ticks);
    }
  });
  it('sets tall grass on fire, not beside it, not in the rain, and leaves the grass alone', () => {
    const w = world(); for (const x of [23, 24, 25]) w.grass.add(`${x},20`);
    fireFalls(w.cast('fire', { tiles: 1 }), { x: T * 21.5, y: T * 20.5 }); expect(w.states.size).toBe(0);
    w.sky.rain = true; fireFalls(w.cast('fire'), { x: T * 24.5, y: T * 20.5 }); expect(w.states.size).toBe(0);
    w.sky.rain = false; fireFalls(w.cast('fire'), { x: T * 24.5, y: T * 20.5 });
    expect([...w.states.values()].map(({ subject, kind }) => `${subject} ${kind}`)).toEqual([23, 24, 25].map(x => `grass:${TOPSIDE_SPACE_ID}:${x}:20 ablaze`)); expect(w.grass.size).toBe(3);
  });
  it('burns enemies in the grass in the name of the caster, not a wet one, and goes out in the rain', () => {
    const w = world(), npc = w.enemy(5n, 4.5), numbers = spellWorldNumbers(w.registry); npc.y += T / 2; w.put(`grass:${TOPSIDE_SPACE_ID}:24:20`, 'ablaze', 0, 180n);
    const step = (tick: bigint) => stepElements(w.ctx, w.s, tick, () => w.cast('fire', { tick }));
    step(105n); expect(w.damage).not.toHaveBeenCalled(); step(110n); expect(w.damage.mock.calls.map(call => [call[2], call[3]])).toEqual([[w.me, numbers.burnCenti]]);
    w.put('npc:5', 'wet'); step(120n); expect(w.damage).toHaveBeenCalledTimes(1);
    // Only the grass: a fire on somebody is the business of the fight.
    w.put('npc:5', 'ablaze'); w.sky.rain = true; step(130n); expect([...w.states.values()].filter(({ kind }) => kind === 'ablaze').map(({ subject }) => subject)).toEqual(['npc:5']);
  });
});

describe('dome, mirror and mist', () => {
  const shot = (w: ReturnType<typeof world>, tiles: number, flies = true) => shotStopped(w.ctx.db, { npc: w.npcs[0]!, flies, from: { x: T * (20 + tiles), y: T * 20 }, damageCenti: 300 }, w.people[0]! as never, 101n);
  it('stops what flies in from outside, and nothing else', () => {
    const w = world(); w.enemy(5n, 6); run(w.cast('arrow_shell', { tiles: 0 }));
    expect([shot(w, 6), shot(w, 1), shot(w, 6, false)]).toEqual([true, false, false]);
    w.people[0]!.x += T * 5; expect(shot(w, 9)).toBe(false);
  });
  it('sends back as many shots as the mirror has left, and they strike the shooter', () => {
    const w = world(); w.enemy(5n, 6); SPELL_BEHAVIOURS.mirror.release(w.cast('mirror'));
    expect([shot(w, 6), shot(w, 6), shot(w, 6)]).toEqual([true, true, false]);
    stepElements(w.ctx, w.s, 102n, () => w.cast('fire', { tick: 102n })); expect(w.damage.mock.calls.map(call => call[3])).toEqual([300]);
    expect([w.has('npc:5', 'reflected', 103n) !== null, w.has('npc:5', 'rebound', 103n)]).toEqual([true, null]);
  });
  it('hides whoever stands in the mist until they strike', () => {
    const w = world(); w.enemy(5n, 4); run(w.cast('mist_veil', { tiles: 0 })); const me = w.people[0]! as never, reveal = BigInt(spellWorldNumbers(w.registry).revealTicks);
    expect(inMist(w.ctx.db, me, 101n)).toBe(true); struckBy(w.ctx.db, 5n, me, 101n, Number(reveal));
    expect([inMist(w.ctx.db, me, 102n), inMist(w.ctx.db, me, 101n + reveal)]).toEqual([false, true]);
    w.people[0]!.x += T * 6; expect(inMist(w.ctx.db, me, 300n)).toBe(false);
  });
  it('keeps one dome for each caster', () => {
    const w = world(); run(w.cast('arrow_shell', { tiles: 0 })); run(w.cast('arrow_shell', { tiles: 3 }));
    expect([...w.states.values()].filter(({ kind }) => kind === 'shelled')).toHaveLength(1);
  });
  it('takes a part of each blow with skin of stone, before a ward pays', () => {
    const w = world(); SPELL_BEHAVIOURS.guard.release(w.cast('stone_skin', { tiles: 0 })); const percent = spellBook(w.registry).spells.get('stone_skin')!.numbers.guardPercent!;
    expect(throughWard(w.ctx.db, w.me as never, 1000, 101n)).toBe(1000 - percent * 10);
    w.put(`player:${w.me.toHexString()}`, 'warded', 100); expect(throughWard(w.ctx.db, w.me as never, 1000, 101n)).toBe(900 - percent * 10);
  });
});

describe('spells that help', () => {
  it('gives everybody near an effect, and takes the water off enemies', () => {
    const w = world(); w.people.push(w.person(who('b'), T * 22), w.person(who('c'), T * 30)); w.enemy(5n, 2); w.put('npc:5', 'wet');
    run(w.cast('warm_breeze', { tiles: 0 })); expect(w.giveEffect.mock.calls.map(call => [call[1].toHexString()[0], call[2]])).toEqual([['a', 'warm_breeze'], ['b', 'warm_breeze']]);
    expect(w.has('npc:5', 'wet')).toBeNull(); expect(w.registry.effects.has('effect:warm_breeze') && w.registry.effects.has('effect:fair_wind')).toBe(true);
  });
  it('calms an animal and an enemy until somebody hurts it, but no skeleton', () => {
    for (const [kind, tame, listens] of [['sheep', true, true], ['ember_slime', false, true], ['skeleton', false, false]] as const) {
      const w = world(); w.enemy(5n, 4, kind); if (tame) w.tame.add(5n);
      expect(SPELL_BEHAVIOURS.calm.refuse!(w.cast('calm')) === null).toBe(listens); run(w.cast('calm')); expect(w.has('npc:5', 'calmed') !== null).toBe(listens);
      struckBy(w.ctx.db, 5n, null, 101n, 60); expect(w.has('npc:5', 'calmed')).toBeNull();
    }
  });
  it('lifts an enemy, and lets goods come only after they hung in the air', () => {
    const w = world(); expect(SPELL_BEHAVIOURS.lift.refuse!(w.cast('lift'))).toContain('Nothing'); w.enemy(5n, 4); expect(SPELL_BEHAVIOURS.lift.refuse!(w.cast('lift'))).toBeNull(); w.draw.mockClear();
    run(w.cast('lift')); expect([enemyHeld(w.ctx.db, 5n, 101n), w.draw.mock.calls.length]).toEqual([true, 0]);
    run(w.cast('lift', { tick: 114n, impact: 100n })); expect(w.draw).toHaveBeenCalledTimes(1);
  });
  it('mends one friend after the other, less each time, and never above their Health', () => {
    const w = world(), row = spellBook(w.registry).spells.get('chain_of_light')!, near = [who('b'), who('c'), who('d')];
    near.forEach((identity, k) => { w.people.push(w.person(identity, T * (22 + k * 2))); w.stats.set(identity.toHexString(), { identity, healthCenti: k === 1 ? 4900 : 1000 }); });
    const torch = (id: bigint, tileX: number) => ({ id, kind: 'standing_torch', tileX, tileY: 21, spaceId: TOPSIDE_SPACE_ID, lit: false, definitionId: 'object:standing_torch', stateJson: '{}', open: false });
    w.fires.push(torch(1n, 23), torch(2n, 32));
    run(w.cast('chain_of_light', { tiles: 0 })); const now = (id: ReturnType<typeof who>) => w.stats.get(id.toHexString())!.healthCenti;
    expect([now(w.me), now(near[0]!), now(near[1]!), now(near[2]!)]).toEqual([1000 + row.numbers.healCenti!, 1000 + row.numbers.jumpCenti!, 5000, 1000]);
    expect(w.casts.get(7n)!.subject.split(',')).toHaveLength(row.numbers.targets!);
    // Its light also lights the torches it passes, and no others.
    expect(w.fires.map(({ lit }) => lit)).toEqual([true, false]);
  });
  it('sends the spirit to the nearest enemy, lets it bite in its time, and calls it back', () => {
    const w = world(), npc = w.enemy(5n, 4), row = spellBook(w.registry).spells.get('spirit_friend')!; let now = { aimX: T * 20, aimY: T * 20, cells: 0, target: 0n };
    const go = (from: number, to: number) => { for (let tick = from; tick < to; tick += 1) { run(w.cast('spirit_friend', { tick: BigInt(tick), impact: 100n, power: 320, ...now })); const { aimX, aimY, cells, target } = w.casts.get(7n)!; now = { aimX, aimY, cells, target }; } };
    go(100, 200); expect(Math.hypot(now.aimX - npc.x, now.aimY - npc.y)).toBeLessThan(T * 1.4); expect(now.target).toBe(5n);
    expect(now.cells).toBeGreaterThan(0); expect(now.cells).toBeLessThanOrEqual(Math.ceil(100 / row.numbers.strikeEveryTicks!)); expect(w.damage).toHaveBeenCalledTimes(now.cells);
    npc.health = 0; go(200, 300); expect(Math.hypot(now.aimX - w.people[0]!.x, now.aimY - w.people[0]!.y)).toBeLessThan(T * 2); expect(w.draw).toHaveBeenCalled();
  });
});

describe('loose goods', () => {
  it('come to the caster, the nearest first, but not what is kept for others or stands behind a wall', () => {
    const w = world(), player = w.people[0]!, other = who('b'), goods = [1, 2, 3, 4].map(k => ({ id: BigInt(k), x: T * (22 + k * .5), y: T * 20, chunkX: 1, chunkY: 1, reservedFor: k === 1 ? other : undefined, reservedUntilTick: 200n }));
    (w.ctx.db as unknown as Record<string, unknown>).world_item = { by_chunk: { filter: ([, x, y]: number[]) => x === 1 && y === 1 ? goods : [] }, id: { update: (row: object & { id: bigint }) => Object.assign(goods.find(({ id }) => id === row.id)!, row) } };
    const draw = (apply: boolean, most = 2) => drawGoods(w.ctx, player as never, { x: T * 23, y: T * 20 }, T * 3, most, apply, 100n, at => at.x < T * 24);
    expect([draw(false, 9), goods.map(({ x }) => x / T)]).toEqual([2, [22.5, 23, 23.5, 24]]);
    expect([draw(true, 1), goods.map(({ x }) => x / T)]).toEqual([1, [22.5, 20, 23.5, 24]]);
  });
});
