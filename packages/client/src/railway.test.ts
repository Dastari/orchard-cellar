import { describe, it, expect, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { Railway, directions, type RailWorld, type Rail } from '@orchard/sim/railway';
import { trackGroup, drawCar, interpolate } from './rail-render.js';
import { snap, railPresentation, RailwayClient } from './railway.js';
import mapping from '../../assets/props/rail_mapping.json';

const terrain: RailWorld = {
  land: () => ({ kind: 'route', authorized: true }),
  loaded: () => true,
  clear: () => true,
  travel: () => true,
  canBoard: () => true,
  canStand: () => true,
  waterSource: () => true,
};
const tile = (tileX: number, tileY = 2) => ({ tileX, tileY, spaceId: 1 });
function passenger() {
  const rail = new Railway(terrain);
  for (let i = 0; i < 5; i++) rail.place('a', tile(i));
  expect(rail.spawn('a', 'train', tile(3), 'east', 'locomotive')).toBe(true);
  expect(rail.couple('a', 'train', tile(2), 'passenger_car')).toBe(true);
  rail.board('a', tile(2, 1), 'train', 1);
  rail.board('b', tile(2, 3), 'train', 1);
  return rail.visuals().cars[1]!;
}
describe('railway client', () => {
  it('snaps in native pixels across the origin', () => {
    expect(snap(0, 15, { x: -1, y: 17 }, 1)).toEqual(tile(-1));
  });
  it('selects an authored group for every legal join and both switch states', () => {
    for (let mask = 0; mask < 15; mask++)
      for (const branch of [0, 1] as const) {
        const r: Rail = {
          ...tile(0),
          links: directions.filter((_, i) => mask & (1 << i)),
          branch,
          fixture: 'track',
          red: false,
        };
        const [art, group] = trackGroup(r);
        expect(Object.keys(mapping[art].groups)).toContain(group);
        if (r.links.length === 3) expect(group.endsWith(branch ? '_branch' : '_through')).toBe(true);
      }
  });
  it('passes through the tile centre instead of cutting a corner', () => {
    const car = passenger();
    const start = { x: 2, y: 2 };
    expect(interpolate(start, car, 0.25)).toEqual({ x: 2, y: 2.25 });
    expect(interpolate(start, car, 0.75)).toEqual({ x: 2.25, y: 2.5 });
    expect(interpolate({ x: 20, y: 20 }, car, 0.1)).toBe(car);
  });
  it('draws both native seats, clips legs and restores the foreground', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    try {
      const canvas = createCanvas(80, 64);
      const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      const car = passenger();
      const seats: unknown[] = [];
      drawCar(ctx, car, car, { x: 0, y: 0 }, 0, false, (brush, id, x, y) => {
        seats.push([id, x, y]);
        brush.fillStyle = '#ff00ff';
        brush.fillRect(x - 3, y - 20, 6, 20);
      });
      expect(seats).toEqual([
        ['a', 36, 46],
        ['b', 44, 46],
      ]);
      const pixel = (y: number) => Array.from(ctx.getImageData(36, y, 1, 1).data);
      expect(pixel(27)).toEqual([255, 0, 255, 255]);
      expect(pixel(38)).not.toEqual([255, 0, 255, 255]);
      expect(pixel(45)).not.toEqual([255, 0, 255, 255]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
it('preserves anonymous occupied seats and maps only the viewer to an identity', () => {
  const car = passenger();
  const state = {
    rails: [],
    cars: [
      {
        ...car,
        index: 0,
        seats: [
          { mine: false, occupied: true },
          { mine: true, occupied: true },
        ],
      },
    ],
    trains: [{ id: car.train, mine: false, status: 'parked' as const, running: false, fuel: 0, water: 0 }],
  };
  const shown = railPresentation({ actor: 'viewer', spaceId: 1, terrain, revision: 2, state });
  expect(shown.view.cars[0]!.seats.map((s) => s.rider)).toEqual(['', 'viewer']);
  expect(shown.occupied(tile(2))).toBe(true);
  expect(shown.trains[0]!.owner).toBeNull();
});

it('uses the seated rider and actual motion for the rail sound', () => {
  const client = new RailwayClient(() => {});
  const car = passenger();
  for (const status of ['parked', 'running', 'braking', 'blocked'] as const) {
    for (const visual of ['minecart', 'passenger_car'] as const) {
      client.update({ actor: 'viewer', spaceId: 1, terrain, revision: 3, state: {
        rails: [], cars: [{ ...car, visual, seats: [{ mine: true, occupied: true }] }],
        trains: [{ id: car.train, mine: false, status, running: true, fuel: 0, water: 0 }],
      } });
      expect(client.rideSound('viewer')).toBe(status === 'running' ? visual === 'minecart' ? 'cart' : 'train'
        : status === 'braking' ? 'braking' : 'stopped');
      expect(client.rideSound('other')).toBeUndefined();
    }
  }
});
