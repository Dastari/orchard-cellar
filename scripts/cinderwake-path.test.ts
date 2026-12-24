import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { MADE_WAY_LAND, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { CLIFF, GEOLOGY, inIsland, ISLAND, key, PAVING, RAIL, readCinderGround, SPAN, tileOf } from './cinderwake/ground.js';
import { type ArtEntry, mendCinderwake } from './cinderwake/mend.js';
import { newPockets, onFoot } from './cinderwake/on-foot.js';
import { buildPath, LAVA_BRIDGES, WAY_TILES, type BuiltPath } from './cinderwake/path.js';
import { ashShore, buildPlace, foundersGate } from './cinderwake/places.js';
import { cliffSheet, surveyCinderwake } from './cinderwake/survey.js';

const ART: ArtEntry[] = [CLIFF, GEOLOGY, PAVING, 'tile_cf_cinder_flow_shelf'].map((name, i) => ({ assetId: i + 1, name })), artOf = (piece: string): ArtEntry => ({ assetId: 100, name: `prop_cinder_${piece}` });
const faults = (map: MapDocumentV3) => [...surveyCinderwake(map, cliffSheet()), ...surveyMapDocument(map, ISLAND)].map(({ kind, tiles }) => `${kind} at ${tiles[0]!.join()}`);
const assets = (map: MapDocumentV3) => { const prefabs = new Map(map.prefabs.map(({ id, placements }) => [id, placements.map(({ assetName }) => assetName)])); return map.objects.filter(({ tileX, tileY }) => inIsland(tileX, tileY)).map(({ prefabId, tileX, tileY }) => ({ names: prefabs.get(prefabId) ?? [], tileX, tileY })); };
let before: MapDocumentV3, built: BuiltPath;
beforeAll(() => {
  const today = mendCinderwake(parseMapDocumentV3(gunzipSync(readFileSync(new URL('./cinderwake/before.json.gz', import.meta.url))).toString()), ART, 'art').document;
  before = [foundersGate(), ashShore()].reduce((map, place) => buildPlace(map, place, artOf, ART, 'art').document, today); built = buildPath(before);
}, 180_000);

describe('the ways of Cinderwake', () => {
  it('leaves nothing of the bright paving and of the old bridges on the island', () => {
    expect(assets(before).filter(({ names }) => names.includes(PAVING)).length).toBeGreaterThan(1500);
    expect(assets(built.document).filter(({ names }) => names.includes(PAVING) || names.includes(SPAN) || names.includes(RAIL))).toEqual([]);
    expect(new Set(WAY_TILES.map(({ x, y }) => key(x, y))).size).toBe(WAY_TILES.length);
    for (const { x, y, kind } of WAY_TILES) expect(built.document.cells[key(x, y)]!.parts, key(x, y)).toContainEqual({ slot: `path:${kind}`, family: MADE_WAY_LAND });
    // Twice gives the same map: a second run finds nothing to take away.
    expect(buildPath(built.document)).toMatchObject({ dropped: [], cells: WAY_TILES.length });
  });

  it('changes nothing for feet: same heights, same stairs, same ground, and every place is reached as before', () => {
    expect(built.document.transitions).toEqual(before.transitions);
    for (const [at, cell] of Object.entries(built.document.cells)) { const { parts: _new, ...now } = cell, { parts: _old, ...was } = before.cells[at]!; expect(now, at).toEqual(was); }
    expect(terrainPlacementRefusal(before, built.document)).toBeNull(); expect(terrainPlacementRefusal(built.document, before)).toBeNull();
    const old = onFoot(before), now = onFoot(built.document);
    expect([...old.reached].filter(at => !now.reached.has(at))).toEqual([]); expect(newPockets(old, now)).toEqual([]);
    // A lamp or a post may stand on the way, but there is always room beside it.
    const near = ({ x, y }: { readonly x: number; readonly y: number }) => [-1, 0, 1].some(dy => [-1, 0, 1].some(dx => now.reached.has(key(x + dx, y + dy))));
    expect(WAY_TILES.filter(tile => !near(tile)).map(({ x, y }) => key(x, y))).toEqual([]); expect(WAY_TILES.filter(({ x, y }) => now.reached.has(key(x, y))).length).toBeGreaterThan(WAY_TILES.length * 0.9);
    expect(built.goals.filter(({ at }) => !now.reached.has(at.join()))).toEqual([]);
  }, 180_000);

  it('is one way: it crosses the lava on its four bridges and hangs together, stairs included', () => {
    const ground = readCinderGround(built.document), way = new Set(WAY_TILES.map(({ x, y }) => key(x, y))), stairs = new Set(ground.stairs.flatMap(({ x, y }) => [-1, 0, 1].map(dy => key(x, y + dy))));
    for (const [from, to, y] of LAVA_BRIDGES) for (let x = from; x <= to; x += 1) for (let row = y; row < y + 3; row += 1) expect(way.has(key(x, row)), key(x, row)).toBe(true);
    // The road on the quay is not laid here: from there it runs on in two arms, the stairs to the north and the road to the east.
    const quay = (x: number, y: number) => x >= 643 && x <= 658 && y >= 200 && y <= 211, seen = new Set(['706,134']), next = ['706,134'];
    for (let at = next.pop(); at !== undefined; at = next.pop()) { const [x, y] = tileOf(at); for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) { const to = key(x + dx, y + dy); if (!seen.has(to) && (way.has(to) || stairs.has(to) || quay(x + dx, y + dy))) { seen.add(to); next.push(to); } } }
    expect([...way].filter(at => !seen.has(at))).toEqual([]);
  });

  it('gives the ground no new fault', () => { const old = new Set(faults(before)); expect(faults(built.document).filter(fault => !old.has(fault))).toEqual([]); }, 180_000);
});
