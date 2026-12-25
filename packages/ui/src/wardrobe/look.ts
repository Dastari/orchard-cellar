import { settledAppearance, type StoredPlayerAppearance } from '@orchard/sim/stored-appearance';
import type { NpcOutfitContentDefinition } from '@orchard/sim';
import type { WornSlot } from './catalogue.js';

export interface WornChoice { readonly piece: string; /** Other colours than the design's own. */ readonly way?: string; /** Dyed over that, as `red/-/-/linen`. */ readonly dyes?: string }
/** What somebody has selected: a design with its colours, or a thing that is carried as its picture, by item kind. */
export type HeldLook = { readonly design: string; readonly way?: string; /** False = a light that is out. */ readonly lit?: boolean; readonly thing?: undefined }
  | { readonly thing: string; readonly design?: undefined; readonly way?: undefined; readonly lit?: undefined };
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
  /** `none` = barefoot. */
  readonly shoes: string;
  readonly worn?: Readonly<Partial<Record<WornSlot, WornChoice>>>;
  readonly quiver?: WornChoice;
  readonly held?: HeldLook;
  /** What they have in their hands while they work, eat or wash: a name of `tasks` in the wardrobe index. */
  readonly task?: string;
}

export type StoredAppearance = StoredPlayerAppearance;
/** The person behind a stored appearance, old or new: skin, eyes, hair, beard and starting clothes. */
export function personLook(appearance: StoredAppearance): WardrobeLook {
  const { hairKind, hairColour: colour, skin, eyes, beard, shirtKind, pantsKind, shoesKind } = settledAppearance(appearance);
  return { skin, ...(eyes === 'natural' ? {} : { eyes }), hair: hairKind === 'bald' ? null : { style: hairKind, colour },
    beard: beard === 'none' ? null : { style: beard, colour }, shirt: shirtKind, pants: pantsKind, shoes: shoesKind };
}
const outfits = new WeakMap<object, WardrobeLook>();
/** The outfit that content gives a person. The same outfit always gives the same look. */
export function outfitLook(outfit: NpcOutfitContentDefinition): WardrobeLook {
  let look = outfits.get(outfit);
  if (look === undefined) {
    const { looks, wears, holds } = outfit;
    look = { ...personLook(looks), ...(wears ? { worn: wears } : {}), ...(holds ? { held: { design: holds.piece, ...(holds.way === undefined ? {} : { way: holds.way }) } } : {}) };
    outfits.set(outfit, look);
  }
  return look;
}
