import { DYE_PARTS, dyedWay, PLAIN, takesDye, type DyePart } from '@orchard/sim/dyeing';
import type { DyeContentDefinition } from '@orchard/sim';

type Dyes = ReadonlyMap<string, DyeContentDefinition>;
let known: Dyes = new Map();
/** The dyes of the content in use. The game says this when its content comes; without it all clothes keep the colours they were made in. */
export function useDyes(dyes: Dyes): void { known = dyes; }
export const dyeOf = (slug: string): DyeContentDefinition | undefined => known.get(`dye:${slug}`);
export const wayWithDyes = (made: string, dyes: string | undefined): string => dyes ? dyedWay(made, dyes, dyeOf) : made;

export interface DyeablePart { readonly part: DyePart; readonly material: string; /** `cloth.red`, as it is seen now. */ readonly colour: string; /** The dye on it, or `-`. */ readonly dye: string }
/** The parts of a piece that some dye would show on. Metal, gems and wood are not among them. */
export function dyeableParts(made: string, dyes = ''): readonly DyeablePart[] {
  const now = wayWithDyes(made, dyes).split('/'), words = dyes.split('/');
  return made.split('/').flatMap((as, index) => { const material = as.split('.')[0]!; return material === 'cloth' || material === 'leather' ? [{ part: DYE_PARTS[index]!, material, colour: now[index]!, dye: words[index] || PLAIN }] : []; });
}
/** The dyes that show on this material, in the order of the content. */
export const dyesFor = (material: string): readonly DyeContentDefinition[] => [...known.values()].filter(dye => dye.retired !== true && takesDye(material, dye));
