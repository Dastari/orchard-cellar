/** The course of the lava of Cinderwake: the lake in the caldera, two rivers with their falls, and the pool in the west. */
import { key, tileOf } from './ground.js';

/** First row, middle and width of a river there. Between two entries it wanders evenly, never more than a tile a row. Falls and bridges have entries above and below them, so nothing shifts there. */
type Course = readonly (readonly [y: number, middle: number, width: number])[];
export const WEST: Course = [[84, 701, 7], [88, 699, 7], [90, 696, 7], [98, 696, 7], [103, 697, 7], [106, 694, 7], [110, 690, 7], [119, 690, 7], [128, 685, 7], [134, 682, 7], [153, 682, 7], [160, 682, 7], [168, 685, 7], [178, 685, 7], [183, 691, 7], [189, 691, 7], [199, 702, 7], [204, 702, 7], [212, 703, 7], [219, 704, 7], [223, 704, 7]];
export const EAST: Course = [[84, 735, 7], [88, 738, 9], [93, 740, 9], [99, 738, 9], [104, 739, 9], [110, 744, 9], [121, 744, 9], [131, 753, 7], [166, 753, 7], [176, 764, 7], [184, 764, 7], [188, 765, 7], [190, 765, 7]];
/** The arm that leaves the western river for the pool, painted with a square brush so that it never narrows. */
const ARM = [[688, 122], [684, 125], [679, 127], [674, 129], [668, 129], [663, 131], [660, 132]] as const, BRUSH = 5;
/** The falls: the object of each, its middle, and the picture that is as wide as the river. */
export const FALLS: Readonly<Record<string, { readonly x: number; readonly y: number; readonly picture: 'base' | 'wide' | 'ocean' }>> = {
  'summit-008145': { x: 690, y: 118, picture: 'base' }, 'summit-008146': { x: 744, y: 118, picture: 'wide' }, 'summit-008147': { x: 660, y: 140, picture: 'base' }, 'summit-008148': { x: 682, y: 152, picture: 'base' },
  'summit-008149': { x: 753, y: 154, picture: 'base' }, 'summit-008150': { x: 691, y: 188, picture: 'base' }, 'summit-008151': { x: 764, y: 181, picture: 'base' }, 'summit-008152': { x: 704, y: 226, picture: 'ocean' }, 'summit-008153': { x: 765, y: 193, picture: 'ocean' },
};

/** `keep`: tiles that stay dry, because somebody or something is there. */
export function lavaTiles(before: (x: number, y: number) => boolean, bridge: (x: number, y: number) => boolean, keep: (x: number, y: number) => boolean): Set<string> {
  const tiles = new Set<string>(), has = (x: number, y: number) => tiles.has(key(x, y)), add = (x: number, y: number) => { tiles.add(key(x, y)); };
  // The lake keeps its shore, but for single teeth.
  for (let y = 74; y <= 86; y += 1) for (let x = 696; x <= 742; x += 1) if (before(x, y)) add(x, y);
  for (const course of [WEST, EAST]) for (let at = 0; at + 1 < course.length; at += 1) {
    const [top, from, wide] = course[at]!, [bottom, to, then] = course[at + 1]!;
    for (let y = top; y <= bottom; y += 1) { const part = (y - top) / (bottom - top), left = Math.round(from - (wide - 1) / 2 + part * (to - (then - 1) / 2 - from + (wide - 1) / 2)), right = Math.round(from + (wide - 1) / 2 + part * (to + (then - 1) / 2 - from - (wide - 1) / 2)); for (let x = left; x <= right; x += 1) add(x, y); }
  }
  const half = (BRUSH - 1) / 2;
  for (let at = 0; at + 1 < ARM.length; at += 1) { const [ax, ay] = ARM[at]!, [bx, by] = ARM[at + 1]!, steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay)); for (let i = 0; i <= steps; i += 1) { const cx = Math.round(ax + (bx - ax) * i / steps), cy = Math.round(ay + (by - ay) * i / steps); for (let dy = -half; dy <= half; dy += 1) for (let dx = -half; dx <= half; dx += 1) add(cx + dx, cy + dy); } }
  for (let y = 133; y <= 143; y += 1) for (let x = 657; x <= 663; x += 1) add(x, y);
  // The pool lies beside the foot of the fall and takes its lava from there.
  for (let y = 138; y <= 145; y += 1) for (let x = 642; x <= 656; x += 1) if ((x < 655 || y > 140) && ((x - 649) / 6.6) ** 2 + ((y - 141.4) / 3.7) ** 2 <= 1 || x >= 649 && y >= 141 && y <= 143) add(x, y);
  for (const tile of [...tiles]) if (bridge(...tileOf(tile)) || keep(...tileOf(tile))) tiles.delete(tile);
  // Whatever is still too thin goes: teeth of lava under three tiles, strips of ash under two.
  const flows = (x: number, y: number) => has(x, y) || bridge(x, y);
  const square = (x: number, y: number, size: number, matches: (x: number, y: number) => boolean) => { for (let top = y - size + 1; top <= y; top += 1) for (let left = x - size + 1; left <= x; left += 1) { let whole = true; for (let i = 0; whole && i < size * size; i += 1) whole = matches(left + i % size, top + Math.floor(i / size)); if (whole) return true; } return false; };
  for (let changed = true, round = 0; changed && round < 20; round += 1) {
    changed = false;
    for (const tile of [...tiles]) if (!square(...tileOf(tile), 3, flows)) { tiles.delete(tile); changed = true; }
    const strips = [...tiles].flatMap(tile => { const [x, y] = tileOf(tile); return ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => [x + dx, y + dy] as const); }).filter(([x, y]) => !flows(x, y) && !square(x, y, 2, (a, b) => !has(a, b)));
    for (const [x, y] of strips) if (!has(x, y) && !keep(x, y)) { add(x, y); changed = true; }
  }
  return tiles;
}
