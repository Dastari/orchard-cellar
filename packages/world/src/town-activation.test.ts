import { expect, it, vi } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, hearthInteriorCollision, runtimeHearthInteriorForSpace } from '@orchard/sim';
import { staffedTownCandidate, townKey, type TownPackage } from '@orchard/sim/living/towns';
import { listedHouses } from '../../sim/src/listed-houses.fixture.js';
import type { WorldReducerContext } from './index.js';
import * as navigation from './resident-route.js';
import { residentRoster } from './residents.js';
import { activeTownRoster, changeTownActivation } from './town-activation.js';
import { tickTownResidents, townServiceWorker } from './town-authority.js';
import { publishTown } from './town-publication.js';

const target = 'east';
const request = { target, action: 'activate', revision: 1, expectedGeneration: 0 };
const runtimeId = '999991';
function fixture() {
  const base = listedHouses().registry;
  const actor = base.npcs.get('npc:willow_furnisher')!;
  const npcs = new Map(base.npcs);
  npcs.set('npc:guest', { ...actor, id: 'npc:guest', runtimeId });
  // Every bed in the shop belongs to someone, so the guest gets a spare one in the bedroom corner.
  const shop = base.spaces.get('space:willow_furnisher')!;
  const [kind, rooms, furniture, posts] = shop.hearthInterior!;
  const owned = runtimeHearthInteriorForSpace(base, shop.spaceId)!.furniture;
  const spare = furniture!.split(';')[owned.findIndex((f) => f.kind.endsWith('_bed'))]!.slice(0, 2);
  const at = [15, 16].map((n) => n.toString(36)).join('');
  const spaces = new Map(base.spaces);
  spaces.set(shop.id, { ...shop, hearthInterior: [kind, rooms, `${furniture};${spare}${at}`, posts] as NonNullable<typeof shop.hearthInterior> });
  const registry = { ...base, npcs, spaces };
  const pkg: TownPackage = staffedTownCandidate(registry);
  const town = pkg.towns[0]!;
  pkg.towns = [town];
  town.id = target;
  town.residents = [{ ...town.residents[0]!, runtimeId }];
  town.shifts = [{ ...town.shifts[0]!, resident: runtimeId, relief: [], role: 'cook' }];
  const space = registry.spaces.get('space:willow_furnisher')!;
  const [enter, exit] = space.portals!;
  const spaceId = space.spaceId;
  town.routes = [
    { id: 'door', from: 'door', to: 'inn', enterPortal: enter!.runtimeId, exitPortal: exit!.runtimeId },
  ];
  town.sites = [
    { id: 'door', spaceId: 0, tileX: enter!.fromTileX, tileY: enter!.fromTileY },
    { id: 'inn', spaceId, tileX: enter!.toTileX, tileY: enter!.toTileY },
    { id: 'kitchen', spaceId, tileX: 16, tileY: 22 },
  ];
  const bed = runtimeHearthInteriorForSpace(registry, spaceId)!.furniture.at(-1)!;
  town.rooms = [{ ...town.rooms[0]!, bed: bed.id }];
  const staged = { town: target, revision: 1, raw: '' };
  publishTown(target, JSON.stringify({ ...pkg, expectedRevision: null }), {
    authorized: () => true,
    snapshot: () => ({ registry, heads: [] }),
    compareAndSwap: (_id, _expected, _revision, raw) => {
      staged.raw = raw;
      return true;
    },
  });
  return { registry, actor, tx: { authorized: true, current: null, staged, payroll: null } };
}

it('pins exact staged bytes through edits, cold restart, emergency stop and resume', () => {
  const { registry, tx } = fixture();
  expect(() => changeTownActivation(registry, request, { ...tx, authorized: false })).toThrow(/Unauthorized/);
  expect(() => changeTownActivation(registry, { ...request, revision: 2 }, tx)).toThrow(/Stale/);
  const current = changeTownActivation(registry, request, tx);
  const stale = { ...registry, contentHash: 'changed' };
  expect(() => changeTownActivation(stale, request, tx)).toThrow(/Stale/);
  expect(activeTownRoster(stale, current)).toBeUndefined();
  expect(() => changeTownActivation(registry, request, { ...tx, current })).toThrow(/generation/);
  tx.staged.raw = 'corrupted edit';
  expect(activeTownRoster({ ...registry }, JSON.parse(JSON.stringify(current)))?.[0]?.town.id).toBe(target);
  expect(activeTownRoster(registry, { ...current, raw: 'broken' })).toBeUndefined();
  const stopped = changeTownActivation(
    stale,
    { ...request, action: 'deactivate', expectedGeneration: 1 },
    { ...tx, current },
  );
  expect(activeTownRoster(registry, stopped)).toBeUndefined();
  const resume = { ...request, action: 'resume', expectedGeneration: 2 };
  expect(() =>
    changeTownActivation(registry, resume, {
      ...tx,
      current: stopped,
      payroll: { town: target, state: '{}' },
    }),
  ).toThrow(/migration/);
  expect(changeTownActivation(registry, resume, { ...tx, current: stopped })).toEqual({
    ...current,
    generation: 3,
  });
});

it('refuses default writers, beds, stations and mismatched stored metadata', () => {
  const { registry, actor, tx } = fixture();
  const plan = JSON.parse(tx.staged.raw);
  const town = plan.towns[0];
  const activate = () =>
    changeTownActivation(registry, request, { ...tx, staged: { ...tx.staged, raw: JSON.stringify(plan) } });
  town.residents[0].runtimeId = town.shifts[0].resident = actor.runtimeId;
  expect(activate).toThrow(/writer/);
  town.residents[0].runtimeId = town.shifts[0].resident = runtimeId;
  const room = town.rooms[0];
  const bed = room.bed;
  room.bed = residentRoster(registry)
    .find((p) => p.definition === actor.id)!
    .home!.id.split('/')[1];
  expect(activate).toThrow(/bed/);
  room.bed = bed;
  Object.assign(town.sites[2], actor.home);
  expect(activate).toThrow(/station/);
  plan.expectedRevision++;
  expect(activate).toThrow(/Inconsistent/);
});

it('runs both kitchens once, keeping payroll, staffing hooks and shared role lookups local', () => {
  const { registry, tx } = fixture();
  const current = changeTownActivation(registry, request, tx);
  const compiled = activeTownRoster(registry, current)!;
  const job = compiled[0]!.jobs[0]!;
  // Willowharbour's cook now works 07:00-21:00 with a midday break at 14:00-14:30;
  // sample at 14:30 so both kitchens are simultaneously on duty.
  const time = BigInt(job.job.start + Math.round(AUTHORITY_TICKS_PER_DAY / 48));
  const cook = residentRoster(registry).find((p) => p.role === 'cook')!;
  const extra = BigInt(runtimeId);
  const actors = new Map(
    [cook, { id: extra, post: job.post }].map((p) => [
      p.id,
      { ...p.post, id: p.id, health: 100, moving: false, facing: 'down', wanderDirection: 'idle' },
    ]),
  );
  const routines = new Map();
  const save = vi.fn((row) => routines.set(row.key, row));
  const pay = vi.fn();
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => actors.get(id) } },
      active_dialogue: { by_npc: { filter: () => [] } },
      resident_routine: { role: { find: () => null } },
      town_routine: { key: { find: (key: string) => routines.get(key), update: save }, insert: save },
      town_payroll: { town: { find: () => pay.mock.calls[0]?.[0], update: pay }, insert: pay },
    },
  } as unknown as WorldReducerContext;
  const staffing = vi.fn();
  const write = vi.fn((row) => actors.set(row.id, row));
  function dispatch(at = time) {
    return tickTownResidents(
      ctx,
      registry,
      at,
      at,
      (space) => hearthInteriorCollision(registry, space),
      write,
      true,
      activeTownRoster({ ...registry }, current),
      { staffing },
      'additional',
    );
  }
  expect(dispatch()).toEqual(new Set([...residentRoster(registry).map((p) => p.id), extra]));
  expect(residentRoster(registry)).toHaveLength(16);
  expect(townServiceWorker(ctx, registry, 'cook', time, compiled)).toBe(cook.id);
  expect(townServiceWorker(ctx, registry, 'cook', time, compiled, target)).toBe(extra);
  expect(staffing.mock.calls.map(([e]) => e.npcId)).toEqual([cook.id]);
  dispatch();
  expect(save).toHaveBeenCalledTimes(2);
  expect(write).toHaveBeenCalledTimes(2);
  expect(pay).toHaveBeenCalledTimes(1);
  expect(pay.mock.calls[0]![0].town).toBe(target);
  expect(JSON.parse(pay.mock.calls[0]![0].state).jobs[0]).toMatchObject({
    ticks: 1,
    worker: townKey(target, 'resident', runtimeId),
  });

  // Both workers need fresh routes on the same tick. The other town gets
  // first choice on the next tick, while the first follows its saved path.
  // Start off the portal landing at (16, 26), where a worker can step
  // clear of the doorway without consuming the route budget.
  for (const npc of actors.values())
    Object.assign(npc, navigation.site(npc.spaceId, 16, 25), { wanderDirection: 'idle' });
  const search = vi.spyOn(navigation, 'route');
  try {
    dispatch(time + 1n);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]![1]).toMatchObject({ id: extra });
    expect(actors.get(extra)).toMatchObject({ moving: true, wanderDirection: 'walking' });
    expect(actors.get(cook.id)).toMatchObject({ moving: false, wanderDirection: 'waiting' });
    dispatch(time + 2n);
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1]![1]).toMatchObject({ id: cook.id });
    for (const npc of actors.values())
      expect(npc).toMatchObject({ moving: true, wanderDirection: 'walking' });
  } finally {
    search.mockRestore();
  }
});
