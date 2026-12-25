import { describe, expect, it } from 'vitest';
import mapping from '../../../assets/props/automation_mapping.json' with { type: 'json' };
import { OBJECT_BOUNDS } from '../object-bounds.js';
import { movementPositionAllowed, positionCollides } from '../movement.js';
import { TILE_SIZE_FIXED as T, type CollisionMap } from '../state.js';
import { closesWayOut } from '../way-out.js';
import { bootstrapMachineCatalogue, directions, footprint, machineObstacles, type Direction } from './index.js';

const machines = bootstrapMachineCatalogue();
const at = (kind: string, tileX: number, tileY: number, direction: Direction = 'east') => ({ kind, tileX, tileY, direction });
const empty = (size = 24): CollisionMap => ({ width: size, height: size, blocked: new Uint8Array(size * size), obstacles: [] });
const middle = (tileX: number, tileY: number) => ({ x: (tileX + 0.5) * T, y: (tileY + 1) * T - 32 });

describe('machines on the ground', () => {
  it('blocks with every machine that stands up, and with nothing that lies on the ground', () => {
    for (const { kind, engine, facings, span } of machines.machines.values()) for (const direction of facings) {
      const boxes = machineObstacles([at(kind, 5, 5, direction)], machines);
      // A sorter and an arm carry goods like a belt, but stand up.
      const flat = span?.kind === 'bridge' || !span && (engine.type === 'belt' && !engine.sorts && !engine.grabs || kind === 'shaft' || kind === 'pipe');
      expect(boxes.length > 0, kind).toBe(!flat);
      // The feet stay on the tiles the machine has: nobody is stopped beside it.
      const tiles = footprint({ ...at(kind, 5, 5, direction), spaceId: 1 }, machines);
      for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(Math.min(...tiles.map((t) => t.tileX)) * T);
        expect(box.right).toBeLessThan((Math.max(...tiles.map((t) => t.tileX)) + 1) * T);
        expect(box.top).toBeGreaterThanOrEqual(Math.min(...tiles.map((t) => t.tileY)) * T);
        expect(box.bottom).toBeLessThan((Math.max(...tiles.map((t) => t.tileY)) + 1) * T);
      }
    }
  });
  it('uses the bounds of the drawing the client shows', () => {
    for (const [kind, rows] of Object.entries(mapping as Record<string, Record<string, { asset: string }>>)) {
      if (machines.machines.get(kind)?.definition.look) continue;
      for (const direction of directions) {
        const { feet } = OBJECT_BOUNDS[rows[direction]!.asset] ?? { feet: [] };
        expect(machineObstacles([at(kind, 5, 5, direction)], machines), kind).toHaveLength(feet.length);
      }
    }
  });
  it('keeps a machine without bounds, and one whose content is gone, solid', () => {
    expect(machineObstacles([at('no_such_machine', 3, 4)], machines)).toEqual([{ left: 3 * T, top: 4 * T, right: 4 * T - 1, bottom: 5 * T - 1 }]);
  });
  it('lets somebody who already stands in a machine walk out of it, on every side', () => {
    for (const kind of ['press', 'sawmill', 'crusher']) {
      const map = { ...empty(), obstacles: machineObstacles([at(kind, 10, 10)], machines) };
      const from = middle(10, 10);
      expect(positionCollides(from, map), kind).toBe(true);
      const free = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dy]) => {
        let here = from;
        for (let i = 0; i < 80 && positionCollides(here, map); i++) {
          const to = { x: here.x + dx * 16, y: here.y + dy * 16 };
          if (!movementPositionAllowed(here, to, map)) return false;
          here = to;
        }
        return !positionCollides(here, map);
      });
      expect(free.length, kind).toBeGreaterThan(0);
    }
  });
});

describe('the last way out', () => {
  const exits = [{ tileX: 12, tileY: 20 }], area = { minX: 0, minY: 0, maxX: 23, maxY: 23 };
  /** A room of presses around tile 5,5, with the tile below it open. */
  const ring = [[4, 4], [5, 4], [6, 4], [4, 5], [6, 5], [4, 6], [6, 6]] as const;
  const room = { ...empty(), obstacles: machineObstacles(ring.map(([x, y]) => at('press', x, y)), machines) };
  const last = machineObstacles([at('press', 5, 6)], machines);
  it('is not closed with somebody inside', () => {
    expect(closesWayOut(room, last, [middle(5, 5)], exits, area)).toBe(true);
    expect(closesWayOut(room, last, [middle(12, 12), middle(5, 5)], exits, area)).toBe(true);
  });
  it('may be closed when everybody is outside', () => {
    expect(closesWayOut(room, last, [middle(12, 12)], exits, area)).toBe(false);
  });
  it('is no matter where there is another way, or was none before', () => {
    expect(closesWayOut(empty(), last, [middle(5, 5)], exits, area)).toBe(false);
    const shut = { ...room, obstacles: [...room.obstacles, ...last] };
    expect(closesWayOut(shut, machineObstacles([at('press', 5, 7)], machines), [middle(5, 5)], exits, area)).toBe(false);
    // A belt never closes anything.
    expect(closesWayOut(room, machineObstacles([at('belt_straight', 5, 6)], machines), [middle(5, 5)], exits, area)).toBe(false);
  });
  it('sees a wall across the whole ground', () => {
    const row = (skip: number) => Array.from({ length: 24 }, (_, x) => x).filter((x) => x !== skip).map((x) => at('press', x, 10));
    const wall = { ...empty(), obstacles: machineObstacles(row(3), machines) };
    expect(closesWayOut(wall, machineObstacles([at('press', 3, 10)], machines), [middle(15, 4)], exits, area)).toBe(true);
    expect(closesWayOut(wall, machineObstacles([at('press', 3, 10)], machines), [middle(15, 15)], exits, area)).toBe(false);
    // A cellar is a small hole in a large rock: its own ground is found without help.
    const blocked = new Uint8Array(24 * 24).fill(1);
    for (let y = 2; y < 21; y++) blocked.fill(0, y * 24 + 10, y * 24 + 13);
    const tunnel = { ...empty(), blocked, obstacles: machineObstacles([at('press', 10, 10), at('press', 11, 10)], machines) };
    expect(closesWayOut(tunnel, machineObstacles([at('press', 12, 10)], machines), [middle(11, 4)], exits)).toBe(true);
    expect(closesWayOut(tunnel, machineObstacles([at('press', 12, 10)], machines), [middle(11, 15)], exits)).toBe(false);
  });
});
