import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, statusBalance } from '@orchard/sim';
vi.mock('spacetimedb/server', () => ({ table: () => ({}), t: new Proxy({}, { get: () => () => ({ primaryKey: () => ({}) }) }) }));
import { giveAntidote, clearStatuses, giveEnemyStatus, givePlayerStatus, isRooted, statusesOf, stepStatuses } from './combat-status.js';
import { enemyPace } from './spell-state.js';

type Row = Record<string, unknown>;
const registry = bootstrapContentRegistry(), balance = statusBalance(registry), who = Identity.fromString('a'.repeat(64));
function world() {
  const rows = new Map<string, Row>(), save = (row: Row) => { rows.set(row.id as string, row); return row; };
  const db = { spell_state: { id: { find: (id: string) => rows.get(id) ?? null, update: save, delete: (id: string) => rows.delete(id) }, insert: save, iter: () => rows.values() } };
  const player = { identity: who, spaceId: 0, x: 0, y: 0 }, by = (tick: bigint, blowCenti = 1000) => ({ from: { x: -100, y: 0 }, blowCenti, owner: who, tick });
  const give = (kind: string, ticks: number, tick: bigint, blow?: number) => givePlayerStatus({ db } as never, registry, player, { kind, ticks } as never, by(tick, blow));
  return { db: db as never, rows, player, by, give, has: (tick: bigint, spaceId = 0) => statusesOf(db as never, { identity: who, spaceId }, tick).map(({ kind, amount }) => [kind, amount]) };
}
const npc = { id: 5n, spaceId: 0, x: 0, y: 0 } as never, plain = { strong: false, behavior: { engine: 'pursue' } } as const;

describe('a status', () => {
  it('ends harmful statuses and turns away poison for ten seconds without stacking', () => {
    const f = world();
    f.give('poisoned', 500, 10n); f.give('burning', 500, 10n); f.give('slowed', 500, 10n); f.give('chilled', 500, 10n);
    const treat = (tick: bigint) => giveAntidote({ db: f.db } as never, who, 0, tick);
    expect(treat(20n)).toBe(true);
    expect(f.has(21n)).toEqual([['chilled', balance.chilled]]);
    expect(treat(30n)).toBe(false);
    expect(f.give('poisoned', 100, 219n)).toBe(false);
    expect(f.give('poisoned', 100, 220n)).toBe(true);
  });
  it('lasts its time, in the place where it was given', () => {
    const f = world(); f.give('burning', 60, 100n);
    expect(f.has(159n)).toEqual([['burning', balance.burning]]); expect(f.has(160n)).toEqual([]); expect(f.has(120n, 3)).toEqual([]);
  });
  it('does not add up: the longer and the stronger of the two stays', () => {
    const f = world(); f.give('poisoned', 100, 100n, 2000); f.give('poisoned', 20, 110n, 1000);
    expect(f.has(190n)).toEqual([['poisoned', balance.poisoned * 2]]); expect(f.rows.size).toBe(1);
  });
  it('holds nobody twice in a row, neither by roots nor by fear', () => {
    const f = world(); expect(f.give('rooted', 40, 100n)).toBe(true); expect(isRooted(f.db, f.player, 139n)).toBe(true);
    expect(f.give('afraid', 20, 141n)).toBe(false); expect(f.give('rooted', 40, 339n)).toBe(false); expect(f.give('slowed', 40, 141n)).toBe(true);
    expect(f.give('afraid', 20, 340n)).toBe(true); expect(f.has(341n)).toEqual([['afraid', 2]]);
  });
  it('is shorter and weaker for clothes against it, and only for those', () => {
    const f = world(), worn = (kind: string, share: Record<string, number>) => { f.rows.clear(); givePlayerStatus({ db: f.db } as never, registry, f.player, { kind, ticks: 100 } as never, { ...f.by(100n), resistBp: against => share[against] ?? 0 }); return f.has(100n)[0]![1] as number; };
    expect(worn('burning', { heatResist: 5_000 })).toBe(Math.ceil(balance.burning / 2)); expect(f.has(149n)).toHaveLength(1); expect(f.has(150n)).toEqual([]);
    expect(worn('poisoned', { poisonResist: 9_999 })).toBe(Math.ceil(balance.poisoned / 4)); expect(f.has(124n)).toHaveLength(1); expect(f.has(125n)).toEqual([]);
    expect(worn('chilled', { heatResist: 5_000, poisonResist: 5_000 })).toBe(balance.chilled); expect(f.has(199n)).toHaveLength(1);
    worn('rooted', { coldResist: 7_500, heatResist: 7_500, poisonResist: 7_500 }); expect(isRooted(f.db, f.player, 199n)).toBe(true);
  });
  it('is gone after a knockout', () => { const f = world(); f.give('rooted', 40, 100n); f.give('burning', 40, 100n); clearStatuses(f.db, who); expect(f.rows.size).toBe(0); });
  it('of an enemy gives way to what its row resists, and the great are never held', () => {
    const f = world(), give = (kind: string, more: object = {}) => giveEnemyStatus({ db: f.db } as never, registry, npc, { ...plain, ...more } as never, { kind, ticks: 100 } as never, f.by(100n));
    expect(give('burning', { resist: { burning: 1000 } })).toBe(false); expect(give('rooted', { rank: 'boss' })).toBe(false); expect(f.rows.size).toBe(0);
    give('chilled', { resist: { chilled: 500 } }); expect([enemyPace(f.db, 5n, 149n), enemyPace(f.db, 5n, 150n)]).toEqual([100 - balance.chilled, 100]);
    give('rooted'); expect(enemyPace(f.db, 5n, 120n)).toBe(0);
  });
  it('burns once a second whoever has it, and water puts it out', () => {
    const f = world(), hurt: unknown[] = [], services = { hurtPlayer: (id: Identity, _space: number, damage: number, least: number, still: boolean) => hurt.push([id.isEqual(who), damage, least, still]), hurtEnemy: (id: bigint, _by: Identity, damage: number) => hurt.push([id, damage]) };
    const run = (from: bigint, to: bigint) => { for (let tick = from; tick <= to; tick++) stepStatuses({ db: f.db } as never, tick, services as never); };
    f.give('burning', 50, 100n); giveEnemyStatus({ db: f.db } as never, registry, npc, plain as never, { kind: 'poisoned', ticks: 30 }, f.by(100n, 2000));
    run(101n, 200n); expect(hurt).toEqual([[true, balance.burning, 100, false], [5n, balance.poisoned * 2], [true, balance.burning, 100, false]]);
    hurt.length = 0; f.give('burning', 100, 200n); f.rows.set('wet', { id: `player:${who.toHexString()}|wet`, kind: 'wet', until: 400n, subject: 'x' }); f.rows.set(`player:${who.toHexString()}|wet`, f.rows.get('wet')!);
    run(201n, 300n); expect(hurt).toEqual([]);
  });
});
