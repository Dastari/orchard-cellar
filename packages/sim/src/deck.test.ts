import { describe, expect, it } from 'vitest';
import { aboveStreets, arrivesUp, biomeWalked, collisionOnLevel, deckLayer, flightMeets, fliesUp, sameLevel, standsUp } from './deck.js';
import { deckError, deckStairs, parseMapDecks, type MapDeck } from './map-decks.js';
import { findPlayerJumpLanding, movePlayerAtSpeedPermille, PLAYER_HITBOX_FOOT_OFFSET, terrainPlaneAtPosition } from './movement.js';
import { firstProjectileBlock } from './ranged.js';
import { TILE_SIZE_FIXED, type CollisionMap, type Direction, type PlayerState } from './state.js';

const SIZE = 24, TILE = TILE_SIZE_FIXED;
/** Banks of height 2 in the west and the east, low ground between them, and a deck of three rows from bank to bank. */
const BRIDGE: MapDeck = { id: 'bridge', tileX: 8, tileY: 10, height: 2, rows: ['######', '......', '......', '######'],
  ends: [11, 12].flatMap(tileY => [{ tileX: 8, tileY, side: 'w' as const, way: 'level' as const }, { tileX: 13, tileY, side: 'e' as const, way: 'level' as const }]) };
function ground(decks: readonly MapDeck[] | undefined, height: (x: number, y: number) => number = (x) => x < 8 || x > 13 ? 2 : 0, blocked: (x: number, y: number) => boolean = () => false): CollisionMap {
  const cells = Array.from({ length: SIZE * SIZE }, (_, at) => [at % SIZE, Math.floor(at / SIZE)] as const), layer = deckLayer(decks);
  return { width: SIZE, height: SIZE, blocked: Uint8Array.from(cells, ([x, y]) => blocked(x, y) ? 1 : 0), elevations: Int16Array.from(cells, ([x, y]) => height(x, y)), terrainTransitions: [], ...(layer === undefined ? {} : { decks: layer }) };
}
const at = (x: number, y: number, deck?: true): PlayerState => ({ position: { x: (x + 0.5) * TILE, y: (y + 0.5) * TILE + PLAYER_HITBOX_FOOT_OFFSET + 48 }, facing: 'down', moving: false, location: 'estate', ...(deck ? { deck } : {}) });
const tileOf = ({ position: { x, y } }: PlayerState) => [Math.floor(x / TILE), Math.floor((y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE)];
/** Walks so many tiles, at the pace given. */
function walk(player: PlayerState, direction: Direction, tiles: number, map: CollisionMap, pace = 1_000): PlayerState {
  for (let step = 0; step < tiles * 16 * 1_000 / pace; step += 1) player = movePlayerAtSpeedPermille(player, direction, map, pace);
  return player;
}

describe('a deck above the ground', () => {
  it.each([1_000, 1_730, 3_000])('leads over the low ground from bank to bank, up at one end and down at the other (pace %i)', (pace) => {
    const map = ground([BRIDGE]), middle = walk(at(5, 11), 'right', 6, map, pace);
    expect(tileOf(middle)).toEqual([11, 11]); expect(middle.deck).toBe(true);
    expect(terrainPlaneAtPosition(middle.position, collisionOnLevel(map, true))).toBe(2); expect(terrainPlaneAtPosition(middle.position, map)).toBe(0);
    const over = walk(middle, 'right', 6, map, pace);
    expect(tileOf(over)[0]).toBeGreaterThan(14); expect(over).not.toHaveProperty('deck');
  });

  it('knows whoever is in a boat below a bridge from whoever walks over the river there', () => {
    const map = ground([{ ...BRIDGE, height: 0 }], () => 0, x => x >= 8 && x < 14), walker = { ...at(10, 11).position }, boat = { ...at(10, 12).position, afloat: true };
    // On foot nobody can be below, so also somebody without the mark stands on the bridge.
    expect(sameLevel(walker, at(11, 11).position, map)).toBe(true); expect(sameLevel(walker, boat, map)).toBe(false); expect(sameLevel(boat, { ...boat }, map)).toBe(true);
    expect(sameLevel(boat, at(6, 11).position, map)).toBe(true);
  });

  it('is a road to whoever walks on it, whatever lies below, and no road to whoever walks below', () => {
    const river = ground([{ ...BRIDGE, height: 0 }], () => 0, x => x >= 8 && x < 14), dry = ground([BRIDGE]);
    expect(biomeWalked('freshwater', at(10, 11), river)).toBe('paving'); expect(biomeWalked('freshwater', at(10, 11, true), river)).toBe('paving');
    expect(biomeWalked('grass', at(10, 11, true), dry)).toBe('paving'); expect(biomeWalked('grass', at(10, 11), dry)).toBe('grass');
    expect(biomeWalked('grass', at(5, 11), dry)).toBe('grass'); expect(biomeWalked(undefined, at(10, 11), ground(undefined))).toBeUndefined();
  });

  it('lets others pass below the same spot, in both directions, without ever coming up', () => {
    const map = ground([BRIDGE]);
    for (const [from, way] of [[18, 'up'], [4, 'down']] as const) {
      let walker = at(11, from); const levels = new Set<unknown>();
      for (let step = 0; step < 14 * 16; step += 1) { walker = movePlayerAtSpeedPermille(walker, way, map, 1_000); levels.add(walker.deck); }
      expect(Math.abs(tileOf(walker)[1]! - from)).toBeGreaterThan(12); expect([...levels]).toEqual([undefined]);
    }
  });

  it('is left only at its ends: neither over a wall, nor over a rail, nor with a jump', () => {
    const open: MapDeck = { ...BRIDGE, rows: ['......', '......'], tileY: 11 };
    for (const map of [ground([BRIDGE]), ground([open])]) for (const way of ['up', 'down'] as const) {
      const stopped = walk(at(11, 11, true), way, 6, map, 3_000);
      expect(tileOf(stopped)).toEqual([11, way === 'up' ? 11 : 12]); expect(stopped.deck).toBe(true);
      expect(findPlayerJumpLanding(stopped.position, way, collisionOnLevel(map, true), 3, 3)).toBeNull();
    }
  });

  it.each([[1, 11], [2, 12], [2, 11]])('%i rows without a parapet: whoever walks over row %i also gets off, at both ends', (high, row) => {
    const map = ground([{ ...BRIDGE, tileY: 11, rows: Array.from({ length: high }, () => '......'), ends: Array.from({ length: high }, (_, dy) => [{ tileX: 8, tileY: 11 + dy, side: 'w' as const, way: 'level' as const }, { tileX: 13, tileY: 11 + dy, side: 'e' as const, way: 'level' as const }]).flat() }]);
    for (const [from, way, off] of [[5, 'right', 15], [16, 'left', 6]] as const) {
      const over = walk(at(from, row), way, 12, map); expect(way === 'right' ? tileOf(over)[0]! >= off : tileOf(over)[0]! <= off, `${way}: stops at ${over.position.x / TILE}`).toBe(true); expect(over).not.toHaveProperty('deck');
    }
    // The open side stays no way off: in the middle, at the very end, and on the bank with one foot still over the deck.
    for (const [x, up] of [[11, true], [13.4, true], [13.55, undefined], [7.45, undefined]] as const) expect(tileOf(walk(at(x, 10 + high, up), 'down', 3, map))[1], `down at ${x}`).toBe(10 + high);
  });

  it('leaves the bank before a deck its own edge: one stops there as without a deck', () => {
    const cliff = (x: number, y: number): number => (x < 8 || x > 13) && y <= 11 ? 2 : 0, row: MapDeck = { ...BRIDGE, tileY: 11, rows: ['......'], ends: BRIDGE.ends.filter(({ tileY }) => tileY === 11) };
    for (const x of [6.9, 14.1]) expect(walk(at(x, 10), 'down', 4, ground([row], cliff)).position, `down at ${x}`).toEqual(walk(at(x, 10), 'down', 4, ground(undefined, cliff)).position);
  });

  it('keeps the banks closed for people below, and the deck closed beside its ends', () => {
    const map = ground([BRIDGE]);
    expect(tileOf(walk(at(11, 11), 'left', 6, map))).toEqual([8, 11]);
    // The row of the parapet is no end: from the bank one meets the drop, as without a deck.
    expect(tileOf(walk(at(5, 13), 'right', 6, map))).toEqual([7, 13]);
  });

  it('leads up a stair from flat ground, and below the same stair past it', () => {
    const flat = ground([{ ...BRIDGE, ends: [{ tileX: 8, tileY: 11, side: 'w', way: 'stairs' }, { tileX: 13, tileY: 11, side: 'e', way: 'stairs' }] }], () => 0);
    const up = walk(at(5, 11), 'right', 6, flat); expect(up.deck).toBe(true); expect(tileOf(up)).toEqual([11, 11]);
    const down = walk(up, 'right', 6, flat); expect(down).not.toHaveProperty('deck'); expect(tileOf(down)).toEqual([17, 11]);
    const below = walk(at(11, 18), 'up', 14, flat); expect(below).not.toHaveProperty('deck'); expect(tileOf(below)).toEqual([11, 4]);
  });

  it('carries people over water at the height of the banks, and nobody into it', () => {
    const river = ground([BRIDGE], () => 0, x => x >= 8 && x <= 13), over = walk(at(5, 11), 'right', 12, river);
    expect(tileOf(over)).toEqual([17, 11]); expect(tileOf(walk(at(5, 8), 'right', 12, river))).toEqual([7, 8]);
    // Without the deck the same river stops them.
    expect(tileOf(walk(at(5, 11), 'right', 12, ground(undefined, () => 0, x => x >= 8 && x <= 13)))).toEqual([7, 11]);
  });

  it('puts whoever is set down over closed ground on the deck, and leaves the boat below', () => {
    const river = ground([BRIDGE], () => 0, x => x >= 8 && x <= 13), water = ground([BRIDGE], () => 0, x => x < 8 || x > 13);
    // As a resident who stood on the bridge before it became a deck: no mark, and still up.
    const walked = walk(at(11, 11), 'right', 1, river); expect(walked.deck).toBe(true); expect(tileOf(walked)).toEqual([12, 11]);
    expect(standsUp(at(11, 11).position, undefined, water)).toBe(false); expect(tileOf(walk(at(11, 18), 'up', 14, water))).toEqual([11, 4]);
    expect(standsUp(at(11, 11).position, undefined, ground([BRIDGE]))).toBe(false);
  });

  it('has doors that lead out onto it and that nobody steps over', () => {
    const map = ground([{ ...BRIDGE, ends: [{ tileX: 8, tileY: 11, side: 'w', way: 'door' }] }], () => 2);
    expect([arrivesUp(at(8, 11).position, map), arrivesUp(at(9, 11).position, map)]).toEqual([true, false]);
    expect(tileOf(walk(at(10, 11, true), 'left', 6, map))).toEqual([8, 11]); expect(walk(at(5, 11), 'right', 5, map)).not.toHaveProperty('deck');
  });

  it('shows the ground alone on the ground, and the very same map where there is no deck', () => {
    const none = ground(undefined), map = ground([BRIDGE]);
    expect(collisionOnLevel(none, true)).toBe(none); expect(collisionOnLevel(map, false)).toBe(map); expect(collisionOnLevel(map, true)).toBe(collisionOnLevel(map, true));
    expect(walk(at(3, 11), 'right', 4, none)).toStrictEqual(walk(at(3, 11), 'right', 4, map));
  });

  it('forgets a deck that is gone, and trusts no mark beside one', () => {
    const map = ground([BRIDGE]), none = ground(undefined);
    expect(walk(at(11, 11, true), 'right', 1, none)).not.toHaveProperty('deck'); expect(standsUp(at(11, 11).position, true, none)).toBe(false);
    expect(standsUp(at(3, 3).position, true, map)).toBe(false); expect(walk(at(11, 6, true), 'down', 5, map)).not.toHaveProperty('deck');
  });

  it('parts two people only where one is right above the other', () => {
    const map = ground([BRIDGE]), up = { ...at(11, 11).position, deck: true }, below = { ...at(10, 12).position, deck: false }, beside = { ...at(11, 15).position, deck: false };
    expect([sameLevel(up, below, map), sameLevel(below, up, map), sameLevel(up, beside, map), sameLevel(up, { ...below, deck: true }, map), sameLevel(up, below, ground(undefined))]).toEqual([false, false, true, true, true]);
  });

  it('lets an arrow from below fly under it and one from it fly over its wall and on', () => {
    const map = ground([BRIDGE]), from = { x: 11.5 * TILE, y: 15.5 * TILE }, to = { x: 11.5 * TILE, y: 5.5 * TILE };
    expect(firstProjectileBlock(from, to, map)).toBeNull();
    // Shot from the ground with the deck in view it would stop at the wall: which view counts is the whole point.
    expect(firstProjectileBlock(from, to, collisionOnLevel(map, true))).not.toBeNull();
  });

  it('has an arrow from the bank fly over a low bridge and below a high one, and meet only those at its height', () => {
    const point = { x: 10.5 * TILE, y: 11.5 * TILE }, low = ground([{ ...BRIDGE, height: 1 }], () => 0), high = ground([BRIDGE], () => 0), up = at(10, 11).position;
    expect([fliesUp(point, false, low), fliesUp(point, false, high), fliesUp(point, true, high), fliesUp({ x: TILE, y: TILE }, true, high), fliesUp(point, true, ground(undefined))]).toEqual([true, false, true, true, false]);
    for (const arrow of [true, false]) for (const deck of [true, false]) expect(flightMeets(arrow, { ...up, deck }, high)).toBe(arrow === deck);
    expect(flightMeets(true, at(5, 5).position, high)).toBe(true); expect(flightMeets(true, up, ground(undefined))).toBe(true);
  });
});

/** A wall three steps high with a stair of three tiles on its south side. */
const WALL: MapDeck = { id: 'wall', tileX: 8, tileY: 10, height: 3, rows: ['######', '......', '##//##', '  //  ', '  //  '], ends: [10, 11].map(tileX => ({ tileX, tileY: 14, side: 's' as const, way: 'stairs' as const })) };
describe('a stair up to a deck', () => {
  const map = ground([WALL], () => 0, (x, y) => x >= 8 && x <= 13 && y >= 10 && y <= 11 || (x === 10 || x === 11) && y >= 12 && y <= 14);
  it('leads up tile by tile, and is walked at the pace of a stair', () => {
    const up = walk(at(10, 16), 'up', 3, map); expect(up.deck).toBe(true); expect(tileOf(up)[1]).toBeGreaterThan(12);
    const top = walk(at(10, 16), 'up', 12, map); expect(tileOf(top)).toEqual([10, 11]); expect(tileOf(walk(top, 'right', 6, map))).toEqual([13, 11]); expect(tileOf(walk(top, 'up', 6, map))).toEqual([10, 11]);
    const down = walk(top, 'down', 12, map); expect(tileOf(down)[1]).toBeGreaterThan(15); expect(down).not.toHaveProperty('deck');
    // Three steps up over three tiles: twice as long on the screen as on the map, so half as fast on the map.
    const start = at(10, 14), on = walk(start, 'up', 2, map); expect((start.position.y - on.position.y) / TILE).toBeCloseTo(1, 1);
  });
  it('leads above the streets; a bridge between its banks does not', () => {
    const up = (x: number, y: number, deck: boolean) => ({ ...at(x, y).position, deck }), bridged = ground([BRIDGE], () => 0);
    expect([aboveStreets(up(10, 11, true), map), aboveStreets(up(10, 16, false), map)]).toEqual([true, false]);
    const { tileX, tileY } = BRIDGE.ends[0]!; expect(BRIDGE.ends[0]!.way).toBe('level'); expect([standsUp(up(tileX, tileY, true), true, bridged), aboveStreets(up(tileX, tileY, true), bridged), aboveStreets(up(tileX, tileY, false), bridged)]).toEqual([true, false, false]);
  });
  it('is not stepped on from the side', () => { expect(tileOf(walk(at(8, 13), 'right', 4, map))[0]).toBe(9); });
  it('is not stepped on from the floor beside it either, nor left that way: only its head and its foot lead on', () => {
    // The same wall with a floor as low as the stair on both sides of it.
    const beside = ground([{ ...WALL, rows: ['######', '......', '..//..', '..//..', '..//..', '..  ..'], ends: WALL.ends }], () => 0, (x, y) => x >= 8 && x <= 13 && y >= 10 && y <= 14 || y === 15 && (x < 10 || x > 11)), up = (x: number, y: number) => ({ ...at(x, y), deck: true as const });
    for (const y of [12, 13]) { expect(tileOf(walk(up(9, y), 'right', 4, beside))[0]).toBe(9); expect(tileOf(walk(up(12, y), 'left', 4, beside))[0]).toBe(12); expect(tileOf(walk(up(10, y), 'left', 4, beside))[0]).toBe(10); expect(tileOf(walk(up(10, y), 'right', 4, beside))[0]).toBe(11); }
    expect(tileOf(walk(up(10, 11), 'left', 4, beside))).toEqual([8, 11]); expect(tileOf(walk(up(8, 11), 'right', 8, beside))).toEqual([13, 11]); expect(tileOf(walk(up(10, 14), 'up', 12, beside))).toEqual([10, 11]);
    // Along the edge from below the stair to its head nobody catches on the rail, on either side of it.
    for (const [x, y, way] of [[8, 15, 'right'], [13, 15, 'left'], [9, 11, 'right']] as const) { const edge = walk(up(x, y), way, x === 9 ? 1 : 4, beside); expect(tileOf(walk(edge, y === 15 ? 'up' : 'left', 12, beside))).toEqual(y === 15 ? [x === 8 ? 9 : 12, 11] : [8, 11]); }
    for (const [x, way] of [[10, 'left'], [11, 'right']] as const) expect(tileOf(walk(walk(at(x, 16), way, 0.2, beside), 'up', 12, beside))).toEqual([x, 11]);
  });
  it('begins at the end, whichever way it leads', () => {
    expect(deckStairs(WALL).map(({ tiles, from }) => [tiles.map(({ tileY }) => tileY), from])).toEqual([[[14, 13, 12], 0], [[14, 13, 12], 0]]);
    expect(deckStairs({ ...WALL, tileX: 0, tileY: 0, rows: ['.//'], ends: [{ tileX: 2, tileY: 0, side: 'e', way: 'stairs' }] })).toMatchObject([{ from: 1 }]); expect(deckStairs(BRIDGE)).toEqual([]);
  });
});

describe('the decks of a map', () => {
  const wrong = (change: object) => deckError({ ...BRIDGE, ...change }, SIZE, SIZE);
  it('takes one form only and names what is wrong', () => {
    expect(deckError(BRIDGE, SIZE, SIZE)).toBeNull();
    expect([wrong({ rows: ['...', '..'] }), wrong({ rows: ['   ', '...'] }), wrong({ rows: [' ..', ' ..'] }), wrong({ rows: ['x'] }), wrong({ tileX: 20 }), wrong({ ends: undefined }), wrong({ look: 1 }), wrong({ height: 1.5 }), wrong({ bears: 'ship' })])
      .toEqual(['rows', 'rows', 'rows', 'rows', 'outside', 'end', 'id', 'height', 'bears']);
    // An end lies on the floor and leads out, once.
    for (const end of [{ tileX: 9, tileY: 11, side: 'w', way: 'level' }, { tileX: 8, tileY: 10, side: 'w', way: 'level' }, { tileX: 8, tileY: 11, side: 'w', way: 'jump' }]) expect(wrong({ ends: [end] })).toBe('end');
    expect(wrong({ ends: [BRIDGE.ends[0], BRIDGE.ends[0]] })).toBe('end');
  });
  it('sorts decks and ends, and refuses two over one tile', () => {
    const other = { ...BRIDGE, id: 'arch', tileY: 16, ends: BRIDGE.ends.map(end => ({ ...end, tileY: end.tileY + 6 })) };
    expect(parseMapDecks([BRIDGE, { ...other, ends: [...other.ends].reverse() }], SIZE, SIZE)).toEqual(parseMapDecks([other, BRIDGE], SIZE, SIZE));
    expect(() => parseMapDecks([BRIDGE, { ...BRIDGE, id: 'twin' }], SIZE, SIZE)).toThrow(/overlap/u); expect(() => parseMapDecks([BRIDGE, { ...other, id: 'bridge' }], SIZE, SIZE)).toThrow(/id/u);
  });
});
