/**
 * Fixed test squares of the forest painter. node woodgolden.mjs [--write]   (in the workshop, where the trees are drawn)
 * The hashes are made from the trees as the workshop draws them; the game paints the same squares from its packed sheets and must get the same bytes.
 */
import { woodSquare, roofOf } from './woodsquare.mjs'; import { fnv } from '../cliffs/square.mjs'; import { pnoise } from '../cliffs/core.mjs';
/** Loose patches of forest, for tests. */
export const patch = (x, y, s, k = .44) => pnoise((x + 96) / 6, (y + 96) / 6, 4096, s) > k ? 1 : 0;
const flat = () => 0, dry = () => true;
/** One square of every kind, then what forests do beside each other, on hills, at the water and over paths. `roof`: insides are cut from the closed roof. */
export const CASES = [
  ...['ash', 'birch', 'cedar', 'charred', 'crystal', 'crystal_violet', 'cypress', 'dead', 'ethereal', 'jungle', 'mixed', 'mushroom', 'oak', 'pine', 'redwood', 'snowpine'].map((k, i) => ({ name: 'patches of ' + k, x0: 16 * (i - 5), y0: 16 * (i % 3), level: flat, wood: (x, y) => patch(x, y, 20 + i) ? k : null, dry })),
  { name: 'patches of pine_old', x0: 176, y0: 16, level: flat, wood: (x, y) => patch(x, y, 36) ? 'pine_old' : null, dry },
  { name: 'inside a large pine forest', x0: 32, y0: 48, level: flat, wood: (x, y) => x > 28 ? 'pine' : null, dry, roof: true },
  { name: 'three kinds beside each other', x0: 0, y0: 0, level: flat, wood: (x, y) => patch(x, y, 41, .36) ? (x + y < 12 ? 'oak' : x > 10 ? 'birch' : 'cedar') : null, dry },
  { name: 'on two terraces', x0: 64, y0: 32, level: (x, y) => y < 40 ? 2 : y < 48 ? 1 : 0, wood: (x, y) => (y < 38 || y > 42 && y < 47 || y > 52) && patch(x, y, 42, .34) ? 'pine' : null, dry },
  { name: 'ways below the crowns, and water', x0: 128, y0: 16, level: flat, wood: (x, y) => x === 134 || y === 24 && x > 134 ? 'under' : y > 6 && y < 40 && !(x > 138 && y > 27) ? 'pine' : null, dry: (x, y) => !(x > 140 && y > 28) },
];
export const print = q => fnv(q.data) + fnv(q.cells.flatMap(c => [c.x, c.y, c.level, c.foot ?? -1, c.at, c.whole ? 1 : 0, c.roof ? 1 : 0, c.layer.length])) + fnv(q.solid.flatMap(s => [s.x, s.y, ...s.rows.join('').split('').map(v => v === '#' ? 1 : 0)]));
/** sets: { kind: set }. */
export function run(c, sets) { const near = new Set(); for (let y = c.y0 - 30; y < c.y0 + 70; y++) for (let x = c.x0 - 36; x < c.x0 + 52; x++) { const k = c.wood(x, y); if (k && k !== 'under') near.add(k); } const of = Object.fromEntries([...near].sort().map(k => [k, sets(k)])), first = [...near].sort()[0]; return print(woodSquare({ x0: c.x0, y0: c.y0, level: c.level, tree: (x, y) => { const k = c.wood(x, y); return k && k !== 'under' ? 1 : 0; }, under: (x, y) => c.wood(x, y) === 'under' ? 1 : 0, walk: c.dry, set: { sets: of }, kind: (x, y) => { const k = c.wood(x, y); return k && k !== 'under' ? k : first; }, roof: c.roof ? Object.fromEntries(Object.entries(of).map(([k, s]) => [k, roofOf(s)])) : {} })); }
