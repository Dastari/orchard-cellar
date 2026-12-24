import { questPersonNow, questShownAfter } from '../quest-engine/shown.js';
import type { SupportedContentDefinition } from './definitions.js';
import { questContentGoals, questContentTalks, type QuestContentDefinition } from './quest-definition.js';
import type { QuestOwnIssue } from './quest-own.js';
import type { QuestShown } from './quest-shown.js';

type Content = ReadonlyMap<string, SupportedContentDefinition>;
type Npc = `npc:${string}`;
const NOTHING: readonly QuestShown[] = [];

/** Every point of a quest a player can come to, with what they are shown there: its stages, and its ends without a stage. */
function questPoints(quest: QuestContentDefinition): readonly { readonly stage: string | undefined; readonly shown: readonly QuestShown[] }[] {
  const lists = new Map(quest.stages.map(({ id, shows }) => [id, Array.isArray(shows) ? shows as readonly QuestShown[] : NOTHING])), shows = (id: string) => lists.get(id) ?? NOTHING;
  const known = new Set<string>(), points: { stage: string | undefined; shown: readonly QuestShown[] }[] = [];
  // Only the stages that show something matter for what is left of them, and only the order they were first in.
  const open: { readonly stage: string; readonly road: readonly string[] }[] = [{ stage: quest.start, road: [] }];
  for (let at = open.pop(); at !== undefined; at = open.pop()) {
    const { stage } = at, road = shows(stage).length === 0 || at.road.includes(stage) ? at.road : [...at.road, stage], key = [stage, ...road].join(' ');
    if (known.has(key)) continue;
    known.add(key);
    points.push({ stage, shown: questShownAfter(road, stage, shows) });
    for (const { to } of quest.stages.find(({ id }) => id === stage)?.lines ?? []) {
      if (lists.has(to)) open.push({ stage: to, road }); else points.push({ stage: undefined, shown: questShownAfter(road, undefined, shows) });
    }
  }
  return points;
}

/** What somebody does for every player, in the words of the person who writes. */
function workOf(npc: Npc, byId: Content, but: string): string | undefined {
  const person = byId.get(npc);
  if (person?.kind !== 'npc') return undefined;
  if (person.shop !== undefined) return 'keeps a shop';
  if (person.commerce !== undefined) return 'takes orders';
  for (const quest of byId.values()) {
    if (quest.kind !== 'quest' || quest.retired === true || quest.id === but) continue;
    if (quest.giver === npc || questContentTalks(quest).some(({ talk }) => talk.npc === npc)
      || questContentGoals(quest).some(({ goal }) => (goal.kind === 'talk' || goal.kind === 'give') && goal.npcs.includes(npc))) return `is needed for ${quest.title}`;
  }
  return undefined;
}

/**
 * Nobody may miss what somebody did, because of a story. Whoever goes for good and has work needs a stand-in who stays
 * for good as well, and while somebody is gone this quest itself must not send the player to them.
 */
export function questAwayIssues(quest: QuestContentDefinition, byId: Content): readonly QuestOwnIssue[] {
  const issues: QuestOwnIssue[] = [], add = (message: string, path: string) => { issues.push({ message, path }); };
  const entries = quest.stages.flatMap(({ shows }, s) => Array.isArray(shows) ? (shows as readonly QuestShown[]).map((entry, index) => ({ entry, path: `stages[${s}].shows[${index}]` })) : []);
  const people = new Map<Npc, string>(), name = (npc: Npc) => { const person = byId.get(npc); return person?.kind === 'npc' ? person.displayName : npc; };
  for (const { entry, path } of entries) {
    if (entry.kind === 'npc') {
      if (!people.has(entry.npc) || entry.gone === true) people.set(entry.npc, path);
      const person = byId.get(entry.npc);
      if (person?.kind === 'npc' && (person.dialogue === undefined || person.mount !== undefined)) add(`${name(entry.npc)} is nobody to speak to, so they cannot be different for one player`, `${path}.npc`);
      if (entry.gone === true && entry.greeting !== undefined) add(`${name(entry.npc)} is gone and cannot say anything`, `${path}.greeting`);
      if (entry.gone !== true && entry.greeting === undefined && entries.every(({ entry: other }) => other === entry || other.kind !== 'npc' || other.id !== entry.id)) add(`${name(entry.npc)} is as everybody sees them`, path);
    }
    if (entry.kind === 'person' && entry.standsFor !== undefined) {
      const { standsFor } = entry;
      if (entry.greeting === undefined) add(`${entry.name} needs a greeting: they cannot say what ${name(standsFor)} says`, path);
      if (entries.every(({ entry: other }) => other.kind !== 'npc' || other.npc !== standsFor || other.gone !== true)) add(`${name(standsFor)} is never gone, so nobody can stand in for them`, `${path}.standsFor`);
    }
  }
  if (people.size === 0) return issues;
  const points = questPoints(quest), said = new Set<string>();
  const once = (message: string, path: string) => { if (!said.has(message + path)) { said.add(message + path); add(message, path); } };
  for (const [npc, path] of people) {
    const work = workOf(npc, byId, quest.id);
    for (const { stage, shown } of points) {
      const { gone, standIn } = questPersonNow(npc, shown);
      if (!gone || standIn !== undefined) continue;
      if (stage === undefined) { if (work !== undefined) once(`${name(npc)} ${work} and is gone when the quest is over: somebody has to stand in for them for good`, path); continue; }
      const s = quest.stages.findIndex(({ id }) => id === stage), { goals, talks = [] } = quest.stages[s]!;
      goals.forEach((goal, g) => { if ((goal.kind === 'talk' || goal.kind === 'give') && goal.npcs.includes(npc)) once(`${name(npc)} can be gone in this stage`, `stages[${s}].goals[${g}]`); });
      talks.forEach((talk, t) => { if (talk.npc === npc) once(`${name(npc)} can be gone in this stage`, `stages[${s}].talks[${t}].npc`); });
    }
  }
  return issues;
}
