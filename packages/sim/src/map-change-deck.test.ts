import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deckLayer, stepped, type Standing } from './deck.js';
import { createMapChangeGround, createTileWalker } from './map-change.js';
import type { MapDeck } from './map-decks.js';
import { movementPositionAllowed, PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED as T, type CollisionMap, type CollisionObstacle } from './state.js';

/** How often the rules of movement were asked. */
const asked = vi.hoisted(() => ({ times: 0 }));
vi.mock('./movement.js', async original => { const real = await original<typeof import('./movement.js')>(); return { ...real, movementPositionAllowed: (...args: Parameters<typeof real.movementPositionAllowed>) => { asked.times += 1; return real.movementPositionAllowed(...args); } }; });
beforeEach(() => { asked.times = 0; });

const bridge = (left: number, top: number, height: number): MapDeck => ({ id: 'bridge', tileX: left, tileY: top, height, rows: ['######', '......', '......', '######'], ends: [1, 2].flatMap(row => [{ tileX: left, tileY: top + row, side: 'w', way: 'level' }, { tileX: left + 5, tileY: top + row, side: 'e', way: 'level' }] as const) });
/** A river of four columns that goes the whole way down, with its bridge or without. */
function river(size: number, left: number, decks: readonly MapDeck[] | undefined, more: Partial<CollisionMap> = {}): CollisionMap {
  const blocked = new Uint8Array(size * size), layer = deckLayer(decks); for (let y = 0; y < size; y += 1) for (let x = left; x < left + 4; x += 1) blocked[y * size + x] = 1;
  return { width: size, height: size, blocked, elevations: new Int16Array(size * size), terrainTransitions: [], obstacles: [], ...(layer === undefined ? {} : { decks: layer }), ...more };
}

describe('the walk over a map with a deck', () => {
  it('asks no more on a large map because of one bridge', () => {
    const size = 832, walked = (map: CollisionMap) => { asked.times = 0; const seen = createMapChangeGround(map, () => 'grass').reach([[2, 2]]); return { tiles: seen.reduce((sum, one) => sum + one, 0), asked: asked.times }; };
    const bare = walked(river(size, 400, undefined)), one = walked(river(size, 400, [bridge(399, 100, 0)]));
    // The far bank is a new half of the map, with its own shore; what comes to that is the bridge alone.
    expect(bare.tiles).toBe(400 * size); expect(one.tiles).toBe((size - 4) * size + 4 * 2);
    expect(one.asked).toBeLessThan(2 * bare.asked + 4_000); expect(one.asked).toBeLessThan(size * size / 4);
  });
  it('takes no short cut beside a deck that the rules would not take', () => {
    let seed = 11; const next = (below: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % below; }, size = 24;
    const step = (map: CollisionMap, x: number, y: number, dx: number, dy: number, up: boolean): boolean | null => {
      let from: Standing = { x: x * T + T / 2, y: y * T + T / 2 + PLAYER_HITBOX_FOOT_OFFSET + 1, deck: up }; if (!movementPositionAllowed(from, from, map)) return null;
      for (let pixel = 0; pixel < T / FIXED_UNITS_PER_PIXEL; pixel += 1) { const to = { x: from.x + dx * FIXED_UNITS_PER_PIXEL, y: from.y + dy * FIXED_UNITS_PER_PIXEL }; if (!movementPositionAllowed(from, to, map)) return null; from = stepped(from, to, map); }
      return from.deck === true && map.blocked[(y + dy) * size + x + dx] === 0;
    };
    for (const height of [0, 2]) for (const wet of [true, false]) for (let round = 0; round < 3; round += 1) {
      const obstacles: CollisionObstacle[] = Array.from({ length: 10 }, () => { const left = next(size * T), top = next(size * T); return { left, top, right: left + 40 + next(T), bottom: top + 40 + next(T) }; });
      const elevations = Int16Array.from({ length: size * size }, (_, index) => height > 0 && (index % size < 10 || index % size > 13) ? height : 0), map = river(size, 10, [bridge(9, 8, height)], { obstacles, elevations, ...(wet ? {} : { blocked: new Uint8Array(size * size) }) }), { cross } = createTileWalker(map);
      for (let y = 1; y < size - 1; y += 1) for (let x = 1; x < size - 1; x += 1) for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) for (const up of map.decks!.tiles.has(y * 65_536 + x) ? [false, true] : [false]) {
        const real = step(map, x, y, dx, dy, up); if (cross(x, y, dx, dy, up) !== real) expect.unreachable(`height ${height}, wet ${wet}, round ${round}: ${x},${y} by ${dx},${dy} from ${up ? 'the deck' : 'the ground'} should be ${real}`);
      }
    }
  });
});
