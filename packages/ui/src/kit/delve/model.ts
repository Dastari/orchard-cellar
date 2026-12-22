import { delveBoonPicture, delveBoonWords, delvePercent } from '@orchard/sim/delve-boon-card';
import { rogueUpgradeDefinition, type RogueBoonRegistry } from '@orchard/sim/roguelike';
import type { DelveAct, DelveHealth } from './pieces.js';
import { rarityOf, type DelveRarity } from './stuff.js';
import type { DelveForm } from './ui.js';

export interface DelveOfferRow { readonly slot: number; readonly upgradeId: string; readonly rarity: string; readonly magnitudePermille: number; readonly cost: number }
export interface DelveOwnedRow { readonly upgradeId: string; readonly magnitudePermille: number; readonly stacks: number }
export interface DelveOfferView {
  readonly slot: number; readonly rarity: DelveRarity; readonly cost: number; readonly upgradeId: string;
  readonly name: string; readonly picture: string | null; readonly sentence: string; readonly label: string; readonly shortLabel: string;
  readonly now: string | null; readonly next: string; readonly stacks: number;
  /** The picture of a boon you own that this one plays with, and how. */
  readonly mate: string | null; readonly tie: string | null; readonly warning: string | null;
}
export interface DelveOwnedView { readonly upgradeId: string; readonly picture: string | null; readonly count: number; readonly permille: number;
  /** What it is worth; a boon that worked once has nothing left to show. */
  readonly lasting: boolean }
/** Weapons the player has at hand: a boon for one they lack says so. */
export interface DelveWeapons { readonly sword: boolean; readonly bow: boolean }

export function delveOfferViews(registry: RogueBoonRegistry, offers: readonly DelveOfferRow[], owned: readonly DelveOwnedRow[], weapons: DelveWeapons): DelveOfferView[] {
  return offers.map(offer => {
    const words = delveBoonWords(registry, offer, owned), kind = rogueUpgradeDefinition(registry, offer.upgradeId)?.modifierKind;
    const lacks = kind === 'bow_damage' && !weapons.bow ? 'bow' : kind === 'sword_damage' && !weapons.sword ? 'sword' : null;
    return { slot: offer.slot, rarity: rarityOf(offer.rarity), cost: offer.cost, upgradeId: offer.upgradeId, name: words.name, picture: words.picture, sentence: words.sentence,
      label: words.label, shortLabel: words.shortLabel, now: words.now, next: words.next, stacks: words.stacks,
      mate: words.mate === null ? null : delveBoonPicture(registry, words.mate), tie: words.tie,
      warning: lacks === null ? null : `You carry no ${lacks} to use it with.` };
  });
}
export function delveOwnedViews(registry: RogueBoonRegistry, owned: readonly DelveOwnedRow[]): DelveOwnedView[] {
  return owned.map(row => ({ upgradeId: row.upgradeId, picture: delveBoonPicture(registry, row.upgradeId), count: row.stacks, permille: row.magnitudePermille,
    lasting: rogueUpgradeDefinition(registry, row.upgradeId)?.modifierKind !== 'healing' }));
}
export const worth = (permille: number): string => `+${delvePercent(permille)}%`;

/** What a choice of boons needs to know. Rooms count from one. */
export interface DelveChoiceModel {
  readonly room: number; readonly act: DelveAct; readonly embers: number; readonly health: DelveHealth;
  readonly shop: boolean; readonly offers: readonly DelveOfferView[]; readonly owned: readonly DelveOwnedView[];
}

export interface DelveSize { readonly width: number; readonly height: number;
  /** Device pixels to a design pixel; whole wherever the window allows it, so letters and paintings stay sharp. */
  readonly density: number; readonly form: DelveForm }
const LEAST: Readonly<Record<DelveForm, readonly [number, number]>> = { desk: [1240, 640], upright: [378, 640], flat: [664, 360] };
/** How large the Delve's screens are drawn in a window of this many CSS pixels. */
export function delveSize(cssWidth: number, cssHeight: number, dpr: number): DelveSize {
  const w = Math.max(1, cssWidth * dpr), h = Math.max(1, cssHeight * dpr);
  const form: DelveForm = cssWidth >= 1000 && cssHeight >= 560 ? 'desk' : cssWidth > cssHeight ? 'flat' : 'upright', [leastW, leastH] = LEAST[form];
  const most = Math.min(w / leastW, h / leastH), roomy = form === 'desk' ? Math.min(w / 1280, h / 700) : Math.min(w / (form === 'flat' ? 760 : 384), h / (form === 'flat' ? 360 : 664));
  // the display's own density, larger on a great screen, and only broken where a window is too small for whole pixels
  const density = Math.min(most, Math.max(1, Math.round(dpr - .01), Math.floor(roomy)));
  return { width: Math.round(w / density), height: Math.round(h / density), density, form };
}
/** The deepest room of a character. Whoever won before runs were written down has seen the last one. */
export const delveBestRoom = (wins: number, written: number | undefined): number => wins > 0 ? 12 : written ?? 0;
