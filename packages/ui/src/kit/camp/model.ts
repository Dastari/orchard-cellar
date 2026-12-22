import type { Direction, ItemStack, PlayerAppearanceSelection } from '@orchard/sim';
import type { UiSlotPlaceholder } from '../components/inventory.js';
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
  readonly looks: PlayerAppearanceSelection;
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
