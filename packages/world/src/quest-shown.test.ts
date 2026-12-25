vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseQuestDefinition, type ContentRegistry } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { questOwnNpcId, sealQuest } from '@orchard/sim/quest-engine';
import { awayErrand, ownCrate, ownErrand, ownHelper, ownPost } from '../../sim/src/quest-engine/shown.fixture.js';
import { acceptQuest, refreshQuests } from './quest-runs.js';
import { QuestWorld } from './quest-runs.fixture.js';
import { openOwnTalk, QUEST_OWN_MENU, questPersonSeen, questShownRows, questShownTo, questStandsFor } from './quest-shown.js';
import { chooseInQuestTalk, questTalkShown } from './quest-talk.js';

const base = bootstrapContentRegistry(), { quest, letters } = sealQuest(parseQuestDefinition(ownErrand))!;
const registry = { ...base, quests: new Map([...base.quests, [quest.id, quest]]) } as ContentRegistry;
/** Speaks with somebody of the quest's own the way the reducers do. The quest is sealed, as it is in the live content. */
class Player {
  readonly world: QuestWorld; npcId = 0n; nodeId = '';
  constructor(content = registry) {
    this.world = new QuestWorld(content);
    this.world.letters.set(letters.seal, letters.words);
    this.world.onCount = (kind, subject) => refreshQuests(this.world.ctx, this.world.services, this.world.identity, this.world.tick, { kind, subject });
  }
  get rows() { return questShownRows(this.world.ctx, this.world.services); }
  get seen() { return this.rows.map(({ name, tileX, answers }) => `${name} ${tileX}${answers ? ' (key)' : ''}`); }
  to(npcId: bigint): string | null {
    return this.world.attempt(() => { this.nodeId = openOwnTalk(this.world.ctx, this.world.services, questShownTo(this.world.ctx, this.world.services, npcId)!); this.npcId = npcId; this.world.count('quest_npc_talks', npcId.toString()); });
  }
  get page() { return questTalkShown(this.world.ctx, this.world.services, this, this.nodeId === QUEST_OWN_MENU, () => 0n).page; }
  say(label: string): string | null {
    const choice = this.page!.answers.find((answer) => answer.label === label)!.id;
    return this.world.attempt(() => { this.world.tick += 1n; this.nodeId = chooseInQuestTalk(this.world.ctx, this.world.services, this, QUEST_OWN_MENU, choice, this.world.tick).nodeId ?? 'over'; });
  }
}

describe('people and things only one player sees', () => {
  it('are sent from the moment the quest is taken, and never before', () => {
    const player = new Player();
    expect(player.rows).toEqual([]);
    acceptQuest(player.world.ctx, player.world.services, 'own_errand', 1n);
    expect(player.seen).toEqual(['A sample crate 10 (key)', 'A sample post 11']);
    expect(player.rows[0]).toEqual({ npcId: ownCrate, kind: 'thing', spaceId: 0, tileX: 10, tileY: 12, facing: 'down', name: 'A sample crate', line: 'Open the crate', look: '{"item":"item:wood"}', answers: true, glint: true, standsFor: undefined });
    // What is sent names no quest.
    expect(JSON.stringify(player.rows, (_, value: unknown) => typeof value === 'bigint' ? '' : value)).not.toContain('errand');
  });

  it('are spoken with from the first page to the end of the quest', () => {
    const player = new Player();
    acceptQuest(player.world.ctx, player.world.services, 'own_errand', 1n);
    // A thing that only stands there says nothing, and somebody of a later stage is not there yet.
    expect(player.to(ownPost)).toBe('npc_dialogue_unavailable'); expect(questShownTo(player.world.ctx, player.world.services, ownHelper)).toBeNull();
    expect(player.to(ownCrate)).toBeNull();
    expect(player.page).toMatchObject({ speaker: 'A sample crate', body: 'Sample: it is empty.', answers: [{ label: 'Sample: go on' }] });
    expect(player.say('Sample: go on')).toBeNull(); expect(player.page).toMatchObject({ body: 'Sample: somebody is coming.', answers: [] });
    expect(player.seen).toEqual(['A sample crate 14', 'Sample Helper 12 (key)', 'A sample mark 13']);

    expect(player.to(ownHelper)).toBeNull(); expect(player.page).toMatchObject({ speaker: 'Sample Helper', body: 'Sample: good day.', answers: [{ label: 'Goodbye', final: false }] });
    player.world.put('wood', 1); expect(player.page!.answers.map(({ label }) => label)).toEqual(['Give 1 Wood, 2 are needed', 'Goodbye']);
    expect(player.say('Give 1 Wood, 2 are needed')).toBeNull(); player.world.put('wood', 1); expect(player.say('Give 1 Wood')).toBeNull();
    expect(player.page!.answers.map(({ label }) => label)).toEqual(['Sample: that is all of it', 'Goodbye']);
    expect(player.say('Sample: that is all of it')).toBeNull(); expect(player.say('Sample: farewell')).toBeNull();
    // They are gone with the end of the quest, and are still heard out under their own name.
    expect(player.world.quest('own_errand')).toMatchObject({ state: 'turned_in' }); expect(player.seen).toEqual(['A sample mark 13']);
    expect(player.page).toMatchObject({ speaker: 'Sample Helper', body: 'Sample: I am off.', answers: [] });
  });

  it('are left out, and stop nothing, when the words are lost', () => {
    // A list that was read once is not read again, so this one has a seal nobody has met.
    const unknown = parseQuestDefinition(JSON.parse(JSON.stringify(quest).replaceAll(letters.seal, 'f'.repeat(16))));
    const player = new Player({ ...registry, quests: new Map([...base.quests, [unknown.id, unknown]]) } as ContentRegistry);
    acceptQuest(player.world.ctx, player.world.services, 'own_errand', 1n); expect(player.rows).toEqual([]);
  });

  it('are judged by the world itself: near enough, in the same space, not from the saddle', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), part = source.slice(source.indexOf('function ownShownWithinReach('), source.indexOf('function interactWithOwn('));
    expect(part).toContain('spaceId !== position.spaceId'); expect(part).toContain('npcWithinInteractionReach(position'); expect(part).toContain("'mounted_action_forbidden'");
    expect(source).toContain('questShownRows(view as unknown as WorldReducerContext, { registry: contentRegistry, words:');
  });
});

describe('what one player finds different', () => {
  const away = sealQuest(parseQuestDefinition(awayErrand))!, content = { ...base, quests: new Map([...base.quests, [away.quest.id, away.quest]]) } as ContentRegistry;
  const idOf = (npc: `npc:${string}`) => BigInt(base.npcs.get(npc)!.runtimeId), keeper = idOf('npc:willow_furnisher'), reader = idOf('npc:willow_resident_reader'), helper = questOwnNpcId('away_errand', 'helper');
  const begin = () => { const world = new QuestWorld(content); world.letters.set(away.letters.seal, away.letters.words); world.onCount = (kind, subject) => refreshQuests(world.ctx, world.services, world.identity, world.tick, { kind, subject }); acceptQuest(world.ctx, world.services, 'away_errand', 1n); return world; };
  const shown = (world: QuestWorld, npcId: bigint, nodeId = 'greeting') => questTalkShown(world.ctx, world.services, { npcId, nodeId }, nodeId === 'greeting', () => 0n);
  const choose = (world: QuestWorld, nodeId: string, choice: string) => { world.tick += 1n; return chooseInQuestTalk(world.ctx, world.services, { npcId: keeper, nodeId }, 'greeting', choice, world.tick).nodeId!; };

  it('is told with the talk, and only to them', () => {
    const world = begin();
    expect(questShownRows(world.ctx, world.services)).toEqual([]);
    expect(shown(world, reader)).toMatchObject({ greeting: 'Sample: have you heard?', standIn: undefined });
    expect(shown(new QuestWorld(content), reader)).toMatchObject({ greeting: undefined, standIn: undefined });
  });

  it('hears out whoever leaves, and then finds the one who does their work', () => {
    const world = begin(), speak = () => { world.count('quest_npc_talks', keeper.toString()); };
    speak(); const first = choose(world, 'greeting', shown(world, keeper).menu[0]!.id), two = choose(world, first, 'on');
    // They are gone for this player, and still say the rest under their own name.
    expect(shown(world, keeper, two)).toMatchObject({ standIn: undefined, page: { body: 'Sample: and be well.', speaker: base.npcs.get('npc:willow_furnisher')!.displayName } });
    expect(questPersonSeen(world.ctx, world.services, keeper, two).gone).toBe(false); expect(questPersonSeen(world.ctx, world.services, keeper).gone).toBe(true);
    const rows = questShownRows(world.ctx, world.services);
    expect(rows.map(({ kind, npcId, standsFor, answers }) => [kind, npcId, standsFor, answers])).toEqual([['gone', keeper, undefined, false], ['person', helper, keeper, true], ['object', questOwnNpcId('away_errand', 'lamp'), undefined, false]]);
    expect(JSON.parse(rows[2]!.look)).toEqual({ object: 'object:willow_street_lamp', lit: false, there: 'object:willow_street_lamp' });
    expect(questStandsFor(world.ctx, world.services, helper)).toBe(keeper); expect(questStandsFor(world.ctx, world.services, ownHelper)).toBeUndefined();

    // Speaking to the helper is speaking to the one who left: the quest goes on, under the helper's name.
    speak();
    const menu = shown(world, keeper);
    expect(menu).toMatchObject({ greeting: 'Sample: I keep the shop now.', standIn: 'Sample Helper', menu: [{ label: 'Sample: all is well' }] });
    const last = choose(world, 'greeting', menu.menu[0]!.id); expect(shown(world, keeper, last).page).toMatchObject({ speaker: 'Sample Helper', body: 'Sample: then all is well.' });
    choose(world, last, 'end');
    expect(world.quest('away_errand')).toMatchObject({ state: 'turned_in' }); expect(questShownRows(world.ctx, world.services).map(({ kind }) => kind)).toEqual(['gone', 'person', 'object']);
  });

  it('is judged by the world at both doors: where a talk begins, and where a shop or an answer goes on', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), part = (from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
    expect(part('function activeMerchantSession(', 'function personWithinReach(')).toContain('personWithinReach(position, npc, seen)');
    expect(part('function personWithinReach(', 'function questRequirementMatches(')).toContain("if (gone && standIn === undefined) throw new SenderError('npc_not_interactable')");
    expect(part('export const interactNpc =', 'export const chooseDialogueOption =')).toContain('personWithinReach(position, npc, seen)');
    // What the one who left tells about themselves is not offered by somebody else.
    expect(part('export const chooseDialogueOption =', 'recordPlayerStatistic(\n      ctx, ctx.sender, \'dialogue_choices\'')).toContain('!dialogueWorkChoice(definition, choice)');
  });
});
