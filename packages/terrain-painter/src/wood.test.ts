import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { patch as patches } from './wood/woodgolden.mjs';
import { woodSquare, type WoodPicture, type WoodSet } from './wood/woodsquare.mjs';
import { packSquare, paintWoodRoof, paintWoodSquare, readWoodSet, WOOD_REACH, WOOD_WAY, woodSquareKey, type PaintedWood, type WoodSheet, type WoodSquareInput } from './wood.js';

const file = (name: string): URL => new URL(`./wood/data/${name}`, import.meta.url);
const sets: Record<string, WoodSet> = {};
const roofs: Record<string, WoodPicture> = {};
beforeAll(async () => {
  for (const kind of ['birch', 'pine', 'redwood']) sets[kind] = await readWoodSet(readFileSync(file(`${kind}.png`)), JSON.parse(readFileSync(file(`${kind}.json`), 'utf8')) as WoodSheet);
  for (const kind of ['pine', 'redwood']) roofs[kind] = paintWoodRoof(sets[kind]!);
}, 120_000);
const patch = (x: number, y: number): boolean => patches(x, y, 77, 0.3) === 1;
const flat = (x0: number, y0: number, wood: WoodSquareInput['wood']): WoodSquareInput => ({ x0, y0, level: () => 0, wood });
const paint = (input: WoodSquareInput): PaintedWood | null => paintWoodSquare(input, sets, roofs);

describe('forest painter', () => {
  it('uses no function that browsers round in their own way', () => {
    const seen = new Set<string>(), open = [new URL('./wood/woodsquare.mjs', import.meta.url).href];
    while (open.length > 0) {
      const next = open.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      const text = readFileSync(new URL(next), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g), next).toBeNull();
      for (const [, from] of text.matchAll(/from '([^']+)'/g)) open.push(new URL(from!, next).href);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('is not loaded by whoever paints ground and cliffs only', () => {
    const seen = new Set<string>(), open = [new URL('./index.ts', import.meta.url).href];
    while (open.length > 0) {
      const next = open.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      for (const [, from] of readFileSync(new URL(next), 'utf8').matchAll(/from '(\.[^']+)'/g)) open.push(new URL(from!.replace(/\.js$/, '.ts'), next).href);
    }
    expect(seen.size).toBeGreaterThan(10);
    expect([...seen].filter(name => /\/wood/.test(name))).toEqual([]);
  });

  it('reads far enough: the rest of the map changes nothing', () => {
    // The largest trees and the smallest ones; paintWoodSquare sees nothing beyond its reach, the painter by itself sees everything.
    for (const kind of ['redwood', 'birch']) {
      const all = woodSquare({ x0: 0, y0: 0, level: () => 0, walk: () => true, under: () => 0, tree: (x, y) => (patch(x, y) ? 1 : 0), kind: () => kind, set: { sets: { [kind]: sets[kind]! } }, roof: {} });
      const near = paintWoodSquare(flat(0, 0, (x, y) => (patch(x, y) ? kind : null)), sets, { [kind]: { width: 1024, height: 1024, data: new Uint8ClampedArray(1024 * 1024 * 4) } })!;
      const same = packSquare(all.cells, all.data);
      expect(near.height).toBe(same.height);
      expect(Buffer.compare(Buffer.from(near.data.buffer), Buffer.from(same.data.buffer))).toBe(0);
      expect(near.edges.map(({ x, y }) => [x, y])).toEqual(all.solid.map(({ x, y }) => [x, y]));
    }
  });

  it('names a square by what it reads and by nothing further away', () => {
    const wood = (x: number, y: number): string | null => (patch(x, y) ? 'pine' : null), name = woodSquareKey(flat(0, 0, wood))!;
    const turned = (tx: number, ty: number) => (x: number, y: number): string | null => (x === tx && y === ty ? (wood(x, y) === null ? 'pine' : null) : wood(x, y));
    expect(name).toMatch(/^[0-9a-f]{16}$/);
    expect(woodSquareKey(flat(0, 0, turned(15 + WOOD_REACH.side, 5)))).not.toBe(name);
    expect(woodSquareKey(flat(0, 0, turned(16 + WOOD_REACH.side, 5)))).toBe(name);
    expect(woodSquareKey(flat(0, 0, turned(5, 15 + WOOD_REACH.south)))).not.toBe(name);
    expect(woodSquareKey(flat(0, 0, turned(5, 16 + WOOD_REACH.south)))).toBe(name);
    expect(woodSquareKey(flat(0, 0, (x, y) => (wood(x, y) === null ? null : 'oak')))).not.toBe(name);
    expect(woodSquareKey({ ...flat(0, 0, wood), level: () => 1 })).not.toBe(name);
    expect(woodSquareKey({ ...flat(0, 0, wood), wet: (x, y) => wood(x, y) === null })).not.toBe(name);
    expect(woodSquareKey(flat(0, 0, () => null))).toBeNull();
    expect(woodSquareKey(flat(0, 0, () => WOOD_WAY))).toBeNull();
    expect(() => woodSquareKey(flat(0, 0, () => 'plum'))).toThrow('unknown_forest:plum');
  });

  it('lets a wild crown sort between trees on the second tile inside the wood (BUG-237)', () => {
    const edge = paint(flat(0, 0, x => x >= 8 ? 'pine' : null))!;
    // A crown beside the wood reaches across column 9. The old roof put every
    // branch at (9,5) on one line far in front of the tree.
    const here = edge.pieces.filter(p => p.layer === 'stand' && p.x <= 9 && p.x + p.w > 9 && p.y <= 5 && p.y + p.h > 5);
    const wildFoot = 9 * 32;
    expect(here.some(p => p.foot! < wildFoot)).toBe(true);
    expect(here.some(p => p.foot! > wildFoot)).toBe(true);
  });

  it('cuts the inside of a large forest from its one closed roof', () => {
    const inside = paint(flat(64, 64, () => 'pine'))!, area = inside.pieces.filter(({ roof: from }) => from === 'pine').reduce((sum, { w, h }) => sum + w * h, 0);
    // A few tiles let the floor shine through; those belong to the square. Everything else is stored once for the whole forest.
    expect(area).toBeGreaterThan(245);
    expect(inside.height).toBeLessThanOrEqual(32);
    expect(inside.pieces.length).toBeLessThan(60);
    expect(inside.edges).toEqual([]);
    for (const { x, y, w, h, sheetX, sheetY } of inside.pieces.filter(({ roof: from }) => from !== undefined)) {
      expect([(x + 64) % 32, (y + 64) % 32]).toEqual([sheetX, sheetY]);
      expect(sheetX + w).toBeLessThanOrEqual(32); expect(sheetY + h).toBeLessThanOrEqual(32);
    }
  });

  it('closes the ground of the trunks and nothing beside it', () => {
    const wood = (x: number, y: number): string | null => (y < 8 && x > 2 && x < 13 ? 'pine' : null), { edges, pieces } = paint(flat(0, 0, wood))!;
    expect(edges.length).toBeGreaterThan(0);
    for (const { solid } of edges) expect(solid).toMatch(/^[0-9a-f]{4}$/);
    // Nothing two tiles away from the forest is ever closed.
    expect(edges.every(({ x, y }) => x > 1 && x < 14 && y < 9)).toBe(true);
    const feet = pieces.filter(({ layer }) => layer === 'stand').map(({ foot }) => foot!);
    expect(feet).toEqual([...feet].sort((a, b) => a - b));
    // No trunk stands further south than the marked ground; feet are sorted in steps of 8 px.
    expect(Math.max(...feet)).toBeLessThanOrEqual(8 * 32 + 8);
  });

  it('counts a crown to the hill behind it, and not to a hill beside it that reaches further south', () => {
    // A forest in rows 10 to 15, and a hill of two levels: behind it, up to row 9, or beside it, up to row 20.
    const wood = (x: number, y: number): string | null => (y > 9 && y < 16 && x < 8 ? 'pine' : null);
    const levels = (level: WoodSquareInput['level']): readonly (readonly [number, number, number])[] => paint({ x0: 0, y0: 0, level, wood })!.pieces
      .filter(({ layer }) => layer === 'stand').flatMap(({ x, y, w, h, level: at }) => Array.from({ length: w * h }, (_, i) => [x + i % w, y + Math.floor(i / w), at] as const));
    // Map rows up to 9 on level 2 show in rows up to 7. The rim hangs over into the first row of wall.
    const behind = levels((_, y) => (y < 10 ? 2 : 0));
    expect(behind.some(([, y]) => y < 8)).toBe(true);
    for (const [, y, at] of behind) expect(at).toBe(y < 9 ? 2 : y === 9 ? 1 : 0);
    const beside = levels((x, y) => (x > 7 && y < 21 ? 2 : 0));
    expect(beside.some(([x]) => x > 7)).toBe(true);
    // Row 13 of the hill shows map row 15, the last one with trunks. Further south the hill stands in front.
    expect(beside.some(([x, y]) => x > 7 && y > 13)).toBe(true);
    for (const [x, y, at] of beside) if (x > 7 && y > 13) expect(at).toBe(0);
  });

  it('keeps the height of its own tree over water', () => {
    // A hill of two levels with a forest on its northern rim, and water north of it: the crowns hang over the water, and no lower tree may cover them.
    const { pieces } = paint({ x0: 0, y0: 0, level: (_, y) => (y > 11 ? 2 : 0), wood: (_, y) => (y > 11 ? 'pine' : null), wet: (_, y) => y < 12 })!;
    const over = pieces.filter(({ layer, y }) => layer === 'stand' && y < 10);
    expect(over.length).toBeGreaterThan(0);
    expect(new Set(over.map(({ level }) => level))).toEqual(new Set([2]));
  });

  it('names no foot north of the square, because a map record cannot hold one', () => {
    // A winding way below the crowns and a glade; here a root crosses the top edge of the square.
    const way = (x: number, y: number): boolean => Math.abs(y - 32 - Math.round(6 * Math.sin(x / 9))) <= 1, glade = (x: number, y: number): boolean => (x - 52) ** 2 / 60 + (y - 22) ** 2 / 26 < 1;
    const { pieces } = paint(flat(48, 16, (x, y) => (glade(x, y) ? null : way(x, y) ? WOOD_WAY : 'redwood')))!;
    expect(Math.min(...pieces.map(({ foot = 0 }) => foot))).toBe(0);
  });
});

it('packs floor and the strip of trees behind it while retaining the closed roof', () => {
  const tree = (x: number, y: number) => x >= 0 && x < 16 && y >= 0 && y < 16;
  const square = paint(flat(0, 0, (x, y) => !tree(x, y) ? null : x < 8 && (y === 6 || y === 7) ? 'covered' : 'pine'))!;
  expect(square.pieces.filter(p => p.layer === 'trail').reduce((n, p) => n + p.w * p.h, 0)).toBe(9 * 6);
  expect(square.pieces.some(p => p.layer === 'stand' && p.x <= 5 && p.x + p.w > 5 && p.y <= 6 && p.y + p.h > 6)).toBe(true);
  expect(paint(flat(0, 0, (x, y) => tree(x, y) ? 'pine' : null))!.pieces.some(p => p.layer === 'trail')).toBe(false);
});
