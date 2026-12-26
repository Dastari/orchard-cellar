import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, footObstacles, LOW_OBJECTS, objectBounds, positionCollides, TILE_SIZE_FIXED, FIXED_UNITS_PER_PIXEL, type CollisionMap } from '../packages/sim/src/index.js';

const props = new URL('../packages/assets/props/', import.meta.url), registry = bootstrapContentRegistry();
const pieces = readdirSync(props).filter(file => /^prop_cinder_.*\.sprite\.json$/u.test(file)).map(file => JSON.parse(readFileSync(new URL(file, props), 'utf8')) as { name: string; frames: Record<string, unknown[]>; emissiveColors?: string[] });
/** Whoever stands with their foot line at these pixels from the middle of tile 20,20 touches the piece. */
const stopped = (piece: string, x: number, y: number): boolean => {
  const map: CollisionMap = { width: 40, height: 40, blocked: new Uint8Array(1600), obstacles: footObstacles(objectBounds(`prop_cinder_${piece}`)!.feet, 20, 20) };
  return positionCollides({ x: 20.5 * TILE_SIZE_FIXED + x * FIXED_UNITS_PER_PIXEL, y: 21 * TILE_SIZE_FIXED + y * FIXED_UNITS_PER_PIXEL }, map);
};

describe('the pieces of the gate, of the ash shore and of the harbour', () => {
  it('has a row for every picture, and shows a picture that is there', () => {
    const rows = [...registry.objects.values()].filter(({ id }) => id.startsWith('object:cinder_'));
    expect(pieces).toHaveLength(70 + 13); expect(rows.map(({ components }) => components.sprite!.asset).sort()).toEqual(pieces.map(({ name }) => name).sort());
    for (const { id, components } of rows) expect(Object.keys(pieces.find(({ name }) => name === components.sprite!.asset)!.frames), id).toEqual([components.sprite!.animationByState!.default]);
  });

  it('keeps every fire bright at night', () => {
    const lit = [...registry.objects.values()].filter(({ id, components }) => id.startsWith('object:cinder_') && components.light !== undefined);
    for (const { id, components } of lit) expect(pieces.find(({ name }) => name === components.sprite!.asset)!.emissiveColors?.length ?? 0, id).toBeGreaterThan(0);
  });

  it('blocks where something stands, and nowhere else', () => {
    const open = pieces.map(({ name }) => name.slice('prop_cinder_'.length)).filter(name => objectBounds(`prop_cinder_${name}`) === null);
    expect(open.filter(name => !name.startsWith('harbour_'))).toEqual(['beach_driftwood_2', 'beach_driftwood_3', 'blade', 'gate_deck', 'gutter']); // Thin driftwood, a thin blade, the slabs of a bridge and a gutter in the ground.
    // Floor, edges, planks and what hangs down to the water.
    expect(open.filter(name => name.startsWith('harbour_')).map(name => name.slice('harbour_'.length))).toEqual(['coil', 'corner', 'edge_east', 'edge_north', 'edge_south', 'edge_west', 'floor', 'floor_joined', 'jetty_across', 'jetty_along', 'kerb_east', 'kerb_south', 'kerb_west', 'ladder', 'sea_stair', 'wall']);
    for (const { name } of pieces) expect(objectBounds(name)?.solid ?? true, name).toBe(true); // The map piece itself carries no blocked tiles: a wide one would reach past the ground a player has loaded.
  });

  it('lets people walk through the arch and stops them at its pillars', () => {
    for (let y = -40; y <= 30; y += 1) expect(stopped('sea_arch', 0, y), `${y}`).toBe(false);
    expect(stopped('sea_arch', -60, 0)).toBe(true); expect(stopped('sea_arch', 60, 0)).toBe(true);
  });

  it('lets people up to the door of the keep and behind it, not into its walls', () => {
    expect(stopped('founders_keep', 0, 18)).toBe(false); expect(stopped('founders_keep', 0, 0)).toBe(true); expect(stopped('founders_keep', 110, -30)).toBe(true); expect(stopped('founders_keep', 0, -92)).toBe(false);
  });

  it('lets arrows pass over what is lower than they fly', () => { expect(['ash_heap_small', 'chain', 'slag_heap', 'harbour_bollard', 'harbour_mooring_line', 'harbour_columns_4', 'harbour_columns_5'].every(name => LOW_OBJECTS.has(`prop_cinder_${name}`))).toBe(true); });
});
