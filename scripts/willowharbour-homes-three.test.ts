import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta,
  mapDocumentSemanticHash, objectBounds, parseMapDocumentV3, positionCollides, roomPlanCollisionForSpace, terrainPlacementRefusal, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID,
} from '../packages/sim/src/index.js';
import { homeFaults } from '../packages/sim/src/living/harbour.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import { buildSmallPlace, type ArtEntry } from './small-place.js';
import { buildHouses, HOUSES, HOUSES_GOALS, HOUSES_PIECES, HOUSES_THINGS, inHousesSite, isWorn, RIVER_DOOR, ROPE_WALK_DOOR, SQUARE, SQUARE_DOOR, STOCKS, WAY_DOWN } from './willowharbour-village/homes-three.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
const artOf = (name: string) => art.assets.find(entry => entry.name === name)!;
/** Level grass between the river and the mill, with the stocks on the square and an oak before the door of the rope walk. */
const near = (x: number, y: number) => x >= 138 && x <= 176 && y >= 390 && y <= 450;
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells };
  for (let y = 390; y <= 450; y += 1) for (let x = 138; x <= 176; x += 1) cells[`${x},${y}`] = { elevation: 0, surface: 'grass', biome: 'meadow' };
  const bare = parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => !near(tileX, tileY)) }));
  const { document } = buildSmallPlace(bare, bare.cells, {}, registry, artOf, art.revision, { ...HOUSES, mark: 'here-', things: [{ art: 'prop_willow_stocks', at: [159, 401] }, { art: 'prop_garden_bench', at: [160, 444] }], site: () => true });
  return parse(JSON.stringify({ ...document,
    prefabs: document.prefabs.map(prefab => prefab.id !== 'here-garden-bench' ? prefab : { ...prefab, title: 'tree_cf_oak_mature', placements: prefab.placements.map(part => ({ ...part, assetName: 'tree_cf_oak_mature', assetId: artOf('tree_cf_oak_mature').assetId })) }),
    objects: document.objects.map(thing => thing.id.startsWith('here-willow-stocks') ? { ...thing, id: STOCKS.id } : thing) }));
})();
const build = (tables = {}, map = base) => buildHouses(map, tables, registry, artOf, art.revision);

describe('the house on the square, the house by the river and the rope walk', () => {
  it('puts them and their things down, moves the stocks, fells what hangs before a door and can be undone', () => {
    const { document, felled } = build(), target = parse(JSON.stringify(document));
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    expect(target.objects.filter(({ id }) => id.startsWith(HOUSES.mark))).toHaveLength(HOUSES_THINGS.length);
    expect(target.objects.find(({ id }) => id === STOCKS.id)).toMatchObject({ tileX: STOCKS.to[0], tileY: STOCKS.to[1] });
    expect(felled).toHaveLength(1);
    expect(Object.keys(target.cells).filter(at => JSON.stringify(target.cells[at]) !== JSON.stringify(base.cells[at])).every(at => { const [x, y] = at.split(',').map(Number) as [number, number]; return isWorn(x, y) && near(x, y); })).toBe(true);
    const undo = createMapDocumentDelta(target, base);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, undo)))).toBe(mapDocumentSemanticHash(base));
  });

  it('leaves a way to every door and round everything', () => {
    const { walk } = createIslandWalker(parse(JSON.stringify(build().document))), start = [154, 420] as const, seen = new Set([start.join(',')]), queue: (readonly [number, number])[] = [start];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const id = `${x + a},${y + b}`; if (seen.has(id) || !near(x + a, y + b) || !walk(x, y, a, b)) continue;
      seen.add(id); queue.push([x + a, y + b]);
    }
    for (const tile of HOUSES_GOALS) expect(seen.has(tile.join(',')), tile.join(',')).toBe(true);
  });

  it('leaves the hatch beside the house open, on the ground and in the picture', () => {
    for (const [x, y] of WAY_DOWN) expect(inHousesSite(x, y), `${x},${y}`).toBe(false);
    expect(WAY_DOWN.every(([x, y]) => HOUSES_GOALS.some(([a, b]) => a === x && b === y) || y === 396)).toBe(true);
    // The walls end where the tile of the hatch begins.
    const right = Math.max(...objectBounds('building_willow_square')!.feet!.map(([, , edge]) => edge));
    expect(SQUARE[0] * 16 + 8 + right).toBeLessThanOrEqual(162 * 16);
  });

  it('can be made again after an undo, which leaves the trodden way at an open door', () => {
    const target = parse(JSON.stringify(build().document)), [x, y] = RIVER_DOOR, left = [`${x},${y}`, `${x},${y + 1}`];
    for (const at of left) expect(target.cells[at]?.parts?.[0]?.family, at).toBe('village_worn');
    const after = parse(JSON.stringify({ ...base, cells: { ...base.cells, ...Object.fromEntries(left.map(at => [at, target.cells[at]])) } }));
    expect(mapDocumentSemanticHash(parse(JSON.stringify(build({}, after).document)))).toBe(mapDocumentSemanticHash(target));
    // Other ground than this way still stops it, and so does a slope with the way on it.
    for (const cell of [{ elevation: 0, surface: 'stone', parts: [{ slot: 'surface', family: 'village_setts' }], biome: 'paving' }, { ...target.cells[left[0]!], elevation: 1 }])
      expect(() => build({}, { ...base, cells: { ...base.cells, [left[0]!]: cell } } as typeof base)).toThrow('no level grass');
  });

  it('refuses when somebody has settled there, on a slope and when it is built twice', () => {
    expect(() => build({ world_chest: [{ id: 1, spaceId: 0, tileX: 160, tileY: 437 }] })).toThrow('somebody has settled');
    expect(() => build({}, { ...base, cells: { ...base.cells, '148,414': { elevation: 1, surface: 'grass', biome: 'meadow' } } } as typeof base)).toThrow('no level grass');
    expect(() => build({}, { ...base, objects: base.objects.filter(({ id }) => id !== STOCKS.id) })).toThrow('not where this step knows it');
    expect(() => build({}, build().document)).toThrow('already built');
  });

  it('knows its pieces, and every door leads in and out', () => {
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset as string));
    expect(HOUSES_PIECES.filter(name => !known.has(name))).toEqual([]);
    for (const [id, [x, y]] of [['space:willow_square_house', SQUARE_DOOR], ['space:willow_river_house', RIVER_DOOR], ['space:willow_rope_walk', ROPE_WALK_DOOR]] as const) {
      const { portals = [] } = registry.spaces.get(id)!;
      expect(portals.filter(({ fromTileX, fromTileY, toSpace }) => fromTileX === x && fromTileY === y && toSpace === id)).toHaveLength(1);
      expect(portals.filter(({ toTileX, toTileY, fromSpace }) => toTileX === x && toTileY === y + 1 && fromSpace === id)).toHaveLength(1);
    }
    expect(RELEASE_STEPS).not.toContain('village-houses');
  });

  it('gives everybody who lives there a bed and a free tile to work on, and the rope walk a wheel that makes rope', () => {
    const people = [...registry.npcs.values()].filter(({ id }) => /^npc:willow_(?:councillor|midwife|rope_maker)$/u.test(id)), centre = (tile: number) => tile * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(people).toHaveLength(3);
    expect(homeFaults(registry).filter(({ person }) => people.some(({ id }) => id === person))).toEqual([]);
    for (const { id, home } of people) expect(positionCollides({ x: centre(home.tileX), y: centre(home.tileY) }, roomPlanCollisionForSpace(registry, home.spaceId)!), id).toBe(false);
    const rope = [...registry.recipes.values()].filter(({ stationRequirement }) => stationRequirement?.objectTag === 'station.rope_walk');
    expect(rope.map(({ id }) => id)).toEqual(['recipe:rope_walk_rope']);
    expect(registry.spaces.get('space:willow_rope_walk')!.landmarks!.some(({ decorations }) => decorations.some(({ placeable }) => placeable !== undefined && registry.objects.get(placeable.object as never)!.components.identity?.tags.includes('station.rope_walk') === true))).toBe(true);
  });
});
