import { expect, it, vi } from 'vitest';
import { createEmptyMapDocument, migrateMapDocumentV2, TerrainStroke, type MapDocumentV3, type TerrainPaint } from '@orchard/sim';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import type { LiveForest } from '../../world-chunks/live-forest.js';
import type { PaintedMap } from '../../world-chunks/painted-map.js';
import { MapEditorRenderer } from './editor-renderer.js';

/** What the renderer tells the painters, in the order it does. */
function table() {
  const told: string[] = [], tiles = (points: readonly { readonly tileX: number; readonly tileY: number }[]): string => `${points.length}`, states: (object | undefined)[] = [];
  const painted = { lists: { groundPictures: new Map(), wallPictures: new Map(), seaPictures: new Map() }, missing: 3, look: () => undefined, stop: () => { told.push('stop'); },
    start: (_: unknown, state?: object) => { told.push('start'); states.push(state); }, change: (_: unknown, points: { tileX: number; tileY: number }[], state?: object) => { told.push(`change ${tiles(points)}`); states.push(state); },
    uncover: (points: { tileX: number; tileY: number }[]) => { told.push(`uncover ${tiles(points)}`); }, cover: () => { told.push('cover'); } };
  const renderer = new MapEditorRenderer(() => undefined), inside = renderer as unknown as { terrainFor(document: MapDocumentV3, identity: object): object | null };
  renderer.showPainted(() => painted as unknown as PaintedMap);
  return { renderer, told, states, painted, terrainFor: (document: MapDocumentV3, identity: object) => inside.terrainFor(document, identity) };
}
const map = (): MapDocumentV3 => migrateMapDocumentV2(createEmptyMapDocument({ width: 48, height: 48, id: 'field', title: 'Field' }));
const WATER: TerrainPaint = { kind: 'water', biome: 'freshwater' }, SNOW: TerrainPaint = { kind: 'land', land: 'snow', biome: 'meadow', surface: 'grass', parts: { ground: 'own' }, belt: 6, usual: { green: { water: 'brook', rock: 'layers', belt: 6 }, snow: { water: 'cold', rock: 'snow', belt: 6 } } };

it('shows tiles where the hand digs, keeps the picture under a painted land, and names every map for the way back', async () => {
  const { renderer, told, states, terrainFor } = table(), first = map(), here = {}; let now = first, identity = here;
  terrainFor(first, here); await vi.waitFor(() => { expect(told).toEqual(['start']); }); expect(states).toEqual([first]); expect(renderer.squaresToPaint).toBe(3);
  await vi.waitFor(() => { expect(renderer.beginTerrainStroke(first)).toBe(true); }); renderer.cancelTerrainStroke(); told.length = states.length = 0;
  const stroke = (paint: TerrainPaint): MapDocumentV3 => {
    expect(renderer.beginTerrainStroke(now)).toBe(true); const made = new TerrainStroke(now, paint), { changed } = made.add([{ tileX: 20, tileY: 20 }, { tileX: 21, tileY: 20 }]);
    renderer.stepTerrainStroke(changed, key => { const [x, y] = key.split(',').map(Number) as [number, number]; return made.override(x, y); });
    now = made.finish(); identity = {}; renderer.finishTerrainStroke(now, identity); return now;
  };
  const wet = stroke(WATER); expect(told).toEqual([expect.stringMatching(/^uncover/), expect.stringMatching(/^uncover/), expect.stringMatching(/^change/)]); expect(states).toEqual([wet]); told.length = states.length = 0;
  // Undo: the map from before is told by its own name, so its pictures are there at once.
  terrainFor(first, here); expect(told.at(-1)).toMatch(/^change/); expect(told[0]).toMatch(/^uncover/); expect(states).toEqual([first]); told.length = states.length = 0; now = first;
  stroke(SNOW); expect(told).toEqual([expect.stringMatching(/^change/)]); told.length = 0;
  expect(renderer.beginTerrainStroke(now)).toBe(true); renderer.cancelTerrainStroke(); expect(told).toEqual(['cover']);
  told.length = 0; renderer.dispose(); expect(told).toEqual(['stop']);
});

it('draws the forests from the pictures of the live map, and lets go of them at the end', async () => {
  const asked: unknown[] = [], redraws: string[] = [], renderer = new MapEditorRenderer(() => { redraws.push('again'); }), first = map(), here = {};
  const forest = { pictures: new Map(), set: (live: unknown) => { asked.push(live); return true; }, stop: () => { asked.push('stop'); } } as unknown as LiveForest;
  const inside = renderer as unknown as { terrainFor(document: MapDocumentV3, identity: object): TerrainArray | null };
  inside.terrainFor(first, here); await vi.waitFor(() => { expect(inside.terrainFor(first, here)).not.toBeNull(); }); expect(inside.terrainFor(first, here)!.woodPictures).toBeUndefined();
  renderer.showForest(() => forest); expect(inside.terrainFor(first, here)!.woodPictures).toBe(forest.pictures);
  // The list is a living one: a stroke and its end keep it.
  await vi.waitFor(() => { expect(renderer.beginTerrainStroke(first)).toBe(true); }); renderer.cancelTerrainStroke(); expect(inside.terrainFor(first, here)!.woodPictures).toBe(forest.pictures);
  redraws.length = 0; const live: TerrainPicture[] = []; renderer.asLive({ forest: live }); expect(asked).toEqual([live]); expect(redraws).toEqual(['again']);
  renderer.dispose(); expect(asked).toEqual([live, 'stop']);
});
