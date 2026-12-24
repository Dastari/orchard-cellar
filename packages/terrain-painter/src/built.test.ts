import { describe, expect, it } from 'vitest';
import { builtSquareKey, paintBuiltSquare, type BuiltSquareInput, type BuiltStair } from './built.js';
import { fnv } from './cliffs/square.mjs';
import { paintWallSquare, wallSquareKey, type PaintedWalls } from './index.js';

const TONES: readonly (readonly number[])[] = [[60, 140, 60], [90, 170, 80], [120, 190, 100], [150, 200, 120], [180, 210, 140]];
const stair = (kind: BuiltStair['kind'], climb: BuiltStair['climb'], x: number, y: number, wide: number, steps = 1): BuiltStair => ({ kind, climb, x, y, wide, low: 0, steps });
/** A hill from x 5 to 13 and y 5 to 13, `high` steps up, with the stairs cut in as the game does it. */
const hill = (high: number, built: readonly BuiltStair[], x0 = 0, y0 = 0): BuiltSquareInput => {
  const cut = new Map<string, number>();
  for (const { climb, x, y, wide, low, steps } of built) for (let lane = 0; lane < wide; lane += 1) for (let up = 1; up <= steps; up += 1) {
    cut.set(climb === 'up' ? `${x + lane},${y - up}` : `${climb === 'right' ? x + up : x - up},${y + lane}`, low + up);
  }
  const level = (x: number, y: number): number => cut.get(`${x},${y}`) ?? (x >= 5 && x <= 13 && y >= 5 && y <= 13 ? high : 0);
  // Every height has a colour of its own, so that a test can tell which ground it sees.
  return { x0, y0, level, kind: () => 'layers', soil: () => 'grass', ground: (_x, y) => TONES[(y >> 5) % 5]!, builtStairs: built };
};
/** Shown colours of the picture alone: walls, then stairs. Alpha 0 is where the game draws its own ground. */
const flat = ({ pieces, data }: PaintedWalls, want: (layer: string) => boolean = () => true): Uint8ClampedArray => {
  const out = new Uint8ClampedArray(512 * 512 * 4);
  for (const { layer, x, y, w, h, sheetX, sheetY } of pieces) if (layer !== 'stand' && want(layer)) for (let j = 0; j < h * 32; j += 1) for (let i = 0; i < w * 32; i += 1) {
    const from = ((sheetY * 32 + j) * 512 + sheetX * 32 + i) * 4, to = ((y * 32 + j) * 512 + x * 32 + i) * 4;
    if (data[from + 3] === 255 || (data[from + 3]! > 0 && out[to + 3] === 0)) out.set(data.subarray(from, from + 4), to);
  }
  return out;
};
const SIDEWAYS = [['wood', 'right', 4, 1], ['wood', 'left', 14, 1], ['stone', 'right', 4, 3], ['stone', 'left', 14, 3]] as const;

describe('stairs built into a cliff', () => {
  it('leaves a square without them as the wall painter paints it', () => {
    const input = hill(1, []), { x0, y0, level, kind, soil, ground } = input, plain = { x0, y0, level, kind, soil: soil!, ground: ground! };
    expect(builtSquareKey(input)).toBe(wallSquareKey(plain));
    expect(paintBuiltSquare(input)).toEqual(paintWallSquare(plain));
    // The same for a stair far away.
    const far = { ...hill(1, []), builtStairs: [stair('wood', 'up', 90, 90, 1)] };
    expect(paintBuiltSquare(far)!.data).toEqual(paintWallSquare(plain)!.data);
  });

  it('gives every stair a name of its own', () => {
    const keys = [[], [stair('wood', 'up', 8, 14, 1)], [stair('stone', 'up', 8, 14, 3)], [stair('wood', 'right', 4, 9, 1)], [stair('wood', 'right', 4, 10, 1)]].map(built => builtSquareKey(hill(1, built)));
    expect(new Set(keys).size).toBe(keys.length);
    expect(builtSquareKey(hill(1, [stair('wood', 'up', 8, 14, 1)]))).toBe(keys[1]);
  });

  // Once with a single row of hill south of the stair, once at the very corner of the hill in the north.
  for (const place of ['south', 'corner'] as const) for (const steps of [1, 2, 4]) it.each(SIDEWAYS)(`cuts ${steps} steps of a %s stair going %s into the hill without a hole (${place})`, (kind, climb, x, wide) => {
    const y = place === 'south' ? 13 - wide : 5, built = [stair(kind, climb, x, y, wide, steps)], input = hill(steps, built), picture = paintBuiltSquare(input)!, shown = flat(picture), caps = new Set<string>();
    for (const piece of picture.pieces) if (piece.layer === 'cap') for (let j = 0; j < piece.h; j += 1) for (let i = 0; i < piece.w; i += 1) caps.add(`${piece.level},${piece.x + i},${piece.y + j}`);
    let past = 0;
    for (let lane = 0; lane < wide; lane += 1) for (let ahead = 1; ahead <= steps; ahead += 1) {
      const tileX = climb === 'right' ? x + ahead : x - ahead, row = y + lane - ahead;
      if (row < 0) continue;
      // The game keeps its own ground out of these tiles, so the picture fills them wholly.
      expect(caps.has(`${ahead},${tileX},${row}`)).toBe(true);
      // Unless one looks past the stair on ground that the game draws: low ground behind it, or the hill before it.
      if (Array.from({ length: steps + 1 }, (_, at) => at).some(at => input.level(tileX, row + at) === at && !caps.has(`${at},${tileX},${row}`))) { past += 1; continue; }
      let open = 0;
      for (let j = 0; j < 32; j += 1) for (let i = 0; i < 32; i += 1) if (shown[((row * 32 + j) * 512 + tileX * 32 + i) * 4 + 3] !== 255) open += 1;
      expect(open, `${tileX},${row}`).toBe(0);
    }
    if (place === 'south' && steps < 4) expect(past).toBe(0);
  });

  it('ends at the grass and lies behind the rock further south', () => {
    const picture = paintBuiltSquare(hill(1, [stair('stone', 'right', 4, 8, 3)]))!, steps = flat(picture, layer => layer === 'stair');
    const at = (x: number, y: number): boolean => steps[(y * 512 + x) * 4 + 3] === 255;
    // 52 px long: from the low tile to 20 px into the hill.
    expect(at(4 * 32 + 2, 9 * 32)).toBe(true);
    expect(at(5 * 32 + 16, 9 * 32)).toBe(true);
    expect(at(5 * 32 + 26, 9 * 32)).toBe(false);
    // Row 10 is its last one. The hill's next tile is drawn there: beside the low tile the stair shows down to the ground, on the hill it does not.
    expect(at(4 * 32 + 16, 11 * 32 - 4)).toBe(true);
    expect(at(5 * 32 + 14, 11 * 32 - 4)).toBe(false);
  });

  it('goes on from square to square', () => {
    const built = [stair('stone', 'right', 4, 9, 3), stair('wood', 'up', 9, 14, 1), stair('wood', 'left', 14, 10, 1)];
    const left = flat(paintBuiltSquare(hill(1, built))!), moved = flat(paintBuiltSquare(hill(1, built, 6, 6))!);
    let other = 0;
    for (let y = 6 * 32; y < 512; y += 1) for (let x = 6 * 32; x < 512; x += 1) {
      const a = (y * 512 + x) * 4, b = ((y - 192) * 512 + x - 192) * 4;
      if (left[a] !== moved[b] || left[a + 1] !== moved[b + 1] || left[a + 3] !== moved[b + 3]) other += 1;
    }
    expect(other).toBe(0);
  });

  it('draws the approved pictures', () => {
    // A change of a px of the stairs needs a higher BUILT_VERSION and new numbers here.
    const stairs = [stair('wood', 'up', 6, 14, 1), stair('stone', 'up', 9, 14, 3), stair('wood', 'left', 14, 10, 1), stair('stone', 'right', 4, 7, 3)];
    expect(fnv(flat(paintBuiltSquare(hill(1, stairs))!, layer => layer === 'stair'))).toMatchInlineSnapshot(`"fbfca926eccceffc"`);
  });
});
