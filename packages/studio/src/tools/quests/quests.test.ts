import { bootstrapContentRegistry, parseContentDefinition, validateContentDefinitions, type SupportedContentDefinition } from '@orchard/sim';
import type { QuestContentDefinition } from '@orchard/sim/quest-engine';
import { describe, expect, it } from 'vitest';
import { ASKED, questBoard, questLanes } from './board.js';
import { addEnding, addGoal, changeEffects, changeQuest, effectsAt, insertStage, joinStages, newQuest, removeEnding, removeGoal, removeLine, removeStage } from './edit.js';
import { playThrough, questFaults, QuestWalk } from './play-through.js';
import { changeLetter, questLetters, removeTalk, talkGaps, writeTalk } from './talk.js';
import { QuestWords, stageTitle } from './words.js';

const live = bootstrapContentRegistry(), content: ReadonlyMap<string, SupportedContentDefinition> = live.definitions, words = new QuestWords(live), quests = [...live.quests.values()], ids = quests.map(({ id }) => id);
const get = (id: string): QuestContentDefinition => live.quests.get(id as QuestContentDefinition['id'])!;
/** What the game would read: every edit must still be a quest. */
const read = (quest: QuestContentDefinition): QuestContentDefinition => { expect(parseContentDefinition('quest', quest)).toEqual(quest); return quest; };
const CODE = /\b(?:item|npc|quest|recipe|spell|statistic|crop):|undefined|NaN|_/u;

describe('every quest of the game on the board', () => {
  it('there are ten', () => { expect(ids).toHaveLength(10); });
  it.each(ids)('%s is drawn whole, in words', id => {
    const quest = get(id), { cards, lines } = questBoard(quest, words); expect(cards.map(card => card.id)).toEqual([ASKED, ...quest.stages.map(stage => stage.id), ...quest.endings.map(ending => ending.id)]);
    expect(lines).toHaveLength(1 + quest.stages.reduce((sum, stage) => sum + stage.lines.length, 0)); for (const card of cards) for (const said of [card.title, ...card.rows.map(({ text }) => text)]) expect(said).not.toMatch(CODE);
    const places = [...questLanes(quest).values()].map(({ column, lane }) => `${column}/${lane}`); expect(new Set(places).size).toBe(places.length);
  });
  it.each(ids)('%s passes Play through, on every road', id => {
    const { faults, roads, complete, endings } = playThrough(get(id), content, live, words); expect(faults).toEqual([]); expect(complete).toBe(true); expect(roads.length).toBeGreaterThan(0); expect(roads.every(({ good }) => good)).toBe(true); expect(endings).toBe(get(id).endings.length);
  });
  it.each(ids)('%s can be walked by hand to its end', id => {
    const walk = new QuestWalk(get(id), content, words); for (let step = 0; !walk.over && step < 20; step++) { const act = walk.acts()[0]; expect(act, `${id} stops: ${walk.told.join(' ')}`).toBeDefined(); expect(act!.label).not.toMatch(CODE); walk.act(act!.id); }
    expect(walk.over).toBe(true); expect(walk.told.at(-1)).toMatch(/^Ends: /u); expect(walk.player.paid.some(({ kind }) => kind === 'reward')).toBe(true);
  });
  it.each(ids)('%s has its letters: asked, accepted, reminded, thanked', id => { const letters = questLetters(live, id); expect(new Set(letters.map(({ moment }) => moment))).toEqual(new Set(['asks', 'accepted', 'reminds', 'thanks'])); expect(talkGaps(live, get(id))).toEqual([]); });
  it.each(ids)('%s can be changed in every part and is still a quest that passes', id => {
    const quest = get(id), { quest: longer, id: made } = insertStage(quest, quest.stages[0]!.id, 'On the way back'); read(longer);
    expect(playThrough(longer, content, live, words).faults).toEqual([]); expect(longer.stages.find(stage => stage.id === quest.stages[0]!.id)!.goals).toEqual(quest.stages[0]!.goals);
    const talked = addGoal(longer, made, { id: 'tell', kind: 'talk', label: 'Tell Marlow', npcs: ['npc:marlow'], count: 1 }).quest; expect(playThrough(read(talked), content, live, words).faults).toEqual([]);
    expect(removeStage(talked, made)!.stages.map(({ goals, lines }) => ({ goals, to: lines[0]!.to }))).toEqual(quest.stages.map(({ goals, lines }) => ({ goals, to: lines[0]!.to })));
  });
});

describe('changing a quest', () => {
  const quest = get('quest:marlow_important_book'), first = quest.stages[0]!.id;
  it('takes the last stage away from nobody', () => { expect(removeStage(quest, first)).toBeNull(); expect(removeEnding(quest, quest.endings[0]!.id)).toBeNull(); });
  it('puts a stage before the first one', () => { const { quest: made, id } = insertStage(quest, ASKED, 'Before it'); expect(read(made).start).toBe(id); expect(playThrough(made, content, live, words).faults).toEqual([]); });
  it('joins two cards by a way that asks for something, above the one that is open to everybody', () => {
    const bad = addEnding(quest, 'Too poor', 'failure'), joined = joinStages(bad.quest, first, bad.id, { bronzeAtLeast: 500 })!; read(joined.quest); expect(joined.quest.stages[0]!.lines.map(({ to }) => to)).toEqual([bad.id, quest.endings[0]!.id]);
    const { faults, roads } = playThrough(joined.quest, content, live, words); expect(faults).toEqual([]); expect(roads).toHaveLength(2); expect(roads.every(({ good }) => good)).toBe(true);
    expect(joinStages(quest, first, ASKED, { bronzeAtLeast: 1 })).toBeNull(); expect(removeLine(joined.quest, joined.line).stages[0]!.lines).toHaveLength(1);
  });
  it('takes away what was laid on a table for a goal together with the goal', () => {
    const goal = quest.stages[0]!.goals.find(({ kind }) => kind === 'collect')!, laid = JSON.stringify(quest).includes('placeSurfaceItem'), made = removeGoal(quest, first, goal.id); expect(laid).toBe(true); expect(JSON.stringify(made)).not.toContain('placeSurfaceItem'); read(made);
  });
  it('writes and clears what happens in one place', () => { const place = { at: 'enter', id: first } as const, made = changeEffects(quest, place, [{ kind: 'giveItems', items: [{ item: 'item:strawberry', count: 2 }] }]); expect(effectsAt(read(made), place)).toHaveLength(1); expect(changeEffects(made, place, [])).toEqual(changeEffects(quest, place, [])); });
});

describe('what Play through finds', () => {
  const quest = get('quest:fisherman_first_catch'), first = quest.stages[0]!.id, marks = (made: QuestContentDefinition) => questFaults(made, content, live, words).map(({ mark }) => mark);
  it('names a dead end, a card nobody reaches, a goal nobody can do and a word the game does not know yet', () => {
    expect(marks({ ...quest, stages: quest.stages.map(stage => ({ ...stage, lines: [] })) })).toEqual(expect.arrayContaining(['Dead end', 'Not reached']));
    expect(marks(addGoal(quest, first, { id: 'fight', kind: 'statistic', label: 'Defeat three', statisticKind: 'enemies_defeated', subjectKind: '', count: 3 }).quest)).toContain('Cannot be done');
    expect(marks({ ...quest, endings: quest.endings.map(ending => ({ ...ending, effects: [{ kind: 'changeStanding', with: 'guild:mages', amount: 30 }] })) })).toContain('Not yet');
    expect(marks(changeQuest(quest, { giver: 'npc:nobody' }))).toContain('Not there');
  });
  it('says it in words', () => { for (const { title, words: said } of questFaults({ ...quest, start: 'gone' }, content, live, words)) { expect(title).not.toMatch(CODE); expect(said).toMatch(/^[A-Z].*[.]$/u); } });
});

describe('a new quest', () => {
  it('is missing only its talk, which can be written for it, and then goes in', () => {
    const quest = read(newQuest('quest:a_loaf_for_marlow', 'A Loaf for Marlow', 'npc:marlow', 'Marlow')); expect(questFaults(quest, content, live, words).map(({ mark, mend }) => [mark, mend])).toEqual([['No talk', 'talk']]);
    const { dialogue, npc } = writeTalk(live, quest)!, all = new Map(content); for (const entry of [quest, dialogue, npc]) { expect(parseContentDefinition(entry.kind, entry)).toEqual(entry); all.set(entry.id, entry); }
    expect(questFaults(quest, all, live, words)).toEqual([]); expect(validateContentDefinitions([...all.values()], { authoredIds: 'all' }).errors).toEqual([]);
    const now = { npcs: new Map([...live.npcs, [npc.id, npc]]), dialogues: new Map([...live.dialogues, [dialogue.id, dialogue]]) }, letters = questLetters(now, quest.id); expect(letters.map(({ moment }) => moment)).toEqual(['asks', 'accepted', 'reminds', 'thanks']);
    expect(removeTalk(dialogue, quest.id)).toEqual(live.dialogues.get(dialogue.id)); expect(writeTalk(now, quest)!.dialogue).toEqual(dialogue); expect(changeLetter(dialogue, letters[0]!.node.id, 'Bread!').nodes.find(({ id }) => id === letters[0]!.node.id)!.body).toBe('Bread!');
  });
});

it('calls every card by a name', () => { for (const quest of quests) for (const { id } of [...quest.stages, ...quest.endings]) expect(stageTitle(quest, id)).not.toMatch(CODE); });
