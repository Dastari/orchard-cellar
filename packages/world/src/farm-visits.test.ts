vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { farmVisitRules } from '@orchard/sim/farm-visits';
import { characterOf } from './account-characters.js';
import { answerVisitor, chooseFarmWay, forgetVisit, knockAtFarm, mayEnterFarm, ownFarmVisitRows } from './farm-visits.js';
import type { WorldReducerContext } from './index.js';

const registry = bootstrapContentRegistry(), rules = farmVisitRules(registry)!;
const who = (number: bigint) => new Identity((0xc200n << 240n) + number);
const OWNER = who(1n), ANN = who(2n), BEN = who(3n), ANNS_SECOND = characterOf(ANN, 1);
type Row = Record<string, unknown>;
function world() {
  const visits = new Map<unknown, Row>(), homes = new Map<unknown, Row>([[7, { spaceId: 7, owner: OWNER, gateOpen: false, friendsWelcome: true }], [8, { spaceId: 8, owner: BEN, gateOpen: false, friendsWelcome: true }]]);
  let tick = 100n;
  const same = (row: Row, key: string, value: Identity) => (row[key] as Identity).isEqual(value);
  const db = {
    world_clock: { id: { find: () => ({ authorityTick: tick }) } },
    homestead: { spaceId: { find: (id: number) => homes.get(id) ?? null, update: (row: Row) => { homes.set(row['spaceId'], row); } }, by_owner: { filter: (owner: Identity) => [...homes.values()].filter((row) => same(row, 'owner', owner)) } },
    farm_visit: { insert: (row: Row) => { if (visits.has(row['id'])) throw new Error('twice'); visits.set(row['id'], row); }, id: { find: (id: string) => visits.get(id) ?? null, update: (row: Row) => { visits.set(row['id'], row); }, delete: (id: string) => visits.delete(id) },
      by_space: { filter: (spaceId: number) => [...visits.values()].filter((row) => row['spaceId'] === spaceId) }, by_account: { filter: (account: Identity) => [...visits.values()].filter((row) => same(row, 'account', account)) } },
  };
  const as = (sender: WorldReducerContext['sender']) => ({ db, sender }) as unknown as WorldReducerContext, home = (id = 7) => homes.get(id) as never as Parameters<typeof knockAtFarm>[2];
  const comes = (visitor: WorldReducerContext['sender'], role: string | null = null) => mayEnterFarm(as(visitor), home(), visitor, role, role !== null);
  return { as, home, visits, comes, wait: (ticks: number) => { tick += BigInt(ticks); } };
}

describe('somebody at the gate', () => {
  it('knocks, is let in for a while, and stands outside again afterwards', () => {
    const { as, home, comes, wait } = world();
    expect(comes(ANN)).toBe(false); knockAtFarm(as(ANN), registry, home(), 'Ann', true); expect(comes(ANN)).toBe(false);
    answerVisitor(as(OWNER), registry, home(), ANN, 'visit'); expect(comes(ANN)).toBe(true); expect(comes(BEN)).toBe(false);
    wait(rules.visitTicks); expect(comes(ANN)).toBe(false);
  });
  it('knocks in vain when nobody is at home, twice, or on a day that is not the day', () => {
    const { as, home, comes, wait } = world(), knock = (hears = true) => () => { knockAtFarm(as(ANN), registry, home(), 'Ann', hears); };
    expect(knock(false)).toThrow('farm_nobody_home'); knock()(); expect(knock()).toThrow('farm_already_knocked');
    answerVisitor(as(OWNER), registry, home(), ANN, 'no'); expect(knock()).toThrow('farm_not_today'); expect(comes(ANN)).toBe(false);
    wait(rules.refusedTicks); expect(knock()).not.toThrow();
  });
  it('is answered only while they stand there, and only those who asked', () => {
    const { as, home, wait } = world(); knockAtFarm(as(ANN), registry, home(), 'Ann', true);
    expect(() => { answerVisitor(as(OWNER), registry, home(), BEN, 'visit'); }).toThrow('farm_visitor_gone');
    wait(rules.heardTicks); expect(() => { answerVisitor(as(OWNER), registry, home(), ANN, 'visit'); }).toThrow('farm_visitor_gone');
  });
  it('ends a visit when the farmer shows somebody out', () => {
    const { as, home, comes } = world(); knockAtFarm(as(ANN), registry, home(), 'Ann', true); answerVisitor(as(OWNER), registry, home(), ANN, 'visit');
    forgetVisit(as(OWNER), home(), ANN); expect(comes(ANN)).toBe(false);
  });
  it('asks and lets in a person, whichever of their characters they play', () => {
    const { as, home, comes } = world(); knockAtFarm(as(ANNS_SECOND), registry, home(), 'Ann the Second', true);
    expect(() => { knockAtFarm(as(ANN), registry, home(), 'Ann', true); }).toThrow('farm_already_knocked');
    answerVisitor(as(OWNER), registry, home(), ANN, 'visit'); expect([comes(ANN), comes(ANNS_SECOND), comes(BEN)]).toEqual([true, true, false]);
  });
  it('sweeps away old visits with every knock', () => {
    const { as, home, visits, wait } = world(); knockAtFarm(as(ANN), registry, home(), 'Ann', true); wait(rules.heardTicks); knockAtFarm(as(BEN), registry, home(), 'Ben', true);
    expect([...visits.values()].map(({ name }) => name)).toEqual(['Ben']);
  });
});
describe('the ways of a farm', () => {
  it('shut guests out only when the farmer chooses that, and never those who work there', () => {
    const { as, home, comes } = world(); expect([comes(ANN, 'guest'), comes(ANN, 'worker')]).toEqual([true, true]);
    chooseFarmWay(as(OWNER), home(), 'mine'); expect([comes(ANN, 'guest'), comes(ANN, 'worker')]).toEqual([false, true]);
    chooseFarmWay(as(OWNER), home(), 'everybody'); expect(comes(BEN)).toBe(true);
  });
  it('shows a knock to the farmer and to whoever knocked, and to nobody else', () => {
    const { as, home } = world(); knockAtFarm(as(ANN), registry, home(), 'Ann', true);
    expect([OWNER, ANN, BEN].map((sender) => ownFarmVisitRows(as(sender)).length)).toEqual([1, 1, 0]);
  });
});
describe('the reducers of visits', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  const reducer = (name: string) => { const at = source.indexOf(`export const ${name} =`); expect(at, name).toBeGreaterThan(0); return source.slice(at, source.indexOf('\n});', at)); };
  it('ask who somebody is before anything else, and where they stand', () => {
    for (const name of ['knockAtHomestead', 'answerFarmVisitor', 'chooseFarmVisitors']) expect(reducer(name).indexOf('requireAuthorizedSender(')).toBeLessThan(reducer(name).indexOf('ctx.db.player_position') > 0 ? reducer(name).indexOf('ctx.db.player_position') : Infinity);
    expect(reducer('knockAtHomestead')).toContain("'farm_out_of_range'"); expect(reducer('chooseFarmVisitors')).toContain("'homestead_gate_owner_only'");
    // Only the farm of whoever answers is looked at, so nobody opens the farm of somebody else.
    expect(reducer('answerFarmVisitor')).toContain('homesteadForOwner(ctx, ctx.sender)');
  });
  it('keep both ways into a farm behind the same question', () => {
    expect(reducer('enterFarm')).toContain('farmLetsIn(ctx, home, ctx.sender)');
    expect(source.slice(source.indexOf('function usePortalRow('), source.indexOf('export const enterFarm ='))).toContain('farmLetsIn(ctx, destinationHomestead, position.identity)');
  });
});
