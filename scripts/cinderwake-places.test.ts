import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { collisionMapForCompiledMapDocument, compileMapDocument, createTileWalker, parseMapDocumentV3, surveyMapDocument, terrainDocumentForMapV3, terrainPlacementRefusal, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { CLIFF, GEOLOGY, inIsland, ISLAND, PAVING } from './cinderwake/ground.js';
import { type ArtEntry, mendCinderwake } from './cinderwake/mend.js';
import { ashShore, buildPlace, type CinderPlace, foundersGate, type PieceFacts, placeMark } from './cinderwake/places.js';
import { reshape } from './cinderwake/reshape.js';
import { cliffSheet, surveyCinderwake } from './cinderwake/survey.js';

const read = (file: string) => readFileSync(new URL(file, import.meta.url)), pieces = JSON.parse(read('./cinderwake/places/pieces.json').toString()) as Record<string, PieceFacts>;
const ART: ArtEntry[] = [CLIFF, GEOLOGY, PAVING, 'tile_cf_cinder_flow_shelf'].map((name, i) => ({ assetId: i + 1, name })), artOf = (piece: string): ArtEntry => ({ assetId: 100 + Object.keys(pieces).indexOf(piece), name: `prop_cinder_${piece}` });
const build = (map: MapDocumentV3, place: CinderPlace) => buildPlace(map, place, pieces, artOf, ART, 'art').document;
const faults = (map: MapDocumentV3) => [...surveyCinderwake(map, cliffSheet()), ...surveyMapDocument(map, ISLAND)].map(({ kind, tiles }) => `${kind} at ${tiles[0]!.join()}`);
/** Every tile somebody on foot gets to from the landing. */
function walked(map: MapDocumentV3): Set<string> {
  const walker = createTileWalker(collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))), liveMapObjectCollisionObstacles(map)), { tileX, tileY } = ISLAND.arrival, way: [number, number][] = [[tileX, tileY]], seen = new Set([`${tileX},${tileY}`]);
  for (const [x, y] of way) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const at = `${x + dx},${y + dy}`; if (inIsland(x + dx, y + dy) && !seen.has(at) && walker.walk(x, y, dx, dy)) { seen.add(at); way.push([x + dx, y + dy]); } }
  return seen;
}
let today: MapDocumentV3; beforeAll(() => { today = mendCinderwake(parseMapDocumentV3(gunzipSync(read('./cinderwake/before.json.gz')).toString()), ART, 'art').document; }, 120_000);

describe('the places of Cinderwake', () => {
  it('leaves the ground alone where nothing is asked for', () => {
    const { document, cells, dropped } = reshape(today, { tiles: new Map() }, ART, 'art');
    expect(cells).toBe(0); expect(dropped).toEqual([]); expect(document.cells).toEqual(today.cells); expect(document.transitions).toEqual(today.transitions); expect(faults(document)).toEqual([]);
  }, 120_000);

  it.each([0, 8])('has room for the gate %i tiles south of the fortress, with the ash shore', south => {
    const places = [foundersGate(south), ashShore()], target = places.reduce(build, today);
    expect(faults(target)).toEqual([]); expect(terrainPlacementRefusal(today, target)).toBeNull(); expect(terrainPlacementRefusal(target, today)).toBeNull();
    const seen = walked(target); expect(places.flatMap(({ goals }) => goals.filter(({ at }) => !seen.has(at.join())))).toEqual([]);
    for (const place of places) { expect(target.objects.filter(({ id }) => id.startsWith(placeMark(place.id)))).toHaveLength(place.things.length); expect(() => build(target, place)).toThrow('already built'); }
    const outside = (map: MapDocumentV3) => Object.entries(map.cells).filter(([at]) => !inIsland(...at.split(',').map(Number) as [number, number])); expect(outside(target)).toEqual(outside(today));
  }, 240_000);

  it('sees holes in the dark water', () => {
    const swells = new Set(today.prefabs.filter(({ placements }) => placements.length === 1 && placements[0]!.assetName === 'prop_cf_cinder_swell').map(({ id }) => id)), dry = { ...today, objects: today.objects.filter(({ prefabId }) => !swells.has(prefabId)) };
    expect(faults(today)).toEqual([]); expect(new Set(faults(dry).map(fault => fault.split(' ')[0]))).toEqual(new Set(['sea_hole']));
  }, 120_000);
});
