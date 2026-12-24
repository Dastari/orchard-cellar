import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, parseMapDocumentV3, solidPartFamily, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { squaresToJudge, woodCellChanges } from '../packages/studio/src/world-chunks/wood-ground.js';
import type { WoodTerrain } from '../packages/studio/src/world-chunks/wood-pictures.js';
import { CLIFF, GEOLOGY, inIsland, ISLAND, key, PAVING, readCinderGround, type Tile, tileOf } from './cinderwake/ground.js';
import { type ArtEntry, mendCinderwake } from './cinderwake/mend.js';
import { newPockets, onFoot, type OnFoot } from './cinderwake/on-foot.js';
import { ashShore, buildPlace, foundersGate } from './cinderwake/places.js';
import { cliffSheet, surveyCinderwake } from './cinderwake/survey.js';
import { BEHIND, type GrownWood, growWood, type KeepOff, KIND, woodGoals, woodOf, WOODS } from './cinderwake/woods.js';

const ART: ArtEntry[] = [CLIFF, GEOLOGY, PAVING, 'tile_cf_cinder_flow_shelf'].map((name, i) => ({ assetId: i + 1, name })), artOf = (piece: string): ArtEntry => ({ assetId: 100, name: `prop_cinder_${piece}` });
/** What grows and is gathered on the island. */
const SITES: readonly Tile[] = [[728, 172], [727, 165], [674, 207], [681, 201], [710, 208], [718, 209]];
const keep: KeepOff = { camps: [...bootstrapContentRegistry().encounters.values()].filter(({ tileX, tileY }) => inIsland(tileX, tileY)), sites: SITES };
const faults = (map: MapDocumentV3) => [...surveyCinderwake(map, cliffSheet()), ...surveyMapDocument(map, ISLAND)].map(({ kind, tiles }) => `${kind} at ${tiles[0]!.join()}`);
const sizes = ({ trees }: GrownWood) => WOODS.map(({ id }) => [...trees.values()].filter(place => place === id).length);

let today: MapDocumentV3, before: OnFoot, grown: GrownWood, after: OnFoot;
beforeAll(async () => {
  today = mendCinderwake(parseMapDocumentV3(gunzipSync(readFileSync(new URL('./cinderwake/before.json.gz', import.meta.url))).toString()), ART, 'art').document;
  grown = await growWood(today, keep); before = onFoot(today); after = onFoot(grown.document);
}, 120_000);

describe('the burnt forest of Cinderwake', () => {
  it('stands at the nine places as it was shown', () => {
    expect(sizes(grown)).toEqual([1517, 429, 222, 59, 76, 145, 288, 151, 145]); expect(grown.under.size).toBe(6); expect(grown.clearing.size).toBe(20);
    for (const at of grown.trees.keys()) expect(grown.document.cells[at]).toMatchObject({ collision: 'force_block', collisionReason: 'forest', parts: expect.arrayContaining([{ slot: 'forest', family: KIND }]) as unknown });
    for (const at of grown.under) { expect(grown.document.cells[at]!.parts).toContainEqual({ slot: 'forest', family: 'under' }); expect(grown.document.cells[at]!.collision).toBe(today.cells[at]!.collision); }
  });

  it('closes no way: only the trees and the strips behind them are lost', () => {
    for (const at of grown.trees.keys()) expect(after.stand(...tileOf(at)), at).toBe(false);
    expect([...before.reached].filter(at => !after.reached.has(at) && !grown.trees.has(at) && !grown.behind.has(at))).toEqual([]);
    expect(newPockets(before, after)).toEqual([]); expect(woodGoals(grown).filter(({ at }) => !after.reached.has(at.join()))).toEqual([]);
    expect(grown.behind.size).toBeLessThan(80);
  });

  it('keeps away from fights, roads, stairs and things to gather', () => {
    const ground = readCinderGround(today);
    for (const at of grown.trees.keys()) {
      const [x, y] = tileOf(at);
      expect(ground.kind(x, y), at).toBe('ash'); expect(ground.laid(x, y).some(({ asset }) => asset === PAVING), at).toBe(false);
      expect(keep.camps.filter(camp => Math.hypot(camp.tileX - x, camp.tileY - y) < camp.radiusTiles + 2), at).toEqual([]);
      expect(ground.stairs.filter(stair => Math.abs(stair.x - x) < 5 && Math.abs(stair.y - y) < 5), at).toEqual([]);
    }
    for (const [x, y] of SITES) for (let south = -2; south < 10; south += 1) for (let dx = -3; dx <= 3; dx += 1) expect(grown.trees.has(key(x + dx, y + south))).toBe(false);
    expect(today.landmarks.filter(({ tileX, tileY }) => grown.trees.has(key(tileX, tileY)))).toEqual([]);
    // Whatever a player has put up gets room as well.
    const [first] = grown.trees.keys(), [x, y] = tileOf(first!), beside = woodOf(today, { ...keep, rows: [[x, y]] }); expect(beside.trees.has(first!)).toBe(false);
  }, 120_000);

  it('may be planted and taken away again, and changes nothing else', async () => {
    expect(terrainPlacementRefusal(today, grown.document)).toBeNull(); expect(terrainPlacementRefusal(grown.document, today)).toBeNull(); expect(faults(grown.document)).toEqual([]);
    const touched = new Set([...grown.trees.keys(), ...grown.under, ...grown.behind]), plain = (map: MapDocumentV3) => Object.entries(map.cells).filter(([at]) => !touched.has(at)); expect(plain(grown.document)).toEqual(plain(today));
    const gone = new Set(grown.dropped); expect({ ...grown.document, cells: today.cells, objects: today.objects }).toEqual(today); expect(grown.document.objects).toEqual(today.objects.filter(({ id }) => !gone.has(id)));
    await expect(growWood(grown.document, keep)).rejects.toThrow('already on the map');
  }, 120_000);

  it('takes the edge of a tree from the painter, and closes a tree that opens only to a strip behind the wood', async () => {
    const [free] = grown.trees.keys(), shut = [...grown.trees.keys()].find(tree => { const [x, y] = tileOf(tree); return grown.behind.has(key(x - 1, y)) && [key(x + 1, y), key(x, y - 1), key(x, y + 1)].every(near => grown.trees.has(near)); })!;
    /** As the painter answers: these two trees close only a part of their tiles. */
    const painted = (planted: MapDocumentV3): MapDocumentV3 => ({ ...planted, cells: { ...planted.cells, ...Object.fromEntries(([[free!, ['....', '....', '####', '####']], [shut, ['...#', '...#', '...#', '...#']]] as const).map(([at, rows]) => [at, { ...planted.cells[at]!, collision: undefined, collisionReason: undefined, parts: [...planted.cells[at]!.parts!, { slot: 'solid', family: solidPartFamily(rows) }] }])) } });
    const { behind, document } = await growWood(today, keep, painted); expect(behind.has(free!)).toBe(false); expect(document.cells[free!]!.collision).toBeUndefined();
    expect(behind.has(shut)).toBe(true); expect(document.cells[shut]).toMatchObject({ collision: 'force_block', collisionReason: BEHIND }); expect(newPockets(before, onFoot(document))).toEqual([]);
  }, 120_000);

  it('stays closed behind the wood when the ground is closed as painted once more', () => {
    const { cells, width, height } = grown.document, all = Object.entries(cells).map(([at, cell]) => { const [x, y] = tileOf(at); return [y * width + x, cell] as const; }), elevations = new Int8Array(width * height), biomes = new Uint8Array(width * height);
    for (const [at, { elevation = 0 }] of all) elevations[at] = elevation;
    const terrain = { width, height, elevations, biomes, cellParts: new Map(all.flatMap(([at, { parts }]) => parts === undefined ? [] : [[at, parts]])) } as unknown as WoodTerrain, judged = squaresToJudge(cells, terrain, []);
    expect(judged.length).toBeGreaterThan(20); expect([...woodCellChanges(cells, terrain, judged.map(square => ({ ...square, edges: [] }))).keys()]).toEqual([]);
  });

  it('stands the same beside the gate and the ash shore', async () => {
    const built = [foundersGate(), ashShore()].reduce((map, place) => buildPlace(map, place, artOf, ART, 'art').document, today), wood = await growWood(built, keep), feet = onFoot(wood.document);
    expect(sizes(wood)).toEqual(sizes(grown)); expect(faults(wood.document)).toEqual([]); expect(newPockets(before, feet)).toEqual([]); expect(woodGoals(wood).filter(({ at }) => !feet.reached.has(at.join()))).toEqual([]);
  }, 120_000);
});
