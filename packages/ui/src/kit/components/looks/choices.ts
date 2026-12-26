import { APPEARANCE_CHOICES, APPEARANCE_FIELDS, PLAIN_TRAITS, type PlayerAppearanceChoices, type PlayerAppearanceSelection } from '@orchard/sim/stored-appearance';

/** What can be chosen about a character's looks, for the camp (a new character) and the player's book (Looks). */
export type LooksPart = keyof PlayerAppearanceSelection;
export type LooksTabId = 'body' | 'hair' | 'face' | 'clothes';
export interface LooksChoice { readonly kind: string; readonly word: string }
export type LooksChoices = Readonly<Record<LooksPart, readonly LooksChoice[]>>;
/** What each tab lets one choose. */
export const LOOKS_TABS: Readonly<Record<LooksTabId, readonly LooksPart[]>> = {
  body: ['skin'], hair: ['hairKind', 'hairColour'], face: ['eyes', 'beard'], clothes: ['shirtKind', 'pantsKind', 'shoesKind'],
};
export const LOOKS_TAB_WORDS: Readonly<Record<LooksTabId, string>> = { body: 'Body', hair: 'Hair', face: 'Face', clothes: 'Clothes' };
export const LOOKS_PART_WORDS: Readonly<Record<LooksPart, string>> = {
  skin: 'Skin', hairKind: 'Hair', hairColour: 'Colour', eyes: 'Eyes', beard: 'Beard', shirtKind: 'Top', pantsKind: 'Legs', shoesKind: 'Shoes',
};
/** Parts that are only a colour; all others are shown on a small figure. */
export type LooksColourPart = 'hairColour' | 'eyes';
export const isLooksColour = (part: LooksPart): part is LooksColourPart => part === 'hairColour' || part === 'eyes';

/** The word for a kind of the catalogue: farmer_white_brown is "White and brown". Two of one colour are counted. */
export function looksChoices(kinds: readonly string[]): readonly LooksChoice[] {
  const seen = new Map<string, number>();
  return kinds.map(kind => {
    const plain = kind.replace(/^(?:hair_\d+|farmer)_/u, '').split('_').join(kind.startsWith('farmer_') ? ' and ' : ' '), word = plain.charAt(0).toUpperCase() + plain.slice(1), n = (seen.get(word) ?? 0) + 1;
    seen.set(word, n);
    return { kind, word: n === 1 ? word : `${word} ${n}` };
  });
}
export function catalogueChoices(catalogue: PlayerAppearanceChoices): LooksChoices {
  return Object.fromEntries(APPEARANCE_FIELDS.map(part => [part, looksChoices(catalogue[APPEARANCE_CHOICES[part]])])) as unknown as LooksChoices;
}
export interface OpenLooksTab { readonly id: LooksTabId; readonly label: string; readonly parts: readonly LooksPart[] }
/** The tabs with something to choose: older content has one skin, one pair of eyes and no beards. */
export function openLooksTabs(choices: LooksChoices): readonly OpenLooksTab[] {
  return (Object.keys(LOOKS_TABS) as LooksTabId[]).map(id => ({ id, label: LOOKS_TAB_WORDS[id], parts: LOOKS_TABS[id].filter(part => choices[part].length > 1) })).filter(({ parts }) => parts.length > 0);
}
export const chosenLooksWord = (choices: LooksChoices, looks: { readonly [Part in LooksPart]?: string | undefined }, part: LooksPart): string => choices[part].find(({ kind }) => kind === looks[part])?.word ?? '';

/** Somebody by chance: any kind of every part, but most people have no beard and the eyes that go with their skin. */
export function anyLooks(catalogue: PlayerAppearanceChoices, otherwise: PlayerAppearanceSelection, random: () => number = Math.random): PlayerAppearanceSelection {
  const any = (kinds: readonly string[], plain: string): string => kinds[Math.min(kinds.length - 1, Math.floor(random() * kinds.length))] ?? plain;
  const looks = Object.fromEntries(APPEARANCE_FIELDS.map(part => [part, any(catalogue[APPEARANCE_CHOICES[part]], otherwise[part])])) as unknown as PlayerAppearanceSelection;
  const offered = (part: 'eyes' | 'beard', kind: string): string => catalogue[APPEARANCE_CHOICES[part]].includes(kind) ? kind : looks[part];
  return { ...looks, eyes: offered('eyes', PLAIN_TRAITS.eyes), beard: random() < .7 ? offered('beard', PLAIN_TRAITS.beard) : looks.beard };
}
