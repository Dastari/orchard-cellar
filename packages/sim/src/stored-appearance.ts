/** The look of a character as it is stored. This file imports no code: the page needs it before the game is there. */
import type { PlayerAppearanceCatalogDefinition } from './content/loadout-definition.js';

/**
 * How a character looks: eight names. This is the only definition; the world's table and reducers, the character
 * window, the creation screen and the painter all use it. Clothes are the ones under any worn gear.
 */
export interface PlayerAppearanceSelection {
  /** A hair style. */
  readonly hairKind: string;
  readonly shirtKind: string;
  readonly pantsKind: string;
  readonly shoesKind: string;
  /** Of the hair and the beard. */
  readonly hairColour: string;
  readonly skin: string;
  /** `natural` = the eyes that belong to the skin tone. */
  readonly eyes: string;
  /** `none` = no beard. */
  readonly beard: string;
}
export const APPEARANCE_FIELDS = ['hairKind', 'shirtKind', 'pantsKind', 'shoesKind', 'hairColour', 'skin', 'eyes', 'beard'] as const satisfies readonly (keyof PlayerAppearanceSelection)[];
/** What a character has who never chose. The world's columns have the same defaults, except the colour of old hair kinds. */
export const PLAIN_TRAITS = Object.freeze({ hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' });
/** A stored appearance. Rows and clients from before the wardrobe have only the first four names. */
export type StoredPlayerAppearance = Pick<PlayerAppearanceSelection, 'hairKind' | 'shirtKind' | 'pantsKind' | 'shoesKind'>
  & { readonly [Trait in keyof typeof PLAIN_TRAITS]?: string | undefined };

export type PlayerAppearanceChoices = Required<PlayerAppearanceCatalogDefinition>;
/** Which list of the catalogue a name comes from. */
export const APPEARANCE_CHOICES = Object.freeze({
  hairKind: 'hairKinds', shirtKind: 'shirtKinds', pantsKind: 'pantsKinds', shoesKind: 'shoesKinds',
  hairColour: 'hairColours', skin: 'skins', eyes: 'eyes', beard: 'beards',
} as const satisfies Readonly<Record<keyof PlayerAppearanceSelection, keyof PlayerAppearanceChoices>>);

/** The six hair kinds from before the wardrobe were a style and a colour in one name. */
export const OLD_HAIR_KINDS: ReadonlyMap<string, readonly [style: string, colour: string]> = new Map([
  ['hair_1_brown', ['mop', 'brown']], ['hair_2_black', ['quiff', 'black']], ['hair_3_blonde', ['crest', 'blonde']],
  ['hair_4_ginger', ['flicked_bob', 'ginger']], ['hair_5_grey', ['long', 'grey']], ['hair_6_brown', ['pinned_bun', 'brown']],
]);

/** Any stored appearance, old or new, as the full eight names. Settling twice changes nothing. */
export function settledAppearance(stored: StoredPlayerAppearance): PlayerAppearanceSelection {
  const old = OLD_HAIR_KINDS.get(stored.hairKind);
  return {
    hairKind: old?.[0] ?? stored.hairKind,
    shirtKind: stored.shirtKind,
    pantsKind: stored.pantsKind,
    shoesKind: stored.shoesKind,
    hairColour: stored.hairColour || (old?.[1] ?? PLAIN_TRAITS.hairColour),
    skin: stored.skin || PLAIN_TRAITS.skin,
    eyes: stored.eyes || PLAIN_TRAITS.eyes,
    beard: stored.beard || PLAIN_TRAITS.beard,
  };
}

export function sameAppearance(a: PlayerAppearanceSelection, b: PlayerAppearanceSelection): boolean {
  return APPEARANCE_FIELDS.every((field) => a[field] === b[field]);
}
