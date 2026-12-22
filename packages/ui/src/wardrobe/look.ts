import type { WornSlot } from './catalogue.js';

export interface WornChoice { readonly piece: string; /** Other colours than the design's own. */ readonly way?: string }
/** Everything that decides how a character looks. Names come from the wardrobe index; an unknown name counts as missing. */
export interface WardrobeLook {
  readonly skin: string;
  /** Absent = the eyes that belong to the skin tone. */
  readonly eyes?: string;
  /** Null = bald. */
  readonly hair: { readonly style: string; readonly colour: string; readonly tie?: string } | null;
  readonly beard?: { readonly style: string; readonly colour: string } | null;
  /** The clothes under everything else. A character always has these, so nobody is ever naked. */
  readonly shirt: string;
  readonly pants: string;
  readonly shoes: string;
  readonly worn?: Readonly<Partial<Record<WornSlot, WornChoice>>>;
  readonly quiver?: WornChoice;
  readonly held?: { readonly design: string; readonly way?: string; /** False = a light that is out. */ readonly lit?: boolean };
}

const HAIR_KINDS: Readonly<Record<string, readonly [style: string, colour: string]>> = {
  hair_1_brown: ['mop', 'brown'], hair_2_black: ['quiff', 'black'], hair_3_blonde: ['crest', 'blonde'],
  hair_4_ginger: ['flicked_bob', 'ginger'], hair_5_grey: ['long', 'grey'], hair_6_brown: ['pinned_bun', 'brown'],
};
export interface StoredAppearance {
  readonly hairKind: string; readonly shirtKind: string; readonly pantsKind: string; readonly shoesKind: string;
  readonly skin?: string; readonly eyes?: string; readonly beard?: string;
}
/** The person behind a stored appearance: skin, hair and starting clothes. The six old hair kinds are six of the new styles. */
export function personLook(appearance: StoredAppearance): WardrobeLook {
  const [style, colour] = HAIR_KINDS[appearance.hairKind] ?? HAIR_KINDS['hair_1_brown']!;
  return { skin: appearance.skin || 'light', ...(appearance.eyes ? { eyes: appearance.eyes } : {}), hair: { style, colour },
    beard: appearance.beard && appearance.beard !== 'none' ? { style: appearance.beard, colour } : null,
    shirt: appearance.shirtKind, pants: appearance.pantsKind, shoes: appearance.shoesKind };
}
