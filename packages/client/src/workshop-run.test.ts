import { expect, it } from 'vitest';
import type { ContainerSnapshot } from '@orchard/sim/item-containers';
import { bootstrapMachineCatalogue } from '@orchard/sim/automation';
import { applyWorkshopCommand, loadWorkshop, workshopSite, type WorkshopPlayer } from '../../world/src/workshop.js';
import { Workshop } from './workshop.js';
import { workshopWire } from './industry.js';

const tile = (tileX: number, tileY: number) => ({
  spaceId: 10002,
  tileX,
  tileY,
});
const start = tile(1, 10),
  end = tile(3, 12);
function fixture(wood = 6, blocked = false) {
  let bag: ContainerSnapshot = {
    id: 'carried',
    capacity: 1,
    slots: [{ itemKind: 'wood', quantity: wood }],
  };
  const claim = { owner: 'owner', type: 'plot' as const, id: 'private' };
  const sent: string[] = [];
  const store: WorkshopPlayer = {
    claim,
    spaceId: start.spaceId,
    tick: 1n,
    row: null,
    machines: bootstrapMachineCatalogue(),
    site: {
      actor: claim.owner,
      automated: true,
      loaded: () => true,
      reachable: () => true,
      claim: () => claim,
      terrain: (t) => (blocked && t.tileY === 12 ? 'blocked' : 'floor'),
    },
    loadCarried: () => bag,
    commit(row, _, inventory) {
      store.row = row;
      if (inventory) bag = inventory;
    },
  };
  const works = () => loadWorkshop(store);
  const c = new Workshop(
    () => ({
      works: works(),
      site: workshopSite(store),
      selected: null,
      available: () => bag.slots[0]?.quantity ?? 0,
    }),
    (cmd, rev) => {
      const json = workshopWire(cmd, rev);
      sent.push(json);
      applyWorkshopCommand(store, json);
    },
  );
  c.choose('belt_straight');
  function drag() {
    c.hover(start);
    c.press(start);
    for (const p of [tile(2, 10), tile(3, 10), tile(3, 11), end]) c.hover(p);
  }
  return { c, store, sent, works, drag, wood: () => bag.slots[0]?.quantity };
}
it('rejects a blocked bend without charging the starting tile', () => {
  const f = fixture(6, true);
  f.drag();
  expect(f.c.ghost?.error).toBe('blocked');
  expect(f.c.release(end)).toBe(false);
  expect([f.wood(), f.works().machines.length]).toEqual([6, 0]);
});

it('previews then commits one paid bend and fences retries', () => {
  const { c, drag, works, sent, store, wood } = fixture();
  drag();
  expect(sent).toHaveLength(0);
  expect(c.ghost?.cost).toEqual([{ kind: 'wood', count: 5 }]);
  expect(c.ghost?.tiles).toHaveLength(5);
  expect(c.release(end)).toBe(true);
  expect(c.release(end)).toBe(false);
  expect(sent).toHaveLength(1);
  expect(works().machines.map((m) => [m.tileX, m.tileY, m.kind, m.direction])).toEqual([
    [1, 10, 'belt_straight', 'east'],
    [2, 10, 'belt_straight', 'east'],
    [3, 10, 'belt_corner', 'south'],
    [3, 11, 'belt_straight', 'south'],
    [3, 12, 'belt_straight', 'south'],
  ]);
  const row = store.row;
  expect(applyWorkshopCommand(store, sent[0]!).duplicate).toBe(true);
  expect(() =>
    applyWorkshopCommand(store, JSON.stringify({ ...JSON.parse(sent[0]!), firstAxis: 'y' })),
  ).toThrow(/changed/);
  expect(store.row).toBe(row);
  expect(wood()).toBe(1);
});
it('cancels without sending and preserves oriented single clicks', () => {
  const { c, drag, works, sent, wood } = fixture();
  drag();
  c.cancel();
  expect(c.release(end)).toBe(false);
  expect(sent).toHaveLength(0);
  c.rotate();
  c.press(start);
  expect(sent).toHaveLength(0);
  c.release(start);
  expect(works().machines).toMatchObject([{ kind: 'belt_straight', direction: 'south' }]);
  expect(wood()).toBe(5);
});
it('uses the first leg and the release coordinate even without a final move', () => {
  const { c, works } = fixture();
  c.press(start);
  c.hover(tile(1, 11));
  c.release(end);
  expect(works().machines[2]).toMatchObject({
    kind: 'belt_corner',
    direction: 'east',
    tileX: 1,
    tileY: 12,
  });
});
it('does not send when the aggregate price exceeds the bag', () => {
  const { c, drag, store, wood, sent } = fixture(4);
  drag();
  expect(c.ghost?.error).toBe('materials');
  expect(c.release(end)).toBe(false);
  expect(sent).toHaveLength(0);
  expect(store.row).toBeNull();
  expect(wood()).toBe(4);
});
const request = {
  op: 'belts',
  tileX: 1,
  tileY: 10,
  endX: 3,
  endY: 12,
  firstAxis: 'x',
  revision: 0,
};
it.each([
  [6, true, 'blocked'],
  [4, false, 'materials'],
] as const)('rolls back staged placements for %i wood, blocked %s', (n, blocked, reason) => {
  const { store, wood } = fixture(n, blocked);
  expect(() => applyWorkshopCommand(store, JSON.stringify(request))).toThrow(reason);
  expect(store.row).toBeNull();
  expect(wood()).toBe(n);
});
it('rejects forged fields, invalid coordinates, excessive lengths and unauthorized cells', () => {
  const { store, wood } = fixture();
  for (const fields of [
    { spaceId: 1 },
    { endX: 2.5 },
    { firstAxis: 'z' },
    { endY: 2147483648 },
    { endX: 129 },
  ]) {
    expect(() => applyWorkshopCommand(store, JSON.stringify({ ...request, ...fields }))).toThrow();
  }
  store.site.claim = (p) => (p.tileY === 12 ? null : store.claim);
  expect(() => applyWorkshopCommand(store, JSON.stringify(request))).toThrow(/outside/);
  store.site.actor = 'visitor';
  expect(() => applyWorkshopCommand(store, JSON.stringify(request))).toThrow(/access/);
  expect(store.row).toBeNull();
  expect(wood()).toBe(6);
});

it('abandons a run when another placement changes the press revision', () => {
  const { c, drag, store, sent, wood } = fixture();
  drag();
  applyWorkshopCommand(store, JSON.stringify({ ...request, tileX: 4, endX: 4, endY: 10 }));
  expect(c.ghost?.error).toBe('stale');
  expect(c.release(end)).toBe(false);
  expect(sent).toHaveLength(0);
  expect(wood()).toBe(5);
});
