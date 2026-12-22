import type { SkillNodeDefinition } from '@orchard/sim';
import { BOOTSTRAP_PROGRESSION } from '@orchard/sim/progression';
import {
  availableSkillPoints, ownedSkillNodesWithPrerequisites, playableSkillNodes, skillExperienceForLevel, skillLevelForExperience, skillPurchaseRejectionForNodes, skillRespecCostBronze,
} from '@orchard/sim/skill-trees';
import type { SkillTreeModel } from '../../../skill-tree-ui.js';
import type { UiKitIconName } from '../parts.js';
import { skillKindOf, skillLaneOf, skillLevelOf, type SkillKind } from './roads.js';

/** What the window knows about every skill of a track: read from the skill data, the player's rows and the planned points.
 * The rule for "can this be learnt" is the server's own function, so the window never offers what the server refuses. */

/** One planned rank. The rank is named, so a step that the server has already taken is never taken twice. */
export interface SkillPlanStep { readonly id: string; readonly rank: number }
export type SkillPlan = readonly SkillPlanStep[];
/** `level`: the level is too low. `before`: another skill comes first. `open`: can be learnt. `owned`: has ranks and room for more.
 * `later`: planned, and the game has nothing for it yet, so it takes no points. */
export type SkillState = 'later' | 'level' | 'before' | 'open' | 'owned' | 'full';
export interface SkillView {
  readonly node: SkillNodeDefinition; readonly id: string; readonly kind: SkillKind; readonly lane: string | null; readonly level: number;
  readonly rank: number; readonly max: number; /** Ranks lent by worn things. */ readonly gear: number; /** Ranks planned on top. */ readonly planned: number;
  readonly state: SkillState; /** The skill that has to be learnt first. */ readonly needs: SkillNodeDefinition | null;
  /** One more point fits here now, after the planned ones. */ readonly fits: boolean;
  /** Only planned points open it; what is learnt does not. */ readonly planOpens: boolean;
}
export interface SkillTrackState {
  readonly track: string; readonly level: number; /** 0 to 1 on the way to the next level. */ readonly progress: number;
  readonly points: number; readonly used: number; readonly left: number; readonly spent: number; readonly respecCost: bigint;
  readonly skills: ReadonlyMap<string, SkillView>; readonly ranks: Readonly<Record<string, number>>;
}

export const skillRanksOf = (model: SkillTreeModel): Readonly<Record<string, number>> => Object.fromEntries(model.ranks.map(entry => [entry.nodeId, entry.rank]));
/** Planned, with nothing behind it yet: shown, but never offered. A rank from an earlier version stays the player's. */
const comesLater = (node: SkillNodeDefinition, ranks: Readonly<Record<string, number>>) => node.root !== true && node.implemented !== true && !((ranks[node.id] ?? 0) > 0);
/** The skills of the window: the ones the server lets players use, linked as the server links them, and the planned ones among them. */
export function skillNodesOf(model: SkillTreeModel): readonly SkillNodeDefinition[] {
  const ranks = skillRanksOf(model), usable = new Map(playableSkillNodes(model.nodes, ranks).map(node => [node.id, node]));
  return model.nodes.map(node => usable.get(node.id) ?? node);
}
/** What the planned skills wait for. A planned skill that is not listed only says that it comes later. */
export const SKILL_WAITS_FOR: Readonly<Record<string, string>> = {
  ind_oil: 'machine oil', ind_night: 'machine oil', ind_joints: 'pumps and pipes', ind_pattern: 'the assembler', ind_foundry: 'alloys', ind_still: 'the still',
  sail_caulker: 'hull damage', sail_headwind: 'wind that slows a boat', sail_storm: 'storms at sea', sail_paddle: 'the steamboat', sail_deep: 'deep water', sail_captain: 'the expedition ship',
};
export const skillWaitWords = (id: string): string => SKILL_WAITS_FOR[id] ? `Waits for ${SKILL_WAITS_FOR[id]}` : 'Not in the game yet';
/** The highest rank a plan reaches for each skill, on top of what is owned. */
export function plannedRanks(ranks: Readonly<Record<string, number>>, plan: SkillPlan): Readonly<Record<string, number>> {
  const next: Record<string, number> = { ...ranks }; for (const step of plan) next[step.id] = Math.max(next[step.id] ?? 0, step.rank); return next;
}
const pointsOf = (nodes: ReadonlyMap<string, SkillNodeDefinition>, plan: SkillPlan) => plan.reduce((sum, step) => sum + (nodes.get(step.id)?.pointCost ?? 0), 0);
function purchaseState(model: SkillTreeModel, track: string, plan: SkillPlan) {
  const progress = model.tracks.find(entry => entry.track === track), byId = new Map(model.nodes.map(node => [node.id, node]));
  return { experience: progress?.experience ?? 0n, spentPoints: (progress?.spentPoints ?? 0) + pointsOf(byId, plan), bonusPoints: progress?.bonusPoints ?? 0, ranks: plannedRanks(skillRanksOf(model), plan) };
}
/** The next rank of a skill when a point can be planned for it now, else null. */
export function nextSkillStep(model: SkillTreeModel, track: string, plan: SkillPlan, id: string): SkillPlanStep | null {
  const state = purchaseState(model, track, plan), node = model.nodes.find(entry => entry.id === id);
  if (node?.track !== track || skillPurchaseRejectionForNodes(model.nodes, id, state, model.progression ?? BOOTSTRAP_PROGRESSION) !== null) return null;
  return { id, rank: (state.ranks[id] ?? 0) + 1 };
}
/** The part of a plan that is still possible: ranks that are already owned fall away, and so does everything that depended on a step that cannot be taken. */
export function validSkillPlan(model: SkillTreeModel, track: string, plan: SkillPlan): SkillPlan {
  const kept: SkillPlanStep[] = [];
  for (const step of plan) { const next = nextSkillStep(model, track, kept, step.id); if (next?.rank === step.rank) kept.push(step); }
  return kept.length === plan.length ? plan : kept;
}

export function readSkillTrack(model: SkillTreeModel, track: string, plan: SkillPlan = []): SkillTrackState {
  const nodes = skillNodesOf(model), here = nodes.filter(node => node.track === track), byId = new Map(nodes.map(node => [node.id, node]));
  const progression = model.progression ?? BOOTSTRAP_PROGRESSION, row = model.tracks.find(entry => entry.track === track), experience = row?.experience ?? 0n;
  const level = skillLevelForExperience(experience, progression), from = skillExperienceForLevel(level, progression), to = skillExperienceForLevel(level + 1, progression);
  const ranks = skillRanksOf(model), ahead = plannedRanks(ranks, plan), owned = ownedSkillNodesWithPrerequisites(nodes, ahead), purchase = purchaseState(model, track, plan);
  const points = availableSkillPoints(experience, row?.spentPoints ?? 0, row?.bonusPoints ?? 0, progression), used = pointsOf(byId, plan), has = (id: string) => byId.get(id)?.root === true || (ahead[id] ?? 0) > 0;
  const mine = ownedSkillNodesWithPrerequisites(nodes, ranks), learnt = (id: string) => byId.get(id)?.root === true || (ranks[id] ?? 0) > 0;
  const skills = new Map<string, SkillView>();
  for (const node of here) {
    const rank = node.root ? 0 : Math.max(0, ranks[node.id] ?? 0), missing = (node.prerequisites ?? []).filter(id => !owned.has(id)).map(id => byId.get(id)).filter(entry => entry !== undefined);
    const linked = node.root === true || node.connects.some(has);
    // Any neighbour opens a skill; the one of the lowest level is the way there.
    const doors = missing.length > 0 ? missing : linked ? [] : node.connects.map(id => byId.get(id)).filter(entry => entry !== undefined).filter(entry => !comesLater(entry, ranks)).sort((a, b) => skillLevelOf(a) - skillLevelOf(b));
    const state: SkillState = comesLater(node, ranks) ? 'later' : node.root || rank >= node.maxRank ? 'full' : rank > 0 ? 'owned' : level < (node.requiresLevel ?? 0) ? 'level' : doors.length > 0 ? 'before' : 'open';
    skills.set(node.id, { node, id: node.id, kind: skillKindOf(node), lane: skillLaneOf(node), level: skillLevelOf(node), rank, max: node.maxRank, gear: rank > 0 ? Math.max(0, model.equipmentSkills?.bonuses[node.id] ?? 0) : 0,
      planned: Math.max(0, (ahead[node.id] ?? 0) - rank), state, needs: doors[0] ?? null, fits: skillPurchaseRejectionForNodes(model.nodes, node.id, purchase, progression) === null,
      planOpens: !node.root && rank === 0 && !((node.prerequisites ?? []).every(id => mine.has(id)) && node.connects.some(learnt)) });
  }
  return { track, level, progress: level >= progression.levelCap ? 1 : Math.max(0, Math.min(1, Number(experience - from) / Math.max(1, Number(to - from)))), points, used, left: Math.max(0, points - used), spent: row?.spentPoints ?? 0,
    respecCost: skillRespecCostBronze(row?.respecCount ?? 0, progression), skills, ranks };
}

/** What can be learnt with the points that are left: started skills first, then the highest level. What only the plan opens comes last, so that
 * the skill under the finger keeps its place when a point is added to it. */
export const skillsToLearn = (state: SkillTrackState, lane?: string | null): readonly SkillView[] => [...state.skills.values()].filter(skill => skill.fits && (!lane || skill.lane === lane))
  .sort((a, b) => Number(b.rank > 0) - Number(a.rank > 0) || Number(a.planOpens) - Number(b.planOpens) || b.level - a.level);
/** The skills a skill leads to and that are not yet as far as itself. */
export const skillsOpenedBy = (state: SkillTrackState, skill: SkillView): readonly SkillView[] => skill.state === 'later' ? [] : skill.node.connects.map(id => state.skills.get(id))
  .filter(next => next !== undefined).filter(next => next.kind !== 'root' && next.state !== 'later' && next.level >= skill.level && !(next.rank > 0 && next.level === skill.level));
/** Behind a skill stands one that comes later. */
export const skillLeadsLater = (state: SkillTrackState, skill: SkillView): boolean => [...state.skills.values()].some(next => next.state === 'later' && next.level >= skill.level && next.node.connects.includes(skill.id));
export function skillLaneRanks(state: SkillTrackState, lane: string): { readonly rank: number; readonly max: number } {
  const all = [...state.skills.values()].filter(skill => skill.lane === lane && skill.state !== 'later'); return { rank: all.reduce((sum, skill) => sum + skill.rank, 0), max: all.reduce((sum, skill) => sum + skill.max, 0) };
}
/** Lit: both ends learnt. Next: leads to something that can be learnt. Cold: later. */
export function skillLinkState(a: SkillView, b: SkillView): 'lit' | 'next' | 'cold' {
  const own = (skill: SkillView) => skill.kind === 'root' || skill.rank > 0;
  return own(a) && own(b) ? 'lit' : own(a) && b.state === 'open' || own(b) && a.state === 'open' ? 'next' : 'cold';
}

export const skillKindWord = (skill: SkillView): string => ({ cap: 'End of the road', major: 'Great skill', root: 'Start', step: 'Small step' })[skill.kind];
export const skillPoints = (count: number): string => `${count} point${count === 1 ? '' : 's'}`;
export interface SkillStatus { readonly state: 'ready' | 'working' | 'needs' | 'waiting' | 'locked' | 'off'; readonly icon: UiKitIconName; readonly title: string; readonly text: string; readonly action?: { readonly kind: 'add' | 'show'; readonly label: string; readonly icon: UiKitIconName } }
/** One line about the chosen skill, the same words on every screen. */
export function skillStatus(track: SkillTrackState, skill: SkillView): SkillStatus {
  const { node, planned, rank, max } = skill, cost = node.pointCost, reached = rank + planned, add = { kind: 'add', label: cost > 1 ? `Add ${cost} points` : 'Add a point', icon: 'plus' } as const;
  if (skill.kind === 'root') return { state: 'working', icon: 'check', title: 'The start of the road', text: 'Everything here grows from it.' };
  if (skill.state === 'later') return { state: 'off', icon: 'hourglass', title: 'Comes later', text: `${skillWaitWords(skill.id)}. It takes no points until then.` };
  if (reached >= max) return planned > 0 ? { state: 'needs', icon: 'hourglass', title: max > 1 ? `Rank ${reached} is planned` : 'This skill is planned', text: 'Press Learn to make it yours.' }
    : { state: 'working', icon: 'check', title: 'Learnt in full', text: max > 1 ? `All ${max} ranks are yours.` : 'This skill is yours.' };
  if (rank === 0 && planned === 0 && skill.state === 'level') { const more = (node.requiresLevel ?? 0) - track.level; return { state: 'locked', icon: 'lock', title: `Opens at level ${node.requiresLevel}`, text: `You are level ${track.level}, ${more} level${more === 1 ? '' : 's'} to go.` }; }
  if (rank === 0 && planned === 0 && skill.state === 'before' && skill.needs) return { state: 'off', icon: 'lock', title: `First learn ${skill.needs.name}`, text: 'One rank is enough to open this.', action: { kind: 'show', label: 'Show it', icon: 'left' } };
  if (planned > 0) return { state: 'needs', icon: 'hourglass', title: `Rank ${reached} is planned`, text: track.left === 0 ? 'All your points are placed.' : `${skillPoints(track.left)} left to place.`, ...(skill.fits ? { action: add } : {}) };
  if (!skill.fits) return { state: 'waiting', icon: 'hourglass', title: track.left > 0 ? `Needs ${skillPoints(cost)}` : track.used > 0 ? 'All points are placed' : 'No points to spend', text: track.left > 0 ? `You have ${track.left}. The next level brings one.` : 'The next level brings one.' };
  return { state: 'ready', icon: 'check', title: rank > 0 ? `You can learn rank ${rank + 1} now` : 'You can learn this now',
    text: track.left === cost ? cost === 1 ? 'It takes your last point.' : cost === 2 ? 'It takes both of your points.' : `It takes all ${cost} points you have.` : `It takes ${cost} of your ${track.left} points.`, action: add };
}
