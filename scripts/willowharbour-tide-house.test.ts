import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, mapDocumentSemanticHash,
  parseMapDocumentV3, positionCollides, roomPlanCollisionForSpace, runtimeLandmarkPlaceablePlans, terrainPlacementRefusal, TOPSIDE_SPACE_ID,
} from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { site } from '../packages/world/src/resident-route.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import { buildSmallPlace, type ArtEntry } from './small-place.js';
import { BOARDS, buildTideHouse, CRATE, LAMP, SAND, SHORE, TIDE_DOOR, TIDE_GOALS, TIDE_HOUSE, TIDE_PIECES, TIDE_THINGS } from './willowharbour-village/tide-house.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
const artOf = (name: string) => art.assets.find(entry => entry.name === name)!;
/** The end of the quay: paving down to 411, grass and then a beach below it, and the sea east of 203, with a lamp and a crate. */
const near = (x: number, y: number) => x >= 188 && x <= 220 && y >= 396 && y <= 424;
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells };
  for (let y = 396; y <= 424; y += 1) for (let x = 188; x <= 220; x += 1) cells[`${x},${y}`] = y <= 411 ? { elevation: 0, surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_worn' }] }
    : y >= 417 || x === 203 || y === 416 && x >= 200 && x < 203 ? { elevation: 0, surface: 'sand', biome: 'beach' } : x > 203 ? { elevation: 0, surface: 'water', biome: 'water' } : { elevation: 0, surface: 'grass', biome: 'meadow' };
  const bare = parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => !near(tileX, tileY)) }));
  const { document } = buildSmallPlace(bare, bare.cells, {}, registry, artOf, art.revision, { ...TIDE_HOUSE, mark: 'here-', things: [{ art: 'prop_willow_quay_lamp', at: [200, 411] }, { art: 'prop_cf_quay_freight', at: [199, 412] }], site: near });
  return parse(JSON.stringify({ ...document, objects: document.objects.map(thing => thing.id.startsWith('here-willow-quay-lamp') ? { ...thing, id: LAMP.id } : thing.id.startsWith('here-cf-quay-freight') ? { ...thing, id: CRATE } : thing) }));
})();
const build = (tables = {}, map = base) => buildTideHouse(map, tables, registry, artOf, art.revision);

describe('the Tide House at the end of the quay', () => {
  it('puts the house and its slate down, moves the lamp, takes the crate and can be undone', () => {
    const target = parse(JSON.stringify(build().document)), changed = Object.keys(target.cells).filter(at => JSON.stringify(target.cells[at]) !== JSON.stringify(base.cells[at]));
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    expect(target.objects.filter(({ id }) => id.startsWith(TIDE_HOUSE.mark))).toHaveLength(TIDE_THINGS.length);
    expect(target.objects.find(({ id }) => id === LAMP.id)).toMatchObject({ tileX: LAMP.to[0], tileY: LAMP.to[1] });
    expect(target.objects.some(({ id }) => id === CRATE)).toBe(false);
    expect(changed.sort()).toEqual([...BOARDS, ...SAND].map(tile => tile.join(',')).sort());
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, createMapDocumentDelta(target, base))))).toBe(mapDocumentSemanticHash(base));
  });

  it('leaves a way to the door, along the quay behind the house, and to every place where people fish from the beach', () => {
    const { walk } = createIslandWalker(parse(JSON.stringify(build().document))), seen = new Set(['196,406']), queue: (readonly [number, number])[] = [[196, 406]];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const id = `${x + a},${y + b}`; if (seen.has(id) || !near(x + a, y + b) || !walk(x, y, a, b)) continue;
      seen.add(id); queue.push([x + a, y + b]);
    }
    for (const tile of [...TIDE_GOALS, ...SHORE]) expect(seen.has(tile.join(',')), tile.join(',')).toBe(true);
    for (const wall of ['202,413', '203,412']) expect(seen.has(wall), wall).toBe(false);
  });

  it('refuses when somebody has settled there, when the quay is not as it was, and when it is built twice', () => {
    expect(() => build({ world_chest: [{ id: 1, spaceId: 0, tileX: 203, tileY: 413 }] })).toThrow('somebody has settled');
    expect(() => build({}, { ...base, objects: base.objects.filter(({ id }) => id !== LAMP.id) })).toThrow('not where this step knows it');
    expect(() => build({}, { ...base, cells: { ...base.cells, '204,415': { elevation: 0, surface: 'sand', biome: 'beach' } } } as typeof base)).toThrow('no water beside the beach');
    expect(() => build({}, build().document)).toThrow('already built');
  });

  it('knows its pieces, and the door leads in and out', () => {
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset as string)), { portals = [] } = registry.spaces.get('space:willow_tide_house')!, [x, y] = TIDE_DOOR;
    expect(TIDE_PIECES.filter(name => !known.has(name))).toEqual([]);
    expect(portals.map(({ fromSpace, fromTileX, fromTileY, toTileX, toTileY }) => [fromSpace, fromTileX, fromTileY, toTileX, toTileY])).toEqual([['space:island', x, y, 16, 26], ['space:willow_tide_house', 16, 27, x, y + 1]]);
    expect(RELEASE_STEPS).not.toContain('village-tide-house');
  });

  it('has a bed for whoever sleeps there by day, and a stove at which everybody has a bench of their own, as at the oven of the bakery', () => {
    const space = registry.spaces.get('space:willow_tide_house')!, lodger = registry.npcs.get('npc:quay_night_buyer')!, sleep = lodger.rounds!.find(({ act }) => act === 'sleep')!, [bed] = sleep.stops;
    expect(sleep).toMatchObject({ from: 5, to: 22, spaceId: space.spaceId });
    expect(positionCollides(site(space.spaceId, bed!.tileX, bed!.tileY), roomPlanCollisionForSpace(registry, space.spaceId)!)).toBe(false);
    const stove = registry.objects.get('object:furniture_tide_galley_stove')!.components, oven = registry.objects.get('object:furniture_bakery_great_oven')!.components;
    // Slots of a thing in a house of the village are shut for guests: whatever has them can be opened there and never filled.
    expect([stove.container, stove.processor, stove.frame, stove.interactions]).toEqual([undefined, undefined, oven.frame, oven.interactions]);
    expect(stove.identity!.tags).toContain('station.oven');
    expect(runtimeLandmarkPlaceablePlans(registry).find(({ objectDefinitionId }) => objectDefinitionId === 'object:furniture_tide_galley_stove')).toMatchObject({ spaceId: space.spaceId, tileX: 12, tileY: 21 });
  });
});
