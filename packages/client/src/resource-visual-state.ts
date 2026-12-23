import type { ResourceContentDefinition } from '@orchard/sim';
import { treeGrowthStageName } from '@orchard/sim/tree-regrowth';
import type { AuthoredResourceVisualState } from '@orchard/engine/overworld-art';

/** Choose the standing tree artwork from replicated harvest state, never local actions. */
export function resourceVisualState(
  resource: { readonly growthStage: number; readonly depleted: boolean },
  definition: ResourceContentDefinition,
): AuthoredResourceVisualState {
  const stage = treeGrowthStageName(resource.growthStage);
  if (resource.depleted) return stage === 'small' ? 'depleted_small'
    : stage === 'medium' ? 'depleted_medium' : 'depleted';
  if (stage !== 'big') return stage;
  // The tree itself never shows fruit: each one that hangs there is a picture of its own (`hanging-fruit.ts`).
  return definition.visual.kind === 'tree' && definition.fruitHarvest !== undefined ? 'fruitless' : 'mature';
}
