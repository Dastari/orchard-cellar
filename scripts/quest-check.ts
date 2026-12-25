/**
 * Looks at whole quests, with all their words, before they are sealed. Prints what is wrong and nothing of what they say.
 *   npx tsx scripts/quest-check.ts <folder with whole quests> [name...]
 *
 * The content check looks at one row. This one also plays every road to its end, plays every way through each scene,
 * reads how long every text is once the names are filled in and whether the letters of the game can write it, and compares the numbers in words with what a goal counts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootstrapContentDefinitions } from '../packages/sim/src/content/bootstrap-registry.js';
import type { SupportedContentDefinition } from '../packages/sim/src/content/definitions.js';
import { fillNames, nameReferenceProblems } from '../packages/sim/src/content/name-references.js';
import { contentPlaces, questDefinitionIssues } from '../packages/sim/src/content/quest-check.js';
import { parseQuestDefinition, questContentGoals, type QuestContentDefinition } from '../packages/sim/src/content/quest-definition.js';
import { questWords } from '../packages/sim/src/content/quest-letters.js';
import { questTellingNames } from '../packages/sim/src/content/quest-open-names.js';
import { questSceneTexts } from '../packages/sim/src/content/quest-scene.js';
import { questShownTexts } from '../packages/sim/src/content/quest-shown.js';
import { questRoads } from '../packages/sim/src/quest-engine/check.js';
import { questGraphFromContent } from '../packages/sim/src/quest-engine/content.js';
import { playQuestRoad } from '../packages/sim/src/quest-engine/play.js';
import { hearthKnows } from '../packages/ui/src/hearth-font.js';

/** The window of a talk holds this much; a bubble of a scene less. */
export const LONGEST_TEXT = 260, LONGEST_SPOKEN = 130;
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** The number a text says of a thing, right before its name: "three {name:item:compost}". */
export function numberSaid(text: string, item: string): number | undefined {
  const [, said] = new RegExp(`(\\w+) \\{name:${item}\\}`, 'u').exec(text) ?? [], word = said?.toLowerCase() ?? '';
  return /^\d+$/u.test(word) ? Number(word) : word === 'a' || word === 'an' ? 1 : NUMBERS.includes(word) ? NUMBERS.indexOf(word) : undefined;
}
export function questProblems(quest: QuestContentDefinition, byId: ReadonlyMap<string, SupportedContentDefinition>): readonly string[] {
  const problems: string[] = [], add = (what: string) => { problems.push(what); };
  for (const issue of questDefinitionIssues(quest, byId)) add(`${issue.path ?? ''} ${issue.message}`);
  const shown = quest.stages.flatMap(({ shows }) => Array.isArray(shows) ? questShownTexts(shows) : []), spoken = quest.stages.flatMap(({ scene }) => typeof scene === 'object' ? questSceneTexts(scene) : []);
  const plain = questWords(quest).filter((text) => !text.startsWith('{"') && !text.startsWith('['));
  for (const [texts, most] of [[[...plain, ...shown, quest.summary, quest.title], LONGEST_TEXT], [spoken, LONGEST_SPOKEN]] as const) for (const text of texts) {
    for (const problem of nameReferenceProblems(text, byId)) add(problem);
    const strange = [...new Set(text)].filter((letter) => !hearthKnows(letter, 'text')); if (strange.length > 0) add(`the letters of the game have no ${strange.join(' ')}: ${text.slice(0, 30)}…`);
    const { length } = fillNames(text, byId); if (length > most) add(`a text has ${length} letters, ${most} fit: ${text.slice(0, 30)}…`);
  }
  for (const name of questTellingNames(quest)) add(`the inner name ${name} gives away a word`);
  for (const stage of quest.stages) for (const goal of stage.goals) {
    const wants = goal.kind === 'collect' ? goal.items : goal.kind === 'give' ? [{ item: goal.item, count: goal.count }] : [];
    for (const { item, count } of wants) for (const text of [goal.label, stage.text ?? '']) { const said = numberSaid(text, item); if (said !== undefined && said !== count) add(`${stage.id}: says ${said} and counts ${count} of ${item}`); }
  }
  // Nobody pays with a thing twice, and what a line takes was asked for.
  for (const stage of quest.stages) for (const line of stage.lines) for (const effect of line.effects ?? []) if (effect.kind === 'takeItems') for (const { item, count } of effect.items)
    if (!stage.goals.some((goal) => goal.kind === 'collect' && goal.items.some((wanted) => wanted.item === item && wanted.count === count))) add(`${stage.id}: takes ${count} of ${item}, which it did not ask for`);
  const graph = questGraphFromContent(quest, (id) => { const npc = byId.get(id); return npc?.kind === 'npc' ? BigInt(npc.runtimeId) : 0n; }, contentPlaces(byId)), { roads, complete } = questRoads(graph);
  if (!complete) add('has too many roads to play them all');
  for (const { id } of quest.endings) if (!roads.some(({ ending }) => ending === id)) add(`no road leads to ${id}`);
  for (const road of roads) { const { run, stuckAt } = playQuestRoad(graph, road); if (stuckAt !== undefined || run.ending !== road.ending) add(`stuck at ${stuckAt ?? 'the end'} on the road ${road.lines.join(' ')}`); }
  if (questContentGoals(quest).some(({ goal }) => goal.label.trim() === '')) add('a goal says nothing');
  return problems;
}

if (process.argv[1]?.endsWith('quest-check.ts')) {
  const [folder, ...only] = process.argv.slice(2); if (folder === undefined) throw new Error('Which folder?');
  const byId = new Map<string, SupportedContentDefinition>(bootstrapContentDefinitions().map((entry) => [entry.id, entry]));
  const quests = readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => parseQuestDefinition(readFileSync(join(folder, name), 'utf8')));
  for (const quest of quests) byId.set(quest.id, quest);
  for (const quest of quests) {
    if (only.length > 0 && !only.includes(quest.id.slice(6))) continue;
    const problems = questProblems(quest, byId); if (problems.length > 0) process.exitCode = 1;
    console.log(`${quest.id}: ${quest.stages.length} stages, ${quest.endings.length} endings, ${quest.stages.filter(({ scene }) => scene !== undefined).length} scenes, ${problems.length === 0 ? 'good' : `${problems.length} WRONG`}`);
    for (const problem of problems) console.log(`  ${problem}`);
  }
}
