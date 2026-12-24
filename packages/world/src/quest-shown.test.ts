vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseQuestDefinition, type ContentRegistry } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { sealQuest } from '@orchard/sim/quest-engine';
import { ownCrate, ownErrand, ownHelper, ownPost } from '../../sim/src/quest-engine/shown.fixture.js';
import { acceptQuest, refreshQuests } from './quest-runs.js';
import { QuestWorld } from './quest-runs.fixture.js';
import { openOwnTalk, QUEST_OWN_MENU, questShownRows, questShownTo } from './quest-shown.js';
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
    expect(player.rows[0]).toEqual({ npcId: ownCrate, kind: 'thing', spaceId: 0, tileX: 10, tileY: 12, facing: 'down', name: 'A sample crate', line: 'Open the crate', look: '{"item":"item:wood"}', answers: true, glint: true });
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

    expect(player.to(ownHelper)).toBeNull(); expect(player.page).toMatchObject({ speaker: 'Sample Helper', body: 'Sample: good day.', answers: [{ label: 'Goodbye', final: true }] });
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
