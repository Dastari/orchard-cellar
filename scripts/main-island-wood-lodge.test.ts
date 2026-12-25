import { chunkMapRecordsReach } from '@orchard/engine/chunk-map-records';
import { mapRecordsExtent } from '@orchard/engine/map-records-extent';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, isClockLampAsset,
  mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID,
} from '../packages/sim/src/index.js';
import { highFires } from '../packages/engine/src/high-fires.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { buildWoodLodge, inGlade, isTrail, PLACE, WOOD_LODGE_DOOR, WOOD_LODGE_DOORSTEP, WOOD_LODGE_FRAME, WOOD_LODGE_GOALS, WOOD_LODGE_PIECES, WOOD_LODGE_THINGS } from './main-island/wood-lodge.js';
import { islandDoorTiles, wayBackFrom } from './map-change-make.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import type { ArtEntry } from './small-place.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
const artOf = (name: string) => art.assets.find(entry => entry.name === name)!;
/** The island of the repository lies greener and lower here than the live one; the glade needs level grass. */
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells }, { minX, minY, maxX, maxY } = WOOD_LODGE_FRAME;
  for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) cells[`${x},${y}`] = { elevation: 0, surface: 'grass', biome: 'forest', ...(PLACE.site(x, y) && x < 536 ? { parts: [{ slot: 'forest', family: 'pine_old' }] } : {}) };
  return parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => tileX < minX || tileX > maxX || tileY < minY || tileY > maxY) }));
})();
const build = (tables = {}, map = base) => buildWoodLodge(map, tables, registry, artOf, art.revision);
const tree = (id: number, tileX: number, tileY: number, kind = 'tree_oak') => ({ id, kind, tileX, tileY, spaceId: 0, growthStage: 3 });

describe('the wood lodge map step', () => {
  it('lays the glade and its things, takes the wild trees of the glade away and can be undone', () => {
    const built = build({ world_resource: [tree(1, 531, 501), tree(2, 512, 480)] }), target = parse(JSON.stringify(built.document));
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    const box = { minX: WOOD_LODGE_FRAME.minX - 4, minY: WOOD_LODGE_FRAME.minY - 4, maxX: WOOD_LODGE_FRAME.maxX + 4, maxY: WOOD_LODGE_FRAME.maxY + 4 };
    expect(surveyMapDocument(target, box)).toEqual(surveyMapDocument(base, box));
    expect(target.objects.filter(({ id }) => id.startsWith('wood-lodge-'))).toHaveLength(WOOD_LODGE_THINGS.length);
    expect([target.generatedSuppressions.includes('resource-1'), target.generatedSuppressions.includes('resource-2')]).toEqual([true, false]);
    expect(target.cells['531,501']?.parts?.some(({ slot }) => slot === 'forest') ?? false).toBe(false);
    expect(target.cells['540,500']?.parts).toEqual(expect.arrayContaining([{ slot: 'forest', family: 'under' }]));
    // Nothing tall in front of the table.
    expect([506, 507, 509].map(y => target.cells[`531,${y}`]?.parts?.map(({ family }) => family))).toEqual([['under'], ['under'], ['under']]);
    const undo = createMapDocumentDelta(target, base);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, undo)))).toBe(mapDocumentSemanticHash(base));
  });

  it('keeps a way out of the wood when the map goes back: the door is part of the content and stays', () => {
    const trees = Object.fromEntries(Object.entries(base.cells).map(([tile, cell]) => { const [x, y] = tile.split(',').map(Number) as [number, number]; return [tile, PLACE.site(x, y) && x < 541 ? { ...cell, collision: 'force_block' as const, collisionReason: 'trees' } : cell]; }));
    const tables = { world_resource: [tree(1, 530, 500), tree(2, 529, 500), tree(3, 526, 495)] }, wood = parse(JSON.stringify({ ...base, cells: trees })), target = parse(JSON.stringify(build(tables, wood).document)), doors = islandDoorTiles(registry.spaces), back = wayBackFrom(target, wood, doors, tables), { walk } = createIslandWalker(back);
    expect([createIslandWalker(wood).walk(...WOOD_LODGE_DOOR, 0, 1), walk(...WOOD_LODGE_DOOR, 0, 1), walk(...WOOD_LODGE_DOORSTEP, 0, -1)]).toEqual([false, true, true]);
    const seen = new Set([WOOD_LODGE_DOORSTEP.join()]); for (const tile of seen) { const [x, y] = tile.split(',').map(Number) as [number, number]; if (seen.size > 400) break; for (const [a, b] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) if (walk(x, y, a, b)) seen.add(`${x + a},${y + b}`); }
    expect(seen.size).toBeGreaterThan(400);
    const other = Object.keys({ ...wood.cells, ...back.cells }).filter(tile => JSON.stringify(wood.cells[tile]) !== JSON.stringify(back.cells[tile])); expect(other.length).toBeGreaterThan(1); expect(other.length).toBeLessThan(50);
    // Wider than one tile: nobody catches on a tree.
    expect(([[0, 1], [1, 0], [-1, 0], [0, -1]] as const).every(([a, b]) => walk(...WOOD_LODGE_DOORSTEP, a, b))).toBe(true);
    // The wild trees hidden on this way and right beside it stay away, the others come back.
    expect([1, 2, 3].map(id => [target, back].map(map => map.generatedSuppressions.includes(`resource-${id}`)))).toEqual([[true, true], [true, true], [true, false]]);
    expect(back.objects).toEqual(wood.objects); expect(terrainPlacementRefusal(target, back)).toBeNull();
  });
  it('lets people walk from the strip along the beach to the door, the table, the target and the ladder', () => {
    const { walk } = createIslandWalker(parse(JSON.stringify(build().document))), start = [540, 500] as const, seen = new Set([start.join(',')]), queue: (readonly [number, number])[] = [start];
    for (const [x, y] of queue) for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const nx = x + dx, ny = y + dy, id = `${nx},${ny}`;
      if (seen.has(id) || !(inGlade(nx, ny) || isTrail(nx, ny) || nx > 541) || nx > 547 || ny < 486 || ny > 513 || !walk(x, y, dx, dy) || !walk(nx, ny, -dx, -dy)) continue;
      seen.add(id); queue.push([nx, ny]);
    }
    expect(WOOD_LODGE_GOALS.filter(({ at }) => !seen.has(at.join(','))).map(({ what }) => what)).toEqual([]);
    expect(seen.has('531,496')).toBe(false);
  });

  it('reaches no further with its pictures and lights than a window of chunks sees', () => {
    const document = parse(JSON.stringify(build().document));
    expect(chunkMapRecordsReach(document.prefabs, registry, 6, mapRecordsExtent(document)).fits).toBe(true);
  });

  it('refuses when somebody has settled there, for a fruit tree, on other ground and when it is built twice', () => {
    expect(() => build({ world_chest: [{ id: 1, spaceId: 0, tileX: 531, tileY: 501 }] })).toThrow('somebody has settled');
    expect(() => build({ world_resource: [tree(3, 531, 501, 'tree_apple')] })).toThrow('needs another place first');
    expect(() => build({}, { ...base, cells: { ...base.cells, '531,501': { elevation: 0, surface: 'sand', biome: 'beach' } } } as typeof base)).toThrow('not level grass');
    expect(() => build({}, build().document)).toThrow('already built');
  });

  it('knows all its pieces, burns its lights at night and has its door where the ground is open', () => {
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset as string));
    expect(WOOD_LODGE_PIECES.filter(name => !known.has(name))).toEqual([]);
    for (const name of ['building_wood_lodge', 'building_wood_lodge_lookout']) expect([isClockLampAsset(name), highFires(name).length > 0]).toEqual([true, true]);
    const space = registry.spaces.get('space:wood_lodge')!, portal = (kind: string) => space.portals?.find(({ portalKind }) => portalKind === kind);
    expect([...registry.spaces.values()].filter(({ spaceId }) => spaceId === space.spaceId)).toHaveLength(1);
    expect([portal('wood_lodge_enter')?.fromTileX, portal('wood_lodge_enter')?.fromTileY]).toEqual(WOOD_LODGE_DOOR);
    expect([portal('wood_lodge_exit')?.toTileX, portal('wood_lodge_exit')?.toTileY]).toEqual(WOOD_LODGE_DOORSTEP);
    expect(RELEASE_STEPS).toContain('wood-lodge');
  });
});
