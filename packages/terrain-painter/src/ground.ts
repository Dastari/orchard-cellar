import { fnv } from './cliffs/square.mjs';
import { IDS } from './ground/lands.mjs';
import { BIOME_KIND, groundSquare, NEAR, SIDE, VERSION, type GroundSquareInput } from './ground/square.mjs';
import { packSquare, type PackedSquare, type PainterCell } from './pack.js';

export type { GroundSquareInput } from './ground/square.mjs';

/** Goes up with every change of a pixel, and is part of a picture's name. */
export const GROUND_PAINTER_VERSION: number = VERSION;

/** The grounds a map tile may name, in a fixed order. The two waters stay clear and only shape the banks. */
export const GROUND_KINDS: readonly string[] = Object.freeze([...new Set([...IDS, 'sand', 'dsand', 'sea', 'fresh', 'path', 'field'])].sort());

/** The ground each biome of the map has when a tile names none. */
export const GROUND_OF_BIOME: Readonly<Record<string, string>> = Object.freeze({ ...BIOME_KIND });

const KNOWN = new Set(GROUND_KINDS);
const WATER = new Set(['sea', 'fresh']);

/** Reads each tile once, so that name and picture cannot see two different maps. */
function read({ x0, y0, kind, quiet }: GroundSquareInput): { kinds: string[]; quiets: boolean[] } {
  const kinds: string[] = [], quiets: boolean[] = [];
  for (let y = y0 - NEAR; y < y0 + SIDE + NEAR; y++) for (let x = x0 - NEAR; x < x0 + SIDE + NEAR; x++) {
    const name = kind(x, y);
    if (!KNOWN.has(name)) throw new Error(`unknown_ground:${name}:${x},${y}`);
    kinds.push(name);
    quiets.push(quiet?.(x, y) ?? false);
  }
  return { kinds, quiets };
}

const nameOf = (x0: number, y0: number, tiles: { kinds: readonly string[]; quiets: readonly boolean[] }): string => fnv([
  VERSION, x0, y0, ...tiles.kinds.flatMap((name, i) => [...[...name].map(letter => letter.charCodeAt(0)), tiles.quiets[i] ? 1 : 0]),
]);

/** No land in the square, nor so near that a bank reaches into it. */
const onlyWater = (kinds: readonly string[]): boolean => {
  const wide = SIDE + NEAR * 2;
  return kinds.every((name, i) => WATER.has(name)
    || i % wide < NEAR - 1 || i % wide > NEAR + SIDE || Math.floor(i / wide) < NEAR - 1 || Math.floor(i / wide) > NEAR + SIDE);
};

/** Name of the finished picture of a square, null when it is open water. Costs next to nothing beside painting. */
export function groundSquareKey(input: GroundSquareInput): string | null {
  const tiles = read(input);
  return onlyWater(tiles.kinds) ? null : nameOf(input.x0, input.y0, tiles);
}

export interface PaintedGround extends PackedSquare {
  readonly key: string;
  readonly version: number;
}

/** Tiles of the picture that show anything at all. */
function shown(data: Uint8ClampedArray): PainterCell[] {
  const cells: PainterCell[] = [], side = SIDE * 32;
  for (let at = 0; at < SIDE * SIDE; at++) {
    const x = at % SIDE, y = Math.floor(at / SIDE);
    let any = false;
    for (let j = 0; j < 32 && !any; j++) for (let i = 0; i < 32 && !any; i++) any = data[((y * 32 + j) * side + x * 32 + i) * 4 + 3]! > 0;
    if (any) cells.push({ x, y, layer: 'ground', level: 0, at });
  }
  return cells;
}

/** Paints the ground of one square of 16 x 16 tiles, with banks and seams. null when it is open water. */
export function paintGroundSquare(input: GroundSquareInput): PaintedGround | null {
  const { x0, y0 } = input, tiles = read(input);
  if (onlyWater(tiles.kinds)) return null;
  const wide = SIDE + NEAR * 2;
  // The painter looks one tile past its own margin; that far out the nearest tile it was given will do.
  const near = (v: number, from: number): number => Math.max(0, Math.min(wide - 1, v - from + NEAR));
  const index = (x: number, y: number): number => near(y, y0) * wide + near(x, x0);
  const data = groundSquare((x, y) => tiles.kinds[index(x, y)]!, x0, y0, input.quiet && ((x, y) => tiles.quiets[index(x, y)]!));
  return { key: nameOf(x0, y0, tiles), version: VERSION, ...packSquare(shown(data), data) };
}
