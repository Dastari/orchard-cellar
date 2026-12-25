import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimePlaceableBlocksMovement } from './crafting.js';
import { placeableReach, placeableWithinTiles, placeableWorkedAt } from './placeable-reach.js';
import { TILE_SIZE_FIXED, type Direction } from './state.js';

const registry = bootstrapContentRegistry();
const at = (x: number, y: number, facing: Direction) => ({ x: Math.round(x * TILE_SIZE_FIXED), y: Math.round(y * TILE_SIZE_FIXED), facing });
const anvil = { id: 1n, kind: 'anvil', open: false, tileX: 409, tileY: 367 };
const flat = [...registry.objects.values()].find(object => object.retired !== true && object.components.placement !== undefined
  && !runtimePlaceableBlocksMovement(registry, { kind: object.id.slice(7), definitionId: object.id, open: false }))!;

describe('what an actor works at', () => {
  it('takes what stands on the faced tile, also across the corner', () => {
    expect(placeableWorkedAt(registry, [anvil], at(409.5, 368.5, 'up'))).toBe(anvil);
    expect(placeableWorkedAt(registry, [anvil], at(408.5, 366.5, 'downRight'))).toBe(anvil);
    expect(placeableWorkedAt(registry, [anvil], at(409.5, 369.5, 'up'))).toBeNull();
    expect(placeableWorkedAt(registry, [anvil], at(409.5, 366.5, 'up'))).toBeNull();
  });

  it('takes the anvil the actor is pressed against, whose tile the feet already stand in (BUG-141)', () => {
    // Walking down onto an anvil on row 367 ends at 367.19, so the faced tile is row 368.
    expect(placeableReach(registry, anvil, at(409.5, 367.19, 'down'))).toBe('leaning');
    expect(placeableWorkedAt(registry, [anvil], at(409.5, 367.19, 'down'))).toBe(anvil);
  });

  it('still prefers what is faced to what is leaned on', () => {
    const next = { ...anvil, id: 2n, tileY: 368 };
    for (const rows of [[anvil, next], [next, anvil]]) expect(placeableWorkedAt(registry, rows, at(409.5, 367.19, 'down'))).toBe(next);
  });

  it('never takes a flat thing underfoot', () => {
    const rug = { id: 3n, kind: flat.id.slice(7), definitionId: flat.id, open: false, tileX: 409, tileY: 367 };
    expect(placeableWorkedAt(registry, [rug], at(409.5, 367.5, 'down'))).toBeNull();
  });

  it('measures the reach of a wide bench from every tile it stands on', () => {
    const bench = { id: 4n, kind: 'saddlers_bench', open: false, tileX: 404, tileY: 370 };
    for (const x of [404.5, 405.5]) expect(placeableWithinTiles(registry, bench, at(x, 371.75, 'up'), 1.5)).toBe(true);
    for (const x of [402.5, 407.5]) expect(placeableWithinTiles(registry, bench, at(x, 371.75, 'up'), 1.5)).toBe(false);
  });
});
