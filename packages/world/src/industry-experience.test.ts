import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, characterIdentity } from '@orchard/sim';
import { bootstrapMachineCatalogue, type Works } from '@orchard/sim/automation';
import type { ContainerSnapshot } from '@orchard/sim/item-containers';
import type { WorldReducerContext } from './index.js';
import {
  creditBuiltMachines, creditMade, engineerBoostReady, industrySkills, machineCharacter, placeableIsMachine, refreshWorkshopSkills,
  spendEngineerBoost, stationFireRates, withSkills, workshopMachineCounts, type IndustryDependencies,
} from './industry-experience.js';
import { applyWorkshopCommand, loadWorkshop, stepWorkshop, type WorkshopPlayer } from './workshop.js';

const registry = bootstrapContentRegistry();
const machines = bootstrapMachineCatalogue();
const account = new Identity(0xc200n << 240n | 7n), second = new Identity(characterIdentity(account.__identity__, 1));
const DAY = 1_728_000n;

/** The rows the module needs, and a workshop that writes to them like the world does. */
function world() {
  const industry = new Map<string, { identity: Identity; machineKinds: string[]; boostTick: bigint | undefined }>();
  const deleted = new Set<string>();
  const earned = new Map<string, bigint>();
  const ranks = new Map<string, Record<string, number>>();
  let tick = 1n, played = account;
  const save = (row: { identity: Identity; machineKinds: string[]; boostTick: bigint | undefined }) => industry.set(row.identity.toHexString(), row);
  const ctx = { db: {
    world_clock: { id: { find: () => ({ authorityTick: tick }) } },
    // The first character of an account may have no row, and a deleted one keeps its own.
    account_character: { identity: { find: (id: Identity) => (id.isEqual(account) && !deleted.has(id.toHexString()) ? null
      : { deletedAt: deleted.has(id.toHexString()) ? {} : undefined }) } },
    account_active_character: { account: { find: () => ({ identity: played }) } },
    player_industry: { identity: { find: (id: Identity) => industry.get(id.toHexString()) ?? null, update: save }, insert: save },
    workshop: { spaceId: { find: (id: number) => (id === 1 ? store.row : null) } },
  } } as unknown as WorldReducerContext;
  const deps: IndustryDependencies = {
    contentRegistry: () => registry,
    ranks: (_ctx, identity) => ranks.get(identity.toHexString()) ?? {},
    grantSkillExperience: (_ctx, identity, track, amount) => {
      expect(track).toBe('industry');
      earned.set(identity.toHexString(), (earned.get(identity.toHexString()) ?? 0n) + amount);
    },
  };
  let bag: ContainerSnapshot = { id: 'bag', capacity: 6, slots: [
    { itemKind: 'wood', quantity: 90 }, { itemKind: 'plank', quantity: 90 }, { itemKind: 'iron_bar', quantity: 90 }, null, null, null] };
  let worker = account, number = 0;
  const claim = { owner: 'a', type: 'plot' as const, id: '1' };
  const store: WorkshopPlayer = {
    claim, spaceId: 1, tick, row: null, machines,
    site: { actor: 'a', automated: true, loaded: () => true, reachable: () => true, claim: () => claim,
      terrain: ({ tileX }) => (tileX === 0 ? 'water' : 'floor') },
    trained: (works) => withSkills(works, worker, industrySkills(deps, ctx, worker)),
    loadCarried: () => bag,
    commit(row, _works, after, news) {
      store.row = row;
      if (after) bag = after;
      if (news) creditMade(deps, ctx, account, news.made);
      if (news?.boosted) spendEngineerBoost(ctx, worker);
      creditBuiltMachines(deps, ctx, worker, (news?.placed ?? []).filter((kind) => workshopMachineCounts(machines, kind)));
    },
  };
  const at = (next: bigint) => { tick = next; store.tick = next; };
  const works = (): Works => loadWorkshop(store);
  return {
    ctx, deps, store, ranks, works, at, deleted, industry,
    play(identity: Identity, as: number) { worker = identity; number = as; played = identity; },
    send(op: string, fields: object = {}) {
      store.site.character = number;
      store.site.boostReady = engineerBoostReady(ctx, worker);
      return applyWorkshopCommand(store, JSON.stringify({ op, revision: works().revision, ...fields }));
    },
    earned: (identity: Identity) => earned.get(identity.toHexString()) ?? 0n,
    learned: () => refreshWorkshopSkills(deps, ctx, worker, [1, 9], () => store),
  };
}
function mill(w: ReturnType<typeof world>, wood = 6) {
  w.send('place', { kind: 'waterwheel', tileX: 1, tileY: 0, direction: 'east' });
  w.send('place', { kind: 'mill', tileX: 2, tileY: 0, direction: 'east' });
  w.send('deposit', { id: 2, kind: 'wood', count: wood });
}

describe('industry experience', () => {
  it('pays for goods and for the first machine of each kind, never for running time', () => {
    const w = world();
    mill(w);
    expect(w.earned(account)).toBe(200n);
    w.send('place', { kind: 'mill', tileX: 4, tileY: 0, direction: 'east' });
    w.send('place', { kind: 'belt_straight', tileX: 6, tileY: 0, direction: 'east' });
    expect(w.earned(account)).toBe(200n);
    w.send('remove', { id: 4 });
    w.send('place', { kind: 'mill', tileX: 4, tileY: 0, direction: 'east' });
    expect(w.earned(account)).toBe(200n);
    while (!w.store.row!.sleeping) { w.at(w.store.tick + 2n); stepWorkshop(w.store); }
    expect(w.works().machines[1]!.input).toEqual([]);
    expect(w.earned(account)).toBe(206n);
    w.at(w.store.tick + 5_000n);
    stepWorkshop(w.store, true);
    expect(w.earned(account)).toBe(206n);
  });

  it.each([['the next look', 50_000], ['a command', 0]] as const)('counts goods made while nobody was there once, settled by %s', (_name, budget) => {
    const w = world();
    mill(w);
    w.at(3_000n);
    if (budget > 0) while (Number(w.store.row!.lastTick) < 2_999 && !w.store.row!.sleeping) stepWorkshop(w.store, false, 5);
    w.send('withdraw', { id: 2, kind: 'plank', count: 4 });
    expect(w.works().machines[1]!.input).toEqual([]);
    expect(w.earned(account)).toBe(206n);
    w.send('withdraw', { id: 2, kind: 'plank', count: 4 });
    stepWorkshop(w.store, true);
    expect(w.earned(account)).toBe(206n);
  });

  it('credits the character who built the machine, with that character’s skills, and the one being played when they are deleted', () => {
    const w = world();
    w.play(second, 1);
    mill(w);
    expect(w.works().machines.map(({ by }) => by)).toEqual([1, 1]);
    w.play(account, 0);
    w.at(3_000n);
    stepWorkshop(w.store);
    expect(w.earned(second)).toBe(206n);
    expect(w.earned(account)).toBe(0n);
    expect(machineCharacter(w.ctx.db, second).isEqual(second)).toBe(true);
    w.deleted.add(second.toHexString());
    w.send('deposit', { id: 2, kind: 'wood', count: 2 });
    w.at(6_000n);
    stepWorkshop(w.store);
    expect(w.earned(account)).toBe(2n);
  });

  it('keeps the machines, skills and bonuses of two characters of one account apart in one workshop', () => {
    const w = world();
    w.ranks.set(account.toHexString(), { ind_gears: 1 });
    w.ranks.set(second.toHexString(), { ind_wind: 3 });
    mill(w);
    w.play(second, 1);
    w.send('place', { kind: 'mill', tileX: 4, tileY: 0, direction: 'east' });
    // The first mill is new to the second character, who also loads the mill of the first one.
    expect([w.earned(account), w.earned(second)]).toEqual([200n, 100n]);
    expect(w.works().skills).toEqual({ 0: { gears: 1 }, 1: { wind: 3 } });
    w.at(3_000n);
    stepWorkshop(w.store);
    expect([w.earned(account), w.earned(second)]).toEqual([206n, 100n]);
  });

  it('gives a workshop new skills when they are learned and takes them back when the tree is reset', () => {
    const w = world();
    mill(w);
    expect(w.works().skills).toBeUndefined();
    w.ranks.set(account.toHexString(), { ind_wind: 1, ind_gears: 3, ind_cooper: 2 });
    w.at(21n);
    w.learned();
    expect(w.works().skills).toEqual({ 0: { wind: 1, gears: 3 } });
    const before = w.works();
    w.ranks.clear();
    w.learned();
    expect(w.works().skills).toBeUndefined();
    expect(w.works().machines).toEqual(before.machines);
    // Nothing to do for somebody without any.
    const row = w.store.row;
    w.learned();
    expect(w.store.row).toBe(row);
  });

  it('wakes a sleeping workshop with new skills without making up the time it slept', () => {
    const w = world();
    w.send('place', { kind: 'waterwheel', tileX: 1, tileY: 0, direction: 'east' });
    w.at(11n);
    stepWorkshop(w.store);
    expect(w.store.row!.sleeping).toBe(true);
    w.ranks.set(account.toHexString(), { ind_wind: 1 });
    w.at(90_000n);
    w.learned();
    expect(w.works()).toMatchObject({ tick: 90_000, skills: { 0: { wind: 1 } } });
    expect(w.store.row!.sleeping).toBe(false);
  });

  it('lets a Master Engineer speed one machine up once a day', () => {
    const w = world();
    mill(w, 30);
    expect(() => w.send('boost', { id: 2 })).toThrow('engineer_untrained');
    w.ranks.set(account.toHexString(), { ind_engineer: 1 });
    w.send('boost', { id: 2 });
    expect(w.works().machines[1]!.boostUntil).toBe(12_001);
    w.at(100n);
    expect(() => w.send('boost', { id: 2 })).toThrow('engineer_used_today');
    w.at(DAY + 1n);
    expect(engineerBoostReady(w.ctx, account)).toBe(true);
    // The kinds that were built stay known.
    expect(w.industry.get(account.toHexString())?.machineKinds).toEqual(['waterwheel', 'mill']);
  });

  it('knows furnaces and presses as machines, and gives fires the rates of their owner', () => {
    expect(['object:furnace', 'object:fruit_press', 'object:campfire', 'object:barrel', 'object:chest']
      .filter((id) => registry.objects.has(id) && placeableIsMachine(registry, { definitionId: id, kind: id.slice(7) })))
      .toEqual(['object:furnace', 'object:fruit_press']);
    const w = world();
    w.ranks.set(account.toHexString(), { ind_bellows: 3, ind_stoker: 5 });
    expect(stationFireRates(w.deps, w.ctx, 'furnace', account)).toEqual({ speedPermille: 1120, fuelPermille: 1200 });
    expect(stationFireRates(w.deps, w.ctx, 'campfire', account)).toEqual({ speedPermille: 1000, fuelPermille: 1200 });
    expect(stationFireRates(w.deps, w.ctx, 'furnace', second)).toEqual({ speedPermille: 1000, fuelPermille: 1000 });
    expect(stationFireRates(w.deps, w.ctx, 'furnace', undefined)).toBeUndefined();
  });
});
