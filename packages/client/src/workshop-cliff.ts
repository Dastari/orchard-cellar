import { feet, offset, rotate, type Direction, type LandHeights, type Plan, type Tile } from '@orchard/sim/automation';

/**
 * A machine on a cliff: its pieces from the edge to the ground below, and the way its goods go. Everything is in world
 * pixels of the map, before the height of the ground lifts it, and every height counts from the ground below the cliff.
 */
export const LEVEL_PIXELS = 16;
/** The tile that is seen where flat land would have this one. On rock it is the edge above. */
export function seenTile(tile: Tile, heights?: LandHeights | null): Tile {
  if (!heights) return tile;
  const below = Array.from({ length: heights.top + 1 }, (_, i) => heights.top - i).map((level) => ({ level, at: { ...tile, tileY: tile.tileY + level } }));
  return (below.find(({ level, at }) => heights.level(at) === level) ?? below.find(({ level, at }) => heights.level(at) > level))?.at ?? tile;
}
/** What the assets of its pieces end in. The one without an ending is its first foot: the head of a chute, the foot of a lift. */
const HEAD = '_head', HEAD_SIDE = '_head_side', RUN = '_run', FOOT = '_foot', BUCKET = '_bucket';
export const cliffAssets = (look: string, up: boolean): string[] => [look, HEAD_SIDE, RUN, ...(up ? [HEAD, BUCKET] : [FOOT])].map((end, i) => (i ? look + end : end));
export const bucketOf = (look: string) => look + BUCKET;
export const runOf = (look: string) => look + RUN;

interface Place {
  /** The line on the map by which it sorts. */
  readonly line: number;
  /** The level it sorts at, and the one it is drawn at. */
  readonly level: number;
  readonly lift: number;
}
export interface CliffPiece extends Place { readonly asset: string; readonly facing: Direction; readonly middle: number; readonly bottom: number }

/** `side` is where the ground falls. */
export function cliffOf(p: Plan, up: boolean): { readonly edge: Tile; readonly foot: Tile; readonly side: Direction; readonly drop: number } {
  const [first, second = offset(p, p.direction)] = feet(p), side = up ? rotate(p.direction, 2) : p.direction;
  return { edge: up ? second : first!, foot: up ? first! : second, side, drop: p.drop ?? 0 };
}
const bottomOf = ({ tileY }: Tile) => tileY * 16 + 16;
const middleOf = ({ tileX }: Tile) => tileX * 16 + 8;
const sideways = (side: Direction) => side === 'east' || side === 'west';

/** From the edge down. Without a cliff only the first foot, for the outline of one that does not fit. */
export function cliffPieces(p: Plan, look: string, up: boolean): readonly CliffPiece[] {
  const { edge, foot, side, drop } = cliffOf(p, up), across = sideways(side);
  const head: CliffPiece = {
    asset: look + (across ? HEAD_SIDE : up ? HEAD : ''), facing: side,
    // It reaches over the next column, on a west edge to the other side.
    middle: middleOf(edge) - (side === 'west' ? 16 : 0), bottom: bottomOf(edge), line: bottomOf(edge), level: drop, lift: drop,
  };
  const base: CliffPiece = {
    asset: look + (up ? '' : FOOT), facing: up && side === 'east' ? 'south' : side,
    middle: middleOf(foot), bottom: bottomOf(foot), line: bottomOf(foot), level: 0, lift: 0,
  };
  if (drop < 1) return [up ? base : head];
  const run = { asset: look + RUN, facing: side, middle: middleOf(foot) };
  const runs: CliffPiece[] = side === 'north' ? [] : across
    // Beside the hill it hangs free over the ground of its foot.
    ? Array.from({ length: drop - 1 }, (_, i) => ({ ...run, bottom: bottomOf(foot) - 16 * (i + 1), line: bottomOf(foot) - 0.5, level: 0, lift: 0 }))
    // On the rock each piece lies on the row of rock of its own level.
    : Array.from({ length: drop }, (_, i) => ({ ...run, bottom: bottomOf(edge), line: bottomOf(edge) + 0.5, level: drop - 1 - i, lift: drop - 1 - i }));
  return [head, ...runs, base];
}

type Point = readonly [x: number, y: number];
/** Where goods cross the edge of a tile. Points of a tile count from its left edge, and from 16 pixels above it. */
const ENTER: Readonly<Record<Direction, Point>> = { north: [8, 16], east: [16, 24], south: [8, 32], west: [0, 24] };
/** The chain that goes up. */
const CHAIN = 6.75;
/** The ways over the pieces, as they are drawn. West is east mirrored. */
const DOWN_HEAD = { south: [[8, 22], [8, 32]], north: [[8, 22], [8, 8]], east: [[8, 21], [22, 22], [24, 32]] } as const;
const DOWN_FOOT = { south: [[8, 16], [8, 32]], north: [[8, 26], [8, 16]], east: [[8, 16], [8, 22], [16, 24]] } as const;
/** `from` and `to`: the part of its time on the tile in which it is seen. Behind the tower it is not. */
const UP_HEAD = {
  south: { from: 0, to: 0.6, way: [[CHAIN, 32], [CHAIN, 7]] }, north: { from: 0.4, to: 1, way: [[8, 16], [8, 32]] },
  east: { from: 0, to: 1, way: [[16 + CHAIN, 32], [16 + CHAIN, 11], [0, 24]] },
} as const;

/** The point at part `t` of a way, and whether it goes straight up there. */
function along(way: readonly Point[], t: number): { readonly x: number; readonly y: number; readonly rises: boolean } {
  const legs = way.slice(1).map(([x, y], i) => Math.hypot(x - way[i]![0], y - way[i]![1]));
  let left = t * legs.reduce((sum, leg) => sum + leg, 0), i = 0;
  while (i < legs.length - 1 && left > legs[i]!) left -= legs[i++]!;
  const [ax, ay] = way[i]!, [bx, by] = way[i + 1]!, part = legs[i]! > 0 ? Math.min(1, left / legs[i]!) : 0;
  return { x: ax + (bx - ax) * part, y: ay + (by - ay) * part, rises: ax === bx && by < ay };
}

export interface CliffGoods extends Place { readonly x: number; readonly y: number; readonly bucket: boolean }
/**
 * Where a piece of goods is after `tiles` tiles of its way, the feet counted, or null where the hill or the tower hides it.
 * `from` is the side it came in. Goods sort by the foot, not by the row of rock they pass, or two rows would cut them.
 */
export function cliffGoods(p: Plan, up: boolean, tiles: number, from: Direction): CliffGoods | null {
  const { edge, foot, side, drop } = cliffOf(p, up), west = side === 'west', shape = sideways(side) ? 'east' : side as 'north' | 'south';
  const onHead = { line: bottomOf(edge) + 0.2, level: drop, lift: drop }, onFoot = { line: bottomOf(foot) + 0.2, level: 0, lift: 0 };
  const on = (tile: Tile, place: Place, way: readonly Point[], t: number): CliffGoods => {
    const { x, y, rises } = along(way, t);
    return { ...place, x: tile.tileX * 16 + (west ? 16 - x : x), y: bottomOf(tile) - 32 + y, bucket: up && rises };
  };
  const enter = ENTER[west && sideways(from) ? rotate(from, 2) : from];
  if (tiles < 1) return up
    ? on(foot, onFoot, [enter, [CHAIN, 22], [CHAIN, 16]], tiles)
    : on(edge, onHead, [enter, ...DOWN_HEAD[shape]], tiles);
  if (tiles >= drop + 1) {
    const t = Math.min(1, tiles - drop - 1);
    if (!up) return on(foot, onFoot, DOWN_FOOT[shape], t);
    const seen = UP_HEAD[shape];
    return t < seen.from || t > seen.to ? null : on(edge, onHead, seen.way, (t - seen.from) / (seen.to - seen.from));
  }
  if (side === 'north') return null;
  // Seen from the ground below: from the lower edge of the head to the upper edge of the foot.
  const top = bottomOf(foot) - (sideways(side) ? 0 : 16) - 16 * drop, bottom = bottomOf(foot) - 16;
  const part = (tiles - 1) / drop, y = up ? bottom + (top - bottom) * part : top + (bottom - top) * part;
  const across = up ? (west ? 16 - CHAIN : CHAIN) : 8, near = y < top + 8;
  return {
    x: foot.tileX * 16 + across, y, bucket: up,
    // Half under the head it still belongs to it. Below that it lies on the rock, which is higher than the ground.
    ...(near ? { line: onHead.line, level: drop } : { line: onFoot.line, level: side === 'south' ? Math.max(0, drop - 1) : 0 }), lift: 0,
  };
}
