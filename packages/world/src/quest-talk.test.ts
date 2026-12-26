vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import { calendarAtAuthorityTick, parseContentDefinition, parseQuestDefinition, type ContentRegistry } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { QUEST_WORDS_LOST, readQuestTalkNode, sealQuest } from '@orchard/sim/quest-engine';
import { sealedLetter } from '../../sim/src/quest-engine/talk.fixture.js';
import { joinPlayerGuild } from './guilds.js';
import { acceptQuest, refreshQuests } from './quest-runs.js';
import { QuestWorld } from './quest-runs.fixture.js';
import { chooseInQuestTalk, endTalksOfTheGone, keepQuestTalksOnTime, questTalkShown } from './quest-talk.js';

const base = bootstrapContentRegistry();
/** The letter goes between two people of the game, and asks for wood instead of roses. */
const [ada, bram] = [base.npcs.get('npc:bakery_baker'), base.npcs.get('npc:bakery_old_baker')];
const written = JSON.stringify(sealedLetter).replaceAll('npc:ada', ada!.id).replaceAll('npc:bram', bram!.id).replaceAll('item:rose', 'item:wood').replaceAll('item:coin', 'item:stone');
const letter = parseContentDefinition('quest', JSON.parse(written));
const registry: ContentRegistry = { ...base, quests: new Map([...base.quests, [letter.id, letter]]) } as ContentRegistry;

/** Speaks with somebody the way the reducers do. */
class Speaker {
  readonly world: QuestWorld; npcId = 0n; nodeId = '';
  constructor(content = registry) { this.world = new QuestWorld(content); this.world.onCount = (kind, subject) => refreshQuests(this.world.ctx, this.world.services, this.world.identity, this.world.tick, { kind, subject }); }
  to(npc: typeof ada): this { this.npcId = BigInt(npc!.runtimeId); this.nodeId = 'hello'; this.world.count('quest_npc_talks', this.npcId.toString()); return this; }
  get shown() { return questTalkShown(this.world.ctx, this.world.services, this, this.nodeId === 'hello', () => { throw new Error('nothing here waits for the clock'); }); }
  get menu() { return this.shown.menu.map(({ label, sign }) => sign === undefined ? label : `${label} (${sign})`); }
  get answers() { return this.shown.page?.answers.map(({ id }) => id); }
  say(choice: string): string | null {
    return this.world.attempt(() => { this.world.tick += 1n; const { nodeId } = chooseInQuestTalk(this.world.ctx, this.world.services, this, 'hello', choice, this.world.tick); this.nodeId = nodeId ?? 'over'; });
  }
  pick(label: string): string | null { return this.say(this.shown.menu.find((entry) => entry.label === label)?.id ?? 'quest/letter/ask'); }
}
const asked = (): Speaker => { const speaker = new Speaker().to(ada); speaker.pick('The Letter'); speaker.say('yes'); return speaker; };

describe('quest talk in the world', () => {
  it('stands in the menu of the person who has something to say, and nowhere else', () => {
    const speaker = new Speaker().to(ada);
    expect(speaker.menu).toEqual(['The Letter (offer)']);
    expect(speaker.to(bram).menu).toEqual([]);
    expect(speaker.pick('The Letter')).toBe('dialogue_choice_unavailable');
  });

  it('says in the offer of a trial which level the rank asks for, and what the player has', () => {
    const union = base.guilds.get('guild:farmers')!, keeper = base.npcs.get('npc:willow_storekeeper')!, speaker = new Speaker(base).to(keeper), { world } = speaker;
    joinPlayerGuild(world.ctx, base, world.identity, union.id, true);
    const row = [...world.db['player_guild']!.rows.values()][0]!; world.db['player_guild']!.id.update({ ...row, standing: union.ranks[1]!.requiredStanding } as never);
    const offer = speaker.shown.menu.find(({ id }) => id.startsWith('quest/union_first_basket/'))!;
    expect(speaker.say(offer.id)).toBeNull();
    expect(speaker.shown.page!.body).toContain(`(To be called ${union.ranks[1]!.name} you also need farming level ${union.ranks[1]!.requiredLevel}. You are at level 0.)`);
    world.experience.set('farming', 100_000_000n);
    expect(speaker.shown.page!.body).toContain('level 8. You have it.)');
    expect(speaker.say('a')).toBeNull(); expect(speaker.shown.page!.body).not.toContain('level');
  });

  it('takes the quest with an answer and goes on on the next page', () => {
    const speaker = new Speaker().to(ada);
    expect(speaker.pick('The Letter')).toBeNull();
    expect(readQuestTalkNode(speaker.nodeId)).toEqual({ questId: 'letter', talkId: 'ask', pageId: 'request' });
    expect(speaker.shown.page).toMatchObject({ speaker: ada!.displayName, body: 'Would you take this to Bram?', answers: [{ id: 'yes', tone: 'accept', final: false }, { id: 'no' }] });
    expect(speaker.shown.menu).toEqual([]);
    expect(speaker.say('yes')).toBeNull();
    expect(speaker.shown.page).toMatchObject({ body: 'Do not read it.', answers: [] });
    expect(speaker.world.quest('letter')).toMatchObject({ state: 'active' });
    expect(speaker.world.run('letter')).toMatchObject({ stage: 'bring', said: [] });
    expect(speaker.to(bram).menu).toEqual(['I have a letter (complete)']);
  });

  it('reads the same when the words are kept back, and says so when they are lost', () => {
    const whole = parseQuestDefinition({ ...letter, onStart: [{ kind: 'say', body: 'It is heavy.', tone: 'calm', durationTicks: 40 }] }), { quest, letters } = sealQuest(whole)!;
    const [spoken, sealed] = [whole, quest].map((entry) => ({ ...registry, quests: new Map([...registry.quests, [quest.id, entry]]) } as ContentRegistry));
    expect(JSON.stringify(quest)).not.toMatch(/Would you take|Do not read|I have a letter|heavy/u);
    const road = (speaker: Speaker) => {
      const seen: unknown[] = [];
      for (const [npc, ...choices] of [[ada, 'quest/letter/ask', 'yes'], [bram, 'menu', 'coins', 'sealed'], [bram]] as const) {
        speaker.to(npc); seen.push(speaker.shown);
        for (const choice of choices) { speaker.say(choice === 'menu' ? speaker.shown.menu[0]!.id : choice); seen.push(speaker.shown); }
      }
      const { stage, road: way, said } = speaker.world.run('letter')!, [thought] = [...speaker.world.db['player_thought']!.rows.values()]; return { seen, stage, way, said, thought: thought?.['body'] };
    };
    const open = road(new Speaker(spoken)), kept = new Speaker(sealed), lost = new Speaker(sealed).to(ada);
    kept.world.letters.set(letters.seal, letters.words);
    expect(road(kept)).toEqual(open); expect(open).toMatchObject({ thought: 'It is heavy.', seen: { 2: { page: { body: 'Do not read it.' } } } });
    lost.pick('The Letter'); expect(lost.shown.page).toMatchObject({ body: QUEST_WORDS_LOST, answers: [{ id: 'yes', label: QUEST_WORDS_LOST }, { id: 'no' }] });
  });

  it('gives once, keeps that through a new talk, and refuses it when there is no room', () => {
    const speaker = asked().to(bram);
    speaker.pick('I have a letter');
    speaker.world.room = 2;
    expect(speaker.say('coins')).toBe('quest_reward_inventory_full');
    expect(speaker.answers).toEqual(['coins', 'sealed', 'open']);
    speaker.world.room = Infinity;
    expect(speaker.say('coins')).toBeNull();
    expect(speaker.world.bag.get('stone')).toBe(3);
    expect(speaker.world.run('letter')).toMatchObject({ said: ['at_bram/first/coins'] });
    speaker.to(bram).pick('I have a letter');
    expect(speaker.answers).toEqual(['sealed', 'open']);
    expect(speaker.say('coins')).toBe('dialogue_choice_unavailable');
    expect(speaker.world.bag.get('stone')).toBe(3);
  });

  it('moves the quest, asks for things, and pays when they are handed over', () => {
    const speaker = asked().to(bram);
    speaker.pick('I have a letter');
    expect(speaker.shown.page?.answers.find(({ id }) => id === 'sealed')).toMatchObject({ final: true });
    expect(speaker.shown.page?.answers.find(({ id }) => id === 'open')).toMatchObject({ lacks: 'You cannot read' });
    speaker.say('sealed');
    expect(speaker.shown.page).toMatchObject({ speaker: 'Bram, quietly' });
    expect(speaker.world.run('letter')).toMatchObject({ stage: 'flowers', said: [] });
    expect(speaker.to(bram).menu).toEqual(['The Letter']);
    speaker.world.put('wood', 3); speaker.world.count('items_obtained', 'wood', 3n);
    expect(speaker.menu).toEqual(['The Letter (complete)']);
    speaker.pick('The Letter');
    expect(speaker.say('give')).toBeNull();
    expect(speaker.world.quest('letter')).toMatchObject({ state: 'turned_in' });
    expect(speaker.world.bronze).toBe(50n);
    expect(speaker.world.bag.get('wood')).toBe(0);
    expect(speaker.shown.page).toMatchObject({ body: 'Thank you.' });
    expect(speaker.say('give')).toBe('dialogue_choice_unavailable');
    expect(speaker.to(bram).menu).toEqual([]);
    expect(speaker.to(ada).menu).toEqual([]);
  });

  it('takes things in parts, as many as are carried and still needed, and stays in the menu', () => {
    const table = parseQuestDefinition({ id: 'quest:table', kind: 'quest', schemaVersion: 1, title: 'The Long Table', summary: 'Bring wood.', giver: ada!.id, start: 'bring', endings: [{ id: 'feast', outcome: 'success' }],
      stages: [{ id: 'bring', title: 'Bring it', goals: [{ id: 'wood', kind: 'give', label: 'Give 10 wood', npcs: [ada!.id], item: 'item:wood', count: 10 }], lines: [{ id: 'all', to: 'feast', trigger: { kind: 'done' } }] }] });
    const speaker = new Speaker({ ...base, quests: new Map([[table.id, table]]) } as ContentRegistry), { world } = speaker, wood = base.items.get('item:wood')!.displayName;
    acceptQuest(world.ctx, world.services, 'table', world.tick);
    expect(speaker.to(ada).menu).toEqual([]);
    world.put('wood', 4);
    expect(speaker.to(bram).menu).toEqual([]); expect(speaker.to(ada).menu).toEqual([`Give 4 ${wood}, 10 are needed (complete)`]);
    expect(speaker.pick(`Give 4 ${wood}, 10 are needed`)).toBeNull();
    expect([speaker.nodeId, world.bag.get('wood') ?? 0, speaker.menu, world.run('table')]).toMatchObject(['hello', 0, [], { stage: 'bring', ending: undefined }]);
    expect(speaker.say('quest/table/give:wood')).toBe('dialogue_choice_unavailable');
    world.put('wood', 9);
    expect(speaker.menu).toEqual([`Give 6 ${wood} (complete)`]);
    speaker.pick(`Give 6 ${wood}`);
    expect([world.bag.get('wood'), world.run('table')]).toMatchObject([3, { ending: 'feast' }]); expect(speaker.menu).toEqual([]);
  });

  it('leads back to the menu of the person', () => {
    const speaker = new Speaker().to(ada);
    speaker.pick('The Letter'); speaker.say('no');
    expect(speaker.nodeId).toBe('hello');
    expect(speaker.menu).toEqual(['The Letter (offer)']);
  });

  it('moves an open talk on when an hour or a season comes that a quest asks about, and at no other tick', () => {
    const night = parseContentDefinition('quest', { ...JSON.parse(written) as object, offerWhen: [{ timeOfDay: { fromMinute: 21 * 60, toMinute: 5 * 60 } }] });
    const at = (hour: number, minute = 0): bigint => { for (let tick = 0n; ; tick += 1n) { const time = calendarAtAuthorityTick(tick); if (time.hour === hour && time.minute >= minute) return tick; } };
    // Quests of the game that wait for an hour of their own would move the talk as well.
    const none = { ...base, quests: new Map() } as ContentRegistry, nights = { ...base, quests: new Map([[night.id, night]]) } as unknown as ContentRegistry, speaker = new Speaker().to(ada), offset = 7n;
    const talk = { identity: speaker.world.identity, npcId: speaker.npcId, nodeId: 'hello', judgedTick: at(20) - offset }, update = vi.fn((row: typeof talk) => { Object.assign(talk, row); });
    const ctx = { db: { active_dialogue: { iter: () => [{ ...talk }], identity: { update } } } } as unknown as typeof speaker.world.ctx, passes = (tick: bigint, content = nights) => keepQuestTalksOnTime(ctx, content, tick - offset, offset);
    const menu = () => questTalkShown(speaker.world.ctx, { ...speaker.world.services, registry: () => nights, calendarTick: () => talk.judgedTick + offset }, talk, true, () => talk.judgedTick).menu.map(({ label }) => label);
    passes(at(20, 30)); expect(update).not.toHaveBeenCalled(); expect(menu()).toEqual([]);
    passes(at(22), none); expect(update).not.toHaveBeenCalled();
    passes(at(22)); expect(update).toHaveBeenCalledTimes(1); expect(talk.judgedTick).toBe(at(22) - offset); expect(menu()).toEqual(['The Letter']);
    passes(at(23)); expect(update).toHaveBeenCalledTimes(1);
  });

  it('ends when the player has left the game, so that the person goes back to work', () => {
    const talks = ['here', 'gone', 'also gone'].map((name) => ({ identity: { toHexString: () => name }, npcId: 1n })), rows = new Set(talks);
    const ctx = { db: { active_dialogue: { iter: () => rows.values(), identity: { delete: (identity: (typeof talks)[number]['identity']) => rows.delete(talks.find((talk) => talk.identity === identity)!) } } } } as unknown as Parameters<typeof endTalksOfTheGone>[0];
    endTalksOfTheGone(ctx, (identity) => identity === 'here');
    expect([...rows].map(({ identity }) => identity.toHexString())).toEqual(['here']);
  });

  it('can always be left when the quest was changed in the middle of a talk', () => {
    const speaker = asked();
    speaker.nodeId = 'quest/letter/ask/gone';
    expect(speaker.shown.page).toMatchObject({ body: 'There is nothing more to say about this.', answers: [] });
  });
});
