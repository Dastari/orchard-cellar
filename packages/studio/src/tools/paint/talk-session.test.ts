import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, definitionSlug, parseContentDefinition, type DialogueContentDefinition, type NpcContentDefinition, type QuestContentDefinition, type SupportedContentDefinition } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import { changeWords } from './content-session.js';
import { answersNow, answerWith, leadsTo, letterName, letterOf, movedAnswer, newAnswer, newLetter, questInTalk, talkFaults, TalkSession, talkTree, tryTalk, withAnswer, withLetter, withoutLetter, withQuest, withShopLetter } from './talk-session.js';

const DEFINITIONS = bootstrapContentDefinitions(), HEAD = createItemsContentHeadSnapshot(DEFINITIONS, 4n);
const find = <T extends SupportedContentDefinition>(id: string): T => DEFINITIONS.find(entry => entry.id === id) as T;
const BOB = find<DialogueContentDefinition>('dialogue:farmer_bob'), QUEST = 'quest:farmer_bob_fast_strawberries';
const table = () => { const model = createItemsTool({ access: 'write', kinds: ['npc', 'dialogue'], head: HEAD, history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: vi.fn(async () => undefined), restoreContentRevision: vi.fn(async () => undefined) }) }); return { model, session: new TalkSession(model, () => undefined) }; };
/** The world reads this talk in place of the one that is live. */
const readable = (talk: DialogueContentDefinition) => buildContentRegistry([...DEFINITIONS.filter(({ id }) => id !== talk.id), parseContentDefinition('dialogue', talk)].map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) }))).report.errors;

describe('a talk as letters and answers', () => {
  it('finds everybody who talks, with what they ask for', () => {
    const { session } = table(), people = session.people(), bob = session.person('npc:farmer_bob')!; expect(people.length).toBeGreaterThan(12); expect(people.every(({ mount }) => mount === undefined)).toBe(true);
    expect(session.questsOf(bob, session.talk(bob.dialogue)!).map(({ id }) => id)).toContain(QUEST);
  });
  it('says every letter once, in the order one comes to it', () => {
    const tree = talkTree(BOB); expect(tree).toHaveLength(BOB.nodes.length); expect(new Set(tree.map(({ letter }) => letter.id)).size).toBe(BOB.nodes.length); expect(tree[0]).toMatchObject({ deep: 0, letter: { id: BOB.initialNodeId } }); expect(tree.every(({ deep }) => deep !== null)).toBe(true);
    const alone = newLetter(BOB, 'Farmer Bob', 'Nobody hears this.'); expect(talkTree(alone.talk).at(-1)).toMatchObject({ deep: null, letter: { id: alone.id } });
  });
  it('writes letters and answers that the world can read, and leaves the talk it began with alone', () => {
    const was = JSON.stringify(BOB), letter = newLetter(BOB, 'Farmer Bob', 'It rains a lot.', 'Tell me of the rain!'), start = letterOf(BOB, BOB.initialNodeId)!, answer = newAnswer(letter.talk, start.id, 'Tell me of the rain!', { nextNodeId: letter.id });
    expect(letter.id).toBe('tell_me_of_the_rain'); expect(readable(answer.talk)).toEqual([]);
    // A goodbye stays the last answer.
    const choices = letterOf(answer.talk, start.id)!.choices; expect(choices.at(-1)!.id).toBe(start.choices.at(-1)!.id); expect(choices.at(-2)!.id).toBe(answer.id); expect(leadsTo(answer.talk, letter.id)).toBe(1);
    const higher = movedAnswer(answer.talk, start.id, answer.id, -1); expect(letterOf(higher, start.id)!.choices.at(-3)!.id).toBe(answer.id); expect(movedAnswer(BOB, start.id, start.choices[0]!.id, -1)).toBe(BOB);
    expect(newAnswer(answer.talk, start.id, 'Tell me of the rain!').id).toBe('tell_me_of_the_rain_2'); expect(JSON.stringify(BOB)).toBe(was);
  });
  it('ends the talk where a letter that is taken away was the next one', () => {
    const less = withoutLetter(BOB, 'about_jane'); expect(letterOf(less, 'about_jane')).toBeNull(); expect(letterOf(less, BOB.initialNodeId)!.choices.find(({ id }) => id === 'jane')!.nextNodeId).toBeNull(); expect(readable(less)).toEqual([]); expect(withoutLetter(BOB, BOB.initialNodeId)).toBe(BOB);
  });
  it('opens and closes the shop beside a letter with the window that belongs to it', () => {
    const open = withShopLetter(BOB, 'about_farm', true); expect(letterOf(open, 'about_farm')).toMatchObject({ mode: 'shop', frameId: 'frame:shop' }); expect(readable(open)).toEqual([]); expect(withShopLetter(open, 'about_farm', false)).toEqual(BOB);
  });
  it('takes a fact away from an answer without leaving an empty one', () => {
    const start = letterOf(BOB, BOB.initialNodeId)!, plain = withAnswer(BOB, start.id, start.choices[0]!.id, { quest: undefined, questMarker: undefined }), choice = letterOf(plain, start.id)!.choices[0]!; expect(Object.keys(choice).sort()).toEqual(['id', 'label', 'nextNodeId']);
  });
  it('calls a letter by its first words', () => { expect(letterName({ ...BOB.nodes[0]!, body: 'Good evening. ' })).toBe('Good evening.'); expect(letterName(BOB.nodes[0]!).length).toBeLessThan(37); expect(letterName({ ...BOB.nodes[0]!, body: ' ' })).toBe('Nothing written yet'); });
});

describe('quests in a talk', () => {
  it('writes a quest into a talk so that it can be taken, asked about and handed in', () => {
    const nell = find<NpcContentDefinition>('npc:willow_cook') ?? DEFINITIONS.find((entry): entry is NpcContentDefinition => entry.kind === 'npc' && entry.displayName === 'Nell')!, talk = find<DialogueContentDefinition>(nell.dialogue!), quest = find<QuestContentDefinition>(QUEST), made = withQuest(talk, quest, 'Nell');
    expect(questInTalk(talk, quest.id)).toEqual({ begins: false, ends: false }); expect(questInTalk(made, quest.id)).toEqual({ begins: true, ends: true }); expect(made.nodes).toHaveLength(talk.nodes.length + 4); expect(readable(made)).toEqual([]);
    let now = tryTalk(made); const say = (part: string) => { const choice = answersNow(made, now).find(({ label }) => label.includes(part)); expect(choice, part).toBeDefined(); now = answerWith(made, now, choice!.id); };
    expect(answersNow(made, now).filter(({ label }) => label.startsWith(quest.title))).toHaveLength(1);
    say('do you need help'); say('I will do it'); expect(now.quests[quest.id]).toBe('active'); say('Something else'); say('tell me again'); say('Something else');
    now = { ...now, quests: { [quest.id]: 'complete' } }; say('it is done'); expect(now.quests[quest.id]).toBe('turned_in'); say('Something else'); expect(answersNow(made, now).some(({ label }) => label.startsWith(quest.title))).toBe(false); say('Goodbye'); expect(now.letter).toBeNull();
  });
  it('shows an answer about a quest only while the quest stands that way', () => {
    const at = (requires: 'available' | 'active' | 'complete' | 'turned_in') => answersNow(BOB, tryTalk(BOB, { [QUEST]: requires })).flatMap(({ quest }) => quest?.quest === QUEST ? [quest.requires] : []); expect(at('available')).toEqual(['available']); expect(at('active')).toEqual(['active']); expect(at('complete')).toEqual(['complete']); expect(at('turned_in')).toEqual([]);
  });
});

describe('what a player would stumble over', () => {
  const bob = find<NpcContentDefinition>('npc:farmer_bob'), words = (talk: DialogueContentDefinition, person = bob) => talkFaults(talk, person, [find<QuestContentDefinition>(QUEST)]).map(({ words: said }) => said).join('\n');
  it('finds nothing in the talk that is live', () => { expect(words(BOB)).toBe(''); });
  it('names a lost letter, the same answer twice, a shop nobody opens and a quest nobody offers', () => {
    expect(words(newLetter(BOB, 'Farmer Bob', 'Nobody hears this.').talk)).toBe('Nothing leads to "Nobody hears this."'); const twice = newAnswer(BOB, 'about_jane', letterOf(BOB, 'about_jane')!.choices[0]!.label).talk; expect(words(twice)).toMatch(/^The same answer twice/u);
    const shut = BOB.nodes.reduce((talk, { id }) => withShopLetter(talk, id, false), BOB); expect(words(shut)).toMatch(/shop that no letter opens/u); expect(words(BOB, { ...bob, shop: 'shop:general_tools' })).toMatch(/another shop/u);
    const silent = { ...BOB, nodes: BOB.nodes.map(node => ({ ...node, choices: node.choices.filter(({ quest }) => quest?.quest !== QUEST) })) }; expect(words(silent)).toMatch(/is not in the talk/u);
  });
});

describe('talks and items side by side', () => {
  it('says how a talk changed by its letters', () => {
    const { session } = table(), more = newLetter(withLetter(BOB, 'about_farm', { body: 'We get up early.' }), 'Farmer Bob', 'New.').talk; expect(session.change('words', [more])).toBe(true); expect(changeWords(session.changes[0]!)).toBe('1 letter new, 1 letter changed');
    session.undo(); expect(session.changes).toHaveLength(0); expect(session.redoName).toBe('words');
  });
  it('does not take what belongs to another draft', () => { const { session } = table(); expect(session.change('price', [find('item:iron_pickaxe')])).toBe(false); expect(session.changes).toHaveLength(0); });
  it('moves on with its steps when items went live, and stops when somebody changed the same talk', () => {
    const { model, session } = table(); session.change('words', [withLetter(BOB, 'about_farm', { body: 'We get up early.' })]);
    const pick = find('item:iron_pickaxe') as SupportedContentDefinition & { kind: 'item' }, priced = DEFINITIONS.map(entry => entry.id === pick.id ? { ...pick, economy: { ...pick.economy, buy: 777 } } : entry); model.receiveHead(createItemsContentHeadSnapshot(priced, 5n)); expect(model.snapshot().conflict).not.toBeNull();
    session.follow(); expect(model.snapshot()).toMatchObject({ conflict: null, canPublish: true, baseRevision: 5n }); expect(session.undoName).toBe('words'); expect(session.changes).toHaveLength(1);
    model.receiveHead(createItemsContentHeadSnapshot(priced.map(entry => entry.id === BOB.id ? withLetter(BOB, 'about_farm', { body: 'We sleep late.' }) : entry), 6n)); session.follow(); expect(model.snapshot().conflict?.overlappingIds).toEqual([BOB.id]);
    session.onTop(true); expect(letterOf(session.talk(BOB.id)!, 'about_farm')!.body).toBe('We get up early.');
  });
});
