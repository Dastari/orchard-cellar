import { describe, it, expect } from 'vitest';
import { Railway, type RailWorld } from '@orchard/sim/railway';
import { applyRailCommand, parseRailCommand, receiptStatus, railSnapshot, type RailAuthority } from './railway.js';
const tile = (tileX: number, tileY = 2) => ({ spaceId: 7, tileX, tileY });
function setup() {
  const world: RailWorld = {
    land: (actor) => ({ kind: 'plot', role: actor === 'builder' ? 'builder' : 'guest' }),
    loaded: (p) => p.spaceId === 7,
    clear: () => true,
    travel: () => true,
    canBoard: () => true,
    canStand: () => true,
    waterSource: () => true,
  };
  const inventory: Record<string, number> = { wood: 30, iron_bar: 40, coal: 5 };
  const a: RailAuthority = {
    actor: 'builder',
    from: tile(2, 3),
    riding: false,
    reach: () => true,
    portClear: () => true,
    take: (item, n) => {
      inventory[item] = inventory[item]! - n;
    },
    give: (item, n) => {
      inventory[item] = inventory[item]! + n;
      return true;
    },
    stow: () => {},
    unstow: () => {},
    name: (item) => item.replaceAll('_', ' '),
    land: (p) => {
      a.from = p;
    },
  };
  let saved = JSON.stringify(new Railway(world).state),
    revision = 0;
  const receipts = new Map<string, string>();
  const read = () => new Railway(world, JSON.parse(saved));
  function send(op: string, fields: object = {}) {
    const raw = JSON.stringify({ op, id: 'req' + revision, revision, spaceId: 7, ...fields });
    const q = parseRailCommand(raw)!;
    const status = receiptStatus(receipts.get(q.id), raw, revision, q);
    if (status !== 'new') return status;
    const rail = read();
    if (!applyRailCommand(rail, a, q)) return 'rejected';
    saved = JSON.stringify(rail.state);
    receipts.set(q.id, raw);
    revision++;
    return 'ok';
  }
  function tick() {
    const rail = read();
    rail.tick();
    saved = JSON.stringify(rail.state);
  }
  return { world, a, inventory, send, read, tick };
}
describe('saved railway authority', () => {
  it('rejects guest changes, unreachable neighbours, stale edits and conflicting retries', () => {
    const { a, inventory, send, read } = setup();
    a.actor = 'guest';
    expect(send('place', tile(2))).toBe('rejected');
    a.actor = 'builder';
    expect(send('place', tile(2))).toBe('ok');
    expect(send('place', { ...tile(2), revision: 0, id: 'req0' })).toBe('replay');
    expect(send('place', { ...tile(3), revision: 0, id: 'req0' })).toBe('conflict');
    expect(send('place', { ...tile(3), revision: 0 })).toBe('stale');
    a.reach = (p) => p.tileX === 3;
    expect(send('place', tile(3))).toBe('rejected');
    expect(inventory.iron_bar).toBe(39);
    expect(Object.keys(read().state.network)).toHaveLength(1);
    expect(parseRailCommand('null')).toBeNull();
  });
  it('persists seats and reservations, halts at another cart, and lands off track', () => {
    const { a, send, read, tick } = setup();
    for (let x = 2; x <= 5; x++) expect(send('place', tile(x))).toBe('ok');
    expect(send('spawn', { ...tile(2), kind: 'minecart', facing: 'east' })).toBe('ok');
    expect(send('spawn', { ...tile(5), kind: 'minecart', facing: 'west' })).toBe('ok');
    expect(send('board', { train: 'r5', car: 0 })).toBe('ok');
    a.riding = true;
    expect(send('go', { train: 'r5' })).toBe('ok');
    tick();
    expect(read().state.trains[0]?.next).toEqual(tile(3));
    for (let i = 0; i < 25; i++) tick();
    expect(read().state.trains[0]).toMatchObject({
      status: 'blocked',
      cars: [{ at: tile(4), seats: ['builder'] }],
    });
    expect(JSON.stringify(railSnapshot(read().state, 'guest'))).not.toContain('builder');
    expect(send('disembark')).toBe('ok');
    expect(a.from).toEqual(tile(4, 1));
  });
  it('lands on low ground at the foot of a cliff, not on top of it', () => {
    const { world, a, send } = setup();
    for (let x = 2; x <= 4; x++) expect(send('place', tile(x))).toBe('ok');
    expect(send('spawn', { ...tile(3), kind: 'minecart', facing: 'east' })).toBe('ok');
    world.level = ({ tileY }) => (tileY < 2 ? 3 : 0);
    a.from = tile(3, 1);
    expect(send('board', { train: 'r4', car: 0 })).toBe('rejected');
    a.from = tile(3, 3);
    expect(send('board', { train: 'r4', car: 0 })).toBe('ok');
    a.riding = true;
    expect(send('disembark')).toBe('ok');
    expect(a.from).toEqual(tile(3, 3));
  });
  it('lets somebody get on whose own feet reach onto the tile of the car, but not when others are in the way', () => {
    const { world, a, send } = setup();
    for (let x = 2; x <= 4; x++) expect(send('place', tile(x))).toBe('ok');
    expect(send('spawn', { ...tile(3), kind: 'minecart', facing: 'east' })).toBe('ok');
    a.from = tile(3, 3);
    // Right at the track from the south: for the world somebody stands on that tile, and it is the player.
    world.clear = ({ tileX, tileY }) => tileX !== 3 || tileY !== 2;
    a.portClear = () => false;
    expect(send('board', { train: 'r4', car: 0 })).toBe('rejected');
    a.portClear = () => true;
    expect(send('board', { train: 'r4', car: 0 })).toBe('ok');
  });
  it('charges fuel and transfers only the adjacent cargo stack once', () => {
    const { world, a, inventory, send, read } = setup();
    for (let x = 1; x <= 4; x++) expect(send('place', tile(x))).toBe('ok');
    expect(send('spawn', { ...tile(3), kind: 'locomotive', facing: 'east' })).toBe('ok');
    expect(send('couple', { ...tile(2), train: 'r5', kind: 'freight_car' })).toBe('ok');
    expect(send('coal', { train: 'r5' })).toBe('ok');
    expect(inventory.coal).toBe(4);
    const load = { train: 'r5', car: 1, item: 'coal', count: 2 };
    a.from = tile(1, 3);
    expect(send('load', load)).toBe('rejected');
    a.from = tile(2, 3);
    // Somebody else in the way of the car stops it. The feet of whoever loads do not.
    world.clear = () => false;
    a.portClear = () => false;
    expect(send('load', load)).toBe('rejected');
    a.portClear = () => true;
    expect(send('load', load)).toBe('ok');
    world.clear = () => true;
    expect(send('load', { ...load, id: 'req7', revision: 7 })).toBe('replay');
    expect(inventory.coal).toBe(2);
    expect(JSON.stringify(railSnapshot(read().state, 'guest'))).not.toContain('coal');
    expect(send('unload', load)).toBe('ok');
    expect(inventory.coal).toBe(4);
  });
  it('puts the goods of a car in order for whoever may load it, and loses nothing', () => {
    const { a, send, read } = setup();
    for (let x = 1; x <= 4; x++) expect(send('place', tile(x))).toBe('ok');
    expect(send('spawn', { ...tile(3), kind: 'locomotive', facing: 'east' })).toBe('ok');
    expect(send('couple', { ...tile(2), train: 'r5', kind: 'freight_car' })).toBe('ok');
    const cargo = () => read().state.trains[0]!.cars[1]!.cargo;
    for (const [item, count] of [['wood', 9], ['coal', 1], ['plank', 3]] as const)
      expect(send('load', { train: 'r5', car: 1, item, count })).toBe('ok');
    expect(cargo().stacks.map(({ kind }) => kind)).toEqual(['wood', 'coal', 'plank']);
    a.from = tile(1, 3);
    expect(send('sort', { train: 'r5', car: 1 })).toBe('rejected');
    a.from = tile(2, 3);
    expect(send('sort', { train: 'r5', car: 0 })).toBe('rejected');
    a.actor = 'guest';
    expect(send('sort', { train: 'r5', car: 1 })).toBe('rejected');
    a.actor = 'builder';
    expect(send('sort', { train: 'r5', car: 1 })).toBe('ok');
    expect(cargo().stacks).toEqual([{ kind: 'coal', count: 1 }, { kind: 'plank', count: 3 }, { kind: 'wood', count: 9 }]);
    expect(cargo().slots).toBe(8);
  });
  it('hands a chest only to whoever may load the car, and shows it to nobody else', () => {
    const { world, a, send, read } = setup();
    for (let x = 1; x <= 4; x++) expect(send('place', tile(x))).toBe('ok');
    expect(send('spawn', { ...tile(3), kind: 'locomotive', facing: 'east' })).toBe('ok');
    expect(send('couple', { ...tile(2), train: 'r5', kind: 'freight_car' })).toBe('ok');
    const taken: number[] = [];
    a.stow = (car) => {
      car.hold = '9';
      car.cargo.slots -= 1;
    };
    a.unstow = (_car, place) => taken.push(place);
    const chest = { train: 'r5', car: 1 };
    a.from = tile(1, 3);
    expect(send('stow', chest)).toBe('rejected');
    a.from = tile(2, 3);
    expect(send('stow', { ...chest, car: 0 })).toBe('rejected');
    a.riding = true;
    expect(send('stow', chest)).toBe('rejected');
    a.riding = false;
    expect(send('stow', chest)).toBe('ok');
    expect(read().state.trains[0]!.cars[1]).toMatchObject({ hold: '9', cargo: { slots: 7 } });
    for (const place of [undefined, -1, 0.5]) expect(send('unstow', { ...chest, place })).toBe('rejected');
    expect(send('unstow', { ...chest, place: 0 })).toBe('ok');
    expect(taken).toEqual([0]);
    // From the foot of a cliff nobody reaches a car on the hill, neither for a chest nor to sort it.
    world.level = ({ tileY }) => (tileY < 3 ? 3 : 0);
    for (const op of ['stow', 'unstow', 'sort']) expect(send(op, { ...chest, place: 0 }), op).toBe('rejected');
    world.level = () => 3;
    expect(send('unstow', { ...chest, place: 0 })).toBe('ok');
    a.actor = 'guest';
    expect(send('unstow', { ...chest, place: 0 })).toBe('rejected');
    const stowed = (hold: string) => [{ place: 0, item: 'chest in ' + hold, contents: '7' }];
    expect(railSnapshot(read().state, 'builder', 'builder', stowed).trains[0]).toMatchObject({ stowed: [[], [{ item: 'chest in 9', contents: '7' }]] });
    expect(JSON.stringify(railSnapshot(read().state, 'guest', 'guest', stowed))).not.toContain('chest');
  });
});

// Execute the actual reducer and scheduled step against indexed row stores.
// Each read returns a fresh value, so an omitted update loses the mutation.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { bootstrapMachineCatalogue, emptyMachine } from '@orchard/sim/automation';
import { transferFreight } from '@orchard/sim/industrial-transfer';
import { caughtUp, loadWorkshop, workshopRow, type WorkshopStore } from './workshop.js';
import { allowed } from '@orchard/sim/railway';
it('commits through the production reducer and resumes the saved train on the next scheduled step', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  const body = source
    .slice(source.indexOf('export const railwayAction ='))
    .replace('export const railwayAction', 'const railwayAction');
  const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const rows = new Map<number, { spaceId: number; revision: number; stateJson: string }>();
  const receipts = new Map<string, { id: string; commandJson: string }>();
  const save = (row: NonNullable<ReturnType<typeof rows.get>>) => rows.set(row.spaceId, { ...row });
  const blank = { identity: { find: () => null } };
  const ctx = {
    senderAuth: {},
    sender: { toHexString: () => 'builder' },
    db: {
      workshop: { spaceId: { find: () => null } },
      membership: blank,
      player_seat: blank,
      rail_rider: blank,
      player_stats: { identity: { find: () => ({ healthCenti: 100 }) } },
      player_position: { identity: { find: () => ({ spaceId: 7, x: 2.5, y: 3.5 }) } },
      rail_network: {
        spaceId: { find: (id: number) => (rows.has(id) ? { ...rows.get(id) } : null), update: save },
        insert: save,
      },
      rail_receipt: {
        id: { find: (id: string) => receipts.get(id) },
        insert: (row: { id: string; commandJson: string }) => receipts.set(row.id, row),
      },
    },
  };
  const { world, a, inventory } = setup();
  let role = 'guest';
  const claim = { type: 'plot' as const, owner: 'builder', id: '7' };
  const stack = { kind: 'wood', count: 2 };
  const port = { ...tile(2, 3), direction: 'north' as const };
  const store: WorkshopStore = {
    claim, spaceId: 7, tick: 3n, machines: bootstrapMachineCatalogue(),
    site: { actor: 'builder', automated: true, loaded: () => true, reachable: () => true,
      claim: () => claim, terrain: () => 'floor' },
    row: workshopRow({ owner: 'builder', revision: 2, tick: 1, machines: [
      { ...emptyMachine({ ...port, id: 1, kind: 'loader' }), input: [stack] },
    ] }, '', true),
    commit(row) { store.row = row; },
  };
  const deps = {
    transferFreight, caughtUp, workshopRow,
    spacetimedb: { reducer: (_: unknown, callback: unknown) => callback },
    t: { string: () => '' },
    SenderError: Error,
    parseRailCommand,
    receiptStatus,
    applyRailCommand,
    railAllowed: allowed,
    TILE_SIZE_FIXED: 1,
    requireAuthorizedSender: () => {},
    mountedNpcFor: () => null,
    handsOccupiedFor: () => false,
    homesteadForSpace: () => ({ owner: ctx.sender }),
    homesteadRoleFor: () => role,
    homesteadRoleAtLeast: () => role === 'builder',
    requirePersistentInventoryAvailable: () => {},
    requireWorldModificationAuthorized: () => {},
    tileTargetWithinFixedReach: () => true,
    combatSegmentObstructed: () => false,
    serverRailway: (_: unknown, space: number, json?: string) => ({
      workshopStore: () => store,
      rail: new Railway(world, json ? JSON.parse(json) : undefined),
    }),
    removePlayerCarriedItem: (_: unknown, item: string, count: number) => a.take(item, count),
    syncRailSeats: () => {},
  };
  const api = new Function(...Object.keys(deps), js + '\nreturn {railwayAction,stepRailways}')(
    ...Object.values(deps),
  );
  const send = (revision: number, fields: object) =>
    api.railwayAction(ctx, {
      commandJson: JSON.stringify({ id: 'c' + revision, revision, op: 'place', ...fields }),
    });
  expect(() => send(0, tile(2))).toThrow('rail_builder_required');
  expect(rows.size).toBe(0);
  role = 'builder';
  send(0, tile(2));
  send(0, tile(2));
  expect(inventory.iron_bar).toBe(39);
  expect(() => send(0, tile(3))).toThrow('rail_conflict');
  send(1, tile(3));
  send(2, { ...tile(2), op: 'spawn', kind: 'minecart', facing: 'east' });
  send(3, { spaceId: 7, op: 'go', train: 'r3' });
  for (let i = 0; i < 10; i++) api.stepRailways(ctx, new Set([7]));
  expect(JSON.parse(rows.get(7)!.stateJson).trains[0].cars[0].at).toEqual(tile(3));
  expect(rows.get(7)?.revision).toBe(4);
  expect(receipts.size).toBe(4);

  const freight = new Railway(world);
  for (let x = 1; x <= 4; x++) expect(freight.place('builder', tile(x))).toBe(true);
  expect(freight.spawn('builder', 'local', tile(3), 'east', 'locomotive')).toBe(true);
  expect(freight.couple('builder', 'local', tile(2), 'freight_car')).toBe(true);
  save({ spaceId: 7, revision: 4, stateJson: JSON.stringify(freight.state) });
  const move = { spaceId: 7, op: 'workshop', train: 'local', car: 1, flow: 'load', port, stack, workshopRevision: 2 };
  expect(() => send(4, { ...move, workshopRevision: 1 })).toThrow('workshop_transfer_rejected');
  expect(loadWorkshop(store).machines[0]?.input).toEqual([stack]);
  send(4, move);
  send(4, move);
  expect(loadWorkshop(store).machines[0]?.input).toEqual([]);
  expect(store.row?.sleeping).toBe(false);
  expect(JSON.parse(rows.get(7)!.stateJson).trains[0].cars[1].cargo.stacks).toEqual([stack]);
  expect(rows.get(7)?.revision).toBe(5);
});

it('requires a same-space workshop port, stock and both revisions for transfers', () => {
  const q = { id: 'move', spaceId: 7, revision: 2, op: 'workshop', train: 'train', car: 1,
    flow: 'load', port: { ...tile(3), direction: 'east' }, stack: { kind: 'wood', count: 2 }, workshopRevision: 3 };
  expect(parseRailCommand(JSON.stringify(q))).toEqual(q);
  for (const change of [{ workshopRevision: -1 }, { port: { ...q.port, spaceId: 8 } },
    { stack: { kind: 'wood', count: 33 } }, { flow: 'send' }, { car: -1 }, { port: null }])
    expect(parseRailCommand(JSON.stringify({ ...q, ...change }))).toBeNull();
});
