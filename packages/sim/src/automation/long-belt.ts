import type { Machine, Stack } from './model.js';

/**
 * A belt with two feet carries goods from the first to the second, as fast as single belts in a row would: one piece
 * for every tile, its feet counted. Its pieces lie in `input` one by one, the foremost first, and `places` says how
 * far each has come, in work: a tile is what a single belt takes for its one piece.
 *
 * Everything here goes by one rule: a piece goes on until it is at the end, or a tile behind the one before it. So
 * where they all are after any number of steps can be said at once, and nobody has to watch.
 */
export interface LongBelt extends Machine { end: NonNullable<Machine['end']>; places: number[] }
/** Only belts hold goods and stand in two places. */
export const isLong = (m: Machine): m is LongBelt => m.end !== undefined && m.places !== undefined;

/** Its two feet and what lies between them; on a cliff that is a tile for every level. */
export const beltTiles = ({ tileX, tileY, end, drop }: Pick<Machine, 'tileX' | 'tileY' | 'end' | 'drop'>) =>
  (drop !== undefined ? drop + 2 : end ? Math.abs(end[0] - tileX) + Math.abs(end[1] - tileY) + 1 : 1);

/** Where the pieces are once each has gone on by `amount` at the most. */
export function movedOn(places: readonly number[], end: number, tile: number, amount: number): number[] {
  let limit = end;
  return places.map((place) => {
    const next = Math.min(place + amount, Math.max(0, limit));
    limit = next - tile;
    return next;
  });
}
/** Which pieces go on. One behind a piece that moves does too, even if it lies close to it. */
export function moving(places: readonly number[], end: number, tile: number): boolean[] {
  let limit = end, before = false;
  return places.map((place) => {
    before ||= place < limit;
    limit = place - tile;
    return before;
  });
}
/** How far it runs on evenly, until a piece comes to a stop or a new one finds room. 0 when nothing moves. */
export function evenWay(places: readonly number[], tiles: number, tile: number): number {
  const goes = moving(places, tiles * tile, tile), last = places.length - 1;
  let way = Infinity;
  places.forEach((place, i) => {
    if (goes[i] && !goes[i - 1]) way = Math.min(way, (i ? places[i - 1]! - tile : tiles * tile) - place);
  });
  if (goes[last] && places.length < tiles && places[last]! < tile) way = Math.min(way, tile - places[last]!);
  return way === Infinity ? 0 : way;
}
/** Whether another piece can be laid down at its first foot. */
export const lineRoom = (places: readonly number[], tiles: number, tile: number) =>
  (places.length < tiles && (places.at(-1) ?? tile) >= tile ? 1 : 0);

export function layDown(m: LongBelt, goods: Stack) {
  m.input.push({ ...goods, count: 1 });
  m.places.push(0);
}
/** Takes one piece off, wherever it lies. The others stay in their places and close the gap by going on. */
export function takeOff(m: LongBelt, piece: Stack) {
  const at = m.input.indexOf(piece);
  m.input.splice(at, 1);
  m.places.splice(at, 1);
}
