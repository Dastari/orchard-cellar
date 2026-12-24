import { expect, it } from 'vitest';
import { bootstrapMachineCatalogue, command, createWorks, step, type Site } from './automation/index.js';
import { estateSiteCheck } from './industrial-layout.js';
import { buildBelts, previewTracks, transferFreight, serviceFreightStops } from './industrial-transfer.js';
import { Railway, type RailWorld, type Transfer } from './railway/index.js';
import type { ContainerSnapshot } from './item-containers.js';

const spaceId = 10002;
const p = (tileX: number, tileY = 600) => ({ spaceId, tileX, tileY });
const actor = 'owner';
const check = estateSiteCheck({
  home: { spaceId: 10000, residenceSpaceId: 10001 },
  spaceId,
  role: 'owner',
  buildAllowed: true,
  excavated: () => true,
  obstruction: () => null,
});
const site: Site = {
  actor,
  automated: true,
  machines: bootstrapMachineCatalogue(),
  reachable: () => true,
  terrain: (t) => (check(t) ? 'blocked' : 'floor'),
  loaded: (s) => s === spaceId,
  claim: (t) => (check(t) ? null : { type: 'mine', owner: actor, id: 'mine' }),
};
const world: RailWorld = {
  land: (_, t) => ({ kind: 'mine', authorized: !check(t) }),
  clear: (t) => !check(t),
  loaded: (t) => site.loaded(t.spaceId),
  travel: (_, t) => !check(t),
  waterSource: () => true,
  canBoard: () => true,
  canStand: () => true,
};
const wood = (quantity: number): ContainerSnapshot => ({
  id: 'pack',
  capacity: 1,
  slots: [{ itemKind: 'wood', quantity }],
});
const drag = { start: p(501, 597), end: p(503, 598), firstAxis: 'x' } as const;
const load: Transfer = {
  id: 'shipment',
  train: 'local',
  car: 1,
  flow: 'load',
  port: { ...p(503, 599), direction: 'south' },
  stack: { kind: 'plank', count: 4 },
};

function setup() {
  const built = buildBelts(createWorks(actor), 0, wood(12), site, drag, check);
  if (!built.ok) throw Error(built.reason);
  let { works, inventory } = built;
  function send(c: Parameters<typeof command>[4]) {
    const result = command(works, works.revision, site, inventory, c);
    if (!result.ok) throw Error(result.error);
    ({ works, inventory } = result);
  }
  send({ op: 'place', plan: { ...p(500, 597), kind: 'hand_mill', direction: 'east' } });
  const id = works.revision;
  send({ op: 'place', plan: { ...load.port, kind: 'loader' } });
  send({ op: 'place', plan: { ...p(546, 599), kind: 'hopper', direction: 'north' } });
  send({ op: 'deposit', id, stack: { kind: 'wood', count: 1 } });
  for (let i = 0; i < 4; i++) send({ op: 'crank', id });
  for (let i = 0; i < 80; i++) works = step(works, site);
  expect(works.machines.find((x) => x.kind === 'loader')?.input).toEqual([load.stack]);
  const r = new Railway(world);
  for (let x = 503; x <= 547; x++) expect(r.place(actor, p(x), x === 547 ? 'station' : 'track')).toBe(true);
  expect(r.spawn(actor, 'local', p(504), 'east', 'locomotive')).toBe(true);
  expect(r.couple(actor, 'local', p(503), 'freight_car')).toBe(true);
  return { works, state: r.state };
}

it('rejects an unaffordable or stale drag without placing part of a belt or charging any wood', () => {
  const w = createWorks(actor),
    bag = wood(3);
  expect(buildBelts(w, 0, bag, site, drag, check)).toMatchObject({ ok: false, reason: 'materials' });
  expect(buildBelts(w, 1, wood(4), site, drag, check)).toMatchObject({ ok: false, reason: 'stale' });
  expect(w.machines).toEqual([]);
  expect(bag).toEqual(wood(3));
});

it('mills wood, turns a belt, loads once, crosses chunks by steam and unloads only when the hopper has room', () => {
  const { works, state } = setup();
  const loaded = transferFreight(state, world, works, site, works.revision, load)!;
  expect(loaded.duplicate).toBe(false);
  expect(state.trains[0]!.cars[1]!.cargo.stacks).toEqual([]);
  expect(loaded.works.machines.find((m) => m.kind === 'loader')!.input).toEqual([]);
  const train = new Railway(world, JSON.parse(JSON.stringify(loaded.state)));
  expect(transferFreight(train.state, world, loaded.works, site, works.revision, load)?.duplicate).toBe(true);
  expect(
    transferFreight(train.state, world, loaded.works, site, loaded.works.revision, {
      ...load,
      stack: { kind: 'plank', count: 1 },
    }),
  ).toBeNull();
  expect(train.service(actor, 'local', { slots: 1, stacks: [{ kind: 'coal', count: 1 }] })).toBe(true);
  expect(train.service(actor, 'local', null)).toBe(true);
  expect(train.schedule(actor, 'local', [{ at: p(547), dwell: 40, reverse: false }])).toBe(true);
  train.drive(actor, 'local', 'go');
  for (let i = 0; i < 300 && train.state.trains[0]!.status !== 'waiting'; i++) train.tick();
  expect(train.state.trains[0]!.status).toBe('waiting');
  const unload: Transfer = {
    ...load,
    id: 'receive',
    flow: 'unload',
    port: { ...p(546, 599), direction: 'south' },
  };
  const full = structuredClone(loaded.works);
  full.machines.find((m) => m.kind === 'hopper')!.input = [{ kind: 'plank', count: 30 }];
  expect(transferFreight(train.state, world, full, site, full.revision, unload)).toBeNull();
  expect(train.state.trains[0]!.cars[1]!.cargo.stacks).toEqual([load.stack]);
  const delivered = transferFreight(train.state, world, loaded.works, site, loaded.works.revision, unload)!;
  expect(delivered.state.trains[0]!.cars[1]!.cargo.stacks).toEqual([]);
  expect(delivered.works.machines.find((m) => m.kind === 'hopper')!.input).toEqual([load.stack]);
});

it('refuses remote, reversed, unauthorized and stale handoffs without modifying either snapshot', () => {
  const { works, state } = setup();
  const before = structuredClone({ works, state });
  for (const change of [
    { actor: 'guest' },
    { loaded: () => false },
    { claim: () => null },
    { automated: false },
  ]) {
    expect(transferFreight(state, world, works, { ...site, ...change }, works.revision, load)).toBeNull();
  }
  expect(transferFreight(state, world, works, site, works.revision - 1, load)).toBeNull();
  expect(
    transferFreight(state, world, works, site, works.revision, {
      ...load,
      port: { ...load.port, direction: 'west' },
    }),
  ).toBeNull();
  expect({ works, state }).toEqual(before);
});

it('previews the real switch and corner tiles and refuses an unauthorized neighbour atomically', () => {
  const railway = new Railway(world);
  expect(railway.place(actor, p(502, 598))).toBe(true);
  const before = structuredClone(railway.state);
  const result = previewTracks(railway, actor, drag, check);
  if (!result.ok) throw Error(result.reason);
  expect(result.pieceCount).toBe(4);
  expect(result.changes).toHaveLength(5);
  expect(result.changes.find((t) => t.tileX === 502 && t.tileY === 597)?.links).toEqual(['east', 'south', 'west']);
  expect(result.changes.find((t) => t.tileX === 503 && t.tileY === 597)?.links).toEqual(['south', 'west']);
  const blocked = new Railway(
    { ...world, land: (_, t) => ({ kind: 'mine', authorized: t.tileY !== 598 }) },
    railway.state,
  );
  expect(previewTracks(blocked, actor, drag, check)).toMatchObject({ ok: false, reason: 'permission' });
  expect(railway.state).toEqual(before);
});

it('loads and unloads the scheduled steam service once per opted-in arrival across a save during dwell', () => {
  let { works } = setup();
  let rail = new Railway(world);
  for (let x = 500; x <= 547; x++)
    expect(rail.place(actor, p(x), [504, 547].includes(x) ? 'station' : 'track')).toBe(true);
  expect(rail.spawn(actor, 'steam', p(501), 'east', 'locomotive')).toBe(true);
  expect(rail.couple(actor, 'steam', p(500), 'freight_car')).toBe(true);
  rail.service(actor, 'steam', { slots: 1, stacks: [{ kind: 'coal', count: 1 }] });
  rail.service(actor, 'steam', null);
  expect(
    rail.schedule(actor, 'steam', [
      { at: p(504), dwell: 5, reverse: false, freight: 'load' },
      { at: p(547), dwell: 5, reverse: true, freight: 'unload' },
    ]),
  ).toBe(true);
  rail.drive(actor, 'steam', 'go');
  const visits: string[] = [];
  for (let i = 0; i < 220; i++) {
    const arrivals = rail.tick();
    if (!arrivals.length) continue;
    visits.push(arrivals[0]!.flow);
    works = serviceFreightStops(rail, arrivals, works, site);
    if (visits.length === 1) {
      expect(rail.state.trains[0]!.cars[1]!.cargo.stacks).toEqual([load.stack]);
      rail = new Railway(world, JSON.parse(JSON.stringify(rail.state)));
      works = JSON.parse(JSON.stringify(works));
    } else break;
  }
  expect(visits).toEqual(['load', 'unload']);
  expect(rail.state.receipts).toEqual({});
  expect(rail.state.trains[0]!.cars[1]!.cargo.stacks).toEqual([]);
  expect(works.machines.find((m) => m.kind === 'hopper')!.input).toEqual([load.stack]);
  expect(works.machines.find((m) => m.kind === 'loader')!.input).toEqual([]);
});

it('leaves goods on their own side of a cliff when a train stops there', () => {
  const { works, state } = setup(), cliff = { ...world, level: ({ tileY }: { tileY: number }) => (tileY === load.port.tileY ? 3 : 0) };
  expect(transferFreight(state, cliff, works, site, works.revision, load)).toBeNull();
  const rail = new Railway(cliff, JSON.parse(JSON.stringify(state)));
  rail.state.trains[0]!.wait = 5;
  expect(serviceFreightStops(rail, [{ train: load.train, flow: 'load' }], works, site)).toBe(works);
  rail.world.level = () => 3;
  expect(serviceFreightStops(rail, [{ train: load.train, flow: 'load' }], works, site)).not.toBe(works);
});
