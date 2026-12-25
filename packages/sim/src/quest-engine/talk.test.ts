import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { parseQuestDefinition, type QuestContentDefinition } from '../content/quest-definition.js';
import { checkQuestGraph } from './check.js';
import { questGraphFromContent } from './content.js';
import { refreshQuest, settleQuest, startQuest, type QuestRun, type QuestStep } from './engine.js';
import { QuestPlayer } from './play.js';
import { questBeyondToday } from './playable.js';
import { questRecordFromRun } from './record.js';
import { sealedLetter } from './talk.fixture.js';
import { answerInQuestTalk, openQuestTalks, questSignOver, questTalkNode, questTalkPage, readQuestTalkNode, type QuestTalkPlace } from './talk.js';

const ADA = 1n, BRAM = 2n;
const graphOf = (quest: QuestContentDefinition) => questGraphFromContent(parseQuestDefinition(JSON.stringify(quest)), (id) => id === 'npc:ada' ? ADA : BRAM);
const graph = graphOf(sealedLetter);

/** One player who talks with the people of a quest. */
class Talker {
  readonly player = new QuestPlayer(); run: QuestRun | null = null; tick = 1n;
  get place(): QuestTalkPlace { return { graph, run: this.run, offered: this.run === null }; }
  #take(step: QuestStep): void { this.run = settleQuest(graph, this.run, step, () => this.player.facts, this.tick, ({ run, effects }) => { this.run = run; effects.forEach((effect) => this.player.carryOut(effect)); }); }
  menu(npc: bigint) { return openQuestTalks(this.place, this.player.facts, npc).map(({ talk, label, sign }) => [talk.id, label, sign]); }
  page(talk: string, page: string) { return questTalkPage(this.place, talk, page, this.player.facts); }
  answers(talk: string, page: string) { return this.page(talk, page)!.answers.map(({ id }) => id); }
  say(talk: string, page: string, answer: string) {
    const said = answerInQuestTalk(this.place, talk, page, answer, this.player.facts, this.tick += 1n);
    if (!said.ok) return said.reason;
    if (said.accept) this.#take(startQuest(graph, this.player.facts, this.tick));
    if (said.step) this.#take(said.step);
    return said.to;
  }
}
const begun = (): Talker => { const talker = new Talker(); talker.say('ask', 'request', 'yes'); return talker; };

describe('talk that belongs to a quest', () => {
  it('offers the quest, takes it, and goes on speaking after it was taken', () => {
    const talker = new Talker();
    expect(talker.menu(ADA)).toEqual([['ask', 'The Letter', 'offer']]);
    expect(talker.menu(BRAM)).toEqual([]);
    expect(talker.say('ask', 'request', 'no')).toBe('menu');
    expect(talker.say('ask', 'request', 'yes')).toBe('thanks');
    expect(talker.run?.stage).toBe('bring');
    expect(talker.page('ask', 'thanks')).toEqual({ body: 'Do not read it.', answers: [] });
    // The offer is over; the same answer cannot be given again.
    expect(talker.answers('ask', 'request')).toEqual(['no']);
    expect(talker.say('ask', 'request', 'yes')).toBe('quest_answer_unavailable');
  });

  it('shows what the people of this stage have to say, and who waits for an answer', () => {
    const talker = begun();
    expect(talker.menu(BRAM)).toEqual([['at_bram', 'I have a letter', 'complete']]);
    expect(talker.menu(ADA)).toEqual([['at_ada', 'The Letter', undefined]]);
  });

  it('marks what cannot be changed later, and says why something cannot be said yet', () => {
    const talker = begun();
    expect(talker.page('at_bram', 'first')?.answers).toEqual([
      { id: 'coins', label: 'She said you would pay me.' }, { id: 'sealed', label: 'Here it is, unread.', final: true }, { id: 'open', label: 'I have read it.', lacks: 'You cannot read' },
    ]);
    expect(talker.say('at_bram', 'first', 'open')).toBe('quest_answer_unavailable');
    talker.player.make({ skillRank: { skillId: 'reading', atLeast: 1 } });
    expect(talker.page('at_bram', 'first')?.answers.at(-1)).toEqual({ id: 'open', label: 'I have read it.', final: true });
  });

  it('gives what an answer gives only once', () => {
    const talker = begun();
    expect(talker.say('at_bram', 'first', 'coins')).toBe('first');
    expect(talker.player.items.get('coin')).toBe(3);
    expect(talker.answers('at_bram', 'first')).toEqual(['sealed', 'open']);
    expect(talker.say('at_bram', 'first', 'coins')).toBe('quest_answer_unavailable');
    expect(talker.player.items.get('coin')).toBe(3);
  });

  it('greets some players with other words', () => {
    const talker = begun();
    talker.player.items.set('rose', 1);
    expect(talker.page('at_bram', 'first')?.body).toBe('From Ada? And a rose!');
  });

  it('moves the quest with an answer and stays on the page it leads to', () => {
    const talker = begun();
    expect(talker.say('at_bram', 'first', 'sealed')).toBe('read');
    expect(talker.run).toMatchObject({ stage: 'flowers', road: ['gave'] });
    expect(talker.page('at_bram', 'read')).toEqual({ speaker: 'Bram, quietly', body: 'So that is what she thinks.', answers: [{ id: 'bye', label: 'Goodbye.' }] });
    // Nothing on an older page can move it a second time.
    expect(talker.answers('at_bram', 'first')).toEqual([]);
  });

  it('reminds while the goals are open and takes what was asked for once they are met', () => {
    const talker = begun();
    talker.say('at_bram', 'first', 'sealed');
    expect(talker.menu(BRAM)).toEqual([['waiting', 'The Letter', undefined]]);
    expect(talker.say('roses_done', 'here', 'give')).toBe('quest_answer_unavailable');
    talker.player.items.set('rose', 4);
    expect(talker.menu(BRAM)).toEqual([['roses_done', 'The Letter', 'complete']]);
    expect(talker.say('roses_done', 'here', 'give')).toBe('gone');
    expect(talker.run?.ending).toBe('done');
    expect(talker.player.items.get('rose')).toBe(1);
    expect(questRecordFromRun(graph, talker.run!)?.state).toBe('turned_in');
    expect(talker.menu(BRAM)).toEqual([]);
    expect(talker.page('roses_done', 'gone')?.body).toBe('Thank you.');
  });

  it('hands in at the other end when the player went the other way', () => {
    const talker = begun();
    talker.player.make({ skillRank: { skillId: 'reading', atLeast: 1 } });
    expect(talker.say('at_bram', 'first', 'open')).toBeNull();
    expect(talker.menu(ADA)).toEqual([['answer_ada', 'The Letter', 'complete']]);
    talker.say('answer_ada', 'told', 'sorry');
    expect(talker.run?.ending).toBe('known');
  });

  it('names a page in one word, and reads only its own words', () => {
    expect(readQuestTalkNode(questTalkNode('letter', 'at_bram', 'first'))).toEqual({ questId: 'letter', talkId: 'at_bram', pageId: 'first' });
    expect(readQuestTalkNode(questTalkNode('letter', 'at_bram'))).toEqual({ questId: 'letter', talkId: 'at_bram' });
    for (const other of ['greeting', 'quest/', 'quest/letter', 'quest/a/b/c/d']) expect(readQuestTalkNode(other)).toBeNull();
  });
});

describe('what an author hears about a talk', () => {
  /** The quest with other words at one place, or with nothing there. */
  const changed = (path: string, value?: unknown) => {
    const copy = structuredClone(sealedLetter) as unknown, steps = path.split('.'), last = steps.pop()!, place = steps.reduce((at, step) => (at as Record<string, unknown>)[step], copy) as Record<string, unknown>;
    if (value === undefined) delete place[last]; else place[last] = value;
    return graphOf(copy as QuestContentDefinition);
  };
  const codes = (made: ReturnType<typeof graphOf>) => checkQuestGraph(made, { offeredChoices: new Set() }).map(({ code, at, talk }) => [code, at, talk].filter(Boolean).join(' '));

  it('passes when every page is reached and every answer can be given', () => {
    expect(codes(graph)).toEqual([]);
    expect(questBeyondToday(graph)).toEqual([]);
  });

  const coin = [{ kind: 'giveItems', items: [{ item: 'item:coin', count: 1 }] }];
  it.each([
    ['nobody offers a choice the stage waits for', 'stages.0.talks.0.pages.0.answers.2.pulls', undefined, 'choice_not_offered bring'],
    ['an answer pulls a line the stage does not have', 'stages.0.talks.0.pages.0.answers.2.pulls', { kind: 'handIn' }, 'choice_unknown bring at_bram'],
    ['an answer leads to a page that is gone', 'stages.0.talks.0.pages.0.answers.0.to', 'nowhere', 'missing_target bring at_bram'],
    ['no answer leads to a page', 'stages.1.talks.0.pages.1', { id: 'lost', body: 'Nobody hears this.' }, 'unreachable flowers waiting'],
    ['something is given after the quest has moved on', 'stages.0.talks.0.pages.1.answers.0.effects', coin, 'never_tried bring at_bram'],
    ['the offer takes nothing', 'offer.pages.0.answers.0.pulls', undefined, 'choice_not_offered ask'],
    ['the offer gives something before the quest has begun', 'offer.pages.0.answers.1.effects', coin, 'choice_unknown ask'],
    ['two talks have one name', 'stages.1.talks.1.id', 'waiting', 'duplicate_id waiting'],
  ])('says it when %s', (_, path, value, said) => { expect(codes(changed(path, value))).toContain(said); });

  it('needs a talk of its own at each stage that takes something, as soon as there are two', () => {
    expect(questBeyondToday(changed('stages.2.talks'))).toEqual(['handing in at more than one stage, without a talk of its own at each']);
  });

  it('does not read a page called like the menu, or a name that is no word', () => {
    expect(() => changed('stages.0.talks.0.pages.1.id', 'menu')).toThrow('is the name of the menu');
    expect(() => changed('stages.0.talks.0.id', 'a/b')).toThrow('expected slug');
    expect(() => changed('stages.0.talks.0.pages', [])).toThrow('at least one page');
  });
});

describe('the sign over a person', () => {
  const registry = bootstrapContentRegistry(), facts = new QuestPlayer().facts, none = { state: () => undefined, run: () => null, facts };

  it('is the one the game always showed for the old quests', () => {
    // The old quests are offered in the talk of a person. One with an offer of its own can move its sign to somebody else.
    const old = [...registry.quests].filter(([, { retired, offer }]) => retired !== true && offer === undefined), then = { ...registry, quests: new Map(old) } as typeof registry; expect(old).toHaveLength(10);
    const quests = old.map(([, quest]) => quest).map((quest) => questGraphFromContent(quest, (id) => BigInt(registry.npcs.get(id as 'npc:x')!.runtimeId)));
    const people = new Set([...registry.npcs.values()].map(({ runtimeId }) => BigInt(runtimeId)));
    const taken: Record<string, string>[] = [{}, ...quests.flatMap(({ id }) => ['active', 'complete', 'turned_in'].map((state) => ({ [id]: state }))), Object.fromEntries(quests.map(({ id }) => [id, 'turned_in']))];
    for (const states of taken) for (const npcId of people) {
      const mine = quests.filter(({ giverNpcId }) => giverNpcId === npcId);
      const before = mine.some(({ id }) => states[id] === 'complete') ? 'complete' : mine.some(({ id, prerequisiteQuestIds = [] }) => states[id] === undefined && prerequisiteQuestIds.every((other) => states[other] === 'turned_in')) ? 'offer' : null;
      expect(questSignOver(then, npcId, { ...none, state: (id) => states[id] })).toBe(before);
    }
  });

  it('stands over the person of the talk, not over the one who gave the quest', () => {
    const own = { npcs: new Map([['npc:ada', { runtimeId: '1' }], ['npc:bram', { runtimeId: '2' }]]), quests: new Map([[sealedLetter.id, parseQuestDefinition(JSON.stringify(sealedLetter))]]) } as unknown as Parameters<typeof questSignOver>[0];
    const over = (talker: Talker, state?: string) => [ADA, BRAM].map((npcId) => questSignOver(own, npcId, { state: () => state, run: () => talker.run, facts: talker.player.facts }));
    expect(over(new Talker())).toEqual(['offer', null]);
    const talker = begun();
    expect(over(talker, 'active')).toEqual([null, 'complete']);
    talker.say('at_bram', 'first', 'sealed');
    expect(over(talker, 'active')).toEqual([null, null]);
    talker.player.items.set('rose', 3);
    talker.run = refreshQuest(graph, talker.run!, talker.player.facts, 9n).run;
    expect(over(talker, 'complete')).toEqual([null, 'complete']);
    talker.say('roses_done', 'here', 'give');
    expect(over(talker, 'turned_in')).toEqual([null, null]);
  });
});
