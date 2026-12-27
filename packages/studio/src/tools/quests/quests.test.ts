import { bootstrapContentRegistry, parseContentDefinition, validateContentDefinitions, type SupportedContentDefinition } from '@orchard/sim';
import type { QuestContentDefinition, QuestShown } from '@orchard/sim/quest-engine';
import { supplyGraph } from '@orchard/sim/living/supply';
import { describe, expect, it } from 'vitest';
import { ASKED, questBoard, questLanes } from './board.js';
import { addEnding, addGoal, changeEffects, changeQuest, effectsAt, insertStage, joinStages, newQuest, removeEnding, removeGoal, removeLine, removeStage } from './edit.js';
import { playThrough, questFaults, QuestWalk } from './play-through.js';
import { addAnswer, addPage, answersOf, changeAnswerOf, changeGiver, changeTalk, changeWhen, joinByWord, ownTalk, ownTalks, pullLine, removeAnswer, removePage, silentLines, writeOwnTalk } from './own-talk.js';
import { questLetters, talkGaps } from './talk.js';
import { QuestWords, stageTitle } from './words.js';

const live = bootstrapContentRegistry(), content: ReadonlyMap<string, SupportedContentDefinition> = live.definitions, words = new QuestWords(live), quests = [...live.quests.values()], ids = quests.map(({ id }) => id);
const get = (id: string): QuestContentDefinition => live.quests.get(id as QuestContentDefinition['id'])!;
/** What the game would read: every edit must still be a quest. */
const read = (quest: QuestContentDefinition): QuestContentDefinition => { expect(parseContentDefinition('quest', quest)).toEqual(quest); return quest; };
const CODE = /\b(?:item|npc|quest|recipe|spell|statistic|crop):|undefined|NaN|_/u;

describe('every quest of the game on the board', () => {
  it('all of the content are there, none twice', () => { expect(new Set(ids).size).toBe(ids.length); expect([...ids].sort()).toEqual([...content.values()].filter(({ kind }) => kind === 'quest').map(({ id }) => id).sort()); expect(ids.length).toBeGreaterThan(0); });
  it.each(ids)('%s is drawn whole, in words', id => {
    const quest = get(id), { cards, lines } = questBoard(quest, words); expect(cards.map(card => card.id)).toEqual([ASKED, ...quest.stages.map(stage => stage.id), ...quest.endings.map(ending => ending.id)]);
    expect(lines).toHaveLength(1 + quest.stages.reduce((sum, stage) => sum + stage.lines.length, 0)); for (const card of cards) for (const said of [card.title, ...card.rows.map(({ text }) => text)]) expect(said).not.toMatch(CODE);
    const places = [...questLanes(quest).values()].map(({ column, lane }) => `${column}/${lane}`); expect(new Set(places).size).toBe(places.length);
  });
  it.each(ids)('%s passes Play through, on every road', id => {
    const { faults, roads, complete, endings } = playThrough(get(id), content, live, words); expect(faults).toEqual([]); expect(complete).toBe(true); expect(roads.length).toBeGreaterThan(0); expect(roads.every(({ good }) => good)).toBe(true); expect(endings).toBe(get(id).endings.length);
  });
  it('says of a road that begins again that it comes round, and of one without a way on that it stops', () => {
    const quest = get('quest:the_third_lamp'), { roads } = playThrough(quest, content, live, words); expect(roads.filter(({ ends }) => ends.startsWith('Comes round to '))).toHaveLength(2); expect(roads.filter(({ pays }) => pays !== '')).toHaveLength(2);
    const cut = { ...quest, stages: quest.stages.map(stage => stage.id === 's4' ? { ...stage, lines: [] } : stage) }; expect(playThrough(cut, content, live, words).roads.find(({ lines }) => lines.join() === 'l1')).toMatchObject({ good: false, ends: expect.stringMatching(/^Stops at /u) as string });
  });
  it.each(ids)('%s can be walked by hand to its end', id => {
    const walk = new QuestWalk(get(id), content, words), tried = new Set<string>(); for (let step = 0; !walk.over && step < 20; step++) {
      // Some quests begin again after a wrong turn: like a person, do what was not tried yet.
      const acts = walk.acts(), act = acts.find(entry => !tried.has(`${walk.here} ${entry.id}`)) ?? acts[0]; tried.add(`${walk.here} ${act?.id}`);
      expect(act, `${id} stops: ${walk.told.join(' ')}`).toBeDefined(); expect(act!.label).not.toMatch(CODE); walk.act(act!.id); }
    expect(walk.over).toBe(true); expect(walk.told.at(-1)).toMatch(/^Ends: /u);
    // Coming back to a guild pays nothing but the membership, and a trial may also teach an ability.
    const onlyStands = get(id).endings.every(({ reward, effects = [] }) => reward === undefined && effects.length > 0 && effects.every(({ kind }) => kind === 'joinGuild' || kind === 'setGuildRank' || kind === 'learnSpell')); expect(walk.player.paid.some(({ kind }) => kind === 'reward')).toBe(!onlyStands);
  });
  const inPeople = ids.filter(id => get(id).offer === undefined);
  it('no new quest leaves its talk with the people: only the ten old ones do', () => { expect(inPeople).toHaveLength(10); });
  it.each(inPeople)('%s has its letters: asked, accepted, reminded, thanked', id => { const letters = questLetters(live, id); expect(new Set(letters.map(({ moment }) => moment))).toEqual(new Set(['asks', 'accepted', 'reminds', 'thanks'])); expect(talkGaps(live, get(id))).toEqual([]); });
  it('has the talk of the others in the quest itself, and nothing is missing there', () => { const own = ids.filter(id => !inPeople.includes(id)); expect(own.length).toBeGreaterThan(0); for (const id of own) { expect(questLetters(live, id)).toEqual([]); expect(talkGaps(live, get(id))).toEqual([]); } });
  it('calls the people a quest brings along by their names, and says so when they are sealed', () => {
    const quest = get('quest:marlow_important_book'), [stage, ...rest] = quest.stages, shows = [{ kind: 'person', id: 'o1', name: 'A Stranger' }] as unknown as readonly QuestShown[];
    expect(words.of({ ...quest, stages: [{ ...stage!, shows }, ...rest] }).person('own:o1')).toBe('A Stranger'); expect(words.of({ ...quest, stages: [{ ...stage!, shows: 'sealed' }, ...rest] }).person('own:o1')).toBe('Somebody of this quest'); expect(words.of(quest).person('npc:marlow')).toBe('Marlow');
  });
  it('leaves an answer and a scene in the stage they belong to when a stage is put in behind it', () => {
    for (const kind of ['choice', 'scene'] as const) { const quest = quests.find(({ stages: [first] }) => first!.lines[0]!.trigger.kind === kind)!, [first] = quest.stages, { quest: longer, id } = insertStage(quest, first!.id); expect(longer.stages[0]!.lines[0]).toEqual({ ...first!.lines[0], to: id }); expect(longer.stages.find(stage => stage.id === id)!.lines).toMatchObject([{ to: first!.lines[0]!.to, trigger: { kind: 'done' } }]); }
  });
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
    expect(marks(addGoal(quest, first, { id: 'fight', kind: 'statistic', label: 'Take three blows', statisticKind: 'damage_taken', subjectKind: '', count: 3 }).quest)).toContain('Cannot be done');
    expect(marks({ ...quest, endings: quest.endings.map(ending => ({ ...ending, effects: [{ kind: 'remember', key: 'flag', value: true }] })) })).toContain('Not yet');
    expect(marks(changeQuest(quest, { giver: 'npc:nobody' }))).toContain('Not there');
  });
  it.each([
    [{ kind: 'statistic', statisticKind: 'enemies_defeated', subjectKind: 'cinder_skull', count: 3 }, 'Defeat 3 Cinder Skull'],
    [{ kind: 'statistic', statisticKind: 'enemies_defeated', subjectKind: '', anySubject: true, count: 3, place: 'place:moss_stone' }, 'Defeat 3 enemies of any kind at The Moss Stone'],
    [{ kind: 'statistic', statisticKind: 'spells_cast', subjectKind: 'rain', count: 2, place: 'place:bob_farm' }, "Cast Summon Rain 2 times at Farmer Bob's farm"],
    [{ kind: 'statistic', statisticKind: 'spells_cast', subjectKind: '', anySubject: true, count: 1 }, 'Cast any spell'],
    [{ kind: 'give', npcs: ['npc:marlow'], item: 'item:wood', count: 10 }, 'Give 10 Wood to Marlow'],
  ] as const)('a goal can be fought, cast or given in parts: %j', (goal, said) => {
    const { quest: made } = addGoal(quest, first, { id: 'more', label: said, ...goal }); expect(words.goal({ id: 'more', label: said, ...goal }).text).toBe(said);
    expect(playThrough(read(made), content, live, words).faults).toEqual([]); expect(validateContentDefinitions([...new Map(content).set(made.id, made).values()], { authoredIds: 'all' }).errors).toEqual([]);
  });
  it('says it in words', () => { for (const { title, words: said } of questFaults({ ...quest, start: 'gone' }, content, live, words)) { expect(title).not.toMatch(CODE); expect(said).toMatch(/^[A-Z].*[.]$/u); } });
});

describe('a new quest', () => {
  it('is missing only its talk, which can be written for it, and then goes in', () => {
    const quest = read(newQuest('quest:a_loaf_for_marlow', 'A Loaf for Marlow', 'npc:marlow', 'Marlow')); expect(questFaults(quest, content, live, words).map(({ mark, mend }) => [mark, mend])).toEqual([['No talk', 'talk']]);
    const made = read(writeOwnTalk(quest, { offer: true, handIn: true })), all = new Map(content).set(made.id, made); expect(talkGaps(live, made)).toEqual([]);
    expect(questFaults(made, all, live, words)).toEqual([]); expect(validateContentDefinitions([...all.values()], { authoredIds: 'all' }).errors).toEqual([]);
    expect(ownTalks(made).map(({ talk, stage }) => [stage, talk.npc, talk.goals])).toEqual([[undefined, 'npc:marlow', undefined], ['first', 'npc:marlow', 'open'], ['first', 'npc:marlow', 'done']]);
    expect(writeOwnTalk(made, { offer: false, handIn: false })).toEqual(made); expect(questLetters(live, made.id)).toEqual([]);
    const walk = new QuestWalk(made, all, words); expect(walk.acts().map(({ kind }) => kind)).toEqual(['goal']); walk.act(walk.acts()[0]!.id); expect(walk.acts().map(({ kind, label }) => [kind, label])).toEqual([['say', 'Yes, it is done.']]); walk.act(walk.acts()[0]!.id); expect(walk.over).toBe(true);
  });
});

describe('talk that belongs to a stage', () => {
  const plainQuest = writeOwnTalk(newQuest('quest:two_words', 'Two Words', 'npc:marlow', 'Marlow'), { offer: true, handIn: true }), { quest: start, id: other } = addEnding(plainQuest, 'Kept secret', 'success');
  const asked = insertStage(start, 'first', 'What now?'), forked = joinByWord({ ...asked.quest, stages: asked.quest.stages.map(stage => ({ ...stage, lines: stage.lines.map(line => line.to === 'done' ? { ...line, trigger: { kind: 'done' as const } } : line) })) }, asked.id, other)!;
  it('lets the player choose a way by an answer, and the way that was open waits too', () => {
    const quest = read(forked.quest), stage = quest.stages.find(({ id }) => id === asked.id)!, { talk } = ownTalk(quest, forked.talk!)!; expect(stage.lines.map(({ trigger }) => trigger.kind)).toEqual(['choice', 'choice']); expect(silentLines(stage)).toEqual([]);
    expect(answersOf(talk).map(({ label }) => label)).toEqual(['Kept secret.', 'Done.']); const played = playThrough(quest, content, live, words); expect(played.faults.filter(({ at }) => at === asked.id)).toEqual([]); expect(played.roads.map(({ name }) => name)).toEqual(['"Kept secret."', '"Done."']);
    const card = questBoard(quest, words).cards.find(({ id }) => id === asked.id)!; expect(card.tone).toBe('choice'); expect(card.rows.map(({ text }) => text)).toEqual(['Marlow speaks, 2 letters']);
  });
  it('says when nobody can give the answer, and mends it', () => {
    const silent = changeTalk(forked.quest, forked.talk!, null), fault = questFaults(silent, content, live, words).find(({ at }) => at === asked.id)!; expect(fault).toMatchObject({ mend: 'talk', stops: true }); expect(fault.words).not.toMatch(CODE);
    expect(questFaults(writeOwnTalk(silent, { offer: false, handIn: false }), content, live, words).filter(({ at }) => at === asked.id)).toEqual([]);
  });
  it('changes what a way waits for, and the answer goes with it', () => {
    const line = forked.line, pulls = (quest: QuestContentDefinition) => answersOf(ownTalk(quest, forked.talk!)!.talk)[0]!.pulls;
    const handed = read(changeWhen(forked.quest, line, 'handIn')); expect(pulls(handed)).toEqual({ kind: 'handIn' }); expect(pulls(read(changeWhen(handed, line, 'choice')))).toEqual({ kind: 'choice', choice: line }); expect(pulls(read(changeWhen(forked.quest, line, 'done')))).toBeUndefined();
  });
  it('adds a letter after an answer, and takes it away again', () => {
    const { talk } = ownTalk(forked.quest, forked.talk!)!, first = talk.pages[0]!.id, more = addAnswer(forked.quest, talk.id, first, 'Why?'), place = { talk: talk.id, page: first, answer: more.id }, { quest, id } = addPage(more.quest, place); read(quest);
    expect(ownTalk(quest, talk.id)!.talk.pages.map(page => page.id)).toEqual([first, 'thanks', id]); const less = read(removePage(quest, talk.id, id)); expect(answersOf(ownTalk(less, talk.id)!.talk).at(-1)).toEqual({ id: more.id, label: 'Why?' }); expect(removeAnswer(less, place)).toEqual(forked.quest);
    expect(removePage(quest, talk.id, first)).toEqual(quest); const chosen = pullLine(more.quest, place, forked.line); expect(answersOf(ownTalk(read(chosen), talk.id)!.talk).at(-1)!.pulls).toEqual({ kind: 'choice', choice: forked.line }); expect(pullLine(chosen, place, null)).toEqual(more.quest);
  });
  it('gives a new letter no name that tells what is said, and names one that does', () => {
    const { talk } = ownTalk(forked.quest, forked.talk!)!, page = talk.pages[0]!.id, more = addAnswer(forked.quest, talk.id, page, 'The baker hid it'), { quest, id } = addPage(more.quest, { talk: talk.id, page, answer: more.id });
    expect([more.id, id]).toEqual(['answer', 'letter']); const tells = (made: QuestContentDefinition) => questFaults(made, content, live, words).filter(({ mark }) => mark === 'Tells'); expect(tells(quest)).toEqual([]);
    const named = changeTalk(quest, talk.id, was => ({ ...was, pages: was.pages.map(entry => entry.id === page ? { ...entry, answers: entry.answers!.map(answer => answer.id === more.id ? { ...answer, id: 'baker_did_it' } : answer) } : entry) }));
    expect(tells(named)).toEqual([expect.objectContaining({ title: 'An inner name tells something', words: expect.stringContaining('"Baker did it"') as string, stops: false })]);
  });
  it('knows that an answer can give what a goal asks for', () => {
    const got = new Set(supplyGraph(live).items.filter(({ sources, producedBy }) => sources.length + producedBy.length > 0).map(({ id }) => id)), rare = [...live.items.keys()].find(id => !got.has(id)) as `item:${string}`, { quest } = addGoal(plainQuest, 'first', { id: 'bring', kind: 'collect', label: 'Bring it', items: [{ item: rare, count: 1 }] });
    const impossible = (made: QuestContentDefinition) => questFaults(made, content, live, words).some(({ mark }) => mark === 'Cannot be done'); expect(impossible(quest)).toBe(true);
    const talk = ownTalks(quest).find(({ talk: { goals } }) => goals === 'open')!.talk, more = addAnswer(quest, talk.id, talk.pages[0]!.id, 'May I have it?'); expect(impossible(changeAnswerOf(more.quest, { talk: talk.id, page: talk.pages[0]!.id, answer: more.id }, was => ({ ...was, effects: [{ kind: 'giveItems', items: [{ item: rare, count: 1 }] }] })))).toBe(false);
  });
  it('gives the offer to whoever asks now', () => { const quest = changeGiver(plainQuest, 'npc:runa'); expect(quest.offer!.npc).toBe('npc:runa'); });
});

it('calls every card by a name', () => { for (const quest of quests) for (const { id } of [...quest.stages, ...quest.endings]) expect(stageTitle(quest, id)).not.toMatch(CODE); });

it('shows guild conditions and effects cleanly on the Studio quest page', () => {
  const guild = parseContentDefinition('guild', {
    id: 'guild:test_gardeners', kind: 'guild', schemaVersion: 1, displayName: 'Test Gardeners', attributes: ['con'], skillTrack: 'farming',
    ranks: [
      { id: 'rank_1', name: 'Seedling', requiredLevel: 0, requiredStanding: 0 },
      { id: 'rank_2', name: 'Sprout', requiredLevel: 8, requiredStanding: 100, trialQuest: 'quest:test_gardeners_trial_2' },
      { id: 'rank_3', name: 'Tender', requiredLevel: 18, requiredStanding: 400, trialQuest: 'quest:test_gardeners_trial_3' },
      { id: 'rank_4', name: 'Keeper', requiredLevel: 28, requiredStanding: 900, trialQuest: 'quest:test_gardeners_trial_4' },
      { id: 'rank_5', name: 'Steward', requiredLevel: 40, requiredStanding: 1600, trialQuest: 'quest:test_gardeners_trial_5' },
    ],
    reentry: { rankOneFree: true, priceKind: 'bronze', amountsByRank: [0, 100, 500, 2000, 0] },
  });
  const trial = writeOwnTalk(newQuest('quest:test_gardeners_trial_2', 'Sprout Trial', 'npc:marlow', 'Marlow'), { offer: true, handIn: true });
  const guildQuest = read({
    ...trial,
    offerWhen: [{ noGuild: true }, { guild: { id: 'guild:test_gardeners', rankAtLeast: 'rank_1' } }, { standing: { with: 'guild:test_gardeners', atLeast: 100 } }],
    endings: trial.endings.map((ending) => ({
      ...ending,
      effects: [
        { kind: 'joinGuild', guild: 'guild:test_gardeners' },
        { kind: 'changeStanding', with: 'guild:test_gardeners', amount: 10, duty: true },
        { kind: 'setGuildRank', guild: 'guild:test_gardeners', rank: 'rank_2' },
        { kind: 'finishGuild', guild: 'guild:test_gardeners' },
        { kind: 'leaveGuild', guild: 'guild:test_gardeners' },
      ],
    })),
  });
  const withGuild = new Map(content).set(guild.id, guild).set(guildQuest.id, guildQuest);
  const guildWords = new QuestWords({ ...live, guilds: new Map([[guild.id, guild]]) } as typeof live);
  expect(guildWords.condition({ noGuild: true })).toBe('not in a guild');
  expect(guildWords.condition({ guild: { id: 'guild:test_gardeners', rankAtLeast: 'rank_2' } })).toBe('Test Gardeners: at least Sprout');
  expect(guildWords.condition({ standing: { with: 'guild:test_gardeners', atLeast: 100 } })).toBe('standing with Test Gardeners at least 100');
  expect(guildWords.effect({ kind: 'joinGuild', guild: 'guild:test_gardeners' }).text).toBe('Joins Test Gardeners');
  expect(guildWords.effect({ kind: 'setGuildRank', guild: 'guild:test_gardeners', rank: 'rank_2' }).text).toBe('Test Gardeners: Sprout');
  expect(guildWords.effect({ kind: 'changeStanding', with: 'guild:test_gardeners', amount: 10, duty: true }).text).toBe('Test Gardeners +10 (duty)');
  expect(playThrough(guildQuest, withGuild, live, guildWords).faults).toEqual([]);
});
