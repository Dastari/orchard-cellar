import { describe, expect, it, vi } from 'vitest';
import { createEmptyMapDocument, migrateMapDocumentV2, type MapDocumentV3 } from '@orchard/sim';
import { terrainPictureHash, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import { forestSquares, LiveForest } from './live-forest.js';

/** As much of a PNG as its name asks for: the head, one pixel large, and a byte that tells it from others. */
const bytes = (squareX: number) => Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, ...new Array<number>(24).fill(0), squareX]);
const wood = (squareX: number, squareY = 0): TerrainPicture => ({ squareX, squareY, painter: 'wood', version: 1, key: 'a'.repeat(64), density: 32, images: [{ hash: terrainPictureHash(bytes(squareX)), byteLength: 49, width: 1, height: 1 }], pieces: [] });
const all = (count: number) => Array.from({ length: count }, (_, x) => wood(x)), everywhere = (count: number) => new Set(Array.from({ length: count }, (_, x) => `${x},0`));
const VIEW = { left: 0, top: 0, right: 15, bottom: 15 };
function setup(load = vi.fn(async (hash: string): Promise<Uint8Array> => { for (let x = 0; x < 99; x += 1) if (terrainPictureHash(bytes(x)) === hash) return bytes(x); throw new Error('no picture'); })) {
  let time = 0; const changed = vi.fn(), brought = new Set<TerrainPicture>();
  const forest = new LiveForest({ load, decode: async () => ({}) as ImageBitmap, bring: picture => { brought.add(picture); }, changed, now: () => time });
  return { forest, load, changed, brought, later: (ms: number) => { time += ms; } };
}

describe('the painted forests of the live map in the editor', () => {
  it('loads the trees near the view, each once, and says when they are there', async () => {
    const { forest, load, changed, brought } = setup(); forest.set(all(6)); forest.look(VIEW, everywhere(6)); expect(forest.pictures.size).toBe(0);
    await vi.waitFor(() => { expect([...forest.pictures.keys()].sort()).toEqual(['0,0', '1,0']); }); expect(changed).toHaveBeenCalled(); expect(load).toHaveBeenCalledTimes(2);
    for (const picture of forest.pictures.values()) expect(brought).toContain(picture);
    forest.look(VIEW, everywhere(6)); expect(load).toHaveBeenCalledTimes(2);
  });

  it('takes the trees away where the forest is gone from the map, and brings them back with undo', async () => {
    const { forest, load } = setup(); forest.set(all(1)); forest.look(VIEW, everywhere(1)); await vi.waitFor(() => { expect(forest.pictures.size).toBe(1); });
    forest.look(VIEW, new Set()); expect(forest.pictures.size).toBe(0); forest.look(VIEW, everywhere(1)); expect(forest.pictures.size).toBe(1); expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps what a new publication names again, and drops what it does not', async () => {
    const { forest, load } = setup(), first = all(2); expect(forest.set(first)).toBe(true); expect(forest.set(first)).toBe(false); forest.look(VIEW, everywhere(2)); await vi.waitFor(() => { expect(forest.pictures.size).toBe(2); });
    expect(forest.set([wood(1)])).toBe(true); forest.look(VIEW, everywhere(2)); expect([...forest.pictures.keys()]).toEqual(['1,0']); expect(load).toHaveBeenCalledTimes(2);
  });

  it('refuses bytes that are not the picture, and asks again after a while', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => undefined), load = vi.fn<(hash: string) => Promise<Uint8Array>>(async () => new Uint8Array([1, 2, 3])), { forest, later } = setup(load), look = () => { forest.look(VIEW, everywhere(1)); };
    forest.set(all(1)); look(); await vi.waitFor(() => { expect(quiet).toHaveBeenCalledTimes(1); }); await Promise.resolve(); look(); expect(load).toHaveBeenCalledTimes(1); expect(forest.pictures.size).toBe(0);
    load.mockResolvedValue(bytes(0)); later(11_000); await vi.waitFor(() => { look(); expect(forest.pictures.size).toBe(1); }); expect(load).toHaveBeenCalledTimes(2); quiet.mockRestore();
  });

  it('lets go of trees far away, and of everything when it stops', async () => {
    const { forest } = setup(), here = () => forest.pictures.size; forest.set(all(40)); const stands = everywhere(40);
    for (let x = 0; x < 40; x += 1) { forest.look({ left: x * 16, top: 0, right: x * 16 + 15, bottom: 15 }, stands); await vi.waitFor(() => { expect(here()).toBeGreaterThanOrEqual(Math.min(2, 40 - x)); }); }
    expect(here()).toBeLessThanOrEqual(3); forest.stop(); expect(here()).toBe(0);
  });

  it('reads from the map which squares have closed forest', () => {
    const map = migrateMapDocumentV2(createEmptyMapDocument({ width: 48, height: 48, id: 'field', title: 'Field' })), pine = { parts: [{ slot: 'forest', family: 'pine' }] };
    const grown = { ...map, cells: { '17,3': pine, '18,3': pine, '40,40': { elevation: 1 } } } as unknown as MapDocumentV3;
    expect([...forestSquares(grown)]).toEqual(['1,0']); expect(forestSquares(grown)).toBe(forestSquares(grown)); expect(forestSquares(map).size).toBe(0);
  });
});
