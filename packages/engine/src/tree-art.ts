import type { LoadedAsset } from '@orchard/ui';
import type { TreeGrowthStage } from '@orchard/sim';
import { lazyAssetRecord } from './lazy-art.js';

/** Every kind of tree has a drawing of its own for each stage and for the stump of each stage
 * (wiki: Art/Art Bible/Trees). Growing changes the picture only: all of them stand on one foot. */
const TREE_KINDS = ['oak', 'birch', 'spruce', 'apple', 'cherry', 'peach', 'pear', 'palm', 'acacia', 'ashwood', 'cactus'] as const;
const FULL_GROWN: Readonly<Record<string, string>> = { ashwood: 'resource_cf_hearth_ashwood', cactus: 'resource_cf_cactus' };
const STAGE = { small: 'sapling', medium: 'young', big: 'mature' } as const;
const STUMP = { small: 'stump_small', medium: 'stump_medium', big: 'stump' } as const;

/** The sprite of a tree at a stage, standing or chopped. The old `tree` is an oak. Fruit trees stand without fruit. */
export function treeArtName(kind: string, stage: TreeGrowthStage, chopped = false): string {
  const known = kind === 'tree' ? 'oak' : kind.replace(/^tree_/u, '');
  const tree = (TREE_KINDS as readonly string[]).includes(known) ? known : 'oak';
  if (!chopped && stage === 'big' && FULL_GROWN[tree] !== undefined) return FULL_GROWN[tree]!;
  return `tree_cf_${tree}_${(chopped ? STUMP : STAGE)[stage]}`;
}

export const TREE_ART_NAMES: readonly string[] = TREE_KINDS.flatMap(kind => [false, true].flatMap(chopped =>
  (['small', 'medium', 'big'] as const).map(stage => treeArtName(kind, stage, chopped))));

/** The trees by sprite name, each loaded when it is first drawn. */
export function lazyTreeArt(): Readonly<Record<string, LoadedAsset>> {
  return lazyAssetRecord(Object.fromEntries(TREE_ART_NAMES.map(name => [name, name])));
}

/** Trees of a kind are not copies: a drawing holds up to three of them, and the tile says which one grows there.
 * The tile, not the stage, so that a tree keeps its shape while it grows. */
export function treeVariantFrame(asset: LoadedAsset, tileX: number, tileY: number): string {
  const states = asset.metadata.states;
  const count = states?.['kind_2'] === undefined ? 1 : states['kind_3'] === undefined ? 2 : 3;
  if (count === 1) return 'base';
  let mixed = Math.imul(tileX, 73_856_093) ^ Math.imul(tileY, 19_349_663);
  mixed = Math.imul(mixed ^ mixed >>> 15, 0x2c1b3c6d);
  const chosen = ((mixed ^ mixed >>> 12) >>> 0) % count;
  return chosen === 0 ? 'base' : `kind_${chosen + 1}`;
}

/** What stays solid of a tree with a faded crown: the foot of the trunk and the ground shadow, in rows above the lower edge of its tile. */
export const SOLID_TRUNK_ROWS = 14;
const FADED = 0.42, SOFT_EDGE = 8, TALL = 44, SHOULDERS = 5;

/** Whether a sprite is a standing tree that can hide somebody. */
export function isTallTree(asset: LoadedAsset): boolean {
  return asset.anchor[1] >= TALL && (asset.name.startsWith('tree_cf_') || asset.name.startsWith('scenery_village_pine')
    || asset.name === FULL_GROWN['ashwood'] || asset.name === FULL_GROWN['cactus']);
}

/** How solid the crown of a tree is while the player's feet are at `actor`. It clears as they walk behind it and
 * closes again behind them. All in world pixels as drawn; `foot` is the lower edge of the tree's tile. */
export function crownOpacity(asset: LoadedAsset, foot: { readonly x: number; readonly y: number },
  actor: { readonly x: number; readonly y: number } | undefined, scale = 1): number {
  if (actor === undefined || !isTallTree(asset)) return 1;
  const width = (asset.metadata.animations['base']?.[0]?.width ?? 0) * scale, aside = width * 0.44 + SHOULDERS - Math.abs(actor.x - foot.x);
  const behind = foot.y - 4 - actor.y, below = actor.y - (foot.y - asset.anchor[1] * scale) - 4;
  const inside = Math.max(0, Math.min(1, Math.min(aside, behind, below) / SOFT_EDGE));
  return 1 - (1 - FADED) * inside;
}
