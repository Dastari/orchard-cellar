import { fnv } from './cliffs/square.mjs';
import { IDS } from './ground/lands.mjs';
import { BIOME_KIND, groundSquare, NEAR, SIDE, VERSION, type GroundSquareInput as PlainSquare } from './ground/square.mjs';
import { once, ROUND, shown, takeTiles } from './near.js';
import { packSquare, type PackedSquare } from './pack.js';
import { squareTrail, type SquareTrail, type TrailInput } from './trail.js';

export interface GroundSquareInput extends PlainSquare, TrailInput {
  /**
   * Height of a map tile. Each height is painted by itself, so that the sand below a grass hill does not run up over
   * its rim. The picture stays in map tiles; lifting them is up to whoever draws. Asked up to ten tiles round the square.
   */
  readonly level?: (x: number, y: number) => number;
}

/** Goes up with every change of a pixel, and is part of a picture's name. */
export const GROUND_PAINTER_VERSION: number = VERSION;

/** The grounds a map tile may name, in a fixed order. The two waters stay clear and only shape the banks. */
export const GROUND_KINDS: readonly string[] = Object.freeze([...new Set([...IDS, 'sand', 'dsand', 'sea', 'fresh', 'path', 'field'])].sort());

/** The ground each biome of the map has when a tile names none. */
export const GROUND_OF_BIOME: Readonly<Record<string, string>> = Object.freeze({ ...BIOME_KIND });

const KNOWN = new Set(GROUND_KINDS);
const WATER = new Set(['sea', 'fresh']);

const WIDE = SIDE + NEAR * 2;

/** What the painter gets to see: one name and one mark for each of the 26 x 26 tiles, row by row. */
interface View { readonly kinds: readonly string[]; readonly quiets: readonly boolean[] }
/** The views of a square, and for each of its 16 x 16 tiles the view it is painted from. */
interface Seen { readonly views: readonly View[]; readonly from: readonly number[]; readonly trail: SquareTrail | null }

/** Reads each tile once, so that name and picture cannot see two different maps. */
function read({ x0, y0, kind, quiet, level, trail: marks }: GroundSquareInput): Seen {
  const kindAt = once((x, y) => {
    const name = kind(x, y);
    if (!KNOWN.has(name)) throw new Error(`unknown_ground:${name}:${x},${y}`);
    return name;
  });
  const quietAt = once((x, y) => quiet?.(x, y) ?? false), levelAt = once((x, y) => level?.(x, y) ?? 0);
  const trail = squareTrail(x0, y0, marks === undefined ? {} : { trail: marks }, SIDE, kindAt, levelAt);
  /** A tile of another height takes the ground of the nearest tile of this one. */
  const view = (height: number | null): View => {
    const kinds: string[] = [], quiets: boolean[] = [];
    for (let y = y0 - NEAR; y < y0 + SIDE + NEAR; y++) for (let x = x0 - NEAR; x < x0 + SIDE + NEAR; x++) {
      const step = height === null ? ROUND[0]! : ROUND.find(([a, b]) => levelAt(x + a, y + b) === height) ?? ROUND[0]!;
      kinds.push(kindAt(x + step[0], y + step[1]));
      quiets.push(quietAt(x + step[0], y + step[1]));
    }
    return { kinds, quiets };
  };
  const plain = view(null), views: View[] = [], from: number[] = [], byHeight = new Map<number, number>();
  if (!level) return { views: [plain], from: Array.from({ length: SIDE * SIDE }, () => 0), trail };
  const same = (a: View, b: View): boolean => a.kinds.every((name, i) => name === b.kinds[i] && a.quiets[i] === b.quiets[i]);
  for (let at = 0; at < SIDE * SIDE; at++) {
    const height = levelAt(x0 + at % SIDE, y0 + Math.floor(at / SIDE));
    if (!byHeight.has(height)) {
      const next = view(height), old = views.findIndex(other => same(other, next));
      byHeight.set(height, old < 0 ? views.push(next) - 1 : old);
    }
    from.push(byHeight.get(height)!);
  }
  return { views, from, trail };
}

/** A square whose heights all look alike has the name it would have on flat land. */
const nameOf = (x0: number, y0: number, { views, from, trail }: Seen, version = VERSION): string => fnv([
  version, x0, y0,
  ...views.flatMap(view => view.kinds.flatMap((name, i) => [...[...name].map(letter => letter.charCodeAt(0)), view.quiets[i] ? 1 : 0])),
  ...(views.length > 1 ? from : []),
  ...(trail?.name ?? []),
]);

/** No land in the square, nor so near that a bank reaches into it. */
const onlyWater = ({ views }: Seen): boolean => views.every(({ kinds }) => kinds.every((name, i) => WATER.has(name)
  || i % WIDE < NEAR - 1 || i % WIDE > NEAR + SIDE || Math.floor(i / WIDE) < NEAR - 1 || Math.floor(i / WIDE) > NEAR + SIDE));

/**
 * Name of the finished picture of a square, null when it is open water. Costs next to nothing beside painting. With the `version` of an older picture it
 * is the name that painter gave, so that somebody can ask whether the map under the picture is still the same.
 */
export function groundSquareKey(input: GroundSquareInput, version = VERSION): string | null {
  const seen = read(input);
  return onlyWater(seen) ? null : nameOf(input.x0, input.y0, seen, version);
}

export interface PaintedGround extends PackedSquare {
  readonly key: string;
  readonly version: number;
}

/** Paints the ground of one square of 16 x 16 tiles, with banks and seams. null when it is open water. */
export function paintGroundSquare(input: GroundSquareInput): PaintedGround | null {
  const { x0, y0 } = input, seen = read(input);
  if (onlyWater(seen)) return null;
  // The painter looks one tile past its own margin; that far out the nearest tile it was given will do.
  const near = (v: number, from: number): number => Math.max(0, Math.min(WIDE - 1, v - from + NEAR));
  const index = (x: number, y: number): number => near(y, y0) * WIDE + near(x, x0);
  const paint = ({ kinds, quiets }: View): Uint8ClampedArray =>
    groundSquare((x, y) => kinds[index(x, y)]!, x0, y0, input.quiet && ((x, y) => quiets[index(x, y)]!));
  const data = paint(seen.views[0]!);
  seen.views.slice(1).forEach((view, more) => takeTiles(data, paint(view), seen.from, more + 1));
  seen.trail?.lay(data);
  return { key: nameOf(x0, y0, seen), version: VERSION, ...packSquare(shown(data), data) };
}
