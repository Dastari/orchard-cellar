import type { Direction, ItemStack } from '@orchard/sim';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import { CHARACTER_NAME_MIN_LENGTH, normalizeCharacterName } from '@orchard/sim/character-name';
import type { UiSlotPlaceholder } from '../components/inventory.js';
import type { CanvasTextEditor } from '../runtime/text-editor.js';
import type { CampLooks } from './figure.js';
import type { CampNote } from './parts.js';
import type { CampShape } from './scene.js';
import type { CampUi } from './ui.js';

/** Everything a character's page can tell. Characters that never entered the world have none of it yet. */
export interface CampSheet {
  readonly health: readonly [number, number]; readonly vigour: readonly [number, number]; readonly hunger: readonly [number, number];
  /** In the smallest coin. */
  readonly purse: bigint;
  readonly skills: readonly { readonly name: string; readonly level: number; readonly picture: string }[];
  readonly held: readonly (ItemStack | null)[];
  readonly worn: readonly { readonly slot: UiSlotPlaceholder; readonly label: string; readonly stack: ItemStack | null }[];
}
export interface CampCharacter {
  readonly number: number; readonly name: string; readonly level: number;
  /** What this one does best, in a word. */
  readonly title: string;
  readonly looks: CampLooks;
  readonly where: string; readonly seen: string;
  /** Deleted, and leaves for good after this many days. */
  readonly daysLeft?: number;
  /** In the world right now, on another device. */
  readonly away?: boolean;
  readonly sheet?: CampSheet;
}
export type CampOpen = 'menu' | 'sheet';
export interface CampChooseModel {
  readonly characters: readonly CampCharacter[];
  /** Index into `characters`. */
  readonly selected: number;
  readonly facing: Direction;
  readonly limit: number;
  readonly account?: string; readonly farm?: string;
  readonly open?: CampOpen;
  /** What the server is asked right now, in words. */
  readonly busy?: string;
  /** The server does not answer; how long until it is asked again. */
  readonly away?: boolean;
  /** Something that did not work, in a sentence. */
  readonly problem?: string;
  readonly settings?: boolean;
}
export interface CampChooseDeeds {
  select(index: number): void; turn(steps: number): void; enter(): void; make(): void; looks(): void; rename(): void; remove(): void; restore(): void;
  settings(): void; signOut(): void; open(what: CampOpen | undefined): void;
}
export const CAMP_TURNS: readonly Direction[] = ['down', 'right', 'up', 'left'];
export const turned = (facing: Direction, steps: number): Direction => CAMP_TURNS[(((CAMP_TURNS.indexOf(facing) + steps) % 4) + 4) % 4]!;

/** Which of the three layouts a window gets. A lying phone and every low or narrow window share one. */
export const campShape = (width: number, height: number): CampShape => width >= 1000 && height >= 638 ? 'desk' : width > height ? 'flat' : 'upright';
/** Room kept free at the lower edge of an upright phone, and at the side of a lying one. */
export const footRoom = (c: Pick<CampUi, 'height'>): number => c.height >= 780 ? 42 : 14;
export const sideRoom = (c: Pick<CampUi, 'width' | 'touch'>): number => c.touch ? 47 : 16;
export const levelLine = (character: Pick<CampCharacter, 'level' | 'title'>): string => `Level ${character.level} ${character.title}`;
export const days = (count: number): string => count === 1 ? '1 day' : `${count} days`;

// ---------- names ----------
export interface CampNameState {
  /** The name the server said somebody has already. */
  readonly taken?: string;
  readonly busy?: boolean; readonly away?: boolean;
}
export interface CampNameCheck { readonly note: CampNote; /** Why it cannot be used yet, for the button. */ readonly why?: string }
const RULE = '3 to 20 letters';
/** What stands under a name while it is written. Whether somebody has it already only the server knows, and says so
 * when it is asked for. */
export function nameCheck(value: string, { taken, busy, away }: CampNameState = {}): CampNameCheck {
  if (away) return { note: ['wait', 'No answer yet. We keep asking.'], why: 'Waiting for the server' };
  if (busy) return { note: ['wait', 'One moment…'], why: 'One moment' };
  const plain = value.trim().replace(/\s+/gu, ' '), name = normalizeCharacterName(value);
  if (plain === '') return { note: ['hint', RULE], why: 'Give a name first' };
  if (plain.length < CHARACTER_NAME_MIN_LENGTH) return { note: ['bad', RULE], why: 'The name is too short' };
  if (name === null) return { note: ['bad', 'Only plain letters and numbers'], why: 'Choose another name' };
  if (taken !== undefined && normalizeCharacterName(taken)?.toLowerCase() === name.toLowerCase()) return { note: ['bad', 'That name is taken'], why: 'Choose another name' };
  return { note: ['good', RULE] };
}

// ---------- looks ----------
export type CampLooksPart = keyof PlayerAppearanceSelection;
export interface CampLooksChoice { readonly kind: string; readonly word: string }
export type CampLooksTab = 'hair' | 'face' | 'clothes';
/** What each tab lets one choose. */
export const CAMP_TABS: Readonly<Record<CampLooksTab, readonly { readonly part: CampLooksPart; readonly name: string }[]>> = {
  hair: [{ part: 'hairKind', name: 'Style' }, { part: 'hairColour', name: 'Colour' }, { part: 'beard', name: 'Beard' }],
  face: [{ part: 'skin', name: 'Skin' }, { part: 'eyes', name: 'Eyes' }],
  clothes: [{ part: 'shirtKind', name: 'Top' }, { part: 'pantsKind', name: 'Legs' }, { part: 'shoesKind', name: 'Shoes' }],
};
export interface CampLooksModel extends CampNameState {
  /** The one whose looks are changed; without it somebody new is made. */
  readonly change?: CampCharacter;
  readonly looks: CampLooks; readonly facing: Direction;
  readonly tab: CampLooksTab;
  /** The part of the open tab that is shown where not all of them fit. */
  readonly part: CampLooksPart;
  readonly choices: Readonly<Record<CampLooksPart, readonly CampLooksChoice[]>>;
  readonly name: CanvasTextEditor;
  readonly problem?: string; readonly account?: string; readonly settings?: boolean;
}
export interface CampLooksDeeds {
  tab(tab: CampLooksTab): void; part(part: CampLooksPart): void; pick(part: CampLooksPart, kind: string): void; turn(steps: number): void;
  random(): void; undo(): void; save(): void; back(): void; settings(): void;
}
/** The word for a kind of the catalogue: farmer_white_brown is "White and brown". Two of one colour are counted. */
export function looksChoices(kinds: readonly string[]): readonly CampLooksChoice[] {
  const seen = new Map<string, number>();
  return kinds.map(kind => {
    const plain = kind.replace(/^(?:hair_\d+|farmer)_/u, '').split('_').join(kind.startsWith('farmer_') ? ' and ' : ' '), word = plain.charAt(0).toUpperCase() + plain.slice(1), n = (seen.get(word) ?? 0) + 1;
    seen.set(word, n);
    return { kind, word: n === 1 ? word : `${word} ${n}` };
  });
}
