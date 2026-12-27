import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, type Site } from '@orchard/sim/automation';
import { buildBelts, serviceFreightStops } from '@orchard/sim/industrial-transfer';
import { Railway, allowed, type RailWorld } from '@orchard/sim/railway';
import { caughtUp, loadWorkshop, workshopRow, type WorkshopStore } from './workshop.js';

const spaceId = 10002;
const tile = (tileX: number, tileY = 10) => ({ spaceId, tileX, tileY });
const claim = { owner: 'owner', type: 'mine' as const, id: 'cellar' };
const site: Site = {
  actor: claim.owner,
  automated: true,
  machines: bootstrapMachineCatalogue(),
  reachable: () => true,
  loaded: (s) => s === spaceId,
  claim: () => claim,
  terrain: () => 'floor',
};
const world: RailWorld = {
  land: (actor) => ({ kind: 'mine', authorized: actor === claim.owner }),
  loaded: (p) => site.loaded(p.spaceId),
  clear: () => true,
  travel: () => true,
  canBoard: () => true,
  canStand: () => true,
  waterSource: () => true,
};

// Execute the world callbacks without registering a SpacetimeDB module. Keep the
// database boundary serialized so mutations of a discarded read cannot persist.
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
function section(start: string, end?: string) {
  const i = source.indexOf(start);
  const j = end ? source.indexOf(end, i) : source.length;
  if (i < 0 || j <= i) throw Error('Missing world callback: ' + start);
  return source.slice(i, j);
}
function callback(body: string, deps: Record<string, unknown>) {
  const js = ts.transpileModule(body, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function(...Object.keys(deps), js)(...Object.values(deps));
}
function network(rail: Railway) {
  let row = {
    spaceId,
    active: true,
    revision: 1,
    stateJson: JSON.stringify(rail.state),
  };
  return {
    rail_network: {
      spaceId: {
        find: () => ({ ...row }),
        update: (next: typeof row) => {
          row = { ...next };
        },
      },
    },
    read: () => new Railway(world, JSON.parse(row.stateJson)),
  };
}

it.each([32, 31, 28])('resumes scheduled freight with %i units already in the destination bin', (initial) => {
  const rail = new Railway(world);
  for (let x = 1; x <= 8; x++)
    expect(rail.place('owner', tile(x), x === 4 || x === 8 ? 'station' : 'track')).toBe(true);
  expect(rail.spawn('owner', 'local', tile(2), 'east', 'locomotive')).toBe(true);
  expect(rail.couple('owner', 'local', tile(1), 'freight_car')).toBe(true);
  expect(
    rail.service('owner', 'local', {
      slots: 1,
      stacks: [{ kind: 'coal', count: 1 }],
    }),
  ).toBe(true);
  expect(rail.service('owner', 'local', null)).toBe(true);
  expect(
    rail.schedule('owner', 'local', [
      { at: tile(4), dwell: 5, reverse: false, freight: 'load' },
      { at: tile(8), dwell: 5, reverse: true, freight: 'unload' },
    ]),
  ).toBe(true);
  expect(rail.drive('owner', 'local', 'go')).toBe(true);
  const machine = (id: number, kind: 'loader' | 'bin', x: number, count: number) => ({
    ...emptyMachine({ ...tile(x, 11), id, kind, direction: 'north' }),
    input: [{ kind: 'plank', count }],
  });
  const store: WorkshopStore = {
    claim,
    spaceId,
    site,
    machines: site.machines,
    tick: 1n,
    row: workshopRow(
      {
        owner: 'owner',
        revision: 2,
        tick: 1,
        machines: [machine(1, 'loader', 3, 4), machine(2, 'bin', 7, initial)],
      },
      '',
      true,
    ),
    commit(row) {
      store.row = { ...row };
    },
  };
  const db = network(rail);
  const step = callback(section('function stepRailways(') + '\nreturn stepRailways;', {
    railAllowed: allowed,
    loadWorkshop, caughtUp,
    workshopRow,
    serviceFreightStops,
    syncRailSeats: () => {},
    serverRailway: (_ctx: unknown, _space: number, json: string) => ({
      rail: new Railway(world, JSON.parse(json)),
      workshopStore: () => store,
    }),
  });
  const stops: number[] = [];
  for (let i = 0; i < 100; i++) {
    store.tick++;
    step({ db }, new Set([spaceId]));
    const train = db.read().state.trains[0]!;
    const [loader, bin] = loadWorkshop(store).machines;
    const cargo = train.cars[1]!.cargo.stacks;
    const stock = [...loader!.input, ...cargo, ...bin!.input];
    expect(stock.every((s) => s.kind === 'plank')).toBe(true);
    expect(stock.reduce((sum, s) => sum + s.count, 0)).toBe(initial + 4);
    if (train.wait === 5) stops.push(train.cars[0]!.at.tileX);
    if (train.wait && stops.length === 1) expect(cargo).toEqual([{ kind: 'plank', count: 4 }]);
    if (stops.length === 2 && train.wait === 1) {
      expect(stops).toEqual([4, 8]);
      expect(loader!.input).toEqual([]);
      expect(bin!.input).toEqual([{ kind: 'plank', count: 32 }]);
      expect(cargo).toEqual(initial === 28 ? [] : [{ kind: 'plank', count: initial - 28 }]);
      expect(loadWorkshop(store).revision).toBe(initial === 32 ? 3 : 4);
      return;
    }
  }
  throw Error('Missing stop or dwell: ' + stops.join(','));
});

it('retains a contested seat until the last live connection closes, then stops the manual cart', () => {
  const rail = new Railway(world);
  for (const x of [1, 2]) expect(rail.place('owner', tile(x))).toBe(true);
  expect(rail.spawn('owner', 'cart', tile(1), 'east', 'minecart')).toBe(true);
  const from = tile(1, 11);
  expect(rail.board('owner', from, 'cart', 0)).toBe(true);
  expect(rail.board('guest', from, 'cart', 0)).toBe(false);
  expect(rail.drive('guest', 'cart', 'go')).toBe(false);
  expect(rail.drive('owner', 'cart', 'go')).toBe(true);
  const db = network(rail);
  const sender = { toHexString: () => 'owner' };
  const riders = new Map([[sender, { spaceId }]]);
  const connections = [1, 2, 3].map((id) => ({
    connectionId: { isEqual: (other: number) => id === other, id },
  }));
  const live = new Set([1, 2]);
  const reset = vi.fn();
  const disconnect = callback(
    section('function leaveRailSeat(', 'export const workshopAction') +
      'function disconnect(ctx) {' +
      'const connectionId = ctx.connectionId;' +
      section('const disconnectedId = connectionId;', 'const disconnectedTrade') +
      '} return disconnect;',
    { resetHearthSeatMovement: reset, leaveShelf: () => {} },
  );
  const close = (connectionId: number) => {
    live.delete(connectionId);
    disconnect({
      sender,
      connectionId,
      db: {
        ...db,
        rail_rider: {
          identity: {
            find: riders.get.bind(riders),
            delete: riders.delete.bind(riders),
          },
        },
        connection_presence_v2: { by_identity: { filter: () => connections } },
        connection_notice: {
          connectionId: { find: ({ id }: { id: number }) => live.has(id) },
        },
      },
    });
  };
  close(1);
  expect(db.read().state).toEqual(rail.state);
  expect(riders.has(sender)).toBe(true);
  close(2);
  close(2);
  expect(reset).toHaveBeenCalledTimes(1);
  expect(riders.size).toBe(0);
  const resumed = db.read();
  expect(resumed.state.trains[0]).toMatchObject({
    running: false,
    cars: [{ seats: [null] }],
  });
  expect(resumed.board('guest', from, 'cart', 0)).toBe(true);
  expect(resumed.drive('guest', 'cart', 'go')).toBe(false);
});

it('charges the exact bent run only after the last underground obstruction clears', () => {
  const works = createWorks('owner');
  const bag = {
    id: 'pack',
    capacity: 1,
    slots: [{ itemKind: 'wood', quantity: 6 }],
  };
  const run = { start: tile(1), end: tile(3, 12), firstAxis: 'x' } as const;
  const blocked = buildBelts(works, 0, bag, site, run, (t) => (t.tileY === 12 ? 'rock' : null));
  expect(blocked).toMatchObject({ ok: false, reason: 'rock', tile: run.end });
  expect(works.machines).toEqual([]);
  expect(bag.slots[0]?.quantity).toBe(6);
  const result = buildBelts(works, 0, bag, site, run, () => null);
  if (!result.ok) throw Error(result.reason);
  expect(result.inventory.slots[0]?.quantity).toBe(1);
  const row = workshopRow(result.works, '');
  const saved = loadWorkshop({ claim, spaceId, row, machines: site.machines, tick: 1n });
  expect(saved.machines.map((m) => [m.tileX, m.tileY, m.kind, m.direction])).toEqual([
    [1, 10, 'belt_straight', 'east'],
    [2, 10, 'belt_straight', 'east'],
    [3, 10, 'belt_corner', 'south'],
    [3, 11, 'belt_straight', 'south'],
    [3, 12, 'belt_straight', 'south'],
  ]);
});
