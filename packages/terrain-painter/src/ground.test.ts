import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { run, type GoldenGround } from './ground/golden.mjs';
import { groundSquare, NEAR, SIDE } from './ground/square.mjs';
import { GROUND_KINDS, GROUND_OF_BIOME, groundSquareKey, paintGroundSquare, type GroundSquareInput } from './index.js';

const golden = JSON.parse(readFileSync(new URL('./ground/data/golden.json', import.meta.url), 'utf8')) as readonly GoldenGround[];

/** A lake shore with four grounds, a lawn and a field, the same everywhere on the map. */
const shore = (x: number, y: number): string => {
  const wave = (x * 7 + y * 3) % 5;
  if (y > 10 + wave % 2) return 'fresh';
  if (x > 12) return y > 7 ? 'sand' : 'heath';
  return x < 3 ? 'forest' : y < 4 ? 'lawn' : 'grass';
};
const square: GroundSquareInput = { x0: 0, y0: 0, kind: shore, quiet: (x, y) => x > 5 && x < 9 && y === 6 };

describe('ground painter', () => {
  it.each(golden.map(entry => [entry.name, entry] as const))('paints %s to the pixel as before', (_name, entry) => {
    expect(run([entry])).toEqual([entry.hash]);
  });

  it('uses no function that browsers round in their own way', () => {
    const seen = new Set<string>(), open = [new URL('./ground/square.mjs', import.meta.url).href];
    while (open.length > 0) {
      const file = open.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const text = readFileSync(new URL(file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g), file).toBeNull();
      for (const [, next] of text.matchAll(/from '([^']+)'/g)) open.push(new URL(next!, file).href);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('names a square by all that it reads, and by nothing else', () => {
    const name = groundSquareKey(square), change = (atX: number, atY: number): string | null =>
      groundSquareKey({ ...square, kind: (x, y) => x === atX && y === atY ? 'dirt' : shore(x, y) });
    expect(name).toMatch(/^[0-9a-f]{16}$/);
    expect(groundSquareKey({ ...square })).toBe(name);
    expect(change(-NEAR, -NEAR)).not.toBe(name);
    expect(change(SIDE + NEAR - 1, 4)).not.toBe(name);
    expect(change(-NEAR - 1, 4)).toBe(name);
    expect(change(SIDE + NEAR, 4)).toBe(name);
    expect(groundSquareKey({ ...square, quiet: () => false })).not.toBe(name);
    expect(groundSquareKey({ ...square, x0: 16 })).not.toBe(name);
  });

  it('paints the same picture whatever lies further away than it says it reads', () => {
    const seen = groundSquare(shore, 0, 0, square.quiet);
    const inside = (x: number, y: number): boolean => x >= -NEAR && y >= -NEAR && x < SIDE + NEAR && y < SIDE + NEAR;
    const other = groundSquare((x, y) => inside(x, y) ? shore(x, y) : (x + y) % 2 === 0 ? 'fresh' : 'ash', 0, 0, square.quiet);
    expect(Buffer.compare(Buffer.from(seen.buffer), Buffer.from(other.buffer))).toBe(0);
  });

  it('packs every tile that shows land, and leaves open water out', () => {
    const painted = paintGroundSquare(square)!, plain = groundSquare(shore, 0, 0, square.quiet);
    expect(painted.key).toBe(groundSquareKey(square));
    let shown = 0;
    for (const piece of painted.pieces) {
      expect([piece.layer, piece.level]).toEqual(['ground', 0]);
      shown += piece.w * piece.h;
      for (const [dx, dy] of [[0, 0], [piece.w * 32 - 1, piece.h * 32 - 1], [17, 9]] as const) {
        const from = ((piece.y * 32 + dy) * 512 + piece.x * 32 + dx) * 4, to = ((piece.sheetY * 32 + dy) * 512 + piece.sheetX * 32 + dx) * 4;
        expect([...painted.data.subarray(to, to + 4)]).toEqual([...plain.subarray(from, from + 4)]);
      }
    }
    expect(shown).toBeGreaterThan(SIDE * 10);
    expect(shown).toBeLessThan(SIDE * SIDE);
    expect(painted.pieces.length).toBeLessThan(20);
  });

  it('paints nothing on open water, also with a coast two tiles away', () => {
    const sea: GroundSquareInput = { x0: 0, y0: 0, kind: x => x < -1 ? 'grass' : 'sea' };
    expect(groundSquareKey(sea)).toBeNull();
    expect(paintGroundSquare(sea)).toBeNull();
    expect(groundSquare(sea.kind, 0, 0).some(value => value !== 0)).toBe(false);
  });

  it('refuses a ground it does not know', () => {
    expect(() => groundSquareKey({ ...square, kind: () => 'marble' })).toThrow('unknown_ground:marble');
    expect(GROUND_KINDS).toEqual(expect.arrayContaining(['grass', 'shade', 'sunny', 'lawn', 'sand', 'sea', 'path', 'field']));
    for (const ground of Object.values(GROUND_OF_BIOME)) expect(GROUND_KINDS).toContain(ground);
  });
});
