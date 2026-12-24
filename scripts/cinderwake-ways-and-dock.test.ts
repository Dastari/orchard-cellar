import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { boatReport } from './boat-ways.js';
import { CLIFF, GEOLOGY, ISLAND, key, PAVING, readCinderGround } from './cinderwake/ground.js';
import { buildHarbour, harbourPieces } from './cinderwake/harbour.js';
import { type ArtEntry, mendCinderwake } from './cinderwake/mend.js';
import { newPockets, onFoot, type OnFoot } from './cinderwake/on-foot.js';
import { buildPath, WAY_TILES } from './cinderwake/path.js';
import { ashShore, buildPlace, foundersGate } from './cinderwake/places.js';
import { cliffSheet, surveyCinderwake } from './cinderwake/survey.js';
import { woodOf } from './cinderwake/woods.js';

const ART: ArtEntry[] = [CLIFF, GEOLOGY, PAVING, 'tile_cf_cinder_flow_shelf'].map((name, i) => ({ assetId: i + 1, name })), artOf = (piece: string): ArtEntry => ({ assetId: 100, name: `prop_cinder_${piece}` });
const dock = (map: MapDocumentV3) => buildHarbour(map, artOf, 'art').document, ways = (map: MapDocumentV3) => buildPath(map).document;
const faults = (map: MapDocumentV3) => [...surveyCinderwake(map, cliffSheet()), ...surveyMapDocument(map, ISLAND)].map(({ kind, tiles }) => `${kind} at ${tiles[0]!.join()}`);
/** What lies and stands where, without the order it was laid in. */
const things = (map: MapDocumentV3) => { const names = new Map(map.prefabs.map(({ id, placements }) => [id, placements.map(({ assetName }) => assetName).join()])); return map.objects.map(({ prefabId, tileX, tileY, layer }) => `${tileX},${tileY} ${layer} ${names.get(prefabId)}`).sort(); };
let base: MapDocumentV3, both: MapDocumentV3, before: OnFoot, after: OnFoot;
beforeAll(() => {
  const today = mendCinderwake(parseMapDocumentV3(gunzipSync(readFileSync(new URL('./cinderwake/before.json.gz', import.meta.url))).toString()), ART, 'art').document;
  base = [foundersGate(), ashShore()].reduce((map, place) => buildPlace(map, place, artOf, ART, 'art').document, today); both = ways(dock(base)); before = onFoot(base); after = onFoot(both);
}, 180_000);

describe('the dock and the ways of Cinderwake in one step', () => {
  it('give the same map whichever is laid first', () => { const other = dock(ways(base)); expect(things(other)).toEqual(things(both)); expect(other.cells).toEqual(both.cells); });

  it('close no way, and boats keep theirs', () => {
    expect([...before.reached].filter(at => !after.reached.has(at))).toEqual([]); expect(newPockets(before, after)).toEqual([]);
    expect(terrainPlacementRefusal(base, both)).toBeNull(); expect(terrainPlacementRefusal(both, base)).toBeNull();
    const near = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }) => tileX > 630 && tileX < 672 && tileY > 188 && tileY < 228; expect(boatReport(both).faults.filter(near)).toEqual([]);
  });

  it('meet without a gap: one walks from the ferry up the stairs and out along the road, on slabs or on a way', () => {
    const ground = readCinderGround(both), paved = new Set([...WAY_TILES.map(({ x, y }) => key(x, y)), ...harbourPieces(() => false).filter(({ art }) => art.startsWith('floor') || art.startsWith('jetty_a')).map(({ at }) => at.join()), ...ground.stairs.flatMap(({ x, y }) => [-1, 0, 1].map(dy => key(x, y + dy)))]);
    const seen = new Set(['644,207']), next = ['644,207'];
    for (let at = next.pop(); at !== undefined; at = next.pop()) { const [x, y] = at.split(',').map(Number) as [number, number]; for (const to of [key(x + 1, y), key(x - 1, y), key(x, y + 1), key(x, y - 1)]) if (!seen.has(to) && paved.has(to) && after.reached.has(to)) { seen.add(to); next.push(to); } }
    for (const goal of ['652,196', '706,134', '703,201', '750,196']) expect(seen.has(goal), goal).toBe(true);
  });

  it('leave nothing of the bright paving and give the ground no new fault', () => {
    expect(things(both).filter(thing => thing.endsWith(PAVING))).toEqual(things(base).filter(thing => { const [x, y] = thing.split(' ')[0]!.split(',').map(Number) as [number, number]; return thing.endsWith(PAVING) && (x < ISLAND.minX || x > ISLAND.maxX || y < ISLAND.minY || y > ISLAND.maxY); }));
    const old = new Set(faults(base)); expect(faults(both).filter(fault => !old.has(fault))).toEqual([]);
  }, 180_000);

  it('can each go alone', () => { for (const make of [dock, ways]) { const alone = onFoot(make(base)); expect([...before.reached].filter(at => !alone.reached.has(at))).toEqual([]); expect(newPockets(before, alone)).toEqual([]); } });

  it('let no tree grow that was not there with the old road, and none stands on a way', () => {
    const [old, now] = [base, both].map(map => woodOf(map, { camps: [], sites: [] })) as [ReturnType<typeof woodOf>, ReturnType<typeof woodOf>];
    expect([...now.trees.keys()].filter(at => !old.trees.has(at))).toEqual([]); expect(old.trees.size - now.trees.size).toBeLessThan(60); expect([now.under, now.clearing]).toEqual([old.under, old.clearing]);
    expect(WAY_TILES.filter(({ x, y }) => now.trees.has(key(x, y)))).toEqual([]);
  });
});
