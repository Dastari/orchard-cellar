import type { ResourceContentDefinition } from './content/resource-definition.js';
import { treeGrowthStageName } from './tree-regrowth.js';

export type ResourceVisualState = 'mature' | 'fruitless' | 'small' | 'medium' | 'depleted' | 'depleted_small' | 'depleted_medium';

/** Choose the standing tree artwork from stored harvest state, never local actions. */
export function resourceVisualState(
  resource: { readonly growthStage: number; readonly depleted: boolean },
  definition: ResourceContentDefinition,
): ResourceVisualState {
  const stage = treeGrowthStageName(resource.growthStage);
  if (resource.depleted) return stage === 'small' ? 'depleted_small'
    : stage === 'medium' ? 'depleted_medium' : 'depleted';
  if (stage !== 'big') return stage;
  // The tree itself never shows fruit: in the game each one that hangs there is a picture of its own (`hanging-fruit.ts`).
  return definition.visual.kind === 'tree' && definition.fruitHarvest !== undefined ? 'fruitless' : 'mature';
}
