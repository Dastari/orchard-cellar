import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { run, type GoldenGround } from './ground/golden.mjs';
import { groundSquare, NEAR, SIDE } from './ground/square.mjs';
import { GROUND_KINDS, GROUND_OF_BIOME, GROUND_PAINTER_VERSION, groundSquareKey, paintGroundSquare, type GroundSquareInput, type PaintedGround } from './index.js';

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
    // The name an older painter gave to the same map.
    expect([groundSquareKey(square, GROUND_PAINTER_VERSION), groundSquareKey(square, GROUND_PAINTER_VERSION - 1) === name]).toEqual([name, false]);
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

  it.each([
    ['south', (_x: number, y: number) => y - 10], ['north', (_x: number, y: number) => 5 - y],
    ['east', (x: number) => x - 10], ['west', (x: number) => 5 - x],
  ] as const)('draws no line and no bank where a river runs %s into the sea', (way, out) => {
    const across = (x: number, y: number): number => way === 'south' || way === 'north' ? x : y;
    const kind = (x: number, y: number): string => out(x, y) >= 0 ? 'sea' : across(x, y) > 5 && across(x, y) < 10 ? 'fresh' : out(x, y) > -3 ? 'sand' : 'grass';
    const data = groundSquare(kind, 0, 0), painted: string[] = [];
    // The middle of the water, 60 px wide, two tiles up the river and two out to sea: all of it open, so that the game's moving water shows.
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
      const tiles = out(x / 32, y / 32);
      if (Math.abs(across(x, y) - 255.5) < 30 && tiles > -3 && tiles < 2 && data[(y * 512 + x) * 4 + 3] !== 0) painted.push(`${x},${y}`);
    }
    expect(painted).toEqual([]);
  });

  describe('on hills', () => {
    /** A grass hill, two steps high, that stands on sand. */
    const hill = (x: number, y: number): number => x >= 5 && x < 11 && y >= 5 && y < 11 ? (x >= 7 && x < 9 && y >= 7 && y < 9 ? 2 : 1) : 0;
    const soil = (x: number, y: number): string => hill(x, y) > 0 ? 'grass' : 'sand';
    const bare: GroundSquareInput = { x0: 0, y0: 0, kind: soil };
    const tile = (painted: PaintedGround, x: number, y: number): Buffer => {
      const piece = painted.pieces.find(one => x >= one.x && y >= one.y && x < one.x + one.w && y < one.y + one.h)!;
      const left = (piece.sheetX + x - piece.x) * 32, top = (piece.sheetY + y - piece.y) * 32, bytes: Buffer[] = [];
      for (let j = 0; j < 32; j++) bytes.push(Buffer.from(painted.data.buffer, ((top + j) * painted.width + left) * 4, 128));
      return Buffer.concat(bytes);
    };

    it('changes neither name nor picture where every height has the same ground', () => {
      expect(groundSquareKey({ ...bare, kind: () => 'grass', level: hill })).toBe(groundSquareKey({ ...bare, kind: () => 'grass' }));
      expect(groundSquareKey({ ...bare, level: () => 3 })).toBe(groundSquareKey(bare));
    });

    it('keeps the ground of one height off the other', () => {
      const flat = paintGroundSquare(bare)!, raised = paintGroundSquare({ ...bare, level: hill })!;
      const grass = paintGroundSquare({ ...bare, kind: () => 'grass' })!, sand = paintGroundSquare({ ...bare, kind: () => 'sand' })!;
      expect(raised.key).not.toBe(flat.key);
      expect(raised.key).toBe(groundSquareKey({ ...bare, level: hill }));
      let mixed = 0;
      for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
        expect(tile(raised, x, y).equals(tile(hill(x, y) > 0 ? grass : sand, x, y)), `${x},${y}`).toBe(true);
        if (!tile(flat, x, y).equals(tile(raised, x, y))) mixed++;
      }
      expect(mixed).toBeGreaterThan(20);
    });

    it('names a square by the heights near it', () => {
      const steps = (at: number): string | null => groundSquareKey({ ...bare, level: x => x < at ? 1 : 0, kind: x => x < 4 ? 'grass' : 'sand' });
      expect(steps(4)).not.toBe(steps(6));
      expect(steps(-NEAR * 2 - 1)).toBe(groundSquareKey({ ...bare, kind: x => x < 4 ? 'grass' : 'sand' }));
    });
  });
});
