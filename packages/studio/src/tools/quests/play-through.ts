import type { ContentRegistry, SupportedContentDefinition } from '@orchard/sim';
import { supplyGraph } from '@orchard/sim/living/supply';
import {
  answerInQuestTalk, checkQuestGraph, contentPlaces, chooseInQuest, endSceneInQuest, handInQuest, openQuestChoices, openQuestTalks, questTalkPage, playQuestRoad, questBeyondToday, questCheckWorld, questDefinitionIssues, questGoalViews, questGraphFromContent, questRoads, questTellingNames, questStage, QuestPlayer, refreshQuest, settleQuest, startQuest,
  type QuestAnswer, type QuestContentDefinition, type QuestGraph, type QuestIssue, type QuestIssueCode, type QuestRun, type QuestStep,
} from '@orchard/sim/quest-engine';
import { ASKED } from './board.js';
import { answersOf } from './own-talk.js';
import { sceneOf } from './scene-edit.js';
import { sceneFault } from './scene-way.js';
import { talkGaps } from './talk.js';
import { plain, stageTitle, type QuestWords } from './words.js';

type Content = ReadonlyMap<string, SupportedContentDefinition>;
/** Something to mend: `at` is the card it is on, `mark` the word on that card. */
export interface QuestFault { readonly at?: string; readonly line?: string; /** The talk of the quest it is in. */ readonly talk?: string; readonly mark: string; readonly title: string; readonly words: string; /** Without it the quest cannot go live. */ readonly stops: boolean; readonly mend?: 'talk' }
export interface QuestRoadPlayed { readonly lines: readonly string[]; readonly name: string; readonly ends: string; readonly pays: string; readonly good: boolean }
export interface QuestPlayedThrough { readonly faults: readonly QuestFault[]; readonly roads: readonly QuestRoadPlayed[]; /** False when there are more roads than were walked. */ readonly complete: boolean; readonly endings: number }

export const graphOf = (quest: QuestContentDefinition, content: Content): QuestGraph => questGraphFromContent(quest, id => { const npc = content.get(id); return npc?.kind === 'npc' ? BigInt(npc.runtimeId) : 0n; }, contentPlaces(content));

const reachable = new WeakMap<ContentRegistry, ReadonlySet<string>>();
/** Everything a player can get somehow. Quests do not change it, so it is worked out once for what is live. */
function supplies(registry: ContentRegistry): ReadonlySet<string> {
  const known = reachable.get(registry); if (known) return known;
  const found = new Set(supplyGraph(registry).items.filter(({ sources, producedBy }) => sources.length + producedBy.length > 0).map(({ id }) => id)); reachable.set(registry, found); return found;
}
const MARKS: Readonly<Record<QuestIssueCode, string>> = {
  too_many: 'Too much', duplicate_id: 'Twice', missing_start: 'No start', missing_target: 'Leads nowhere', unreachable: 'Not reached', dead_end: 'Dead end', no_way_out: 'No way out', may_stick: 'May stop here', no_good_ending: 'No good ending', endless_loop: 'Goes round',
  never_tried: 'Never used', impossible_goal: 'Cannot be done', bad_clock: 'Clock', missing_reference: 'Not there', choice_not_offered: 'Not in the talk', choice_unknown: 'Not used', memory_never_written: 'Never happens', invalid_goal: 'Not finished', invalid_reward: 'Reward', bad_scene: 'Scene', invalid_guild: 'Guild',
};
/** What an issue means for the person who writes the quest, and what to do about it. */
function said(issue: QuestIssue, quest: QuestContentDefinition, words: QuestWords): string {
  const stage = quest.stages.find(({ id }) => id === issue.at), goal = stage?.goals.find(({ id }) => id === issue.goal);
  if (issue.talk !== undefined) switch (issue.code) {
    case 'choice_not_offered': return 'No answer of the offer takes the quest, so nobody can say yes.';
    case 'choice_unknown': return stage ? 'An answer takes a way that this stage does not have.' : 'An answer does something before the quest has begun. It can only take the quest or lead on.';
    case 'never_tried': return 'An answer does something after the quest has moved on, so nobody sees it. Let it happen on the way, or before.';
    case 'unreachable': return 'No answer leads to one of the letters.';
    case 'missing_target': return 'An answer leads to a letter that is gone.';
    case 'too_many': return 'There is too much in one talk. Make two of it.';
    default: break;
  }
  switch (issue.code) {
    case 'choice_not_offered': return 'One way waits for an answer that nobody can give. Choose this way for an answer in the talk of this stage.';
    case 'dead_end': return 'No line leads on from here. Pull a line from it to the next stage, or to an ending.';
    case 'unreachable': return 'No line leads here, so no player ever sees it. Pull a line to it.';
    case 'no_way_out': return 'From here no ending can be reached. Join it to one.';
    case 'may_stick': return 'Every way on asks for something. A player who has none of it stays here. Add a way that asks for nothing.';
    case 'never_tried': return 'A way above it is always taken first. Move it up, or take it away.';
    case 'endless_loop': return 'It goes round without the player doing anything.';
    case 'no_good_ending': return 'Every ending is a bad one. Add an ending that is a success.';
    case 'missing_start': return 'The quest does not begin anywhere. Pull a line from the first card.';
    case 'missing_target': return 'One way leads to something that is gone.';
    case 'impossible_goal': return goal ? `Nobody can do this in the game: ${words.goal(goal).text}.` : 'Nobody can do what is asked here.';
    case 'invalid_goal': return goal ? `This goal is not finished: ${words.goal(goal).text}.` : 'A goal is not finished.';
    case 'too_many': return 'There is too much in one place. Make two stages of it.';
    case 'missing_reference': return 'It names something that is not in the game.';
    case 'bad_scene': return sceneFault(issue.message, sceneOf(stage)).words;
    case 'invalid_reward': return 'A choice of rewards needs two to four.';
    default: return `${issue.message[0]!.toUpperCase()}${issue.message.slice(1)}.`;
  }
}
const GONE = /surface item must|slot exceeds|resource (?:id|tile)/u;
const gone = (message: string): string => message.includes('has no menu') ? `${message}. Choose somebody one can speak with.` : message.includes('surface item must') ? 'What lies on the table is not what the goal asks for.' : message.includes('slot exceeds') ? 'The table has no such place for it.' : GONE.test(message) ? 'What only this player can see lies outside its place.' : `It names something that is not in the game: ${plain(message.split(': ').at(-1)!)}.`;
/** Everything wrong with a quest as it is now, the worst first. */
export function questFaults(quest: QuestContentDefinition, content: Content, live: ContentRegistry, all: QuestWords): readonly QuestFault[] {
  const words = all.of(quest);
  const graph = graphOf(quest, content), got = supplies(live), given = new Set([...graph.onStart ?? [], ...graph.stages.flatMap(stage => [...stage.onEnter ?? [], ...stage.lines.flatMap(line => line.effects ?? []), ...(stage.talks ?? []).flatMap(({ pages }) => pages.flatMap(({ answers }) => answers.flatMap(({ effects = [] }) => effects)))])].flatMap(effect => effect.kind === 'giveItems' ? effect.items.map(({ itemKind }) => itemKind) : effect.kind === 'placeSurfaceItem' ? [effect.itemKind] : []));
  const issues = checkQuestGraph(graph, { ...questCheckWorld(content), obtainable: kind => given.has(kind) || got.has(`item:${kind}`) || !live.items.has(`item:${kind}`) });
  const people = [...content.values()].filter(entry => entry.kind === 'npc'), talk = [...content.values()].filter(entry => entry.kind === 'dialogue');
  const gaps = talkGaps({ npcs: new Map(people.map(entry => [entry.id, entry])), dialogues: new Map(talk.map(entry => [entry.id, entry])) }, quest), giver = words.person(quest.giver);
  // The drawing is checked above; this is what the rest of the content says of it.
  const rest = questDefinitionIssues(quest, content).filter(({ code, path = '' }) => code === 'invalid_world_definition' || /^(?:giver|prerequisites)|npcs\[|[.]npc$|surfaceId|[.]slot$|ownResource|moments/u.test(path));
  const faults: QuestFault[] = [
    ...issues.map((issue): QuestFault => ({ ...(issue.at === undefined ? issue.talk === undefined ? {} : { at: ASKED } : { at: issue.at }), ...(issue.talk === undefined ? {} : { talk: issue.talk }), ...(issue.line === undefined ? {} : { line: issue.line }), ...(issue.code === 'choice_not_offered' && issue.talk === undefined ? { mend: 'talk' as const } : {}), mark: MARKS[issue.code], title: `${MARKS[issue.code]}: ${issue.at === undefined ? quest.title : stageTitle(quest, issue.at)}`, words: said(issue, quest, words), stops: issue.severity === 'error' })),
    ...questBeyondToday(graph).map((what): QuestFault => ({ mark: 'Not yet', title: 'The game cannot play this yet', words: `It uses ${what.replaceAll('"', '')}.`, stops: true })),
    ...rest.map((issue): QuestFault => { const at = /^stages\[(\d+)\]/u.exec(issue.path ?? '')?.[1], stage = at === undefined ? undefined : quest.stages[Number(at)]; return { at: stage?.id ?? ASKED, mark: 'Not there', title: `${GONE.exec(issue.message) ? 'Does not fit' : 'Not there'}: ${stage ? stageTitle(quest, stage.id) : quest.title}`, words: gone(issue.message), stops: issue.severity === 'error' }; }),
    ...(gaps.length === 0 ? [] : [{ at: ASKED, mark: 'No talk', title: `Not in the talk: ${quest.title}`, words: gaps.length === 2 ? `${giver} does not speak of this quest yet, so nobody can take it.` : gaps[0] === 'accept' ? 'No answer in a talk takes this quest.' : 'No answer in a talk hands this quest in.', stops: true, mend: 'talk' as const }]),
    ...questTellingNames(quest).map((name): QuestFault => ({ mark: 'Tells', title: 'An inner name tells something', words: `Everybody can read the name "${plain(name)}", and a letter has the same word. Make that part anew, or call it a, b or c in the file of the quest.`, stops: false })),
  ];
  const seen = new Set<string>(); return faults.filter(fault => { const key = `${fault.title}|${fault.words}`; if (seen.has(key)) return false; seen.add(key); return true; }).sort((a, b) => Number(b.stops) - Number(a.stops));
}

/** Walks every road from the start to where it ends. */
export function playThrough(quest: QuestContentDefinition, content: Content, live: ContentRegistry, all: QuestWords): QuestPlayedThrough {
  const words = all.of(quest);
  const graph = graphOf(quest, content), { roads, complete } = questRoads(graph), forks = new Map(quest.stages.map(stage => [stage.id, stage.lines.length > 1]));
  const played = roads.map((road): QuestRoadPlayed => {
    const ending = quest.endings.find(({ id }) => id === road.ending), option = ending?.chooseOne?.[0]?.id, { run, stuckAt } = playQuestRoad(graph, road, option), last = road.stages.at(-1) ?? quest.start;
    // A quest may begin again when something went wrong. Such a road ends where it has been before; the roads on from there are walked for themselves.
    const round = stuckAt === undefined && road.ending === undefined && run.stage === last && road.stages.indexOf(last) < road.stages.length - 1, good = round || stuckAt === undefined && road.ending !== undefined && run.ending === road.ending;
    const turns = road.lines.flatMap(id => { const stage = quest.stages.find(({ lines }) => lines.some(line => line.id === id)), line = stage?.lines.find(entry => entry.id === id); return stage && line && forks.get(stage.id) ? [words.way(line, quest) ?? `On to ${stageTitle(quest, line.to)}`] : []; });
    return { lines: road.lines, name: turns.length ? turns.join(', then ') : 'The way through', good, ends: round ? `Comes round to ${stageTitle(quest, last)}` : good ? stageTitle(quest, road.ending!) : `Stops at ${stageTitle(quest, last)}`, pays: ending?.reward ? words.reward(ending.reward).map(({ text }) => text).join(', ') : '' };
  });
  return { faults: questFaults(quest, content, live, words), roads: played, complete, endings: new Set(roads.flatMap(({ ending }) => ending ?? [])).size };
}

/** What one can do next when walking a quest oneself. */
export interface QuestWalkAct { readonly id: string; readonly label: string; readonly words: string; readonly kind: 'goal' | 'handIn' | 'choice' | 'condition' | 'say' | 'scene' }
/** A pretended player who does one thing at a time, with the engine the world uses. */
export class QuestWalk {
  readonly player = new QuestPlayer(); readonly words: QuestWords; readonly graph: QuestGraph; #run: QuestRun | null = null; #tick = 1n;
  /** What happened, the newest last. */ readonly told: string[] = [];
  constructor(readonly quest: QuestContentDefinition, content: Content, words: QuestWords) {
    this.words = words.of(quest);
    this.graph = graphOf(quest, content); this.graph.offerWhen?.forEach(part => this.player.make(part));
    this.told.push(`${words.person(quest.giver)} asks, and you say yes.`); this.#take(startQuest(this.graph, this.player.facts, this.#tick));
  }
  get run(): QuestRun { return this.#run!; }
  get over(): boolean { return this.run.ending !== undefined; }
  /** The lines that were walked, for the board. */ get walked(): ReadonlySet<string> { return new Set(this.run.road); }
  get here(): string { return this.run.ending ?? this.run.stage; }
  #views() { return questGoalViews(this.graph, this.run, this.player.facts); }
  goals(): readonly { readonly label: string; readonly done: boolean; readonly now: string }[] { return this.#views().map(({ goal, state, components }) => ({ label: goal.label, done: state === 'done', now: components.map(({ current, target }) => `${current} of ${target}`).join(', ') })); }
  #take(step: QuestStep): void {
    const before = this.#run?.stage; this.#run = settleQuest(this.graph, this.#run, step, () => this.player.facts, this.#tick, ({ effects, run }) => { this.#run = run; effects.forEach(effect => this.player.carryOut(effect)); });
    if (before !== undefined && this.over) this.told.push(`Ends: ${stageTitle(this.quest, this.run.ending!)}.`); else if (before !== undefined && before !== this.run.stage) this.told.push(`Now: ${stageTitle(this.quest, this.run.stage)}.`);
  }
  #place() { return { graph: this.graph, run: this.run, offered: false }; }
  /** Everything one can say now that does something. */
  #sayings(): readonly QuestWalkAct[] {
    return openQuestTalks(this.#place(), this.player.facts).flatMap(({ talk }) => talk.pages.flatMap(page => {
      const shown = new Set(questTalkPage(this.#place(), talk.id, page.id, this.player.facts)?.answers.flatMap(({ id, lacks }) => lacks === undefined ? [id] : [])), npc = this.quest.stages.flatMap(({ talks = [] }) => talks).find(({ id }) => id === talk.id)!.npc;
      return page.answers.filter(answer => shown.has(answer.id) && (answer.pulls !== undefined || answer.effects !== undefined)).map((answer): QuestWalkAct => ({ id: `say.${talk.id}.${page.id}.${answer.id}`, label: answer.label, words: `Say this to ${this.words.person(npc)}`, kind: 'say' }));
    }));
  }
  acts(): readonly QuestWalkAct[] {
    if (this.over) return []; const stage = this.quest.stages.find(({ id }) => id === this.run.stage), done = new Set(this.#views().flatMap(({ goal, state }) => state === 'done' ? [goal.id] : [])); if (!stage) return [];
    const open = stage.goals.filter(goal => !done.has(goal.id)), ready = open.every(goal => goal.optional === true), offered = new Set(openQuestChoices(this.graph, this.run, this.player.facts)), says = this.#sayings(), spoken = new Set((stage.talks ?? []).flatMap(answersOf).flatMap(({ pulls }) => pulls === undefined ? [] : [pulls.kind === 'choice' ? pulls.choice : pulls.kind]));
    return [
      ...open.map((goal): QuestWalkAct => ({ id: `goal.${goal.id}`, label: this.words.goal(goal).text, words: 'Do it', kind: 'goal' })),
      ...stage.lines.flatMap((line): QuestWalkAct[] => (line.conditions ?? []).map((part, index) => ({ id: `condition.${line.id}.${index}`, label: this.words.condition(part), words: `Make it so. Then: ${stageTitle(this.quest, line.to)}`, kind: 'condition' }))),
      ...says,
      ...(ready && !spoken.has('handIn') && stage.lines.some(({ trigger }) => trigger.kind === 'handIn') ? [{ id: 'handIn', label: 'Hand it in', words: `Talk to ${this.words.person(this.quest.giver)}`, kind: 'handIn' } as const] : []),
      ...stage.lines.flatMap(({ trigger }): QuestWalkAct[] => trigger.kind === 'choice' && !spoken.has(trigger.choice) && offered.has(trigger.choice) ? [{ id: `choice.${trigger.choice}`, label: plain(trigger.choice), words: 'Say this', kind: 'choice' }] : []),
      ...stage.lines.flatMap((line): QuestWalkAct[] => line.trigger.kind === 'scene' ? [{ id: `scene.${line.id}`, label: this.words.way(line, this.quest) ?? 'See the scene', words: 'Watch the scene to this end', kind: 'scene' }] : []),
    ];
  }
  act(id: string): boolean {
    if (this.over) return false; const [kind, ...rest] = id.split('.'), stage = questStage(this.graph, this.run.stage)!; this.#tick += 1n;
    const answer = (given: QuestAnswer): boolean => { if (!given.ok) { this.told.push('That does not work yet.'); return false; } this.#take(given.step); return true; }, option = this.graph.endings.find(({ chooseOne }) => chooseOne)?.chooseOne?.[0]?.id;
    if (kind === 'say') { const said = answerInQuestTalk(this.#place(), rest[0]!, rest[1]!, rest[2]!, this.player.facts, this.#tick); if (!said.ok) { this.told.push('That does not work yet.'); return false; } if (said.step) this.#take(said.step); return true; }
    if (kind === 'handIn') return answer(handInQuest(this.graph, this.run, this.player.facts, this.#tick, option));
    if (kind === 'choice') return answer(chooseInQuest(this.graph, this.run, rest.join('.'), this.player.facts, this.#tick, option));
    if (kind === 'scene') { const { trigger } = stage.lines.find(line => line.id === rest[0])!, step = trigger.kind === 'scene' ? endSceneInQuest(this.graph, this.run, trigger.ends, this.player.facts, this.#tick) : null; if (!step) { this.told.push('That does not work yet.'); return false; } this.#take(step); return true; }
    if (kind === 'goal') { const goal = stage.goals.find(entry => entry.id === rest[0]); if (!goal) return false;
      // Whoever goes to a place is there again, also after they had left it.
      const there = this.quest.stages.find(({ id: at }) => at === stage.id)?.goals.find(({ id: at }) => at === goal.id); if (there?.kind === 'location' && 'place' in there && there.place !== undefined) this.player.make({ inPlace: there.place });
      this.player.work(this.graph, goal); this.told.push(`Done: ${goal.label}.`); }
    else { const part = stage.lines.find(line => line.id === rest[0])?.conditions?.[Number(rest[1])]; if (!part) return false; this.player.make(part); }
    this.#take(refreshQuest(this.graph, this.run, this.player.facts, this.#tick)); return true;
  }
}
