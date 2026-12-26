import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
vi.mock('spacetimedb/server', () => ({ SenderError: class extends Error {}, table: () => ({}), t: new Proxy({}, { get: () => () => new Proxy({}, { get: () => () => ({}) }) }) }));
import { placeSubject } from './spell-guards.js';
import { delvePace, delveTakes, endDelveFight, lentTables, stepDelveMoves } from './delve-guardian.js';

type Row = Record<string, unknown>;
const T = sim.TILE_SIZE_FIXED, registry = sim.bootstrapContentRegistry(), text = (value: unknown): string => value instanceof Identity ? value.toHexString() : String(value);
function table(key: string, ...indexes: readonly (readonly [name: string, column: string])[]) {
  const rows = new Map<string, Row>(), put = (row: Row): Row => { rows.set(text(row[key]), row); return row; };
  return { rows, iter: () => rows.values(), insert: put,
    [key]: { find: (id: unknown) => rows.get(text(id)) ?? null, delete: (id: unknown) => rows.delete(text(id)),
      update: (row: Row) => { if (!rows.has(text(row[key]))) throw new Error(`no such row: ${text(row[key])}`); return put(row); } },
    ...Object.fromEntries(indexes.map(([name, column]) => [name, { filter: (value: unknown) => [...rows.values()].filter(row => text(row[column]) === text(value)) }])) };
}
const who = (letter: string): Identity => Identity.fromString(letter.repeat(64)), ada = who('a'), ben = who('b'), GUARDIAN = 100n;

/** The hall of a guardian, open ground without a wall, with players standing where they are put. */
function hall({ theme = 'cave', roomKind = 'boss', players = [[ada, 17.5, 16.5]] as readonly (readonly [Identity, number, number])[], health = 400, rock = -1 } = {}) {
  const db = {
    chance_key: table('id'), world_npc: table('id'), rogue_enemy_profile: table('npcId', ['by_run', 'runId']), enemy_attack: table('npcId', ['by_target', 'targetIdentity']), enemy_fight: table('npcId'), enemy_patch: table('id', ['by_encounter', 'encounterId']),
    player_position: table('identity'), player_stats: table('identity'), player_combat_state: table('identity'), spell_state: table('id', ['by_space', 'spaceId']), rogue_run: table('id'), rogue_run_member: table('identity', ['by_run', 'runId']),
    delve_run_state: table('runId'), delve_member: table('identity', ['by_run', 'runId']),
  };
  const run: Row = { id: 3n, spaceId: 50_003, seed: 7, roomNumber: 3, roomKind, theme, phase: 'combat', wave: 0 };
  db.rogue_run.insert(run); db.delve_run_state.insert({ runId: 3n, marks: '' });
  db.world_npc.insert({ id: GUARDIAN, displayName: 'The Guardian', kind: 'skeleton', health, x: 16 * T, y: 16.5 * T, homeX: 16 * T, homeY: 16 * T, spaceId: 50_003, chunkX: 1, chunkY: 1, facing: 'down', moving: false, wanderDirection: 'alert' });
  db.rogue_enemy_profile.insert({ npcId: GUARDIAN, runId: 3n, archetype: 'melee', maxHealth: 400, damage: 20, speedPermille: 900, wave: 0, rewardCurrency: 1, nextAttackTick: 0n });
  for (const [identity, x, y] of players) {
    db.player_position.insert({ identity, spaceId: 50_003, x: x * T, y: y * T }); db.player_stats.insert({ identity, healthCenti: 10_000, vigourCenti: 100 });
    db.rogue_run_member.insert({ identity, runId: 3n }); db.delve_member.insert({ identity, runId: 3n, awaySince: 0n, hurtTick: 0n });
  }
  const blocked = new Uint8Array(32 * 32); if (rock >= 0) for (let y = 0; y < 32; y += 1) blocked[y * 32 + rock] = 1;
  const collision = { width: 32, height: 32, blocked } as unknown as sim.CollisionMap, hurt: [string, number][] = [], ended: string[] = [];
  const services = {
    contentRegistry: () => registry, rogueNpcId: (_run: unknown, wave: number, slot: number) => GUARDIAN + BigInt(wave * 20 + slot), updateWorldNpc: (_ctx: unknown, row: Row) => { (db.world_npc['id'] as unknown as { update: (row: Row) => void }).update(row); },
    protectedInScene: () => false, noteFight: () => undefined, advancePlayerStats: (_ctx: unknown, identity: Identity) => db.player_stats.rows.get(text(identity))!,
    resolveDefendedPlayerHit: (_ctx: unknown, identity: Identity, _tick: bigint, _from: unknown, damageCenti: number) => { hurt.push([text(identity)[0]!, damageCenti]); return { damageCenti, vigourCenti: 100 }; },
    teleportPlayer: (_ctx: unknown, row: Row, spaceId: number, x: number, y: number) => { db.player_position.rows.set(text(row['identity']), { ...row, spaceId, x, y }); },
    bringRogueMemberHome: (_ctx: unknown, _run: unknown, member: Row) => { ended.push(`home:${text(member['identity'])[0]!}`); db.rogue_run_member.rows.delete(text(member['identity'])); db.delve_member.rows.delete(text(member['identity'])); },
    // The last one: the room and everybody in it are gone.
    finishRogueRun: () => { ended.push('over'); endDelveFight(ctx, 3n, GUARDIAN); db.world_npc.rows.clear(); db.rogue_enemy_profile.rows.clear(); db.enemy_attack.rows.clear(); },
  } as never;
  const ctx = { db } as never, npc = () => db.world_npc.rows.get(String(GUARDIAN)) as never, own = () => db.rogue_enemy_profile.rows.get(String(GUARDIAN)) as never;
  const step = (tick: number) => npc() === undefined ? null : stepDelveMoves(ctx, services, own(), { run: run as never, npc: npc(), tick: BigInt(tick), collision });
  const play = (from: number, to: number): string[] => { const seen: string[] = []; for (let tick = from; tick <= to; tick += 1) { step(tick); const now = db.enemy_attack.rows.get(String(GUARDIAN))?.['ability'] as string | undefined; if (now && now !== seen.at(-1)) seen.push(now); } return seen; };
  return { db, run, services, ctx, hurt, ended, step, play, npc: () => npc() as Row, own, takes: (damage: number, tick: number) => delveTakes(ctx, services, run as never, own(), damage, BigInt(tick)) };
}

describe('the guardians of the Delve', () => {
  it('have moves on every ground, warn long enough, and learn something when half beaten', () => {
    for (const theme of sim.DELVE_THEMES) {
      const guardian = sim.runtimeHearthEnemyDefinition(registry, `delve_guardian_${theme}`)!;
      expect(guardian, theme).not.toBeNull(); expect(guardian.rank).toBe('boss'); expect(guardian.phases).toHaveLength(2);
      const known = guardian.abilities!.map(id => registry.combatAbilities.get(id)!); expect(known.every(ability => ability !== undefined && ability.retired !== true), theme).toBe(true);
      for (const ability of known) if (ability.form !== 'self') expect(ability.windUpTicks, ability.id).toBeGreaterThanOrEqual(13);
      // What it learns is not what it could do from the beginning.
      const [first, second] = guardian.phases!; expect(second!.abilities.some(id => !first!.abilities.includes(id)), theme).toBe(true); expect(second!.enter).toEqual({ healthBelowPermille: 500 });
      expect(first!.abilities).toContain('combat_ability:delve_blow');
    }
  });

  it.each([...sim.DELVE_THEMES])('fight with several of them on the ground %s, and one who never moves is hurt', theme => {
    const f = hall({ theme, players: [[ada, 17.3, 16.5]] });
    f.db.player_stats.rows.set(text(ada), { identity: ada, healthCenti: 10_000_000, vigourCenti: 100 });
    const near = f.play(1, 700); f.db.player_position.rows.set(text(ada), { identity: ada, spaceId: 50_003, x: 20 * T, y: 16.5 * T });
    const far = f.play(701, 1_400);
    expect(new Set([...near, ...far]).size).toBeGreaterThanOrEqual(3); expect(f.hurt.length).toBeGreaterThan(8); expect(f.hurt.every(([, damage]) => damage > 0 && damage <= 2_800)).toBe(true);
  });

  it('show the blow first, so whoever steps back is not hit', () => {
    const f = hall(); expect(f.step(1)).toBe('acts'); expect(f.db.enemy_attack.rows.get(String(GUARDIAN))).toMatchObject({ ability: 'delve_blow', tellTicks: 15 });
    for (let tick = 2; tick < 16; tick += 1) f.step(tick);
    expect(f.hurt).toEqual([]); f.db.player_position.rows.set(text(ada), { identity: ada, spaceId: 50_003, x: 19 * T, y: 16.5 * T });
    for (let tick = 16; tick < 32; tick += 1) f.step(tick);
    expect(f.hurt).toEqual([]);
  });

  it('rise at half their Health, cannot be hurt while they do, and walk faster afterwards', () => {
    const f = hall({ health: 200 }); expect(delvePace(f.ctx, f.services, f.run as never, f.own())).toBe(800);
    f.db.world_npc.rows.set(String(GUARDIAN), { ...f.npc(), health: 199 }); expect(f.takes(50, 1)).toBe(50);
    expect(f.step(1)).toBe('acts'); expect(f.db.enemy_attack.rows.size).toBe(0); expect(f.takes(50, 2)).toBe(0); expect(f.takes(50, 24)).toBe(0); expect(f.takes(50, 25)).toBe(50);
    expect(delvePace(f.ctx, f.services, f.run as never, f.own())).toBe(1_300); expect(f.play(2, 40)[0]).toBe('delve_quake');
  });

  it('stand open after they ran into a wall', () => {
    const f = hall({ players: [[ada, 19.2, 16.5]], rock: 20 }); f.db.player_stats.rows.set(text(ada), { identity: ada, healthCenti: 10_000_000, vigourCenti: 100 });
    let tick = 1; while (f.npc()['wanderDirection'] !== 'stagger' && tick < 2_000) { f.step(tick); tick += 1; if (f.db.enemy_attack.rows.size === 0) f.db.world_npc.rows.set(String(GUARDIAN), { ...f.npc(), x: 16 * T, y: 16.5 * T }); }
    expect(f.npc()['wanderDirection']).toBe('stagger'); expect(f.takes(50, tick)).toBe(75); expect(f.takes(50, tick + 60)).toBe(50);
  });

  it('send one who falls home and go on against the others; with the last one the run ends and nothing of the fight is left', () => {
    const f = hall({ theme: 'caps', players: [[ada, 17.2, 16.5], [ben, 16.4, 17.5]] }); for (const one of [ada, ben]) f.db.player_stats.rows.set(text(one), { identity: one, healthCenti: 1_500, vigourCenti: 100 });
    f.db.player_stats.rows.set(text(ben), { identity: ben, healthCenti: 5_000, vigourCenti: 100 });
    let tick = 1; while (f.ended.length === 0 && tick < 600) { f.step(tick); tick += 1; }
    expect(f.ended).toEqual(['home:a']); expect(f.db.world_npc.rows.size).toBe(1);
    while (f.ended.length === 1 && tick < 3_000) { f.step(tick); tick += 1; }
    expect(f.ended).toEqual(['home:a', 'over']); expect([f.db.enemy_attack, f.db.enemy_fight, f.db.enemy_patch].map(rows => rows.rows.size)).toEqual([0, 0, 0]);
  });

  it('leave somebody alone whose connection is gone', () => {
    const f = hall(); f.db.delve_member.rows.set(text(ada), { identity: ada, runId: 3n, awaySince: 5n, hurtTick: 0n }); f.play(1, 400); expect(f.hurt).toEqual([]);
  });

  it('are the only ones with nothing but moves: elites and keepers have one trick beside their old way, others none', () => {
    const elite = hall({ roomKind: 'elite', players: [[ada, 18.2, 16.5]] }), trick = sim.delveTrick(registry, elite.run as never, 0)!;
    expect(trick.elite?.title).toMatch(/^[A-Z]/u); elite.db.world_npc.rows.set(String(GUARDIAN), { ...elite.npc(), health: 200 }); const seen = elite.play(1, 500); expect(new Set(seen).size).toBeLessThanOrEqual(1);
    const plain = hall({ roomKind: 'combat' }); expect(plain.step(1)).toBeNull(); expect(plain.db.enemy_fight.rows.size).toBe(0);
    const tricks = new Set(Array.from({ length: 60 }, (_, seed) => sim.delveTrick(registry, { seed, roomNumber: 2, roomKind: 'elite' }, 0)!.id)); expect(tricks.size).toBeGreaterThanOrEqual(4);
    // A run from before a release has no row of its own, and ends as it began.
    const old = hall(); old.db.delve_run_state.rows.clear(); expect(old.step(1)).toBeNull();
  });

  it('do not see who stands in mist', () => {
    const one = hall(), at = one.db.player_position.rows.get(text(ada))!;
    one.db.spell_state.insert({ id: 1n, subject: placeSubject('mist', at['spaceId'] as number, at as never), kind: 'veiled', spaceId: at['spaceId'], owner: ada, amount: 3 * T, since: 0n, until: 10_000n });
    one.play(1, 400); expect(one.db.enemy_attack.rows.size).toBe(0);
    const two = hall(); let began = false; for (let tick = 1; tick <= 400 && !began; tick += 1) { two.play(tick, tick); began = two.db.enemy_attack.rows.size > 0; } expect(began).toBe(true);
  });

  it('lend the abilities every table they ask for', () => {
    const source = readFileSync(new URL('./enemy-abilities.ts', import.meta.url), 'utf8'), lent = Object.keys(lentTables(hall().db as never));
    for (const [, name] of source.matchAll(/\bdb\.([a-z_]+)/gu)) expect(lent, name).toContain(name);
    // A rule of another module gets what it asks for as well, and still sees the enemies of the run as members of a camp.
    const db = { ...hall().db, player_cover: { of: 'the world' } }, view = lentTables(db as never) as unknown as Record<string, unknown>;
    expect(view['player_cover']).toBe(db.player_cover); expect(view['outdoor_enemy_profile']).not.toBe((db as Record<string, unknown>)['outdoor_enemy_profile']);
  });
});
