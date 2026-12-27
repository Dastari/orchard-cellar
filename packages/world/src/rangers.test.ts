import { describe, expect, it, vi } from 'vitest';
import {
  bootstrapContentRegistry, GUILD_REAL_DAY_MICROS, guildAttributeBonuses, placeAreas, positionCollides,
  QUEST_OWN_COUNTER, roomPlanCollisionForSpace, runtimeMerchantOffers, skillExperienceForLevel,
} from '@orchard/sim';
import { questOwnNpcId } from '@orchard/sim/quest-engine';
import { boardRows, ownBed, payFor } from './ashguard.js';
import { ownForest } from './forest-path.js';
import { joinPlayerGuild, leavePlayerGuild, playerGuildRecords } from './guilds.js';
import { QuestWorld } from './quest-runs.fixture.js';
import { acceptQuest, refreshQuests } from './quest-runs.js';
import { passQuestSecond } from './quest-steps.js';
import { chooseInQuestTalk, questMenu } from './quest-talk.js';
import { site } from './resident-route.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));

const registry = bootstrapContentRegistry(), guild = registry.guilds.get('guild:rangers')!;
const lodge = registry.spaces.get('space:wood_lodge')!.spaceId;

function visit() {
  const w = new QuestWorld(registry), { ctx, identity, services } = w;
  w.onCount = (kind, subject) => refreshQuests(ctx, services, identity, ++w.tick, { kind, subject });
  const answer = (name: string, choice = 'a') => {
    const id = 'lodge_' + name;
    const npcId = BigInt(registry.npcs.get(registry.quests.get('quest:' + id)!.giver)!.runtimeId);
    const entry = questMenu(ctx, services, npcId, () => w.tick).find(row => row.questId === id);
    expect(entry, id).toBeDefined();
    const { nodeId } = chooseInQuestTalk(ctx, services, { npcId, nodeId: 'greeting' }, 'greeting', 'quest/' + id + '/' + entry!.talk.id, ++w.tick);
    chooseInQuestTalk(ctx, services, { npcId, nodeId: nodeId! }, 'greeting', choice, ++w.tick);
  };
  const member = () => playerGuildRecords(ctx, identity).find(row => row.guildId === guild.id);
  const join = () => {
    answer('print');
    for (const name of ['anka', 'todda', 'fedorko']) w.count('quest_npc_talks', registry.npcs.get('npc:lodge_' + name)!.runtimeId);
    answer('print', 'c');
    expect(w.quest('lodge_print')?.state).not.toBe('turned_in');
    answer('print');
    expect(member()).toBeUndefined();
    answer('oath');
    answer('oath');
  };
  const order = () => {
    w.put('arrow', 12);
    answer('arrows');
    answer('arrows');
    w.tick += 18_000n;
  };
  return { w, answer, member, join, order };
}

describe('Rangers', () => {
  it('welcomes visitors at the shop and keeps the bunk and longer sight for current members', () => {
    const { w, join, member, answer } = visit();
    for (const npc of registry.npcs.values()) if (npc.home.spaceId === lodge) {
      expect(positionCollides(site(lodge, npc.home.tileX, npc.home.tileY), roomPlanCollisionForSpace(registry, lodge)!), npc.id).toBe(false);
    }
    const pos = { ...site(lodge, 6, 13), identity: w.identity } as Parameters<typeof ownBed>[2];
    expect(positionCollides(pos, roomPlanCollisionForSpace(registry, lodge)!)).toBe(false);
    const sight = () => ownForest({ sender: w.identity, db: { ...w.ctx.db, player_forest_known: { by_identity: { filter: () => [] } } } as unknown as typeof w.ctx.db })[0]!.steps;
    expect(runtimeMerchantOffers(registry, 'lodge_anka')).toContain('arrow');
    expect(runtimeMerchantOffers(registry, 'lodge_anka')).not.toContain('hearth_common_hands');
    expect(runtimeMerchantOffers(registry, 'lodge_anka', [guild.id])).toContain('hearth_common_hands');
    expect(ownBed(w.ctx, registry, pos)).toBeUndefined();
    expect(sight()).toBe(3);
    join();
    expect(ownBed(w.ctx, registry, pos)?.place).toBe(2);
    expect(sight()).toBe(9);
    expect(guildAttributeBonuses(guild, member()!)).toEqual({ dex: 1 });
    expect(() => joinPlayerGuild(w.ctx, registry, w.identity, 'guild:mages', true)).toThrow('guild_already_member');
    leavePlayerGuild(w.ctx, w.identity, guild.id, true);
    expect(ownBed(w.ctx, registry, pos)).toBeUndefined();
    expect(sight()).toBe(3);
    answer('return');
    answer('return');
    expect(member()?.state).toBe('member');
  });

  it('pays by grade and makes a lost traveller start again after a knockout', () => {
    const { w, join, member, answer } = visit();
    const desk = BigInt(registry.npcs.get(guild.board!.npc)!.runtimeId);
    const locks = () => boardRows(w.ctx, registry, desk, () => 1, () => w.tick).map(row => row.lock);
    expect(boardRows(w.ctx, registry, desk, () => 1, () => w.tick).map(row => row.amount)).toEqual([1000n, 1000n, 5000n]);
    expect(locks()).toEqual(['Scout', 'Scout', 'Tracker']);
    expect(() => acceptQuest(w.ctx, w.services, 'lodge_road', w.tick)).toThrow('quest_not_available');
    join();
    expect(locks()).toEqual([undefined, undefined, 'Tracker']);
    answer('road');
    const meet = () => w.count('quest_npc_talks', questOwnNpcId('lodge_road', 'traveller').toString());
    meet();
    expect(w.run('lodge_road')?.stage).toBe('lead');
    w.count('times_knocked_out');
    expect(w.run('lodge_road')?.stage).toBe('find');
    meet();
    w.count('quest_locations_reached', 'lodge_road:camp');
    answer('road');
    expect(w.bronze).toBe(1000n);
    expect(member()?.standing).toBe(10);
    expect([0, 2, 4, 6].map(n => payFor(guild.board!, 1000n, n))).toEqual([1000n, 500n, 250n, 100n]);
  });

  it('caps duty standing, tests the release, then restores Tracker after four separate watches', () => {
    const { w, join, member, answer, order } = visit();
    join();
    for (let i = 0; i < 11; i++) order();
    expect(w.bag.get('arrow')).toBe(0);
    expect(w.bronze).toBe(165n);
    expect(member()?.standing).toBe(100);
    w.experience.set('explorer', skillExperienceForLevel(8));
    expect(() => acceptQuest(w.ctx, w.services, 'lodge_guide', w.tick)).toThrow('quest_not_available');
    answer('trial');
    w.count('quest_locations_reached', 'lodge_trial:stone');
    w.count(QUEST_OWN_COUNTER, 'lodge_trial:basket');
    expect(w.run('lodge_trial')?.stage).toBe('lift');
    w.count(QUEST_OWN_COUNTER, 'lodge_trial:basket');
    answer('trial');
    expect(member()?.rank).toBe(2);
    expect(guildAttributeBonuses(guild, member()!)).toEqual({ dex: 1, con: 1 });
    expect(w.learned).toContain('spell:snare_trap');
    answer('guide');
    leavePlayerGuild(w.ctx, w.identity, guild.id, true);
    expect(() => acceptQuest(w.ctx, w.services, 'lodge_return', w.tick)).toThrow('quest_not_available');
    answer('watch');
    const at = placeAreas(registry)('place:moss_stone')!;
    w.stand(at.spaceId, at.x, at.y);
    for (let i = 1; i <= 4; i++) {
      expect(w.run('lodge_watch')?.stage).toBe('w' + i);
      for (let n = 0; n < 903; n++) passQuestSecond(w.ctx, w.services, w.identity, ++w.tick);
      w.nowMicros += 2n * GUILD_REAL_DAY_MICROS;
    }
    answer('watch');
    expect(member()).toMatchObject({ state: 'member', rank: 2, standing: 100 });
  });
});
