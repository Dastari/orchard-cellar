import type { DelveBoonCardContent, DelveBoonPicture } from './content/world-definition.js';
import { rogueUpgradeDefinition, type RogueBoonRegistry, type RogueUpgradeDefinition } from './roguelike.js';

/** Whole percentages, always rounded down: a card never promises more than the rule gives. */
export const delvePercent = (permille: number): number => Math.floor(permille / 10);

export interface DelveBoonWords {
  readonly name: string; readonly picture: DelveBoonPicture | null; readonly sentence: string;
  readonly label: string; readonly shortLabel: string;
  /** What this boon is worth now, null when the player has none, and after taking the card. */
  readonly now: string | null; readonly next: string;
  readonly stacks: number;
  readonly mate: string | null; readonly tie: string | null;
}
export interface DelveOwnedBoon { readonly upgradeId: string; readonly magnitudePermille: number; readonly stacks: number }

const plus = (permille: number): string => `+${delvePercent(permille)}%`;
/** Everything a boon's card says, from content and from the boons already carried, in the order they were found. */
export function delveBoonWords(registry: RogueBoonRegistry, offer: { readonly upgradeId: string; readonly magnitudePermille: number },
  owned: readonly DelveOwnedBoon[]): DelveBoonWords {
  const definition = rogueUpgradeDefinition(registry, offer.upgradeId), card = definition?.card;
  const have = owned.find(boon => boon.upgradeId === offer.upgradeId);
  const once = definition?.modifierKind === 'healing';
  const mate = owned.find(boon => boon.upgradeId !== offer.upgradeId && card?.pairs.some(pair => pair.with === boon.upgradeId));
  const whole = String(delvePercent(offer.magnitudePermille));
  return {
    name: definition?.name ?? 'Unknown boon', picture: card?.picture ?? null,
    sentence: (card?.sentence ?? definition?.description ?? '').replaceAll('{percent}', `${whole}%`).replaceAll('{points}', whole),
    label: card?.label ?? 'Strength', shortLabel: card?.shortLabel ?? 'Strength',
    now: have === undefined || once ? null : plus(have.magnitudePermille),
    next: plus(offer.magnitudePermille + (have === undefined || once ? 0 : have.magnitudePermille)),
    stacks: have?.stacks ?? 0,
    mate: mate?.upgradeId ?? null, tie: mate === undefined ? null : card!.pairs.find(pair => pair.with === mate.upgradeId)!.line,
  };
}
export function delveBoonPicture(registry: RogueBoonRegistry, upgradeId: string): DelveBoonPicture | null {
  const definition: RogueUpgradeDefinition | null = rogueUpgradeDefinition(registry, upgradeId);
  return definition?.card?.picture ?? null;
}
