import { describe, it, expect } from 'vitest';
import { Railway, key, tidy, type RailWorld, type Transfer, type Stock } from './index.js';
const p = (tileX: number, tileY = 0, spaceId = 0) => ({ tileX, tileY, spaceId });
const yes = () => true;
function setup(end = 5) {
  const w: RailWorld = {
    land: (_, t) =>
      t.spaceId === 0 ? { kind: 'route', authorized: true } : { kind: 'mine', authorized: t.spaceId === 1 },
    loaded: yes,
    clear: yes,
    travel: yes,
    canBoard: yes,
    canStand: yes,
    waterSource: yes,
  };
  const r = new Railway(w);
  for (let x = 0; x <= end; x++) expect(r.place('a', p(x))).toBe(true);
  return r;
}
function train(r: Railway) {
  expect(r.spawn('a', 'express', p(2), 'east', 'locomotive')).toBe(true);
  expect(r.couple('a', 'express', p(1), 'passenger_car')).toBe(true);
  expect(r.couple('a', 'express', p(0), 'freight_car')).toBe(true);
  return r.state.trains[0]!;
}
function ticks(r: Railway, n: number) {
  while (n-- > 0) r.tick();
}
const resume = (r: Railway) => new Railway(r.world, JSON.parse(JSON.stringify(r.state)));
describe('light railway', () => {
  it('checks every affected plot and refuses bad snaps without partial construction', () => {
    const r = setup(2);
    expect(r.place('a', p(0, 0, 1))).toBe(true);
    expect(r.place('a', p(0, 0, 2))).toBe(false);
    r.world.land = (_, t) => ({ kind: 'plot', role: t.tileY === 0 ? 'worker' : 'builder' });
    expect(r.preview('a', p(1, 1))).toEqual({ ok: false, reason: 'permission' });
    expect(r.state.network[key(p(1))]!.links).toHaveLength(2);
    r.world.land = () => ({ kind: 'plot', role: 'builder' });
    expect(r.place('a', p(1, 1), 'buffer_stop')).toBe(true);
    expect(r.place('a', p(1, 2))).toBe(false);
    expect(r.place('a', p(1, -1))).toBe(false);
    expect(r.visuals().rails.find((x) => x.tileX === 1 && x.tileY === 0)?.visual).toBe('rail_switch');
  });
  it('lays no track across the edge of a hill, and lets two run beside each other there', () => {
    // From column 3 on the land is two levels higher.
    const r = setup(2);
    r.world.level = ({ tileX }) => (tileX >= 3 ? 2 : 0);
    expect(r.preview('a', p(3))).toEqual({ ok: false, reason: 'cliff' });
    expect(r.place('a', p(3))).toBe(false);
    expect(r.state.network[key(p(2))]!.links).toEqual(['west']);
    // Up there it goes on by itself, right to the edge.
    for (const x of [5, 4, 3]) expect(r.place('a', p(x)), String(x)).toBe(true);
    expect([2, 3, 4].map((x) => r.state.network[key(p(x))]!.links)).toEqual([['west'], ['east'], ['east', 'west']]);
    expect(r.place('a', p(3, 1))).toBe(true);
    expect(r.preview('a', p(2, 1))).toMatchObject({ ok: true, apart: true });
    expect(r.preview('a', p(4, 1))).toMatchObject({ ok: true, apart: false });
  });
  it('keeps a track across an edge that was laid before', () => {
    const old = setup(4), t = train(old);
    old.world.level = ({ tileX }) => (tileX >= 3 ? 2 : 0);
    const r = resume(old);
    // A new track beside it takes nothing away from it.
    expect(r.place('a', p(3, 1))).toBe(true);
    expect([2, 3].map((x) => r.state.network[key(p(x))]!.links)).toEqual([['east', 'west'], ['east', 'south', 'west']]);
    expect(r.service('a', t.id, null)).toBe(true);
    expect(r.service('a', t.id, { slots: 1, stacks: [{ kind: 'coal', count: 1 }] })).toBe(true);
    expect(r.drive('a', t.id, 'go')).toBe(true);
    ticks(r, 40);
    expect(r.state.trains[0]!.cars.map(({ at }) => at.tileX)).toEqual([4, 3, 2]);
  });
  it('routes a push cart via a switch and protects locked track', () => {
    const r = setup(2);
    r.place('a', p(1, 1), 'buffer_stop');
    r.toggle('a', p(1));
    r.spawn('a', 'cart', p(2), 'west', 'minecart');
    expect(r.drive('b', 'cart', 'go')).toBe(false);
    r.drive('a', 'cart', 'go');
    r.tick();
    expect(r.toggle('a', p(1))).toBe(false);
    ticks(r, 20);
    expect(r.state.trains[0]!.cars[0]!.at).toEqual(p(1, 1));
    expect(r.state.trains[0]!.status).toBe('parked');
  });
  it('resolves rival moves by id, including the in-flight claim', () => {
    const r = setup(2);
    r.spawn('a', 'z', p(2), 'west', 'minecart');
    r.spawn('a', 'a', p(0), 'east', 'minecart');
    for (const id of ['z', 'a']) r.drive('a', id, 'go');
    r.tick();
    expect(r.state.trains[0]!.status).toBe('blocked');
    expect(r.spawn('a', 'third', p(1), 'east', 'minecart')).toBe(false);
    const copy = resume(r);
    ticks(copy, 20);
    expect(copy.state.trains.map((t) => t.cars[0]!.at.tileX)).toEqual([2, 1]);
  });
  it('holds at red or revoked access and spends one push over eight tiles', () => {
    const r = setup(0);
    r.place('a', p(1), 'signal');
    for (let x = 2; x < 12; x++) r.place('a', p(x));
    r.spawn('a', 'hand', p(0), 'east', 'minecart');
    r.toggle('a', p(1));
    r.drive('a', 'hand', 'go');
    const t = r.state.trains[0]!;
    ticks(r, 10);
    expect(t.status).toBe('blocked');
    r.toggle('a', p(1));
    r.world.travel = (_, x) => x.tileX < 1;
    r.tick();
    expect(t.push).toBe(8);
    r.world.travel = yes;
    ticks(r, 60);
    expect(t.status).toBe('stalled');
    expect(t.cars[0]!.at).toEqual(p(8));
    r.drive('a', 'hand', 'go');
    ticks(r, 8);
    expect(t.cars[0]!.at).toEqual(p(9));
  });
  it('protects riders, coasts under braking, and requires a safe landing', () => {
    const r = setup(20);
    r.spawn('a', 'cart', p(0), 'east', 'minecart');
    expect(r.board('a', p(0, 1, 1), 'cart', 0)).toBe(false);
    expect(r.board('a', p(0, 1), 'cart', 0)).toBe(true);
    expect(r.board('b', p(0, 1), 'cart', 0)).toBe(false);
    r.drive('a', 'cart', 'go');
    ticks(r, 4);
    const t = r.state.trains[0]!;
    expect(r.visuals().cars[0]!.seats[0]).toEqual({ rider: 'a', x: 1, y: 0.5 });
    r.drive('a', 'cart', 'brake');
    r.tick();
    expect(t.speed).toBe(10);
    expect(r.disembark('a')).toBeNull();
    ticks(r, 15);
    expect(t.cars[0]!.at).toEqual(p(1));
    r.world.canStand = () => false;
    expect(r.disembark('a')).toBeNull();
    r.world.canStand = yes;
    expect(r.disembark('a')).toEqual(p(1, -1));
  });
  it('lets nobody step up or down a cliff to get on or off', () => {
    const r = setup(4);
    r.spawn('a', 'cart', p(2), 'east', 'minecart');
    // The track runs along the foot of a hill.
    r.world.level = ({ tileY }) => (tileY < 0 ? 3 : 0);
    expect(r.board('a', p(2, -1), 'cart', 0)).toBe(false);
    expect(r.board('a', p(2, 1), 'cart', 0)).toBe(true);
    expect(r.disembark('a')).toEqual(p(2, 1));
    // The same track on a ledge, with a cliff up on one side and down on the other: along the track.
    r.world.level = ({ tileY }) => (tileY < 0 ? 3 : tileY > 0 ? 0 : 1);
    expect(r.board('a', p(1), 'cart', 0)).toBe(true);
    r.spawn('a', 'other', p(3), 'east', 'minecart');
    expect(r.disembark('a')).toEqual(p(1));
    // With a car on both sides nobody gets off, and nobody loses the seat.
    expect(r.board('a', p(1), 'cart', 0)).toBe(true);
    r.spawn('a', 'third', p(1), 'east', 'minecart');
    expect(r.disembark('a')).toBeNull();
    expect(r.state.trains[0]!.cars[0]!.seats).toEqual(['a']);
  });
  it('moves only plain real stacks and commits bin, car and receipt together', () => {
    let r = setup();
    train(r);
    const bin: Stock = { slots: 1, stacks: [{ kind: 'iron_ore', count: 6 }] };
    const q: Transfer = {
      id: 'tx',
      train: 'express',
      car: 2,
      port: { ...p(0, 1), direction: 'north' },
      flow: 'load',
      stack: { kind: 'iron_ore', count: 6 },
    };
    expect(r.transfer('a', { ...q, port: { ...q.port, direction: 'west' } }, () => bin)).toBe(false);
    expect(r.transfer('b', q, () => bin)).toBe(false);
    // Neither from the top of a cliff nor up to it.
    for (const height of [3, -3]) {
      r.world.level = ({ tileY }) => (tileY > 0 ? height : 0);
      expect(r.transfer('a', q, () => bin)).toBe(false);
    }
    r.world.level = ({ tileY }) => (tileY > 1 ? 3 : 0);
    expect(r.transfer('a', q, () => bin)).toBe(true);
    expect(bin.stacks).toEqual([]);
    r = resume(r);
    expect(
      r.transfer('a', q, () => {
        throw Error('replay');
      }),
    ).toBe(true);
    expect(r.transfer('a', { ...q, flow: 'unload' }, () => bin)).toBe(false);
    expect(r.transfer('a', { ...q, id: 'rival' }, () => bin)).toBe(false);
    const unload: Transfer = { ...q, id: 'back', flow: 'unload' };
    bin.stacks.push({ kind: 'coal', count: 1 });
    expect(r.transfer('a', unload, () => bin)).toBe(false);
    const cargo = r.state.trains[0]!.cars[2]!.cargo;
    expect(cargo.stacks).toEqual([q.stack]);
    expect(bin.stacks).toEqual([{ kind: 'coal', count: 1 }]);
    bin.stacks = [];
    expect(r.transfer('a', unload, () => bin)).toBe(true);
    expect(bin.stacks).toEqual([q.stack]);
    expect(cargo.stacks).toEqual([]);
  });
  it('runs across chunks through two turns, resuming without recharging an edge', () => {
    const r = setup(80);
    for (let y = 1; y <= 40; y++) r.place('a', p(80, y));
    for (let x = 81; x <= 160; x++) r.place('a', p(x, 40), x === 160 ? 'station' : 'track');
    const t = train(r);
    expect(r.board('guest', p(1, 1), 'express', 1)).toBe(true);
    expect(r.board('guest', p(1, 1), 'express', 1)).toBe(false);
    expect(r.schedule('a', 'express', [{ at: p(160, 40), dwell: 10, reverse: true }])).toBe(true);
    r.drive('a', 'express', 'go');
    r.tick();
    expect(t.status).toBe('stalled');
    const coal = { slots: 1, stacks: [{ kind: 'coal', count: 4 }] };
    for (let i = 0; i < 4; i++) expect(r.service('a', 'express', coal)).toBe(true);
    expect(coal.stacks).toEqual([]);
    r.tick();
    expect(t.status).toBe('stalled');
    r.service('a', 'express', null);
    r.world.loaded = (x) => x.tileX < 64;
    ticks(r, 300);
    expect(t.status).toBe('unloaded');
    expect(t.cars[0]!.at).toEqual(p(63));
    r.world.loaded = yes;
    r.tick();
    const copy = resume(r);
    for (let i = 0; i < 600 && t.status !== 'waiting'; i++) {
      r.tick();
      copy.tick();
      if (t.cars[0]!.at.tileY === 1) expect(t.cars.map((c) => c.at)).toEqual([p(80, 1), p(80), p(79)]);
    }
    expect(t.status).toBe('waiting');
    expect(t.water).toBe(58);
    expect(t.fuel).toBe(58);
    expect(copy.state).toEqual(r.state);
    expect(t.backwards).toBe(true);
    ticks(r, 20);
    expect(t.cars[0]!.at.tileX).toBeLessThan(160);
  });
});

it('puts the goods of a car in order without losing a piece', () => {
  const names: Record<string, string> = { wood: 'Log', plank: 'Board', coal: 'Coal' };
  const stock: Stock = { slots: 8, stacks: [{ kind: 'wood', count: 60 }, { kind: 'coal', count: 7 }, { kind: 'plank', count: 1 }, { kind: 'wood', count: 60 }, { kind: 'coal', count: 2 }] };
  expect(tidy(stock, (kind) => names[kind]!)).toBe(true);
  expect(stock).toEqual({ slots: 8, stacks: [{ kind: 'plank', count: 1 }, { kind: 'coal', count: 9 }, { kind: 'wood', count: 99 }, { kind: 'wood', count: 21 }] });
  const odd: Stock = { slots: 8, stacks: [{ kind: 'wood', count: 2 }, { kind: 'nothing_known', count: 1 }] }, before = structuredClone(odd);
  expect(tidy(odd, (kind) => kind)).toBe(false);
  expect(odd).toEqual(before);
});
