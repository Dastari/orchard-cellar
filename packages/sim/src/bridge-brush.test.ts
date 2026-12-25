import { describe, expect, it } from 'vitest';
import { bridgeAsDeck, bridgePlanFor, bridgeStroke, bridgeUnder, withBridge, withoutBridge, type BridgeChoice } from './bridge-brush.js';
import { deckFaults } from './deck-brush.js';
import { migrateMapDocumentV2, normalizeMapDocumentV3, parseMapDocumentV3, serializeMapDocumentV3, type MapDocumentV3 } from './map-document-v3.js';
import { createEmptyMapDocument } from './terrain-lab.js';

const pictures = () => ({ assetId: 1, revision: 'a'.repeat(64) }), at = (tileX: number, tileY: number) => ({ tileX, tileY });
const stone: BridgeChoice = { kind: 'stone', place: 'village', lanterns: true, width: null };
const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'river', title: 'River', width: 60, height: 40 }));
type Cell = MapDocumentV3['cells'][string];
function map(cell: (x: number, y: number) => Cell | null): MapDocumentV3 { const cells: Record<string, Cell> = {}; for (let y = 0; y < 40; y += 1) for (let x = 0; x < 60; x += 1) { const own = cell(x, y); if (own) cells[`${x},${y}`] = own; } return { ...empty, cells: { ...empty.cells, ...cells } }; }
const water: Cell = { surface: 'water', biome: 'freshwater' }, brick: Cell = { surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_brick' }] };
/** A river from north to south, seven wide, with a brick road of three tiles to both banks. */
const river = map((x, y) => x >= 20 && x < 27 ? water : y >= 10 && y < 13 ? brick : null);
/** The same the other way round, five wide, without a road. */
const flat = map((_, y) => y >= 15 && y < 20 ? water : null);

describe('the brush for bridges', () => {
  it('goes from bank to bank as wide as the road, wherever the stroke ends', () => {
    const whole = { along: false, tileX: 20, tileY: 10, span: 7, width: 3, deck: 'brick' };
    for (const [from, to] of [[at(19, 11), at(27, 11)], [at(27, 10), at(19, 10)], [at(21, 12), at(23, 12)], [at(14, 11), at(33, 11)]] as const) expect(bridgePlanFor(river, from, to, stone)).toMatchObject(whole);
    expect(bridgePlanFor(river, at(22, 11), at(22, 11), stone)).toMatchObject(whole);
    expect(bridgePlanFor(flat, at(30, 14), at(30, 20), stone)).toMatchObject({ along: true, tileX: 30, tileY: 15, span: 5, width: 2, deck: 'brick' });
  });
  it('takes the width that was chosen or drawn', () => {
    expect(bridgePlanFor(river, at(19, 12), at(27, 12), { ...stone, width: 2 })).toMatchObject({ tileY: 11, width: 2 });
    expect(bridgePlanFor(river, at(19, 25), at(27, 28), stone)).toMatchObject({ tileY: 25, width: 4 });
    expect(bridgePlanFor(river, at(19, 20), at(30, 28), stone)).toBe('A bridge is 6 tiles wide at most.');
  });
  it('covers a crooked bank and lets nobody through the wall there', () => {
    const bent = map((x, y) => x >= 20 + (y > 11 ? 2 : 0) && x < 27 ? water : null), done = bridgeStroke(bent, at(18, 10), at(28, 10), { ...stone, width: 2 }, pictures, 'a'); if (!done.ok) throw new Error(done.why);
    expect(done.change.plan).toMatchObject({ tileX: 20, span: 7 }); expect(done.change.added.filter(({ prefabId, tileX, tileY }) => prefabId.startsWith('bridge-stone') && tileX === 20 && tileY === 12)).toHaveLength(1); expect(done.change.prefabs.filter(({ id }) => id.startsWith('bridge-stone')).every(({ cells }) => cells.length === 1)).toBe(true); expect(done.change.deck).toMatchObject({ tileX: 20, tileY: 9, rows: ['#######', '.......', '.......', '  #####'] });
  });
  it('makes a map that can be stored, and gives the river back', () => {
    const done = bridgeStroke(river, at(19, 11), at(27, 11), stone, pictures, 'a'); if (!done.ok) throw new Error(done.why); const built = withBridge(river, done.change);
    expect(parseMapDocumentV3(serializeMapDocumentV3(built))).toEqual(normalizeMapDocumentV3(built)); expect(built.cells).toBe(river.cells);
    // The river runs on below: a deck of its height carries the people, from road to road.
    expect(built.decks).toMatchObject([{ id: 'bridge-a', tileX: 20, tileY: 9, height: 0, rows: ['#######', '.......', '.......', '.......', '#######'] }]); expect(built.decks![0]!.ends.map(({ tileX, side, way }) => `${tileX}${side} ${way}`)).toEqual(['20w level', '26e level', '20w level', '26e level', '20w level', '26e level']); expect(deckFaults(built)).toEqual([]);
    expect(bridgeUnder(built, at(22, 11))).toHaveLength(done.change.added.length); expect(bridgeUnder(built, at(5, 5))).toBeNull();
    const gone = withoutBridge(built, at(22, 9))!; expect(gone.objects).toEqual(river.objects); expect(gone.cells).toEqual(river.cells); expect(gone).not.toHaveProperty('decks');
    expect(bridgeStroke(built, at(19, 11), at(27, 11), stone, pictures, 'b')).toMatchObject({ ok: false });
    // A second bridge uses the pieces the map knows.
    const next = bridgeStroke(built, at(19, 25), at(27, 25), { ...stone, width: 3 }, pictures, 'b'); expect(next.ok && next.change.prefabs.length).toBeLessThan(done.change.prefabs.length);
  });
  it('goes from hill to hill over a valley, two steps up, with piers that stand on the land below', () => {
    const steps = (deep: number, hills: readonly [number, number] = [2, 2]) => map((x, y) => { const way = y >= 10 && y < 12 && (x < 20 || x >= 26) ? brick : {}; return x === 22 ? { ...water, elevation: 2 - deep } : { ...way, elevation: x < 20 ? hills[0] : x >= 26 ? hills[1] : 2 - deep }; }), valley = steps(2);
    const done = bridgeStroke(valley, at(17, 10), at(28, 10), stone, pictures, 'a'); if (!done.ok) throw new Error(done.why); const built = withBridge(valley, done.change), piers = built.objects.filter(({ prefabId }) => prefabId.includes('-pier-'));
    expect(done.change.plan).toMatchObject({ along: false, high: true, tileX: 20, tileY: 10, span: 6, width: 2, deck: 'brick' });
    expect(built.decks).toMatchObject([{ id: 'bridge-a', tileX: 20, tileY: 9, height: 2, rows: ['######', '......', '......', '######'] }]); expect(built.decks![0]!.ends.map(({ tileX, side, way }) => `${tileX}${side} ${way}`)).toEqual(['20w level', '25e level', '20w level', '25e level']); expect(deckFaults(built)).toEqual([]);
    // Two arches of three tiles: one pier between them, half on either tile, in every row; the rest is up on the deck.
    expect(piers.map(({ tileX, tileY, elevation }) => `${tileX},${tileY} ${elevation}`)).toEqual([22, 23].flatMap(x => [9, 10, 11, 12].map(y => `${x},${y} 0`))); expect(built.objects.filter(object => !piers.includes(object)).every(({ elevation }) => elevation === 2)).toBe(true);
    // In the row of the front wall the foot of a pier belongs to the arch, but it is as closed as the others.
    expect(built.prefabs.filter(({ id }) => id.includes('-pier-')).map(({ id, cells }) => [id.slice(-1), cells[0]!.collisionMask])).toEqual([['1', 0x8888], ['4', 0x8888], ['0', 0x1111], ['3', 0x1111]]); expect(built.prefabs.some(({ id }) => id.startsWith('bridge-stone-village-front-open-'))).toBe(true); expect(built.cells).toBe(valley.cells);
    expect(withoutBridge(built, at(21, 10))).toEqual({ ...valley, prefabs: built.prefabs });
    expect(bridgePlanFor(steps(3), at(17, 10), at(28, 10), stone)).toBe('A valley under a bridge is 2 steps deep.'); expect(bridgePlanFor(steps(2, [2, 3]), at(17, 10), at(28, 10), stone)).toBe('Both hills must be equally high where the bridge ends.');
    expect(bridgePlanFor(map((_, y) => ({ elevation: y >= 15 && y < 20 ? 0 : 2 })), at(9, 12), at(9, 24), stone)).toBe('A bridge over a valley runs from west to east.');
  });
  it('makes a deck of an older bridge, whose way had taken the place of the river', () => {
    const done = bridgeStroke(river, at(19, 11), at(27, 11), stone, pictures, 'a'); if (!done.ok) throw new Error(done.why); const built = withBridge(river, done.change), old = { ...built, cells: { ...built.cells } }; delete (old as { decks?: unknown }).decks;
    for (let y = 10; y < 13; y += 1) for (let x = 20; x < 27; x += 1) old.cells[`${x},${y}`] = { surface: 'stone', biome: 'paving', parts: [{ slot: 'water', exact: { frame: 4 } }] };
    expect(bridgeAsDeck(old, at(22, 11), 'bridge-a')).toEqual(built); expect(bridgeAsDeck(built, at(22, 11), 'again')).toBeNull(); expect(bridgeAsDeck(old, at(3, 3), 'none')).toBeNull();
    // Taken away, it gives the river back as before.
    expect(withoutBridge(old, at(22, 11))!.cells['22,11']).toEqual(water);
  });
  it('says in plain words what cannot be built', () => {
    expect(bridgePlanFor(river, at(3, 3), at(9, 3), stone)).toBe('There is no water between these two places.');
    expect(bridgePlanFor(river, at(3, 3), at(3, 3), stone)).toBe('Press on the water, or draw from one bank to the other.');
    expect(bridgePlanFor(map(x => x >= 20 && x < 27 ? { surface: 'water', biome: 'water' } : null), at(19, 3), at(27, 3), stone)).toBe('A bridge crosses a river. Over the sea, lay planks.');
    expect(bridgePlanFor(map(x => x >= 20 && x < 27 ? water : x >= 27 ? { elevation: 1 } : null), at(19, 3), at(27, 3), stone)).toBe('Both banks must be as high as the water between them.');
    expect(bridgePlanFor(map(x => x > 5 && x < 50 ? water : null), at(4, 3), at(55, 3), stone)).toBe('The water is too wide here: a bridge crosses 39 tiles at most.');
    const built = bridgeStroke(river, at(19, 25), at(27, 25), stone, pictures, 'a'); if (!built.ok) throw new Error(built.why);
    const chest = { ...built.change.added[0]!, id: 'chest', prefabId: 'chest', prefabRevision: 1, tileX: 19, tileY: 11, layer: 'objects' as const }, busy = { ...river, objects: [chest], prefabs: [{ ...built.change.prefabs[0]!, id: 'chest', title: 'Chest', cells: [{ id: 'cell-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 0xffff }] }] };
    expect(bridgeStroke(busy, at(19, 11), at(27, 11), stone, pictures, 'a')).toMatchObject({ ok: false, why: 'Something stands in the way: Chest.' });
  });
});
