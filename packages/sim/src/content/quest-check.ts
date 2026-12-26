import { practiceMarks } from '../pixel-magic.js';
import { checkQuestGraph, type QuestCheckWorld } from '../quest-engine/check.js';
import { questGraphFromContent, type QuestPlaces } from '../quest-engine/content.js';
import { QUEST_COUNTERS_ASLEEP, questBeyondToday } from '../quest-engine/playable.js';
import type { SupportedContentDefinition } from './definitions.js';
import { placeArea } from './place-definition.js';
import { questAwayIssues } from './quest-away.js';
import { questContentEffects, questContentGoals, questContentTalks, type QuestContentDefinition } from './quest-definition.js';
import { questOwnIssues } from './quest-own.js';
import { isQuestOwn, isQuestOwnNpcId } from './quest-shown.js';
import type { ContentValidationIssue } from './validate.js';

type Content = ReadonlyMap<string, SupportedContentDefinition>;
type OfKind<K extends SupportedContentDefinition['kind']> = Extract<SupportedContentDefinition, { readonly kind: K }>;

/** The named places of content that is not a registry yet. */
export const contentPlaces = (byId: Content): QuestPlaces => (id) => { const place = byId.get(id), space = place?.kind === 'place' ? byId.get(place.space) : undefined; return place?.kind === 'place' && space?.kind === 'space' ? placeArea(place, space.spaceId) : undefined; };

/** What a quest may ask the rest of the content. */
export function questCheckWorld(byId: Content): QuestCheckWorld {
  const all = [...byId.values()], people = new Set(all.flatMap((entry) => entry.kind === 'npc' ? [BigInt(entry.runtimeId).toString()] : []));
  const actions = new Set(all.flatMap((entry) => entry.kind === 'encounter' ? (entry.completionStatistics ?? []).filter(({ kind }) => kind === 'quest_actions').map(({ subject }) => subject) : []));
  for (const [mark] of practiceMarks) actions.add(`fire_${mark}`);
  for (const action of ['ashguard_strike', 'ashguard_block', 'ashguard_reply']) actions.add(action);
  return {
    has: (kind, id) => {
      // The content has no list of these yet.
      if (kind === 'skill') return true;
      // The people a quest brings along are looked at with the quest (questOwnIssues).
      if (kind === 'npc') return people.has(id) || isQuestOwnNpcId(BigInt(id));
      if (kind === 'guild') return byId.get(id)?.kind === 'guild';
      return byId.has(kind === 'item' || kind === 'quest' ? `${kind}:${id}` : id);
    },
    guildRank: (guildId, rank) => {
      const guild = byId.get(guildId);
      return guild?.kind === 'guild' && guild.ranks.some(({ id }) => id === rank);
    },
    guildRankTrial: (guildId, rank) => {
      const guild = byId.get(guildId);
      if (guild?.kind !== 'guild') return undefined;
      const found = guild.ranks.find(({ id }) => id === rank);
      return found === undefined ? undefined : found.trialQuest === undefined ? null : found.trialQuest.slice('quest:'.length);
    },
    countable: ({ statisticKind, subjectKind }) => statisticKind === 'quest_actions' ? actions.has(subjectKind) : !QUEST_COUNTERS_ASLEEP.has(statisticKind) && byId.get(`statistic:${statisticKind}`)?.kind === 'statistic',
    // What a person says to everybody can take a quest and hand it in, and knows no other answer.
    offeredChoices: new Set(),
    questEnding: (questId, endingId) => { const quest = byId.get(`quest:${questId}`); return quest?.kind === 'quest' && quest.endings.some(({ id }) => id === endingId); },
  };
}

/** Everything that would leave a player stuck in this quest, or that it asks for and the content does not have. */
export function questDefinitionIssues(quest: QuestContentDefinition, byId: Content): readonly ContentValidationIssue[] {
  const issues: ContentValidationIssue[] = [];
  const add = (code: ContentValidationIssue['code'], message: string, path: string, severity: ContentValidationIssue['severity'] = 'error') => { issues.push({ severity, code, definitionId: quest.id, path, message }); };
  const unresolved = (id: string, kind: SupportedContentDefinition['kind'], path: string) => { if (byId.get(id)?.kind !== kind) add('unresolved_reference', `${kind} reference does not resolve: ${id}`, path); };
  if (quest.retired === true && quest.replacement === undefined) add('missing_retirement_replacement', 'retired quest definitions require a replacement', 'replacement');
  unresolved(quest.giver, 'npc', 'giver');
  quest.prerequisites?.forEach((id, index) => unresolved(id, 'quest', `prerequisites[${index}]`));

  /** What a quest adds to a person stands in their own menu. */
  const menuOf = (id: string, path: string): void => {
    const npc = byId.get(id), own = npc?.kind === 'npc' ? byId.get(npc.dialogue ?? '') : undefined, first = own?.kind === 'dialogue' ? own.nodes.find((node) => node.id === own.initialNodeId) : undefined;
    if (npc?.kind === 'npc' && first?.mode !== 'dialogue') add('invalid_quest', `${npc.displayName} has no menu to put a talk into`, path);
  };
  const goals = questContentGoals(quest);
  for (const { message, path } of [...questOwnIssues(quest), ...questAwayIssues(quest, byId)]) add('invalid_quest', message, path);
  for (const { goal, path } of goals) {
    if (goal.kind === 'talk' || goal.kind === 'give') goal.npcs.forEach((npc, index) => { if (!isQuestOwn(npc)) unresolved(npc, 'npc', `${path}.npcs[${index}]`); });
    if ((goal.kind === 'location' || goal.kind === 'statistic' || goal.kind === 'stay') && 'place' in goal && goal.place !== undefined) unresolved(goal.place, 'place', `${path}.place`);
    if (goal.kind === 'give') goal.npcs.forEach((npc, index) => menuOf(npc, `${path}.npcs[${index}]`));
  }
  for (const { goal, path } of goals) if (goal.kind === 'work') goal.steps.forEach(({ look }, index) => { if (look !== undefined) { if ('item' in look) unresolved(look.item, 'item', `${path}.steps[${index}].look.item`); else unresolved(look.object, 'object', `${path}.steps[${index}].look.object`); } });
  quest.stages.forEach(({ lines }, s) => lines.forEach(({ trigger }, l) => { if (trigger.kind === 'event' && trigger.place !== undefined) unresolved(trigger.place, 'place', `stages[${s}].lines[${l}].trigger.place`); }));
  for (const { talk, path } of questContentTalks(quest)) {
    if (isQuestOwn(talk.npc)) continue;
    unresolved(talk.npc, 'npc', `${path}.npc`);
    menuOf(talk.npc, `${path}.npc`);
  }
  // A person who is missing was named above, with the words of the content.
  const graph = questGraphFromContent(quest, (id) => { const npc = byId.get(id); return npc?.kind === 'npc' ? BigInt(npc.runtimeId) : 0n; }, contentPlaces(byId)), world = questCheckWorld(byId);
  for (const found of checkQuestGraph(graph, { ...world, has: (kind, id) => kind === 'npc' || world.has!(kind, id) })) {
    const s = quest.stages.findIndex(({ id }) => id === found.at), stage = quest.stages[s];
    const path = stage === undefined ? found.at === undefined ? found.talk === undefined ? 'stages' : 'offer' : `endings[${quest.endings.findIndex(({ id }) => id === found.at)}]`
      : found.goal !== undefined ? `stages[${s}].goals[${stage.goals.findIndex(({ id }) => id === found.goal)}]`
        : found.talk !== undefined ? `stages[${s}].talks[${(stage.talks ?? []).findIndex(({ id }) => id === found.talk)}]`
        : found.line !== undefined ? `stages[${s}].lines[${stage.lines.findIndex(({ id }) => id === found.line)}]` : `stages[${s}]`;
    if (found.message.startsWith('objective ') && found.message.includes('.npcIds must contain')) continue;
    add(found.code === 'missing_reference' ? 'unresolved_reference' : 'invalid_quest', `${found.at ?? quest.title}: ${found.message}`, path, found.severity);
  }
  for (const word of questBeyondToday(graph)) add('invalid_quest', `the game cannot play this yet: ${word}`, 'stages');

  const spaces = [...byId.values()].filter((entry): entry is OfKind<'space'> => entry.kind === 'space');
  for (const { effect, path } of questContentEffects(quest)) {
    if (effect.kind !== 'placeSurfaceItem') continue;
    const goal = goals.find(({ goal: entry }) => entry.id === effect.goal)?.goal;
    if (goal?.kind !== 'collect' || !goal.items.some(({ item }) => item === effect.item)) add('invalid_world_definition', 'surface item must resolve to a matching collect objective', path);
    const surface = spaces.flatMap((space) => space.surfaces ?? []).find(({ id }) => id === effect.surfaceId);
    if (surface === undefined) add('unresolved_reference', `surface does not resolve: ${effect.surfaceId}`, `${path}.surfaceId`);
    else if (effect.slot >= surface.capacity) add('invalid_world_definition', 'surface item slot exceeds surface capacity', `${path}.slot`);
  }
  for (const { goal, path } of goals) {
    if (goal.kind !== 'statistic' || goal.ownResource === undefined) continue;
    const own = goal.ownResource, space = spaces.find(({ spaceId }) => spaceId === own.spaceId);
    if (BigInt(own.resourceId) <= 0n) add('invalid_world_definition', 'personal resource id must be positive unsigned integer text', `${path}.ownResource.resourceId`);
    if (space === undefined) add('unresolved_reference', `space id does not resolve: ${own.spaceId}`, `${path}.ownResource.spaceId`);
    else if (own.tileX < 0 || own.tileX >= space.sizeTiles || own.tileY < 0 || own.tileY >= space.sizeTiles) add('invalid_world_definition', 'personal resource tile must be inside its authored space', `${path}.ownResource`);
  }
  quest.stages.forEach(({ shows }, s) => {
    if (shows === undefined || typeof shows === 'string') return;
    shows.forEach((entry, index) => {
      const path = `stages[${s}].shows[${index}]`;
      if (entry.kind === 'npc') { unresolved(entry.npc, 'npc', `${path}.npc`); return; }
      const space = spaces.find(({ spaceId }) => spaceId === entry.spaceId);
      if (space === undefined) add('unresolved_reference', `space id does not resolve: ${entry.spaceId}`, `${path}.spaceId`);
      else if (entry.tileX >= space.sizeTiles || entry.tileY >= space.sizeTiles) add('invalid_world_definition', `${entry.kind === 'object' ? entry.object : entry.name} must stand inside the space`, path);
      if (entry.kind === 'person' && entry.standsFor !== undefined) unresolved(entry.standsFor, 'npc', `${path}.standsFor`);
      if (entry.kind === 'object') { unresolved(entry.object, 'object', `${path}.object`); unresolved(entry.look.object, 'object', `${path}.look.object`); }
      if (entry.kind === 'thing') { if ('item' in entry.look) unresolved(entry.look.item, 'item', `${path}.look.item`); else unresolved(entry.look.object, 'object', `${path}.look.object`); }
    });
  });
  quest.stages.forEach(({ scene }, s) => {
    if (scene === undefined || typeof scene === 'string') return;
    const space = spaces.find(({ spaceId }) => spaceId === scene.spaceId), inside = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }) => space === undefined || tileX < space.sizeTiles && tileY < space.sizeTiles;
    if (space === undefined) add('unresolved_reference', `space id does not resolve: ${scene.spaceId}`, `stages[${s}].scene.spaceId`);
    if (!inside(scene)) add('invalid_world_definition', 'a scene must play inside its space', `stages[${s}].scene`);
    scene.cast.forEach((entry, index) => {
      const path = `stages[${s}].scene.cast[${index}]`;
      if (!inside(entry)) add('invalid_world_definition', `${entry.name} must stand inside the space`, path);
      if (entry.kind === 'thing') { if ('item' in entry.look) unresolved(entry.look.item, 'item', `${path}.look.item`); else unresolved(entry.look.object, 'object', `${path}.look.object`); }
    });
    scene.steps.forEach(({ does }, step) => does.forEach((move, index) => { if ((move.kind === 'walk' || move.kind === 'door' && move.open) && !inside(move)) add('invalid_world_definition', 'a scene must stay inside its space', `stages[${s}].scene.steps[${step}].does[${index}]`); }));
  });
  quest.stages.forEach((stage, s) => stage.moments?.forEach((moment, m) => {
    if (byId.get(`crop:${moment.subjectKind}`)?.kind !== 'crop') add('unresolved_reference', `crop trigger subject does not resolve: ${moment.subjectKind}`, `stages[${s}].moments[${m}].subjectKind`);
  }));
  return issues;
}
