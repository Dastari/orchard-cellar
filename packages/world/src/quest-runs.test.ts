vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON, dayProgressAtClockTime, parseGuildDefinition, parseQuestDefinition, placeAreas, QUEST_OWN_COUNTER, type QuestContentDefinition } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { QUEST_CONDITIONS_TODAY, QUEST_EFFECTS_TODAY, questBeyondToday, runtimeQuestGraph, type QuestGraph } from '@orchard/sim/quest-engine';
import { abandonQuest, acceptQuest, countQuestWork, creditQuestSpeaker, openQuestGoal, ownQuestResource, questFacts, questMoment, refreshQuests, turnInQuest, visitQuestPlaces } from './quest-runs.js';
import { joinPlayerGuild } from './guilds.js';
import { QuestsBefore } from './quests-before.fixture.js';
import { QuestWorld } from './quest-runs.fixture.js';
import questsBefore from '../../sim/src/content/fixtures/quests-before-stages.json' with { type: 'json' };

const registry = bootstrapContentRegistry();
/** The quests the program before stages played, and still in the game. A quest written since then with stages, talks and scenes was never one of them; `every-quest.test.ts` plays those. */
const QUESTS = questsBefore.map(({ id }) => id).filter((id) => registry.quests.get(id as never)?.retired !== true).map((id) => id.slice('quest:'.length));
const graphOf = (quest: string): QuestGraph => runtimeQuestGraph(registry, quest)!;

/** The old program knew no quest that asks who one is before it is offered. Those of a guild are played through below. */
const ASKED = [...registry.quests.values()].filter(({ retired, offerWhen }) => retired !== true && offerWhen !== undefined).map(({ id }) => id.slice('quest:'.length));

/** The same keys pressed in the world of today. */
class QuestsNow {
  constructor(readonly w: QuestWorld) { w.onCount = (kind, subject) => refreshQuests(w.ctx, w.services, w.identity, w.tick, { kind, subject }); }
  refresh(): void { refreshQuests(this.w.ctx, this.w.services, this.w.identity, this.w.tick); }
  accept(quest: string): void { acceptQuest(this.w.ctx, this.w.services, quest, this.w.tick); }
  credit(quest: string, npcId: bigint): void { creditQuestSpeaker(this.w.ctx, this.w.services, quest, npcId, this.w.tick); }
  turnIn(quest: string): void { turnInQuest(this.w.ctx, this.w.services, quest, this.w.tick); }
  abandon(quest: string): void { abandonQuest(this.w.ctx, this.w.services, quest, this.w.tick); }
  places(from?: { readonly spaceId: number; readonly x: number; readonly y: number }): void { visitQuestPlaces(this.w.ctx, this.w.services, this.w.db['player_position']!.identity.find(this.w.me) as never, this.w.tick, from); }
  water(crop: string): void { questMoment(this.w.ctx, this.w.services, 'water_crop', crop, this.w.tick); }
  ownResource(id: bigint) { return ownQuestResource(this.w.ctx, this.w.services, this.w.identity, id); }
}
type Keys = Omit<QuestsNow, 'w'>;

function dice(seed: number): (below: number) => number {
  let state = seed;
  return (below) => { state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0; return (state >>> 8) % below; };
}

/** Something that could happen in a life with these quests, chosen by the dice. The same thing is done in both worlds. */
function happening(quests: readonly string[], roll: (below: number) => number): (w: QuestWorld, keys: Keys) => unknown {
  const quest = quests[roll(quests.length)]!, graph = graphOf(quest), goals = graph.stages.flatMap((stage) => stage.goals), goal = goals[roll(goals.length)]!, luck = roll(20), amount = 1 + roll(6);
  if (luck < 3) return (_w, keys) => keys.accept(quest);
  if (luck < 5) return (_w, keys) => { keys.accept(quest); keys.credit(quest, graph.giverNpcId); };
  if (luck < 9) return (_w, keys) => keys.turnIn(quest);
  if (luck === 9) return (_w, keys) => keys.abandon(quest);
  if (luck === 10) return (_w, keys) => keys.refresh();
  if (luck === 11) return (_w, keys) => { keys.water('strawberry'); keys.water('wheat'); };
  if (luck === 12) { const room = roll(2) === 0 ? 3 : 10_000; return (w) => { w.room = room; }; }
  switch (goal.kind) {
    case 'talk': { const npc = goal.npcIds[roll(goal.npcIds.length)]!.toString(); return (w) => w.count('quest_npc_talks', npc); }
    case 'action': return (w) => w.count('quest_actions', goal.actionKind, BigInt(amount));
    case 'statistic': return (w, keys) => { w.count(goal.statisticKind, goal.subjectKind, BigInt(amount)); return goal.ownResource && keys.ownResource(goal.ownResource.resourceId); };
    case 'collect': { const item = goal.items[roll(goal.items.length)]!, gives = roll(4) !== 0; return (w, keys) => { if (gives) w.put(item.itemKind, amount); else w.take(item.itemKind, 1); keys.refresh(); }; }
    case 'location': { const away = roll(3) === 0; return (w, keys) => { w.stand(goal.spaceId, away ? goal.x + goal.radiusFixed * 3 : goal.x, goal.y); keys.places(); }; }
    case 'equipment': { const worn = roll(3) === 0 ? 0 : 1; return (w, keys) => { w.worn[goal.category] = worn; keys.refresh(); }; }
    case 'furnishing': { const has = roll(3) === 0 ? 0 : 1; return (w, keys) => { w.furniture.set(goal.category, has); keys.refresh(); }; }
    default: throw new Error(`no quest of today has a goal of the kind ${goal.kind}`);
  }
}

describe('the server plays the quests of today as it did before', () => {
  it('compares every quest there was, and each is still there', () => { expect(questsBefore.filter(({ id }) => !registry.quests.has(id as never))).toEqual([]); expect(QUESTS.length).toBeGreaterThanOrEqual(10); });
  it.each(QUESTS)('%s: 40 lives, every row, item, coin and message the same', (quest) => {
    const quests: string[] = [], add = (id: string): void => { graphOf(id).prerequisiteQuestIds?.forEach(add); if (!quests.includes(id)) quests.push(id); };
    add(quest);
    let won = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const before = new QuestWorld(registry), now = new QuestWorld(registry), old = new QuestsBefore(before), keys = new QuestsNow(now), roll = dice(seed * 7919);
      for (let step = 0; step < 160; step += 1) {
        const happens = happening(quests, roll);
        before.tick += 7n; now.tick += 7n;
        let a: unknown, b: unknown;
        const refusedBefore = before.attempt(() => { a = happens(before, old); }), refusedNow = now.attempt(() => { b = happens(now, keys); });
        expect(refusedNow, `life ${seed}, step ${step}`).toBe(refusedBefore);
        expect(b).toEqual(a);
        expect(now.seen(), `life ${seed}, step ${step}`).toEqual(before.seen());
      }
      if (now.quest(quest)?.['state'] === 'turned_in') won += 1;
    }
    expect(won, 'some lives finish the quest').toBeGreaterThan(0);
  });

  it('goes on with a quest that was taken, met or handed in before there were stages', () => {
    for (const quest of QUESTS) for (let seed = 1; seed <= 12; seed += 1) {
      const quests = [...new Set([...graphOf(quest).prerequisiteQuestIds ?? [], quest])];
      const before = new QuestWorld(registry), now = new QuestWorld(registry), old = new QuestsBefore(before), keys = new QuestsNow(now), roll = dice(seed * 104_729);
      // Both begin in the old world; the second one gets the new program half-way, with nothing but the old rows.
      const start = new QuestsBefore(now);
      for (let step = 0; step < 120; step += 1) {
        const happens = happening(quests, roll), hand: Keys = step < 50 ? start : keys;
        if (step === 50) { now.onCount = (kind, subject) => refreshQuests(now.ctx, now.services, now.identity, now.tick, { kind, subject }); expect(now.db['player_quest_run']!.rows.size).toBe(0); }
        before.tick += 7n; now.tick += 7n;
        expect(now.attempt(() => { happens(now, hand); })).toBe(before.attempt(() => { happens(before, old); }));
        expect(now.seen(), `${quest}, life ${seed}, step ${step}`).toEqual(before.seen());
      }
    }
  });

  it('can go back: the old program goes on from the rows the new one wrote', () => {
    for (const quest of QUESTS) for (let seed = 1; seed <= 12; seed += 1) {
      const before = new QuestWorld(registry), now = new QuestWorld(registry), old = new QuestsBefore(before), keys = new QuestsNow(now), roll = dice(seed * 15_485_863);
      let hand: Keys = keys;
      for (let step = 0; step < 150; step += 1) {
        // New, old, and new again: rows the old program has moved on count more than the stage kept from before.
        if (step === 50) hand = new QuestsBefore(now);
        if (step === 100) hand = new QuestsNow(now);
        const happens = happening([quest, ...graphOf(quest).prerequisiteQuestIds ?? []], roll);
        before.tick += 7n; now.tick += 7n;
        expect(now.attempt(() => { happens(now, hand); })).toBe(before.attempt(() => { happens(before, old); }));
        expect(now.seen(), `${quest}, life ${seed}, step ${step}`).toEqual(before.seen());
      }
    }
  });
});

/** Three stages: speak, carry a lamp to the harbour, hand in. Whoever is seen on the way has lost. */
const LAMP: QuestContentDefinition = {
  id: 'quest:test_lamp', schemaVersion: 1, kind: 'quest', title: 'The Lamp', summary: 'Bring it there.', giver: [...registry.npcs.keys()][0]! as `npc:${string}`, start: 'ask',
  stages: [
    { id: 'ask', goals: [{ id: 'ring', kind: 'action', label: 'Ring', actionKind: 'ring', count: 1 }], lines: [{ id: 'rang', to: 'carry', trigger: { kind: 'done' }, effects: [{ kind: 'giveItems', items: [{ item: 'item:lantern', count: 2 }] }] }] },
    { id: 'carry', title: 'Carry', goals: [{ id: 'there', kind: 'location', label: 'There', spaceId: 0, x: 5_000, y: 5_000, radiusFixed: 100 }, { id: 'light', kind: 'collect', label: 'Lamps', items: [{ item: 'item:lantern', count: 2 }] }], lines: [
      { id: 'seen', to: 'lost', trigger: { kind: 'event', counter: { statisticKind: 'quest_actions', subjectKind: 'seen' }, count: 1 } },
      { id: 'give', to: 'won', trigger: { kind: 'handIn' }, effects: [{ kind: 'takeItems', items: [{ item: 'item:lantern', count: 2 }] }] },
    ] },
  ],
  endings: [
    { id: 'won', title: 'Won', outcome: 'success', reward: { bronze: 70, experience: [{ skill: 'explorer', amount: 5 }], items: [] }, effects: [{ kind: 'learnRecipe', recipe: 'recipe:lamp' }] },
    { id: 'lost', title: 'Lost', outcome: 'failure', effects: [{ kind: 'removeQuestItems', items: [{ item: 'item:lantern', count: 2 }] }] },
  ],
};
const lamps = { ...registry, quests: new Map([...registry.quests, [LAMP.id, LAMP]]) } as typeof registry;
const world = () => { const w = new QuestWorld(lamps); return { w, keys: new QuestsNow(w) }; };

describe('the quests of the Farmers\u2019 Union', () => {
  it('come one after the other, however much standing there is', () => {
    const w = new QuestWorld(registry), keys = new QuestsNow(w), union = registry.guilds.get('guild:farmers')!;
    joinPlayerGuild(w.ctx, registry, w.identity, union.id, true);
    const row = [...w.db['player_guild']!.rows.values()][0]!;
    w.db['player_guild']!.id.update({ ...row, standing: 5_000 } as never);
    // Two of them open at once would stand there with the same words, and the later one could not be handed in.
    expect(['union_first_basket', 'union_full_pantry', 'union_long_table', 'union_from_far_fields'].filter((quest) => w.attempt(() => keys.accept(quest)) === null)).toEqual(['union_first_basket']);
  });
  it('are for members of enough standing, and each one gives the next rank', () => {
    const road = ['union_first_basket', 'union_full_pantry', 'union_long_table', 'union_from_far_fields'], w = new QuestWorld(registry), keys = new QuestsNow(w), union = registry.guilds.get('guild:farmers')!;
    expect(ASKED.filter((quest) => quest.startsWith('union_')).sort()).toEqual([...road].sort());
    for (const quest of road) expect(w.attempt(() => keys.accept(quest)), quest).toBe('quest_not_available');
    joinPlayerGuild(w.ctx, registry, w.identity, union.id, true); w.experience.set('farming', 100_000_000n);
    road.forEach((quest, index) => {
      const need = graphOf(quest).stages[0]!.goals.flatMap((goal) => goal.kind === 'collect' ? goal.items : []), standing = [100, 400, 900, 1_600][index]!;
      expect(w.attempt(() => keys.accept(quest)), quest).toBe('quest_not_available');
      const row = [...w.db['player_guild']!.rows.values()][0]!;
      w.db['player_guild']!.id.update({ ...row, standing } as never);
      expect(w.attempt(() => keys.accept(quest)), quest).toBeNull();
      expect(w.attempt(() => keys.turnIn(quest)), quest).toBe('quest_objectives_incomplete');
      for (const { itemKind, count } of need) w.put(itemKind, count);
      keys.refresh();
      expect(w.attempt(() => keys.turnIn(quest)), quest).toBeNull();
      expect(w.quest(quest)).toMatchObject({ state: 'turned_in' });
      if (index === 0) expect(w.learned).toContain('recipe:furniture_store_sacks');
      expect(need.map(({ itemKind }) => w.bag.get(itemKind))).toEqual(need.map(() => 0));
      expect([...w.db['player_guild']!.rows.values()][0]).toMatchObject({ rank: index + 2 });
    });
  });
});

describe('what is new on the server', () => {
  it('is a quest the game can play', () => {
    expect(parseQuestDefinition(JSON.parse(JSON.stringify(LAMP)) as never)).toEqual(LAMP);
    expect(questBeyondToday(runtimeQuestGraph(lamps, 'test_lamp')!)).toEqual([]);
  });

  it('goes from stage to stage, keeps the older rows true and pays at the end', () => {
    const { w, keys } = world();
    keys.accept('test_lamp');
    w.count('quest_actions', 'ring');
    expect(w.run('test_lamp')).toMatchObject({ stage: 'carry', road: ['rang'], run: 1 });
    expect(w.quest('test_lamp')).toMatchObject({ state: 'active', acceptedTick: 100n });
    expect(w.db['player_quest_baseline']!.by_identity.filter(w.me).map((row) => row['objectiveId'])).toEqual(['there', 'light']);
    expect(w.bag.get('lantern')).toBe(2);
    expect(w.attempt(() => keys.turnIn('test_lamp'))).toBe('quest_objectives_incomplete');
    w.stand(0, 5_000, 5_000); keys.places();
    expect(w.quest('test_lamp')).toMatchObject({ state: 'complete', completedTick: 100n });
    w.bag.set('lantern', 1); keys.refresh();
    expect(w.quest('test_lamp')).toMatchObject({ state: 'active', completedTick: undefined });
    w.bag.set('lantern', 2); w.tick = 140n; keys.refresh(); keys.turnIn('test_lamp');
    expect(w.quest('test_lamp')).toMatchObject({ state: 'turned_in', completedTick: 140n, turnedInTick: 140n });
    expect(w.run('test_lamp')).toMatchObject({ ending: 'won', road: ['rang', 'give'] });
    expect([w.bronze, w.bag.get('lantern'), w.experience.get('explorer'), w.learned]).toEqual([70n, 0, 5n, ['recipe:lamp']]);
    expect(w.events).toEqual(['test_lamp: available > active', 'test_lamp: active > complete', 'test_lamp: complete > active', 'test_lamp: active > complete', 'test_lamp: complete > turned_in']);
    expect(w.statistics.get('quests_completed:test_lamp')).toBe(1n);
    expect(w.attempt(() => keys.accept('test_lamp'))).toBe('quest_not_available');
  });

  it('counts a place the player already stands in when the stage begins', () => {
    const { w, keys } = world();
    w.stand(0, 5_000, 5_000);
    keys.accept('test_lamp'); w.count('quest_actions', 'ring');
    expect(w.quest('test_lamp')).toMatchObject({ state: 'complete' });
  });

  it('never refuses what happens by itself: a full bag keeps the lamps for later', () => {
    const { w, keys } = world();
    w.room = 1;
    keys.accept('test_lamp');
    expect(() => w.count('quest_actions', 'ring')).not.toThrow();
    expect(w.run('test_lamp')).toMatchObject({ stage: 'carry' });
    expect(w.kept).toEqual(['2 lantern']);
  });

  it('can be lost, leaves nothing behind but its ending, and can be taken again', () => {
    const { w, keys } = world();
    keys.accept('test_lamp'); w.count('quest_actions', 'ring'); w.count('quest_actions', 'seen');
    expect(w.quest('test_lamp')).toBeNull();
    expect(w.run('test_lamp')).toMatchObject({ ending: 'lost' });
    expect(w.db['player_quest_baseline']!.rows.size + w.db['player_quest_reach_presence']!.rows.size).toBe(0);
    expect([w.bag.get('lantern'), w.bronze, w.statistics.has('quests_completed:test_lamp')]).toEqual([0, 0n, false]);
    expect(questFacts(w.ctx, w.services, w.identity).questEnding!('test_lamp')).toBe('lost');
    keys.accept('test_lamp');
    expect(w.run('test_lamp')).toMatchObject({ run: 2, stage: 'ask', road: [], ending: undefined });
    w.count('quest_actions', 'ring');
    expect(w.run('test_lamp'), 'being seen the first time does not count again').toMatchObject({ stage: 'carry' });
  });

  it('reads only what a count can change', () => {
    const { w, keys } = world();
    let looked = 0;
    const services = { ...w.services, statisticValue: (...args: Parameters<typeof w.services.statisticValue>) => { looked += 1; return w.services.statisticValue(...args); } };
    keys.accept('test_lamp');
    refreshQuests(w.ctx, services, w.identity, w.tick, { kind: 'tiles_walked', subject: '' });
    expect(looked).toBe(0);
    refreshQuests(w.ctx, services, w.identity, w.tick, { kind: 'quest_actions', subject: 'ring' });
    expect(looked).toBeGreaterThan(0);
  });

  it('knows named places: a goal that leads to one, and a way that is open while they stay', () => {
    const guard = parseQuestDefinition({ ...LAMP, id: 'quest:test_guard', onStart: [], start: 'go', endings: [{ id: 'won', outcome: 'success' }, { id: 'lost', outcome: 'failure' }], stages: [
      { id: 'go', title: 'Go', goals: [{ id: 'there', kind: 'location', label: 'Go to the farm', place: 'place:bob_farm' }], lines: [{ id: 'came', to: 'guard', trigger: { kind: 'done' } }] },
      { id: 'guard', title: 'Stay', goals: [], lines: [{ id: 'left', to: 'lost', trigger: { kind: 'when' }, conditions: [{ not: { inPlace: 'place:bob_farm' } }] }, { id: 'stayed', to: 'won', trigger: { kind: 'event', counter: { statisticKind: 'quest_actions', subjectKind: 'morning' }, count: 1 } }] },
    ] });
    const guards = { ...registry, quests: new Map([[guard.id, guard]]) } as typeof registry, farm = placeAreas(registry)('place:bob_farm')!, away = { spaceId: 0, x: farm.x + farm.radiusFixed + 1, y: farm.y }, step = farm.radiusFixed - 1;
    const walk = (): { w: QuestWorld; to: (x: number) => void } => { const w = new QuestWorld(guards), keys = new QuestsNow(w); keys.accept('test_guard'); w.stand(0, away.x, away.y); return { w, to: (x) => { const was = w.db['player_position']!.identity.find(w.me) as never; w.stand(0, x, farm.y); keys.places(was); } }; };
    expect(questBeyondToday(runtimeQuestGraph(guards, 'test_guard')!)).toEqual([]);
    const leaves = walk(); leaves.to(farm.x); expect(leaves.w.run('test_guard')).toMatchObject({ stage: 'guard', ending: undefined });
    leaves.to(farm.x + step); expect(leaves.w.run('test_guard')).toMatchObject({ stage: 'guard', ending: undefined });
    leaves.to(away.x); expect(leaves.w.run('test_guard')).toMatchObject({ ending: 'lost', road: ['came', 'left'] });
    const stays = walk(); stays.to(farm.x); stays.w.count('quest_actions', 'morning'); expect(stays.w.run('test_guard')).toMatchObject({ ending: 'won' });
  });

  it('counts work for one goal alone: at its place, with anything, and only while the goal is open', () => {
    const cold = parseQuestDefinition({ ...LAMP, id: 'quest:test_cold', onStart: [], start: 'cast', endings: [{ id: 'won', outcome: 'success' }], stages: [
      { id: 'cast', title: 'Cast', goals: [
        { id: 'warm', kind: 'statistic', label: 'Cast any spell at the farm', statisticKind: 'spells_cast', subjectKind: '', anySubject: true, count: 2, place: 'place:bob_farm' },
        { id: 'slimes', kind: 'statistic', label: 'Defeat slimes at the farm', statisticKind: 'enemies_defeated', subjectKind: 'ember_slime', count: 3, place: 'place:bob_farm' },
      ], lines: [{ id: 'done', to: 'won', trigger: { kind: 'done' } }] },
    ] });
    const w = new QuestWorld({ ...registry, quests: new Map([[cold.id, cold]]) } as typeof registry), keys = new QuestsNow(w), farm = placeAreas(registry)('place:bob_farm')!;
    w.onCount = (kind, subject, amount) => { if (kind !== QUEST_OWN_COUNTER) countQuestWork(w.ctx, w.services, w.identity, w.tick, kind, subject, amount); refreshQuests(w.ctx, w.services, w.identity, w.tick, { kind, subject }); };
    const counted = (goal: string) => w.statistics.get(`${QUEST_OWN_COUNTER}:test_cold:${goal}`);
    w.stand(0, farm.x, farm.y); w.count('spells_cast', 'fire'); expect(counted('warm')).toBeUndefined();
    keys.accept('test_cold'); expect(questBeyondToday(runtimeQuestGraph(w.registry, 'test_cold')!)).toEqual([]);
    w.stand(0, farm.x + farm.radiusFixed * 2, farm.y); w.count('spells_cast', 'fire'); w.count('enemies_defeated', 'ember_slime', 9n); expect([counted('warm'), counted('slimes')]).toEqual([undefined, undefined]);
    w.stand(0, farm.x, farm.y); w.count('spells_cast', 'fire'); w.count('spells_cast', 'rain'); w.count('enemies_defeated', 'cinder_skull', 5n); w.count('enemies_defeated', 'ember_slime', 2n);
    expect([counted('warm'), counted('slimes'), w.run('test_cold')]).toMatchObject([2n, 2n, { stage: 'cast', ending: undefined }]);
    w.count('enemies_defeated', 'ember_slime'); expect(w.run('test_cold')).toMatchObject({ ending: 'won' });
    w.count('enemies_defeated', 'ember_slime'); expect(counted('slimes')).toBe(3n);
  });

  it('counts anew when the next stage asks for the same work under the same name', () => {
    const ten = { id: 'crops', kind: 'statistic', label: 'Harvest', statisticKind: 'crops_harvested', subjectKind: '', anySubject: true, count: 10 };
    const twice = parseQuestDefinition({ ...LAMP, id: 'quest:test_twice', onStart: [], start: 'one', endings: [{ id: 'won', outcome: 'success' }], stages: [
      { id: 'one', title: 'One', goals: [ten], lines: [{ id: 'on', to: 'two', trigger: { kind: 'done' } }] }, { id: 'two', title: 'Two', goals: [ten], lines: [{ id: 'done', to: 'won', trigger: { kind: 'done' } }] },
    ] });
    const w = new QuestWorld({ ...registry, quests: new Map([[twice.id, twice]]) } as typeof registry), keys = new QuestsNow(w);
    w.onCount = (kind, subject, amount) => { if (kind !== QUEST_OWN_COUNTER) countQuestWork(w.ctx, w.services, w.identity, w.tick, kind, subject, amount); refreshQuests(w.ctx, w.services, w.identity, w.tick, { kind, subject }); };
    keys.accept('test_twice'); w.count('crops_harvested', 'corn', 9n); expect(w.run('test_twice')).toMatchObject({ stage: 'one' });
    // What is over in the first ten does not help with the second.
    w.count('crops_harvested', 'beets', 4n); expect(w.run('test_twice')).toMatchObject({ stage: 'two', ending: undefined });
    w.count('crops_harvested', 'corn', 9n); expect(w.run('test_twice')).toMatchObject({ stage: 'two', ending: undefined });
    w.count('crops_harvested', 'corn'); expect(w.run('test_twice')).toMatchObject({ ending: 'won' });
  });

  it('opens only the goals of the stage the player is in', () => {
    const { w, keys } = world(), goal = (id: string) => openQuestGoal(w.ctx, w.services, w.identity, 'test_lamp', id)?.id;
    keys.accept('test_lamp');
    expect([goal('ring'), goal('light')]).toEqual(['ring', undefined]);
    w.count('quest_actions', 'ring');
    expect([goal('ring'), goal('light')]).toEqual([undefined, 'light']);
  });

  it('totals item counters for this player only when no item was named', () => {
    const { w } = world();
    const filter = vi.fn(() => [
      { statisticKind: 'food_cooked', subjectKind: 'cooked_beef', value: 2n },
      { statisticKind: 'food_cooked', subjectKind: 'cooked_fish', value: 3n },
      { statisticKind: 'items_obtained', subjectKind: 'cooked_beef', value: 9n },
    ]);
    Object.assign(w.ctx.db, { player_statistic: { by_identity: { filter } } });
    w.statistics.set('food_cooked:cooked_beef', 2n);
    const facts = questFacts(w.ctx, w.services, w.identity);
    expect(facts.statistic('food_cooked', '')).toBe(5n);
    expect(facts.statistic('food_cooked', 'cooked_beef')).toBe(2n);
    expect(facts.statistic('time_played', '')).toBe(0n);
    expect(filter).toHaveBeenCalledExactlyOnceWith(w.identity);
  });

  it('reads the same time of day and season as the clock on the screen', () => {
    const { w } = world(), at = (day: number, hour: number, minute: number) => questFacts(w.ctx, { ...w.services, calendarTick: () => BigInt(Math.round((day + dayProgressAtClockTime(hour, minute)) * AUTHORITY_TICKS_PER_DAY)) }, w.identity);
    expect([at(3, 6, 0).minuteOfDay, at(3, 12, 0).minuteOfDay, at(3, 22, 30).minuteOfDay]).toEqual([360, 720, 22 * 60 + 30]);
    expect([at(0, 12, 0).season, at(DAYS_PER_SEASON, 12, 0).season]).toEqual(['spring', 'summer']);
  });

  it('knows a fact for every condition, and does every effect, that the content may use', () => {
    const { w } = world(), facts = questFacts(w.ctx, w.services, w.identity) as unknown as Record<string, unknown>, warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fact: Record<string, string> = {
      questState: 'questState', questEnding: 'questEnding', hasItem: 'itemCount', bronzeAtLeast: 'bronze', skillRank: 'skillRank',
      statisticAtLeast: 'statistic', knowsSpell: 'knowsSpell', knowsRecipe: 'knowsRecipe', timeOfDay: 'minuteOfDay', season: 'season', inPlace: 'inPlace',
      guild: 'guildMembership', noGuild: 'inAnyGuild', standing: 'standing', storeHolds: 'storeHolds',
    };
    for (const [word, today] of Object.entries(QUEST_CONDITIONS_TODAY)) if (today && !['allOf', 'anyOf', 'not'].includes(word)) expect(facts[fact[word]!], word).toBeDefined();
    const guild = parseGuildDefinition({
      id: 'guild:test_all', kind: 'guild', schemaVersion: 1, displayName: 'Test All', attributes: ['con'], skillTrack: 'farming',
      ranks: [
        { id: 'r1', name: 'One', requiredLevel: 0, requiredStanding: 0 },
        { id: 'r2', name: 'Two', requiredLevel: 0, requiredStanding: 0, trialQuest: 'quest:test_all_t2' },
        { id: 'r3', name: 'Three', requiredLevel: 0, requiredStanding: 0, trialQuest: 'quest:test_all_t3' },
        { id: 'r4', name: 'Four', requiredLevel: 0, requiredStanding: 0, trialQuest: 'quest:test_all_t4' },
        { id: 'r5', name: 'Five', requiredLevel: 0, requiredStanding: 0, trialQuest: 'quest:test_all_t5' },
      ],
      reentry: { rankOneFree: true, priceKind: 'none', amountsByRank: [0, 0, 0, 0, 0] },
    });
    const effects: Record<string, unknown> = {
      giveItems: { items: [{ item: 'item:bread', count: 1 }] }, takeItems: { items: [{ item: 'item:bread', count: 1 }] }, removeQuestItems: { items: [{ item: 'item:bread', count: 1 }] },
      placeSurfaceItem: { goal: 'ring', surfaceId: '1', slot: 0, item: 'item:bread' }, reward: { reward: { bronze: 1, experience: [], items: [] } }, say: { body: 'Oh.', tone: 'thought', durationTicks: 20 },
      learnSpell: { spell: 'spell:spark' }, learnRecipe: { recipe: 'recipe:bread' }, learnMixture: { mixture: 'mana' },
      joinGuild: { guild: guild.id }, changeStanding: { with: guild.id, amount: 10 }, setGuildRank: { guild: guild.id, rank: 'r2' },
      finishGuild: { guild: guild.id }, leaveGuild: { guild: guild.id },
    };
    const today = Object.entries(QUEST_EFFECTS_TODAY).filter(([, can]) => can).map(([kind]) => kind);
    expect(Object.keys(effects).sort()).toEqual([...today].sort());
    const order = ['giveItems', 'takeItems', 'removeQuestItems', 'placeSurfaceItem', 'reward', 'say', 'learnSpell', 'learnRecipe', 'learnMixture', 'joinGuild', 'changeStanding', 'setGuildRank', 'leaveGuild'];
    const quest = { ...LAMP, id: 'quest:test_all', onStart: order.map((kind) => ({ kind, ...effects[kind] as object })) } as unknown as QuestContentDefinition;
    const all = new QuestWorld({ ...registry, guilds: new Map([[guild.id, guild]]), quests: new Map([[quest.id, quest]]) } as typeof registry);
    all.db['player_quest']!.insert({ id: JSON.stringify(['me', 'test_all_t2']), identity: all.me, questId: 'test_all_t2', state: 'turned_in', acceptedTick: 1n, pinned: false });
    new QuestsNow(all).accept('test_all');
    expect(warned).not.toHaveBeenCalled();
    expect([all.bronze, all.learned, all.db['quest_world_item']!.rows.size, all.db['player_thought']!.rows.size]).toEqual([1n, ['spell:spark', 'recipe:bread', 'mana'], 1, 1]);
    expect(all.db['player_guild']!.id.find(JSON.stringify(['me', guild.id]))).toMatchObject({ state: 'left', rank: 2, standing: 10 });
    warned.mockRestore();
  });
});
