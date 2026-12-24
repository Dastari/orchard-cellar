import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TILE_SIZE_FIXED, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { CLIFF, GEOLOGY, inIsland, ISLAND, PAVING, readCinderGround } from './cinderwake/ground.js';
import { type ArtEntry, mendCinderwake } from './cinderwake/mend.js';
import { guardsAway, misplacedFights, newPockets, onFoot, type OnFoot } from './cinderwake/on-foot.js';
import { ashShore, buildPlace, BURNS, type CinderPlace, FLAT, foundersGate, placeMark } from './cinderwake/places.js';
import { reshape } from './cinderwake/reshape.js';
import { cliffSheet, surveyCinderwake } from './cinderwake/survey.js';

const read = (file: string) => readFileSync(new URL(file, import.meta.url));
const ART: ArtEntry[] = [CLIFF, GEOLOGY, PAVING, 'tile_cf_cinder_flow_shelf'].map((name, i) => ({ assetId: i + 1, name })), artOf = (piece: string): ArtEntry => ({ assetId: 100, name: `prop_cinder_${piece}` });
const build = (map: MapDocumentV3, place: CinderPlace) => buildPlace(map, place, artOf, ART, 'art').document;
const faults = (map: MapDocumentV3) => [...surveyCinderwake(map, cliffSheet()), ...surveyMapDocument(map, ISLAND)].map(({ kind, tiles }) => `${kind} at ${tiles[0]!.join()}`);
interface Sprite { readonly size: readonly [number, number]; readonly anchor: readonly [number, number]; readonly frames: Readonly<Record<string, unknown>> }
const sprite = (piece: string) => JSON.parse(read(`../packages/assets/props/prop_cinder_${piece}.sprite.json`).toString()) as Sprite;
/** Higher ground behind a thing is painted later and one row up for each level: its lower edge must not come below the top of the picture (BUG-175). */
function hidden(map: MapDocumentV3, { things }: CinderPlace): string[] {
  const ground = readCinderGround(map), found: string[] = [];
  for (const { art, at: [x, y] } of things) {
    const { size: [width], anchor: [left, up] } = sprite(art), level = ground.level(x, y), from = x + Math.floor((8 - left) / 16), to = x + Math.ceil((8 - left + width) / 16) - 1;
    for (let column = from; column <= to; column += 1) for (let row = y; row > y - 16; row -= 1) { const over = ground.level(column, row) - level; if (over > 0 && (row - over + 1) * 16 > (y + 1) * 16 - up) found.push(`${art} at ${x},${y} under ${column},${row}`); }
  }
  return found;
}
/** What lies flat needs ground of its own height under the whole picture: over a rim or a cut corner it would hang in the air. */
const LIES: ReadonlySet<string> = new Set([...FLAT, 'gutter', 'key_mould']);
function overhang(map: MapDocumentV3, { things }: CinderPlace): string[] {
  const ground = readCinderGround(map);
  return things.filter(({ art }) => LIES.has(art)).flatMap(({ art, at: [x, y] }) => {
    const { size: [width, height], anchor: [left, up] } = sprite(art), column = (pixel: number) => x + Math.floor((8 - left + pixel) / 16), row = (pixel: number) => y + 1 + Math.floor((pixel - up) / 16), found: string[] = [];
    for (let at = column(0); at <= column(width - 1); at += 1) for (let line = row(0); line <= row(height - 1); line += 1) if (ground.level(at, line) !== ground.level(x, y)) found.push(`${art} over ${at},${line}`);
    return found;
  });
}
let today: MapDocumentV3, before: OnFoot; beforeAll(() => { today = mendCinderwake(parseMapDocumentV3(gunzipSync(read('./cinderwake/before.json.gz')).toString()), ART, 'art').document; before = onFoot(today); }, 120_000);

describe('the places of Cinderwake', () => {
  it('leaves the ground alone where nothing is asked for', () => {
    const { document, cells, dropped } = reshape(today, { tiles: new Map() }, ART, 'art');
    expect(cells).toBe(0); expect(dropped).toEqual([]); expect(document.cells).toEqual(today.cells); expect(document.transitions).toEqual(today.transitions); expect(faults(document)).toEqual([]);
  }, 120_000);

  it('has room for the gate and the ash shore', () => {
    const places = [foundersGate(), ashShore()], target = places.reduce(build, today);
    expect(faults(target)).toEqual([]); expect(terrainPlacementRefusal(today, target)).toBeNull(); expect(terrainPlacementRefusal(target, today)).toBeNull();
    const after = onFoot(target), seen = after.reached; expect(newPockets(before, after)).toEqual([]); expect(places.flatMap(({ goals }) => goals.filter(({ at }) => !seen.has(at.join())))).toEqual([]);
    expect(places.flatMap(place => [...hidden(target, place), ...overhang(target, place)])).toEqual([]);
    // Between the cliff of the yard and its moat runs a strip one tile wide, the only way east from the stairs: nothing may narrow it.
    const strip = { left: 714, top: 124.5, right: 729, bottom: 125.5 }; expect(liveMapObjectCollisionObstacles(target).filter(({ left, top, right, bottom }) => right > strip.left * TILE_SIZE_FIXED && left < strip.right * TILE_SIZE_FIXED && bottom > strip.top * TILE_SIZE_FIXED && top < strip.bottom * TILE_SIZE_FIXED)).toEqual([]);
    // Every piece that was drawn for the two places is used.
    expect(new Set(places.flatMap(({ things }) => things.map(({ art }) => art))).size).toBe(37);
    // The Warden stands on the yard: its row goes from height 3 to 4 before the map does.
    const warden = { id: 'encounter:cinder_caldera_warden', tileX: 721, tileY: 117, members: [{ enemy: 'enemy:caldera_warden', tileX: 721, tileY: 117 }] } as const, level = (map: MapDocumentV3) => { const ground = readCinderGround(map); return (x: number, y: number) => ground.level(x, y); };
    expect(seen.has('721,117')).toBe(true); expect(misplacedFights([{ ...warden, elevation: 3 }], level(today))).toEqual([]); expect(misplacedFights([{ ...warden, elevation: 4 }], level(target))).toEqual([]);
    expect(misplacedFights([{ ...warden, elevation: 3 }], level(target))).toEqual(['encounter:cinder_caldera_warden needs elevation 4, not 3']);
    for (const place of places) { expect(target.objects.filter(({ id }) => id.startsWith(placeMark(place.id)))).toHaveLength(place.things.length); expect(() => build(target, place)).toThrow('already built'); }
    const outside = (map: MapDocumentV3) => Object.entries(map.cells).filter(([at]) => !inIsland(...at.split(',').map(Number) as [number, number])); expect(outside(target)).toEqual(outside(today));
  }, 240_000);

  it('can build the shore alone, from its own sixteen pieces', () => {
    const shore = ashShore(), target = build(today, shore), after = onFoot(target), seen = after.reached;
    expect(new Set(shore.things.map(({ art }) => art))).toEqual(new Set(['ash_cart', 'ash_heap', 'ash_heap_small', 'brazier', 'buried_chimney', 'buried_house', 'columns_1', 'door_fish', 'iron_post', 'ledger', 'sea_arch', 'sea_columns_1', 'sea_columns_2', 'sea_columns_3', 'shore_crates', 'wreck']));
    expect(faults(target)).toEqual([]); expect(terrainPlacementRefusal(today, target)).toBeNull(); expect(terrainPlacementRefusal(target, today)).toBeNull(); expect(shore.goals.filter(({ at }) => !seen.has(at.join()))).toEqual([]);
    expect(newPockets(before, after)).toEqual([]); expect(target.objects.some(({ id }) => id.startsWith(placeMark('gate')))).toBe(false);
  }, 240_000);

  it('puts nothing on the ground layer that hangs below its foot line', () => { for (const art of FLAT) { const { size: [, height], anchor: [, up] } = sprite(art); expect(height - 1 - up, art).toBeLessThanOrEqual(0); } });

  it('lets every fire burn', () => { for (const { art } of [...foundersGate().things, ...ashShore().things]) expect(Object.keys(sprite(art).frames), art).toEqual([BURNS.has(art) ? 'burn' : 'base']); });

  it('waits for a guard who is away from home', () => {
    const fight = { id: 'encounter:cinder_caldera_warden', tileX: 721, tileY: 117, elevation: 4, members: [{ enemy: 'enemy:caldera_warden', tileX: 721, tileY: 117 }] } as const, home = { displayName: 'Caldera Warden', spaceId: 0, x: 184704, y: 30080, homeX: 184704, homeY: 30080 };
    expect(guardsAway([fight], [home, { ...home, homeX: 140000, x: 150000 }, { ...home, spaceId: 3, x: 0 }])).toEqual([]);
    expect(guardsAway([fight], [{ ...home, y: 31360 }])).toEqual(['Caldera Warden is at 721,122, at home at 721,117']); expect(guardsAway([], [{ ...home, y: 31360 }])).toEqual([]);
  });

  it('sees holes in the dark water', () => {
    const swells = new Set(today.prefabs.filter(({ placements }) => placements.length === 1 && placements[0]!.assetName === 'prop_cf_cinder_swell').map(({ id }) => id)), dry = { ...today, objects: today.objects.filter(({ prefabId }) => !swells.has(prefabId)) };
    expect(faults(today)).toEqual([]); expect(new Set(faults(dry).map(fault => fault.split(' ')[0]))).toEqual(new Set(['sea_hole']));
  }, 120_000);
});
