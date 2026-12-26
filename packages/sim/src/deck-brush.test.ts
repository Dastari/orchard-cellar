import { describe, expect, it } from 'vitest';
import { deckFaults, paintDeck, turnDeckEnd, type DeckChoice } from './deck-brush.js';
import { migrateMapDocumentV2, normalizeMapDocumentV3, parseMapDocumentV3, serializeMapDocumentV3, type MapDocumentV3 } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import { createEmptyMapDocument } from './terrain-lab.js';

const pictures = () => ({ assetId: 1, revision: 'a'.repeat(64) }), at = (tileX: number, tileY: number): MapPoint => ({ tileX, tileY });
const box = (x: number, y: number, wide: number, high: number): MapPoint[] => Array.from({ length: wide * high }, (_, index) => at(x + index % wide, y + Math.floor(index / wide)));
const brick: DeckChoice = { ink: 'floor', height: 2, look: 'brick' }, wall: DeckChoice = { ...brick, ink: 'wall' }, gone: DeckChoice = { ...brick, ink: 'gone' };
/** Low land from x 8 to 13 with a brook down its middle, and hills two steps high on both sides. */
const blank = migrateMapDocumentV2(createEmptyMapDocument({ id: 'valley', title: 'Valley', width: 24, height: 24 }));
const valley: MapDocumentV3 = { ...blank, cells: Object.fromEntries(box(0, 0, 24, 24).map(({ tileX, tileY }) => [`${tileX},${tileY}`, tileX === 10 ? { surface: 'water', biome: 'freshwater' } : { elevation: tileX < 8 || tileX > 13 ? 2 : 0 }])) };
const paint = (map: MapDocumentV3, tiles: readonly MapPoint[], choice: DeckChoice): MapDocumentV3 => { const done = paintDeck(map, tiles, choice, pictures); if (!done.ok) throw new Error(done.why); return done.document; };
const across = paint(valley, box(5, 10, 12, 2), brick);

describe('the brush for decks', () => {
  it('lays a floor from hill to hill over the low land only, and people walk over at both ends', () => {
    expect(across.decks).toMatchObject([{ id: 'deck-8-10', tileX: 8, tileY: 10, height: 2, rows: ['......', '......'] }]);
    expect(across.decks![0]!.ends.map(({ tileX, tileY, side, way }) => [tileX, tileY, side, way])).toEqual([[8, 10, 'w', 'level'], [13, 10, 'e', 'level'], [8, 11, 'w', 'level'], [13, 11, 'e', 'level']]);
    // The pieces of the floor: a far edge and a near one, all at the height of the deck.
    expect(across.objects.filter(({ id }) => id.startsWith('deck-floor-'))).toHaveLength(12);
    expect(new Set(across.objects.map(({ tileY, elevation, prefabId }) => `${tileY} ${elevation} ${Math.floor(Number(/\d+$/u.exec(prefabId)![0]) / 4)}`))).toEqual(new Set(['10 2 0', '11 2 2']));
    expect(across.cells).toBe(valley.cells); expect(deckFaults(across)).toEqual([]);
    expect(parseMapDocumentV3(serializeMapDocumentV3(across))).toEqual(normalizeMapDocumentV3(across));
  });
  it('grows a deck it touches, draws its edges anew, and sets parapets beside it', () => {
    const wide = paint(paint(across, box(8, 12, 6, 1), brick), [...box(8, 9, 6, 1), ...box(8, 13, 6, 1)], wall);
    expect(wide.decks).toMatchObject([{ id: 'deck-8-10', tileY: 9, rows: ['######', '......', '......', '......', '######'] }]); expect(wide.decks![0]!.ends).toHaveLength(6);
    expect(new Set(wide.objects.map(({ tileY, prefabId }) => `${tileY} ${Math.floor(Number(/\d+$/u.exec(prefabId)![0]) / 4)}`))).toEqual(new Set(['10 0', '11 1', '12 2']));
    // A parapet over an end closes it, and the floor there is gone.
    const shut = paint(across, [at(8, 10)], wall); expect(shut.decks![0]!.rows).toEqual(['#.....', '......']); expect(shut.decks![0]!.ends).toHaveLength(3); expect(shut.objects.some(({ id }) => id === 'deck-floor-8-10')).toBe(false);
  });
  it('takes away, and two halves are two decks', () => {
    const halves = paint(across, box(10, 0, 2, 24), gone); expect(halves.decks!.map(({ id, tileX, rows }) => [id, tileX, rows[0]])).toEqual([['deck-8-10', 8, '..'], ['deck-12-10', 12, '..']]);
    const none = paint(across, box(0, 0, 24, 24), gone); expect(none).not.toHaveProperty('decks'); expect(none.objects).toEqual([]);
    expect(paintDeck(valley, [at(9, 9)], gone, pictures)).toEqual({ ok: false, why: 'There is no deck here.' });
  });
  it('makes a way up where one draws over the edge: stairs, a ladder, none', () => {
    const side = (map: MapDocumentV3) => map.decks![0]!.ends.find(({ side: name }) => name === 's')?.way, turn = (map: MapDocumentV3, from: MapPoint, to: MapPoint): MapDocumentV3 => { const done = turnDeckEnd(map, from, to); if (!done.ok) throw new Error(done.why); return done.document; };
    const stairs = turn(across, at(12, 11), at(12, 12)), ladder = turn(stairs, at(12, 12), at(12, 11)), none = turn(ladder, at(12, 11), at(12, 11));
    expect([across, stairs, ladder, none].map(side)).toEqual([undefined, 'stairs', 'ladder', undefined]);
    expect(turn(across, at(8, 11), at(7, 11)).decks![0]!.ends).toHaveLength(3);
    expect(turnDeckEnd(across, at(10, 11), at(10, 12))).toEqual({ ok: false, why: 'Nobody can stand on the water before this edge.' }); expect(turnDeckEnd(across, at(2, 2), at(2, 3)).ok).toBe(false);
  });
  it('keeps the stairs of a deck, and says where one does not reach the ground', () => {
    const deck = { ...across.decks![0]!, tileY: 8, rows: ['......', '....//', '....//'], ends: [12, 13].map(tileX => ({ tileX, tileY: 10, side: 's' as const, way: 'stairs' as const })) }, map = { ...across, decks: [deck] };
    expect(deckFaults(map)).toEqual([]); expect(paint(map, [at(8, 7)], wall).decks).toMatchObject([{ rows: ['#     ', '......', '....//', '....//'], ends: deck.ends }]);
    expect(deckFaults({ ...map, decks: [{ ...deck, height: 3 }] }).map(({ words }) => words)).toContain('This stair does not reach the ground: it needs one tile for each step.');
    expect(deckFaults({ ...map, decks: [{ ...deck, ends: [deck.ends[0]!] }] }).map(({ words, tiles }) => [words, tiles])).toEqual([['No way leads up these steps. A stair begins at a way up over the edge of the deck.', [at(13, 9), at(13, 10)]]]);
  });
  it('says what cannot be, and finds what is wrong with a deck', () => {
    expect(paintDeck(valley, box(1, 1, 3, 3), brick, pictures)).toEqual({ ok: false, why: 'A deck hangs over lower ground or over water. Choose a greater height.' });
    expect(paintDeck(across, [at(9, 10)], { ...brick, height: 3 }, pictures)).toEqual({ ok: false, why: 'A deck at another height is here already.' });
    const alone = paint(valley, box(9, 3, 1, 2), brick); expect(deckFaults(alone).map(({ words }) => words)).toEqual(['Nobody gets onto this deck. Let it touch land of its height, or draw a way up over its edge.']);
    const cells = { ...across.cells, '9,10': { elevation: 2 }, '7,10': { elevation: 1 } }; expect(deckFaults({ ...across, cells }).map(({ words, tiles }) => [words, tiles])).toEqual([['Land grows through this deck.', [at(9, 10)]], ['This way onto the deck leads nowhere.', [at(8, 10)]]]);
  });
});
