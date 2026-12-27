import { describe, expect, it, vi } from 'vitest';
import {
  bootstrapContentRegistry, personStopAt, planGuildRankAdvance, positionCollides, QUEST_OWN_COUNTER,
  roomPlanCollisionForSpace, runtimeMerchantOffers, TILE_SIZE_FIXED as T,
} from '@orchard/sim';
import { leavePlayerGuild, playerGuildRecords } from './guilds.js';
import { acceptQuest, countQuestWork, refreshQuests } from './quest-runs.js';
import { site } from './resident-route.js';
import { QuestWorld } from './quest-runs.fixture.js';
import { chooseInQuestTalk, questMenu } from './quest-talk.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));

const registry = bootstrapContentRegistry();
const tower = registry.guilds.get('guild:mages')!;
function visit() {
  const world = new QuestWorld(registry);
  const { ctx, services, identity } = world;
  world.onCount = (kind, subject, amount) => {
    if (kind !== QUEST_OWN_COUNTER) countQuestWork(ctx, services, identity, world.tick, kind, subject, amount);
    refreshQuests(ctx, services, identity, world.tick, { kind, subject });
  };
  const answer = (id: string, choice = 'a') => {
    const questId = `tower_${id}`;
    const npcId = BigInt(registry.npcs.get(registry.quests.get(`quest:${questId}`)!.giver)!.runtimeId);
    const entry = questMenu(ctx, services, npcId, () => world.tick).find(row => row.questId === questId)!;
    const menu = 'greeting';
    const { nodeId } = chooseInQuestTalk(ctx, services, { npcId, nodeId: menu }, menu, `quest/${questId}/${entry.talk.id}`, ++world.tick);
    return chooseInQuestTalk(ctx, services, { npcId, nodeId: nodeId! }, menu, choice, ++world.tick);
  };
  return { world, answer, membership: () => playerGuildRecords(ctx, identity)[0] };
}

describe('at the tower', () => {
  it('keeps all five speakers at clear posts through each shift and within reach across the desk', () => {
    for (const name of ['gate', 'garden', 'library', 'observatory', 'yard']) {
      const npc = registry.npcs.get(`npc:tower_${name}`)!;
      const { spaceId, tileX, tileY } = npc.home, post = site(spaceId, tileX, tileY);
      const { from, to } = npc.day!.hours!;
      for (let hour = 0; hour < 24; hour++) {
        const now = personStopAt(npc, BigInt(npc.runtimeId), BigInt(hour * 400), hour);
        expect(now, name).toMatchObject({ spaceId, act: hour >= from && hour < to ? 'work' : 'stand', stop: { tileX, tileY } });
      }
      if (spaceId === 0) continue;
      const floor = roomPlanCollisionForSpace(registry, spaceId)!;
      expect(positionCollides(post, floor), name).toBe(false);
      if (name === 'gate') {
        const visitor = site(spaceId, 22, 10);
        expect(positionCollides(visitor, floor)).toBe(false);
        expect(Math.hypot(post.x - visitor.x, post.y - visitor.y)).toBeLessThanOrEqual(3 * T);
      }
    }
  });

  it('offers ordinary tools to visitors and keeps the inner shelf for members', () => {
    expect(runtimeMerchantOffers(registry, 'tower_gate')).toContain('aether_primer');
    expect(runtimeMerchantOffers(registry, 'tower_gate', ['guild:farmers'])).not.toContain('wand_spiral');
    expect(runtimeMerchantOffers(registry, 'tower_gate', [tower.id])).toContain('wand_spiral');
  });

  it('lets a visitor wait at the oath, return, work, take the trial and keep their lessons', () => {
    const { world: w, answer, membership } = visit();
    answer('door');
    w.count('quest_npc_talks', registry.npcs.get('npc:tower_garden')!.runtimeId);
    answer('door');
    expect(w.learned).toEqual(['spell:wisp', 'spell:rain', 'spell:fire']);
    expect(membership()).toBeUndefined();
    answer('targets');
    w.count('quest_actions', 'fire_north_dummy', 3n);
    expect(w.quest('tower_targets')?.state).toBe('active');
    w.count('quest_actions', 'fire_north_target');
    w.count('quest_actions', 'fire_south_target');
    answer('targets', 'b');
    expect(membership()).toBeUndefined();
    answer('targets');
    expect(membership()).toMatchObject({ rank: 1, standing: 50 });
    leavePlayerGuild(w.ctx, w.identity, tower.id, true);
    answer('return');
    answer('return');
    expect(membership()).toMatchObject({ state: 'member', timesJoined: 2 });
    answer('shield');
    w.put('ink', 1);
    w.put('paper', 1);
    refreshQuests(w.ctx, w.services, w.identity, ++w.tick);
    answer('shield');
    expect(w.learned).toContain('spell:ward');
    for (let i = 0; i < 3; i++) {
      answer('jars');
      w.put('ember_essence', 5);
      refreshQuests(w.ctx, w.services, w.identity, ++w.tick);
      answer('jars');
      expect(() => acceptQuest(w.ctx, w.services, 'tower_jars', w.tick)).toThrow('quest_not_available');
      w.tick += 18_000n;
    }
    expect(membership()).toMatchObject({ standing: 100, dutyStandingCount: 3 });
    answer('trial');
    w.count('spells_cast', 'ward');
    expect(w.quest('tower_trial')?.state).toBe('active');
    w.stand(65514, 25 * T, 8 * T);
    w.count('spells_cast', 'ward');
    w.experience.set('magic', 10_000n);
    answer('trial');
    expect(membership()).toMatchObject({ rank: 2 });
    expect(w.bag.get('spell_pouch')).toBe(1);
    expect(planGuildRankAdvance(tower, membership(), 'magus', { skillLevel: 50, trialQuestDone: () => true }).ok).toBe(false);
    leavePlayerGuild(w.ctx, w.identity, tower.id, true);
    expect(w.learned).toContain('spell:frost_shard');
  });
});
