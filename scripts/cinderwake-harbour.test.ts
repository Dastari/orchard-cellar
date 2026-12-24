import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { boatReport } from './boat-ways.js';
import { CLIFF, GEOLOGY, ISLAND, PAVING } from './cinderwake/ground.js';
import { BROKEN, buildHarbour, HARBOUR_SET, harbourPieces, quayEdges } from './cinderwake/harbour.js';
import { type ArtEntry, mendCinderwake } from './cinderwake/mend.js';
import { newPockets, onFoot, type OnFoot } from './cinderwake/on-foot.js';
import { cliffSheet, surveyCinderwake } from './cinderwake/survey.js';

const read = (file: string) => readFileSync(new URL(file, import.meta.url));
const ART: ArtEntry[] = [CLIFF, GEOLOGY, PAVING, 'tile_cf_cinder_flow_shelf'].map((name, i) => ({ assetId: i + 1, name })), artOf = (piece: string): ArtEntry => ({ assetId: 100, name: `prop_cinder_${piece}` });
const near = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }) => tileX > 630 && tileX < 672 && tileY > 188 && tileY < 228;
let today: MapDocumentV3, target: MapDocumentV3, before: OnFoot, after: OnFoot;
beforeAll(() => { today = mendCinderwake(parseMapDocumentV3(gunzipSync(read('./cinderwake/before.json.gz')).toString()), ART, 'art').document; target = buildHarbour(today, artOf, 'art').document; before = onFoot(today); after = onFoot(target); }, 120_000);

describe('the timber dock of Cinderwake', () => {
  it('closes no way: whoever could stand somewhere still can, and nobody is shut in', () => {
    expect([...before.reached].filter(at => !after.reached.has(at))).toEqual([]); expect(newPockets(before, after)).toEqual([]);
    // Lamps and the bench have smaller feet than the old torches had. Whoever stands there now stands on the quay: nobody gets onto the water.
    const gained = [...after.reached].filter(at => !before.reached.has(at)); expect(gained.length).toBeLessThan(12); expect(gained.filter(at => target.cells[at]?.surface === 'water' || !harbourPieces(() => false).some(({ art, at: tile }) => art.startsWith('floor') && tile.join() === at))).toEqual([]);
  });
  it('stands on ground without a fault, forwards and back', () => {
    expect([...surveyCinderwake(target, cliffSheet()), ...surveyMapDocument(target, ISLAND)].map(({ kind, detail, tiles }) => `${kind} (${detail}) at ${tiles[0]!.join()}`)).toEqual([]);
    expect(terrainPlacementRefusal(today, target)).toBeNull(); expect(terrainPlacementRefusal(target, today)).toBeNull();
  });
  it('leaves the ferry boat and every rowing boat their way out', () => { expect(boatReport(target).faults.filter(near)).toEqual([]); expect(target.objects.filter(({ id }) => id === 'hearth-cinder-ferry-boat' || id === 'hearth-cinder-supply-cache')).toHaveLength(2); });
  it('takes the whole old dock away, once', () => {
    const names = new Map(target.prefabs.map(({ id, placements }) => [id, placements[0]?.assetName ?? ''])), left = target.objects.filter(({ tileX, tileY }) => tileX >= 640 && tileX <= 659 && tileY >= 196 && tileY <= 216).map(({ prefabId }) => names.get(prefabId)!);
    expect(left.filter(name => /quay_|barrel$|fishing_dock|bench|sign$|torch/u.test(name) && !name.startsWith('prop_cinder_harbour_'))).toEqual([]);
    expect(() => buildHarbour(target, artOf, 'art')).toThrow('already built');
  });
  it('blocks only where something blocked before, and has every piece in the palette under a name of its own', () => {
    const known = new Map(target.prefabs.filter(({ id }) => id.includes('harbour-')).map(({ title, placements }) => [title, placements[0]!.assetName])), all = Object.entries(HARBOUR_SET).flatMap(([art, titles]) => titles.map(title => [title, `prop_cinder_harbour_${art}`] as const));
    expect(new Set(all.map(([title]) => title)).size).toBe(all.length); for (const [title, art] of all) expect(known.get(title), title).toBe(art);
    const sea = (x: number, y: number) => today.cells[`${x},${y}`]?.surface === 'water', drawn = new Map(Object.entries(HARBOUR_SET).map(([art, titles]) => [art, titles.length])); for (const { art, frame } of harbourPieces(sea)) expect(frame, art).toBeLessThan(drawn.get(art)!);
    for (const at of BROKEN) expect(before.reached.has(at.join())).toBe(false);
  });
  it('finds the edges and corners of a quay of any shape', () => {
    // Four by four tiles with the north-east one missing, water all round. A southern corner has the side itself, so no western or eastern edge lies there.
    const quay = (x: number, y: number) => x >= 0 && x < 4 && y >= 0 && y < 4 && !(x === 3 && y === 0), tiles = Array.from({ length: 16 }, (_, i) => [i % 4, Math.floor(i / 4)] as const), found = quayEdges(tiles, quay, (x, y) => !quay(x, y)), at = (art: string) => found.filter(piece => piece.art === art).map(piece => `${piece.at.join()}${art === 'corner' ? `:${piece.frame}` : ''}`);
    expect(at('edge_north')).toEqual(['0,0', '1,0', '2,0', '3,1']); expect(at('edge_south')).toEqual(['0,3', '1,3', '2,3', '3,3']); expect(at('edge_west')).toEqual(['0,0', '0,1', '0,2']); expect(at('edge_east')).toEqual(['2,0', '3,1', '3,2']);
    expect(at('corner')).toEqual(['0,0:2', '2,0:3', '2,1:7', '3,1:3', '0,3:0', '3,3:1']);
  });
});
