import { describe, expect, it } from 'vitest';
import type { QuestFacts } from './conditions.js';
import { questConditionMet } from './conditions.js';
import {
  chooseInQuest, handInQuest, openQuestChoices, pauseQuestClock, questGoalViews, questOffer, questTopics, refreshQuest, resumeQuestClock, settleQuest, startQuest,
  type QuestRun, type QuestStep,
} from './engine.js';
import { missingPage } from './missing-page.fixture.js';
import { MAX_QUEST_STEPS_PER_EVENT, type QuestGraph, type QuestStage } from './model.js';

function world() {
  const counters = new Map<string, bigint>(), items = new Map<string, number>(), memory = new Map<string, boolean | number | string>();
  const facts = { minuteOfDay: 720, statistic: (kind: string, subject: string) => counters.get(`${kind}:${subject}`) ?? 0n, itemCount: (kind: string) => items.get(kind) ?? 0, memory: (key: string) => memory.get(key) };
  return { counters, items, memory, facts, count: (kind: string, subject: string, by = 1n) => { counters.set(`${kind}:${subject}`, facts.statistic(kind, subject) + by); } };
}
/** Plays a quest the way the authority does. */
function play(graph: QuestGraph, w = world()) {
  let run: QuestRun, tick = 100n; const did: string[] = [];
  const apply = (step: QuestStep) => { run = step.run; for (const effect of step.effects) { did.push(effect.kind); if (effect.kind === 'remember') w.memory.set(effect.key, effect.value); if (effect.kind === 'takeItems') effect.items.forEach(({ itemKind, count }) => w.items.set(itemKind, (w.items.get(itemKind) ?? 0) - count)); } };
  const settle = (before: QuestRun | null, step: QuestStep) => { run = settleQuest(graph, before, step, () => w.facts as QuestFacts, tick, apply); };
  settle(null, startQuest(graph, w.facts, tick));
  return {
    w, did, get run() { return run; }, set run(next: QuestRun) { run = next; }, get tick() { return tick; },
    look: (ticks = 1n) => { tick += ticks; settle(run, refreshQuest(graph, run, w.facts, tick)); return run.stage; },
    choose: (choice: string, option?: string) => { const answer = chooseInQuest(graph, run, choice, w.facts, tick, option); if (!answer.ok) return answer.reason; settle(run, answer.step); return run.ending ?? run.stage; },
    handIn: (option?: string) => { const answer = handInQuest(graph, run, w.facts, tick, option); if (!answer.ok) return answer.reason; settle(run, answer.step); return run.ending ?? run.stage; },
  };
}
const toTamsin = () => { const game = play(missingPage); for (const npc of [71n, 73n, 72n]) { game.w.count('quest_npc_talks', npc.toString()); game.look(); } game.w.facts.minuteOfDay = 1380; game.w.count('quest_locations_reached', 'mages_missing_page:reading_room'); game.look(); return game; };
const small = (stage: Partial<QuestStage> & Pick<QuestStage, 'goals' | 'lines'>, more: Partial<QuestGraph> = {}): QuestGraph => ({
  id: 'small', title: 'Small', summary: 'Small', giverNpcId: 1n, start: 'one', stages: [{ id: 'one', title: 'One', ...stage }], endings: [{ id: 'end', title: 'End', outcome: 'success' }], ...more,
});
const kills = (id: string, count: bigint, more = {}) => ({ id, kind: 'statistic', label: id, statisticKind: 'kills', subjectKind: 'slime', count, ...more }) as const;

describe('a quest with branches', () => {
  it('waits for all three talks in any order, then for the night', () => {
    const game = play(missingPage);
    expect(game.run.stage).toBe('ask');
    game.w.count('quest_npc_talks', '72'); expect(game.look()).toBe('ask');
    game.w.count('quest_npc_talks', '71'); expect(game.look()).toBe('ask');
    game.w.count('quest_npc_talks', '73'); expect(game.look()).toBe('wait');
    game.w.count('quest_locations_reached', 'mages_missing_page:reading_room'); expect(game.look()).toBe('wait');
    game.w.facts.minuteOfDay = 30; expect(game.look()).toBe('tamsin');
    expect(game.run.road).toEqual(['asked', 'tamsin_comes']);
  });
  it('goes the way of the answer, remembers it and shuts the other', () => {
    const told = toTamsin(), silent = toTamsin();
    expect(openQuestChoices(missingPage, told.run, told.w.facts)).toEqual(['tell', 'keep_silent']);
    expect(told.choose('tell')).toBe('marks');
    expect(told.w.memory.get('mages.missing_page')).toBe('told');
    expect(told.choose('keep_silent')).toBe('quest_choice_unknown');
    expect(silent.choose('keep_silent')).toBe('hold');
    expect(silent.w.memory.get('mages.missing_page')).toBe('silent');
  });
  it('asks for a reward before the good ending, and gives the chosen one', () => {
    const game = toTamsin(); game.choose('keep_silent');
    game.w.count('quest_actions', 'mages_circle_held'); game.look();
    expect(game.handIn()).toBe('quest_reward_choice_required');
    expect(game.handIn('crown')).toBe('quest_reward_choice_unknown');
    expect(game.handIn('staff')).toBe('open_page');
    expect(game.did.filter((kind) => kind === 'reward')).toHaveLength(2);
    expect(game.handIn('staff')).toBe('quest_ended');
    expect(game.look()).toBe('hold');
  });
  it('fails with the clock, and goes back to try again the next night', () => {
    const game = toTamsin(); game.choose('tell'); game.w.count('quest_actions', 'mages_mark_found', 3n); expect(game.look()).toBe('close');
    expect(game.look(3599n)).toBe('close');
    // The circle breaks and drops through to the library within the same event.
    game.w.facts.minuteOfDay = 720; expect(game.look(1n)).toBe('wait');
    expect(game.run.road.slice(-2)).toEqual(['too_late', 'next_night']);
    expect(game.run.ending).toBeUndefined();
  });
  it('takes the goal, not the clock, when both come in one tick', () => {
    const game = toTamsin(); game.choose('tell'); game.w.count('quest_actions', 'mages_mark_found', 3n); game.look();
    game.w.count('quest_actions', 'mages_circle_closed'); game.look(3600n);
    expect(game.run.ending).toBe('seal');
  });
  it('counts a stage from its beginning, not from the first quest', () => {
    const w = world(); w.count('quest_actions', 'mages_mark_found', 9n);
    const game = toTamsin(); game.w.count('quest_actions', 'mages_mark_found', 5n); game.choose('tell');
    expect(game.look()).toBe('marks');
    expect(questGoalViews(missingPage, game.run, game.w.facts)[0]?.components[0]).toMatchObject({ current: 0n, target: 3n });
  });
  it('listens only to what its stage needs', () => {
    const game = toTamsin(); expect(questTopics(missingPage, game.run)).toEqual([]);
    game.choose('tell'); expect(questTopics(missingPage, game.run)).toEqual(['statistic:quest_actions:mages_mark_found']);
    game.w.count('quest_actions', 'mages_mark_found', 3n); game.look(); expect(questTopics(missingPage, game.run)).toEqual(['clock', 'statistic:quest_actions:mages_circle_closed']);
  });
});

describe('goals', () => {
  const done = [{ id: 'on', to: 'end', trigger: { kind: 'done' } }] as const;
  it('any two of three, and optional ones never hold it up', () => {
    const game = play(small({ need: 2, goals: [kills('a', 1n), { id: 'b', kind: 'collect', label: 'b', items: [{ itemKind: 'apple', count: 1 }] }, { id: 'c', kind: 'collect', label: 'c', items: [{ itemKind: 'pear', count: 1 }] }, kills('d', 99n, { optional: true })], lines: done }));
    game.w.items.set('pear', 1); game.look(); expect(game.run.ending).toBeUndefined();
    game.w.count('kills', 'slime'); game.look(); expect(game.run.ending).toBe('end');
  });
  it('one after the other: the second starts to count when the first is done', () => {
    const game = play(small({ ordered: true, goals: [kills('first', 2n), kills('second', 2n)], lines: done }));
    game.w.count('kills', 'slime', 5n); game.look();
    expect(questGoalViews(small({ ordered: true, goals: [kills('first', 2n), kills('second', 2n)], lines: done }), game.run, game.w.facts).map(({ state, components }) => [state, components[0]?.current])).toEqual([['done', 2n], ['open', 0n]]);
    game.w.count('kills', 'slime', 2n); game.look(); expect(game.run.ending).toBe('end');
  });
  it('a held goal opens again, a sticky one does not', () => {
    const lines = [{ id: 'in', to: 'end', trigger: { kind: 'handIn' } }] as const, goal = { id: 'a', kind: 'collect', label: 'a', items: [{ itemKind: 'apple', count: 1 }] } as const;
    for (const sticky of [false, true]) {
      const game = play(small({ goals: [{ ...goal, sticky }], lines }));
      game.w.items.set('apple', 1); game.look(); expect(game.run.readyTick).toBeDefined();
      game.w.items.set('apple', 0); game.look(); expect(game.run.readyTick !== undefined).toBe(sticky);
      expect(game.handIn()).toBe(sticky ? 'end' : 'quest_objectives_incomplete');
    }
  });
  it('one of two held goals that is lost can be met again', () => {
    const graph = small({ goals: [{ id: 'a', kind: 'collect', label: 'a', items: [{ itemKind: 'apple', count: 1 }] }, kills('b', 1n)], lines: done }), game = play(graph);
    game.w.items.set('apple', 1); game.look(); expect(game.run.goals.a?.doneTick).toBeDefined();
    game.w.items.set('apple', 0); game.look(); expect(game.run.goals.a?.doneTick).toBeUndefined();
  });
  it('hides a hidden goal until it is done', () => {
    const graph = small({ goals: [kills('a', 5n), kills('secret', 1n, { hidden: true, optional: true })], lines: done }), game = play(graph);
    expect(questGoalViews(graph, game.run, game.w.facts).map(({ goal }) => goal.id)).toEqual(['a']);
    game.w.count('kills', 'slime'); game.look();
    expect(questGoalViews(graph, game.run, game.w.facts).map(({ goal }) => goal.id)).toEqual(['a', 'secret']);
  });
  it('begins the stage again when the shield breaks', () => {
    const graph = small({ goals: [{ id: 'blows', kind: 'statistic', label: 'blows', statisticKind: 'blocked', subjectKind: '', count: 3n }], lines: [{ id: 'on', to: 'end', trigger: { kind: 'done' } }, { id: 'broke', to: 'one', trigger: { kind: 'event', counter: { statisticKind: 'shield_broken', subjectKind: '' }, count: 1 } }] }), game = play(graph);
    game.w.count('blocked', '', 2n); game.look(); game.w.count('shield_broken', ''); game.look(); game.w.count('blocked', '', 2n); game.look();
    expect(game.run.ending).toBeUndefined();
    game.w.count('blocked', ''); game.look(); expect(game.run.ending).toBe('end');
  });
});

describe('work on different real days', () => {
  const graph = small({ goals: [{ id: 'serve', kind: 'days', label: 'Serve on 3 days', counter: { statisticKind: 'duties', subjectKind: 'guild:rangers' }, perDay: 2, days: 3 }], lines: [{ id: 'on', to: 'end', trigger: { kind: 'done' } }] });
  it('counts a day once, however much is done on it, and needs no days in a row', () => {
    const w = world(), facts = w.facts as typeof w.facts & { day?: number }; facts.day = 100; w.count('duties', 'guild:rangers', 50n);
    const game = play(graph, w), serve = (times: bigint) => { w.count('duties', 'guild:rangers', times); game.look(); return game.run.goals.serve?.days?.count; };
    expect([serve(1n), serve(1n), serve(9n)]).toEqual([0, 1, 1]);
    facts.day = 101; game.look(); expect(serve(1n)).toBe(1);
    facts.day = 107; expect(serve(1n)).toBe(1); expect(serve(1n)).toBe(2);
    facts.day = 108; expect(serve(2n)).toBe(3); expect(game.run.ending).toBe('end');
  });
  it('counts nothing while the day is unknown', () => { const game = play(graph); game.w.count('duties', 'guild:rangers', 9n); game.look(); expect(game.run.goals.serve?.days).toBeUndefined(); expect(game.run.ending).toBeUndefined(); });
});

describe('time', () => {
  const graph = small({ goals: [kills('a', 1n)], clockTicks: 100, lines: [{ id: 'on', to: 'end', trigger: { kind: 'done' } }, { id: 'late', to: 'bad', trigger: { kind: 'timeout' } }] }, { endings: [{ id: 'end', title: 'End', outcome: 'success' }, { id: 'bad', title: 'Bad', outcome: 'failure' }] });
  it('stops while the player is away', () => {
    const game = play(graph); game.look(60n);
    game.run = pauseQuestClock(game.run, game.tick); expect(game.run.clock).toEqual({ remainingTicks: 40n });
    game.look(10_000n); expect(game.run.ending).toBeUndefined();
    game.run = resumeQuestClock(game.run, game.tick); game.look(39n); expect(game.run.ending).toBeUndefined();
    game.look(1n); expect(game.run.ending).toBe('bad');
  });
  it('offers a quest again after a failure, once a day, or after a while', () => {
    const { facts } = world(), at = { tick: 1000n, day: 10 };
    expect(questOffer(graph, null, facts, at)).toBe('open');
    expect(questOffer(graph, {}, facts, at)).toBe('running');
    expect(questOffer(graph, { outcome: 'failure' }, facts, at)).toBe('open');
    expect(questOffer(graph, { outcome: 'success' }, facts, at)).toBe('done');
    const daily = { ...graph, repeat: { kind: 'day' } } as const, later = { ...graph, repeat: { kind: 'afterTicks', ticks: 500 } } as const;
    expect([questOffer(daily, { outcome: 'success', endedDay: 10 }, facts, at), questOffer(daily, { outcome: 'success', endedDay: 9 }, facts, at), questOffer(daily, { outcome: 'failure', endedDay: 10 }, facts, at)]).toEqual(['waiting', 'open', 'open']);
    expect([questOffer(later, { outcome: 'success', endedTick: 501n }, facts, at), questOffer(later, { outcome: 'success', endedTick: 500n }, facts, at)]).toEqual(['waiting', 'open']);
    expect(questOffer({ ...graph, prerequisiteQuestIds: ['x'] }, null, facts, at)).toBe('prerequisite');
    expect(questOffer({ ...graph, offerWhen: [{ timeOfDay: { fromMinute: 0, toMinute: 1 } }] }, null, facts, at)).toBe('condition');
  });
});

describe('a quest that is edited while players are in it', () => {
  const lines = [{ id: 'on', to: 'end', trigger: { kind: 'handIn' } }] as const, old = small({ goals: [kills('a', 1n)], lines });
  it('counts a new goal from now, forgets a removed one, and keeps what is done', () => {
    const w = world(); w.count('looted', '', 7n); const before = play(old, w); before.w.count('kills', 'slime'); before.look();
    const added = small({ goals: [kills('a', 1n), { id: 'b', kind: 'statistic', label: 'b', statisticKind: 'looted', subjectKind: '', count: 1n }], lines });
    const step = refreshQuest(added, before.run, w.facts, 200n);
    expect(step.run.goals.b).toEqual({ baseline: 7n }); expect(step.changes).toEqual([{ kind: 'notReady', stage: 'one' }]);
    expect(step.run.goals.a?.doneTick).toBe(101n);
    expect(Object.keys(refreshQuest(old, step.run, w.facts, 201n).run.goals)).toEqual(['a']);
  });
  it('goes on from the first stage when the only stage it knew is gone, and gets nothing twice', () => {
    const game = play(old), without = { ...old, start: 'two', onStart: [{ kind: 'giveItems', items: [{ itemKind: 'seed', count: 6 }] }], stages: [{ ...old.stages[0]!, id: 'two' }] } as QuestGraph;
    game.w.count('kills', 'slime');
    expect(questTopics(without, game.run)).toEqual(['stage']);
    const step = refreshQuest(without, game.run, game.w.facts, 200n);
    expect(step.run).toMatchObject({ stage: 'two', startedTick: 100n, goals: { a: { baseline: 1n } } }); expect(step.effects).toEqual([]);
    // A hand-in that comes before the next look is not lost, only refused.
    expect(handInQuest(without, game.run, game.w.facts, 200n)).toEqual({ ok: false, reason: 'quest_stage_missing' });
  });
  it('goes on from the last stage of its road that is still there', () => {
    const game = toTamsin(); game.choose('keep_silent'); expect(game.run.stage).toBe('hold');
    const without: QuestGraph = { ...missingPage, stages: missingPage.stages.filter(({ id }) => id !== 'hold') };
    expect(refreshQuest(without, game.run, game.w.facts, 9000n)).toMatchObject({ run: { stage: 'tamsin', road: game.run.road }, effects: [], changes: [{ kind: 'stage', from: 'hold', to: 'tamsin' }] });
  });
});

describe('safety', () => {
  it('stops after a few stages in one event and goes on with the next', () => {
    const count = MAX_QUEST_STEPS_PER_EVENT + 4, stages: QuestStage[] = Array.from({ length: count }, (_, i) => ({ id: `s${i}`, title: `${i}`, goals: [], lines: [{ id: `l${i}`, to: i + 1 < count ? `s${i + 1}` : 'end', trigger: { kind: 'when' } }] }));
    const game = play({ ...small({ goals: [], lines: [] }), start: 's0', stages });
    expect(game.run.ending).toBeUndefined(); expect(game.run.stage).toBe(`s${MAX_QUEST_STEPS_PER_EVENT}`);
    game.look(); expect(game.run.ending).toBe('end');
  });
  it('writes nothing when nothing changed', () => {
    const graph = small({ goals: [kills('a', 5n)], lines: [{ id: 'on', to: 'end', trigger: { kind: 'done' } }] }), game = play(graph); game.w.count('kills', 'slime');
    expect(refreshQuest(graph, game.run, game.w.facts, 500n).run).toBe(game.run);
  });
  it('things taken by one stage do not also count for the next', () => {
    const apple = { id: 'a', kind: 'collect', label: 'a', items: [{ itemKind: 'apple', count: 1 }] } as const, takeItems = [{ kind: 'takeItems', items: apple.items }] as const, trigger = { kind: 'done' } as const;
    const graph = { ...small({ goals: [apple], lines: [{ id: 'x', to: 'two', trigger, effects: takeItems }] }) }, game = play({ ...graph, stages: [...graph.stages, { id: 'two', title: '2', goals: [{ ...apple, id: 'b' }], lines: [{ id: 'y', to: 'end', trigger, effects: takeItems }] }] });
    game.w.items.set('apple', 1); game.look(); expect([game.run.stage, game.run.ending]).toEqual(['two', undefined]);
    game.w.items.set('apple', 1); game.look(); expect(game.run.ending).toBe('end');
  });
});

describe('conditions', () => {
  const facts: QuestFacts = {
    statistic: () => 3n, itemCount: () => 2, memory: (key) => (key === 'told' ? true : undefined), questState: () => 'active', questEnding: () => 'seal', guildMembership: (id) => (id === 'guild:mages' ? 'member' : 'none'),
    guildRankAtLeast: (_, rank) => rank === 'apprentice', guildTimesLeft: () => 2, standing: () => 170, knowsSpell: () => true, knowsRecipe: () => false, wears: () => true, bronze: 50n, skillRank: () => 2, minuteOfDay: 30, season: 'winter', weather: 'rain', moon: 'full', partySize: 2, inPlace: () => true,
  };
  it.each([
    [{ memory: { key: 'told' } }, true], [{ memory: { key: 'told', equals: false } }, false], [{ not: { memory: { key: 'x' } } }, true], [{ questState: { questId: 'q', state: 'active' } }, true], [{ questEnding: { questId: 'q', endingId: 'open' } }, false],
    [{ guild: { id: 'guild:mages', rankAtLeast: 'apprentice' } }, true], [{ guild: { id: 'guild:mages', rankAtLeast: 'magus' } }, false], [{ guild: { id: 'guild:thieves' } }, false], [{ guild: { id: 'guild:thieves', membership: 'none' } }, true],
    [{ guild: { id: 'guild:thieves', timesLeftAtLeast: 2 } }, true], [{ guild: { id: 'guild:thieves', membership: 'left', timesLeftAtLeast: 2 } }, false], [{ guild: { id: 'guild:mages', timesLeftAtMost: 1 } }, false], [{ standing: { with: 'guild:mages', atLeast: 100 } }, true], [{ standing: { with: 'guild:mages', atMost: 100 } }, false], [{ knowsSpell: 's' }, true], [{ knowsRecipe: 'r' }, false], [{ wears: 'robe' }, true], [{ hasItem: { itemKind: 'a', count: 3 } }, false],
    [{ bronzeAtLeast: 50 }, true], [{ skillRank: { skillId: 's', atLeast: 3 } }, false], [{ statisticAtLeast: { kind: 'k', value: 3 } }, true], [{ timeOfDay: { fromMinute: 1320, toMinute: 240 } }, true], [{ timeOfDay: { fromMinute: 60, toMinute: 240 } }, false],
    [{ season: 'winter' }, true], [{ weather: 'sun' }, false], [{ moon: 'full' }, true], [{ partySizeAtLeast: 3 }, false], [{ inPlace: 'place:x' }, true], [{ allOf: [{ season: 'winter' }, { weather: 'rain' }] }, true], [{ anyOf: [{ season: 'spring' }, { weather: 'rain' }] }, true],
  ] as const)('%j is %s', (condition, expected) => expect(questConditionMet(condition, facts)).toBe(expected));
  it('never takes "cannot tell" for yes, not even turned around', () => {
    const { statistic, itemCount } = world().facts, nothing = { statistic, itemCount };
    for (const condition of [{ memory: { key: 'a' } }, { guild: { id: 'g' } }, { weather: 'rain' }, { knowsSpell: 's' }, { inPlace: 'p' }] as const) {
      expect(questConditionMet(condition, nothing)).toBe(false); expect(questConditionMet({ not: condition }, nothing)).toBe(false);
      expect(questConditionMet({ anyOf: [condition, { statisticAtLeast: { kind: 'k', value: 0 } }] }, nothing)).toBe(true);
    }
  });
});
