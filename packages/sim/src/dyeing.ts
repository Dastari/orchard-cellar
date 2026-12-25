import type { DyeContentDefinition, DyeCost } from './content/dye-definition.js';

/**
 * Dyed clothes. Every piece has up to four parts with a colour of their own. A character's dyes for a kind of clothes are four words
 * with `/` between them, `-` for a part that keeps the colour it was made in: `red/-/linen/-`. They hold for all pieces of that kind
 * this character wears, like a pattern at the tailor's.
 */
export const DYE_PARTS = ['main', 'trim', 'accent', 'lining'] as const;
export type DyePart = typeof DYE_PARTS[number];
export const DYE_STATION = 'station.dye_vats';
/** A part as it was made. */
export const PLAIN = '-';
const PLAIN_ALL = DYE_PARTS.map(() => PLAIN).join('/');
/** Slots whose pieces can go into the vat. */
export const DYEABLE_SLOTS = ['head', 'body', 'hands', 'legs', 'feet', 'cloak'] as const;

export const isDyePart = (value: string): value is DyePart => (DYE_PARTS as readonly string[]).includes(value);
/** The dyes after one bath. Empty when every part has the colour it was made in. */
export function withDye(dyes: string, part: DyePart, dye: string): string {
  const words = (dyes === '' ? PLAIN_ALL : dyes).split('/'); words[DYE_PARTS.indexOf(part)] = dye;
  const all = words.join('/'); return all === PLAIN_ALL ? '' : all;
}
/** A worn thing as others are told of it: its kind, and its dyes when it has any. */
export const dyedKind = (itemKind: string, dyes: string | undefined): string => dyes ? `${itemKind}@${dyes}` : itemKind;
export function splitDyedKind(told: string): { readonly itemKind: string; readonly dyes: string } {
  const at = told.indexOf('@'); return at < 0 ? { itemKind: told, dyes: '' } : { itemKind: told.slice(0, at), dyes: told.slice(at + 1) };
}
/**
 * The colours of a piece with its dyes: `way` is `material.colour` for each part, as the piece was made. Metal, gems and wood take no
 * dye, and leather only some; what does not take keeps its colour, so an old or unknown dye never harms a picture.
 */
export function dyedWay(way: string, dyes: string, dyeOf: (slug: string) => Pick<DyeContentDefinition, 'cloth' | 'leather'> | undefined): string {
  if (dyes === '') return way; const words = dyes.split('/');
  return way.split('/').map((made, index) => {
    const material = made.split('.')[0], dye = words[index] === undefined || words[index] === PLAIN ? undefined : dyeOf(words[index]!);
    const colour = material === 'cloth' ? dye?.cloth : material === 'leather' ? dye?.leather : undefined;
    return colour === undefined ? made : `${material}.${colour}`;
  }).join('/');
}
/** Whether this dye would show on a part of that material. */
export const takesDye = (material: string | undefined, dye: Pick<DyeContentDefinition, 'cloth' | 'leather'>): boolean => material === 'cloth' || material === 'leather' && dye.leather !== undefined;
/** What is missing for a bath, from what is at hand. */
export function missingForDye(cost: readonly DyeCost[], held: (itemKind: string) => number): readonly DyeCost[] {
  return cost.flatMap(({ item, count }) => { const lack = count - held(item.slice('item:'.length)); return lack > 0 ? [{ item, count: lack }] : []; });
}
