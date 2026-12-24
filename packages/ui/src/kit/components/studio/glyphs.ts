import type { UiRect } from '../../../geometry.js';

/** Symbols of the editor's own hands: what a stroke covers, drawn as the tiles it would paint. `#` is a painted tile,
 * `o` one that is only meant, `.` nothing. */
const PATTERNS = {
  brush: ['.......', '..##...', '.####..', '.#####.', '..#####', '...###.', '.......'],
  line: ['.....##', '....##.', '...##..', '..##...', '.##....', '##.....', '.......'],
  box: ['.......', '#######', '#ooooo#', '#ooooo#', '#ooooo#', '#######', '.......'],
  fill: ['##..###', '#oo##o#', '#ooooo#', '##oooo#', '.#oooo#', '.##oo##', '..####.'],
  pick: ['.....##', '....###', '...###.', '..#o#..', '.#o#...', '.##....', '#......'],
  regions: ['.#####.', '.####..', '.#####.', '.#.....', '.#.....', 'ooooooo', '.ooooo.'],
  rub: ['....##.', '...#oo#', '..#ooo#', '.##oo#.', '#..##..', '.#.#...', '..#....'],
  hand: ['#......', '##.....', '###....', '####...', '#####..', '##.#...', '...##..'],
  star: ['...#...', '..###..', '#######', '.#####.', '..###..', '.##.##.', '.......'],
  undo: ['..#....', '.##....', '#####..', '.##..#.', '..#...#', '.....#.', '..###..'],
  redo: ['....#..', '....##.', '..#####', '.#..##.', '#...#..', '.#.....', '..###..'],
  layers: ['...#...', '.#####.', '#######', '.#ooo#.', 'o#####o', '.ooooo.', '...o...'],
  eye: ['.......', '..###..', '.#...#.', '#..#..#', '.#...#.', '..###..', '.......'],
  closed: ['.......', '.......', '#.....#', '.#...#.', '..###..', '.#.#.#.', '.......'],
  grid: ['#.#.#.#', '.......', '#.#.#.#', '.......', '#.#.#.#', '.......', '#.#.#.#'],
  split: ['##.#.oo', '##.#.oo', '##.#.oo', '##.#.oo', '##.#.oo', '##.#.oo', '##.#.oo'],
  home: ['...#...', '..###..', '.#####.', '#######', '.##o##.', '.##o##.', '.......'],
  steps: ['.##....', '.##.##.', '.##.##.', '....##.', '.oo....', '.oo.oo.', '....oo.'],
  say: ['.#####.', '#.....#', '#.o.o.#', '#.....#', '.###.#.', '...##..', '...#...'],
  ask: ['..###..', '.#...#.', '.....#.', '...##..', '...#...', '.......', '...#...'],
  note: ['...##..', '...#.#.', '...#..#', '...#...', '.###...', '####...', '.##....'],
  sun: ['...#...', '.#...#.', '..###..', '#.###.#', '..###..', '.#...#.', '...#...'],
  gate: ['..###..', '.#ooo#.', '#ooooo#', '#ooooo#', '#ooooo#', '#ooooo#', '.#ooo#.'],
  come: ['..##...', '..##...', '.####..', '.####..', '..##...', '..##...', '.o..o..'],
  gone: ['..oo..#', '..oo.#.', '.oooo.#', '.oooo..', '..oo...', '..oo...', '.o..o..'],
  turn: ['..###..', '.#...#.', '#.....#', '#...#.#', '#..###.', '.#.#...', '..##...'],
  change: ['.#...o.', '.##.ooo', '.###.o.', '.####..', '######.', '.####..', '..##...'],
  screen: ['.......', '#######', '#ooooo#', '#ooooo#', '#ooooo#', '#######', '.......'], camera: ['.......', '.##.##.', '.##.##.', '####..#', '#####o#', '####..#', '.......'], held: ['..#.#..', '..#.#..', '#.#.#..', '#.###.#', '.######', '..####.', '..###..'],
  more: ['.......', '...#...', '...#...', '.#####.', '...#...', '...#...', '.......'],
} as const;
export type UiStudioGlyph = keyof typeof PATTERNS;
export const UI_STUDIO_GLYPHS = Object.keys(PATTERNS) as readonly UiStudioGlyph[];

/** One cell of the pattern is one logical pixel on a small button and more where there is room. */
export function paintStudioGlyph(context: CanvasRenderingContext2D, glyph: UiStudioGlyph, r: UiRect, ink: string): void {
  const rows = PATTERNS[glyph], cell = Math.max(1, Math.floor(Math.min(r.width, r.height) / rows.length * 2) / 2);
  const left = Math.round((r.x + (r.width - cell * 7) / 2) * 2) / 2, top = Math.round((r.y + (r.height - cell * 7) / 2) * 2) / 2, alpha = context.globalAlpha;
  context.fillStyle = ink;
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x += 1) { const mark = row[x]; if (mark === '.') continue; context.globalAlpha = mark === 'o' ? alpha * .45 : alpha; context.fillRect(left + x * cell, top + y * cell, cell, cell); } });
  context.globalAlpha = alpha;
}
