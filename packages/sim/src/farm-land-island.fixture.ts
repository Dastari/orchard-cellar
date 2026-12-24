/** The live island as farm land sees it, for tests: land, heights, stairs and wild trees, nothing else. */
import stored from './farm-land-island.fixture.json' with { type: 'json' };
import type { FarmIsland } from './farm-land.js';
import type { TerrainTransition } from './terrain-elevation.js';

interface Stored {
  readonly width: number; readonly height: number; readonly kinds: readonly string[]; readonly runs: readonly number[];
  readonly stairs: readonly [number, TerrainTransition['kind'], TerrainTransition['direction'], number, number][];
  readonly trees: Readonly<Record<string, readonly number[]>>;
}
const STEP = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] } as const;

export function liveIsland(): FarmIsland & { readonly width: number; readonly height: number } {
  const { width, height, kinds, runs, stairs, trees } = stored as unknown as Stored;
  const cells = new Uint8Array(width * height), wild = new Map<number, string>();
  for (let i = 0, at = 0; i < runs.length; i += 2) { cells.fill(runs[i]!, at, at + runs[i + 1]!); at += runs[i + 1]!; }
  for (const [kind, steps] of Object.entries(trees)) { let at = 0; for (const step of steps) { at += step; wild.set(at, kind); } }
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height, cell = (x: number, y: number): number => cells[y * width + x]!;
  return {
    width, height,
    kind: (x, y) => inside(x, y) ? kinds[cell(x, y) >> 3]! : 'water',
    level: (x, y) => inside(x, y) ? cell(x, y) & 7 : 0,
    tree: (x, y) => inside(x, y) ? wild.get(y * width + x) ?? null : null,
    stairs: stairs.map(([contourLevel, kind, direction, lowerTileX, lowerTileY]) => ({ contourLevel, kind, direction, lowerTileX, lowerTileY, upperTileX: lowerTileX + STEP[direction][0], upperTileY: lowerTileY + STEP[direction][1] })),
  };
}

/** A small island drawn with letters. Digits in `heights` are levels, `-` one below. */
export function drawnIsland(rows: readonly string[], names: Readonly<Record<string, string>>, heights: readonly string[] = [], stairs: readonly TerrainTransition[] = [], trees = ''): FarmIsland {
  return {
    kind: (x, y) => names[rows[y]?.[x] ?? ''] ?? 'water', stairs,
    level: (x, y) => { const said = heights[y]?.[x]; return said === undefined || said === '.' ? 0 : said === '-' ? -1 : said === '=' ? -2 : Number(said); },
    tree: (x, y) => trees !== '' && trees.includes(rows[y]?.[x] ?? ' ') ? 'tree_oak' : null,
  };
}
export const northStair = (level: number, x: number, y: number, wide = 2): readonly TerrainTransition[] =>
  Array.from({ length: wide }, (_, i) => ({ contourLevel: level, kind: 'slope', direction: 'up', lowerTileX: x + i, lowerTileY: y, upperTileX: x + i, upperTileY: y - 1 }));
