import type { Cell } from '../wardrobe/reduce.js';
import type { PixelGrid } from './types.js';

const parts = (colour: number): number[] => [colour & 255, colour >>> 8 & 255, colour >>> 16 & 255];
const hex = (colour: number): string => `#${parts(colour).map((part) => part.toString(16).padStart(2, '0')).join('')}`;
/** One character for each colour. A drawing with more colours than a sprite can name merges the ones that look alike. */
export function namedColours(cells: readonly Cell[], characters: readonly string[]): { named: Map<number, string>; sourcePalette: Record<string, string> } {
  const uses = new Map<number, number>();
  for (const cell of cells) for (const colour of cell.rgba) if (colour !== 0) uses.set(colour, (uses.get(colour) ?? 0) + 1);
  const groups = [...uses].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([colour, count]) => ({ colour, count, all: [colour] }));
  const apart = (a: number, b: number): number => parts(a).reduce((sum, part, index) => sum + (part - parts(b)[index]!) ** 2, 0);
  while (groups.length > characters.length) {
    let cheapest = { from: 1, to: 0, cost: Number.POSITIVE_INFINITY };
    groups.forEach((group, from) => {
      for (let to = 0; to < from; to += 1) {
        const cost = apart(group.colour, groups[to]!.colour) * group.count;
        if (cost < cheapest.cost) cheapest = { from, to, cost };
      }
    });
    const [gone] = groups.splice(cheapest.from, 1);
    groups[cheapest.to]!.all.push(...gone!.all);
  }
  return {
    named: new Map(groups.flatMap(({ all }, index) => all.map((colour) => [colour, characters[index]!] as const))),
    sourcePalette: Object.fromEntries(groups.map(({ colour }, index) => [characters[index]!, hex(colour)])),
  };
}
/** A native cell as rows of those characters. */
export const pixelGrid = ({ rgba, width, height }: Cell, named: ReadonlyMap<number, string>): PixelGrid => Array.from({ length: height }, (_, y) =>
  Array.from(rgba.subarray(y * width, (y + 1) * width), (colour) => named.get(colour) ?? '.').join(''));
