import { BOOTSTRAP_PROGRESSION, runtimeProgression } from './progression.js';
import type { ProgressionContentDefinition } from './content/progression-definition.js';
import { type SkillGearMetadata } from './skill-gear-metadata.js';
import { BOOTSTRAP_COMPILED_CONTENT } from './content/bootstrap-projection.js';
import type { SkillBenchEffect, SkillNodeCapability, SkillNodePassives } from './content/world-definition.js';
import type { ContentRegistry } from './content/registry.js';

export const SKILL_TRACKS = ['combat', 'explorer', 'farming', 'magic', 'industry'] as const;
export type SkillTrack = (typeof SKILL_TRACKS)[number];

export const SKILL_LEVEL_CAP = BOOTSTRAP_PROGRESSION.levelCap;
export const SKILL_SPECIALIZATIONS = [
  'farming', 'mining', 'fishing', 'woodcutting', 'animal_husbandry', 'exploration', 'sailing',
  // The branches of Industry.
  'works', 'rail', 'power', 'fire', 'liquids',
  // The five trades of the Journeyman.
  'smithing', 'leather', 'tailoring', 'woodwork', 'jewels',
] as const;
export type SkillSpecialization = (typeof SKILL_SPECIALIZATIONS)[number];

export interface SkillNodeDefinition extends SkillGearMetadata {
  readonly id: string;
  readonly iconAsset: string;
  readonly track: SkillTrack;
  readonly name: string;
  readonly description: string;
  readonly position: readonly [x: number, y: number];
  readonly connects: readonly string[];
  /** Every prerequisite and its prerequisite chain must be owned. */
  readonly prerequisites?: readonly string[];
  readonly passive?: SkillNodePassives;
  readonly capabilities?: readonly SkillNodeCapability[];
  readonly benchEffects?: readonly SkillBenchEffect[];
  readonly maxRank: number;
  readonly pointCost: number;
  readonly requiresLevel?: number;
  readonly root?: boolean;
  /** Branch ownership used by tool-quality gates and contextual effects. */
  readonly specialization?: SkillSpecialization;
  /** Present only when buying this node changes live gameplay today. */
  readonly implemented?: true;
}

const nodes: readonly SkillNodeDefinition[] = BOOTSTRAP_COMPILED_CONTENT.skillNodes;

export const SKILL_NODE_DEFINITIONS: readonly SkillNodeDefinition[] = nodes;
const SKILL_NODE_BY_ID = new Map<string, SkillNodeDefinition>(nodes.map((node) => [node.id, node]));

export function isSkillTrack(value: string): value is SkillTrack {
  return (SKILL_TRACKS as readonly string[]).includes(value);
}

export function skillNodeDefinition(id: string): SkillNodeDefinition | null {
  return SKILL_NODE_BY_ID.get(id) ?? null;
}

export function skillNodesForTrack(track: SkillTrack): readonly SkillNodeDefinition[] {
  return nodes.filter((node) => node.track === track);
}

export function skillNodeIsImplemented(node: SkillNodeDefinition): boolean {
  return node.implemented === true;
}

export function specializationRankTotal(
  ranks: Readonly<Record<string, number>>,
  specialization: SkillSpecialization,
): number {
  return (nodes as readonly SkillNodeDefinition[]).reduce((total, node) => node.specialization === specialization
    ? total + Math.max(0, Math.floor(ranks[node.id] ?? 0))
    : total, 0);
}

/** Live equivalent of the bootstrap compatibility helper above. Invalid or
 * orphaned stored ranks do not grant authored tool-specialization access. */
export function runtimeSpecializationRankTotal(
  registry: Pick<ContentRegistry, 'skillTrees'>,
  ranks: Readonly<Record<string, number>>,
  specialization: SkillSpecialization,
): number {
  const definitions = [...registry.skillTrees.values()].filter((tree) => tree.retired !== true)
    .flatMap((tree) => tree.nodes).filter((node) => node.implemented === true);
  const owned = ownedSkillNodesWithPrerequisites(definitions, ranks);
  return definitions.reduce((total, node) => {
    const rank = ranks[node.id] ?? 0;
    return node.specialization === specialization && owned.has(node.id)
      && Number.isSafeInteger(rank) && rank > 0
      ? total + Math.min(rank, node.maxRank) : total;
  }, 0);
}

/** Total XP threshold for reaching `level`. Level zero always starts at zero. */
export function skillExperienceForLevel(level: number, progression: ProgressionContentDefinition = BOOTSTRAP_PROGRESSION): bigint {
  const normalized = Math.max(0, Math.min(progression.levelCap, Math.floor(level)));
  return BigInt(Math.floor(progression.xpCurve.scale * normalized ** progression.xpCurve.exponent));
}

export function skillLevelForExperience(experience: bigint, progression: ProgressionContentDefinition = BOOTSTRAP_PROGRESSION): number {
  const normalized = experience < 0n ? 0n : experience;
  let level = 0;
  while (level < progression.levelCap && normalized >= skillExperienceForLevel(level + 1, progression)) level += 1;
  return level;
}

export function availableSkillPoints(experience: bigint, spentPoints: number, bonusPoints = 0, progression: ProgressionContentDefinition = BOOTSTRAP_PROGRESSION): number {
  return Math.max(0, skillLevelForExperience(experience, progression) + Math.max(0, bonusPoints) - Math.max(0, spentPoints));
}

export function skillRespecCostBronze(respecCount: number, progression: ProgressionContentDefinition = BOOTSTRAP_PROGRESSION): bigint {
  const ladder = progression.respecCostsBronze;
  return BigInt(ladder[Math.max(0, Math.min(ladder.length - 1, Math.floor(respecCount)))]!);
}

export interface SkillPurchaseState {
  readonly experience: bigint;
  readonly spentPoints: number;
  readonly bonusPoints: number;
  readonly ranks: Readonly<Record<string, number>>;
}

/** The tree players can use: built nodes, plus any planned node they already hold
 * a rank in. Planned nodes have no effect, so they are left out and cannot block
 * the built nodes behind them. A built node that only connects through planned
 * nodes links to the nearest shown node on its shortest authored path from the
 * root, so buying other skills does not move that link. */
export function playableSkillNodes(
  definitions: readonly SkillNodeDefinition[],
  ranks: Readonly<Record<string, number>>,
): readonly SkillNodeDefinition[] {
  const visible = (node: SkillNodeDefinition) => node.root === true || node.implemented === true || (ranks[node.id] ?? 0) > 0;
  if (definitions.every(visible)) return definitions;
  const byId = new Map(definitions.map((node) => [node.id, node]));
  const shown = new Set(definitions.filter(visible).map(({ id }) => id));
  const neighbours = new Map(definitions.map((node) => [node.id, new Set(node.connects.filter((id) => byId.has(id)))]));
  for (const node of definitions) for (const id of node.connects) neighbours.get(id)?.add(node.id);
  const links = new Map([...shown].map((id) => [id, new Set<string>()]));
  const reached = new Set<string>();
  // Everything joined by visible links alone is already reachable.
  const spread = (start: string): void => {
    const pending = [start];
    while (pending.length > 0) {
      const id = pending.pop()!;
      if (reached.has(id)) continue;
      reached.add(id);
      for (const next of neighbours.get(id)!) if (shown.has(next)) pending.push(next);
    }
  };
  for (const root of definitions.filter((node) => node.root === true)) {
    spread(root.id);
    // Breadth first over the authored tree: [node, the last shown node on the way to it].
    const seen = new Set([root.id]);
    const queue: [string, string][] = [[root.id, root.id]];
    for (let index = 0; index < queue.length; index += 1) {
      const [id, from] = queue[index]!;
      for (const next of neighbours.get(id)!) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push([next, shown.has(next) ? next : from]);
        if (!shown.has(next) || reached.has(next)) continue;
        links.get(from)!.add(next); links.get(next)!.add(from);
        spread(next);
      }
    }
  }
  return definitions.filter(({ id }) => shown.has(id)).map((node) => {
    const connects = [...new Set([...node.connects.filter((id) => shown.has(id)), ...links.get(node.id)!])];
    return { ...node, connects };
  });
}

export type SkillPurchaseRejection =
  | 'skill_not_found'
  | 'skill_not_available'
  | 'skill_root_owned'
  | 'skill_rank_maxed'
  | 'skill_level_required'
  | 'skill_not_connected'
  | 'skill_points_required';

export function skillPurchaseRejection(
  nodeId: string,
  state: SkillPurchaseState,
): SkillPurchaseRejection | null {
  return skillPurchaseRejectionForNodes(nodes, nodeId, state);
}

export function skillPurchaseRejectionForNodes(
  authored: readonly SkillNodeDefinition[],
  nodeId: string,
  state: SkillPurchaseState,
  progression: ProgressionContentDefinition = BOOTSTRAP_PROGRESSION,
): SkillPurchaseRejection | null {
  const requested = authored.find(({ id }) => id === nodeId);
  if (requested === undefined) return 'skill_not_found';
  if (requested.root === true) return 'skill_root_owned';
  // A planned node changes nothing in the game, so it never takes a point.
  if (!skillNodeIsImplemented(requested)) return 'skill_not_available';
  const definitions = playableSkillNodes(authored, state.ranks);
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  const node = byId.get(nodeId)!;
  const currentRank = Math.max(0, state.ranks[node.id] ?? 0);
  if (currentRank >= node.maxRank) return 'skill_rank_maxed';
  if (skillLevelForExperience(state.experience, progression) < (node.requiresLevel ?? 0)) return 'skill_level_required';
  const connected = node.connects.some((id) => {
    const neighbour = byId.get(id);
    return neighbour?.root === true || (state.ranks[id] ?? 0) > 0;
  });
  if (!connected) return 'skill_not_connected';
  if (node.prerequisites !== undefined) {
    const owned = ownedSkillNodesWithPrerequisites(definitions, state.ranks);
    if (!node.prerequisites.every((id) => owned.has(id))) return 'skill_not_connected';
  }
  if (availableSkillPoints(state.experience, state.spentPoints, state.bonusPoints, progression) < node.pointCost) {
    return 'skill_points_required';
  }
  return null;
}

export function runtimeSkillNodeDefinition(
  registry: ContentRegistry,
  nodeId: string,
): SkillNodeDefinition | null {
  return registry.compiled.skillNodes.find(({ id }) => id === nodeId) ?? null;
}

export function runtimeSkillPurchaseRejection(
  registry: ContentRegistry,
  nodeId: string,
  state: SkillPurchaseState,
): SkillPurchaseRejection | null {
  return skillPurchaseRejectionForNodes(registry.compiled.skillNodes, nodeId, state, runtimeProgression(registry));
}

/** Resolve ownership without depending on node IDs or traversal order. Missing
 * references, invalid ranks and prerequisite cycles never grant ownership. */
export function ownedSkillNodesWithPrerequisites(
  definitions: readonly SkillNodeDefinition[],
  ranks: Readonly<Record<string, number>>,
): ReadonlySet<string> {
  const byId = new Map(definitions.map((node) => [node.id, node]));
  const owned = new Set<string>();
  const visiting = new Set<string>();
  const rejected = new Set<string>();
  const visit = (id: string): boolean => {
    if (owned.has(id)) return true;
    if (visiting.has(id) || rejected.has(id)) return false;
    const node = byId.get(id);
    const rank = ranks[id] ?? 0;
    if (node === undefined || (node.root !== true && (!Number.isSafeInteger(rank) || rank <= 0 || rank > node.maxRank))) {
      rejected.add(id);
      return false;
    }
    visiting.add(id);
    const allowed = (node.prerequisites ?? []).every(visit);
    visiting.delete(id);
    if (allowed) owned.add(id);
    else rejected.add(id);
    return allowed;
  };
  for (const node of definitions) visit(node.id);
  return owned;
}
