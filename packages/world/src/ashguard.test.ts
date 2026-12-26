import { Identity } from 'spacetimedb';
import { characterOf } from './account-characters.js';
import { describe, expect, it, vi } from 'vitest';
import {
  bootstrapContentRegistry, GUILD_REAL_DAY_MICROS, mayBeThere, privateAreasAt, welcomeTo, positionCollides, QUEST_OWN_COUNTER, roomPlanCollisionForSpace,
  runtimeMerchantOffers, TILE_SIZE_FIXED as T,
} from '@orchard/sim';
import { ASHGUARD, boardRows, contractDay, contractRefusal, drillSecond, drillStrike, payContract, payFor, ownBed } from './ashguard.js';
import { joinPlayerGuild, leavePlayerGuild, playerGuildRecords } from './guilds.js';
import { acceptQuest, countQuestWork, questFacts, refreshQuests } from './quest-runs.js';
import { QuestWorld } from './quest-runs.fixture.js';
import { questOwnNpcId } from '@orchard/sim/quest-engine';
import { passQuestSecond } from './quest-steps.js';
import { chooseInQuestTalk, questMenu, questTalkShown } from './quest-talk.js';
import { site } from './resident-route.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));

const registry = bootstrapContentRegistry();
const hall = registry.spaces.get('space:ashguard_hall')!.spaceId;
const policy = registry.guilds.get(ASHGUARD)!.board!;
const board = BigInt(registry.npcs.get('npc:ashguard_garci')!.runtimeId);

function visit() {
  const w = new QuestWorld(registry), { ctx, services, identity } = w;
  w.onCount = (kind, subject, amount) => {
    if (kind !== QUEST_OWN_COUNTER) countQuestWork(ctx, services, identity, w.tick, kind, subject, amount);
    refreshQuests(ctx, services, identity, w.tick, { kind, subject });
  };
  const answer = (id: string, choice = 'a') => {
    const questId = 'ashguard_' + id;
    const npcId = BigInt(registry.npcs.get(registry.quests.get(`quest:${questId}`)!.giver)!.runtimeId);
    const entry = questMenu(ctx, services, npcId, () => w.tick).find(row => row.questId === questId);
    expect(entry, questId).toBeDefined();
    const { nodeId } = chooseInQuestTalk(ctx, services, { npcId, nodeId: 'greeting' }, 'greeting', `quest/${questId}/${entry!.talk.id}`, ++w.tick);
    chooseInQuestTalk(ctx, services, { npcId, nodeId: nodeId! }, 'greeting', choice, ++w.tick);
  };
  const wait = (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      w.tick += 20n;
      passQuestSecond(ctx, services, identity, w.tick);
      refreshQuests(ctx, services, identity, w.tick);
    }
  };
  const menu = () => questTalkShown(ctx, services, { npcId: board, nodeId: 'greeting' }, true, () => w.tick).menu;
  const shore = () => { answer('shore'); w.count('quest_actions', 'hearth_ash_shore_cleared'); answer('shore'); };
  const member = () => playerGuildRecords(ctx, identity).find(row => row.guildId === ASHGUARD);
  return { w, answer, menu, wait, shore, member };
}

describe('Ashguard Hall', () => {
  it('puts the speakers and the foot of the bed on clear floor and opens the inner shelf to members', () => {
    for (const npc of registry.npcs.values()) if (npc.id.startsWith('npc:ashguard_') && npc.home.spaceId === hall) {
      const { tileX, tileY } = npc.home;
      expect(positionCollides(site(hall, tileX, tileY), roomPlanCollisionForSpace(registry, hall)!), npc.id).toBe(false);
    }
    expect(positionCollides(site(hall, 4, 13), roomPlanCollisionForSpace(registry, hall)!)).toBe(false);
    const offers = runtimeMerchantOffers(registry, 'ashguard_toribio');
    expect(offers).toContain('hearth_common_shield');
    expect(registry.items.get('item:hearth_common_shield')?.tags).toContain('item.shield');
    expect(offers).not.toContain('hearth_common_head');
    expect(runtimeMerchantOffers(registry, 'ashguard_toribio', [ASHGUARD])).toEqual(expect.arrayContaining(['hearth_common_body', 'hearth_common_head']));
  });

  it('opens only the wing and the beds to a Recruit at night, leaving the drill ground public', () => {
    const { w } = visit();
    const may = (id: string, hour = 23) => mayBeThere(registry.privateAreas.get(`private_area:${id}`)!, hour, welcomeTo(registry, {
      everywhere: false, business: new Set(), facts: () => questFacts(w.ctx, w.services, w.identity),
    }));
    expect(privateAreasAt(registry, [], site(0, 103, 353))).toHaveLength(0);
    expect(may('ashguard_wing', 12)).toBe(true);
    expect(may('ashguard_wing')).toBe(false);
    expect(may('ashguard_beds')).toBe(false);
    joinPlayerGuild(w.ctx, registry, w.identity, ASHGUARD, true);
    expect(may('ashguard_wing')).toBe(true);
    expect(may('ashguard_beds')).toBe(true);
    expect(may('ashguard_castle_beds')).toBe(true);
    expect(may('ashguard_armoury')).toBe(false);
    expect(may('ashguard_store')).toBe(false);
    expect(may('castle_guard_rooms')).toBe(false);
    expect(may('castle_house')).toBe(false);
  });

  it('shares the pay bands across characters of one account only', () => {
    const { w } = visit();
    const first = new Identity(0xc200n << 240n | 3n), second = characterOf(first, 1), other = new Identity(0xc200n << 240n | 4n);
    const white = (who: Identity) => payContract(w.ctx, who, policy, 'white', 1000n);
    expect([white(first), white(second), white(second), white(other)]).toEqual([1000n, 1000n, 500n, 1000n]);
    expect(payContract(w.ctx, first, policy, 'yellow', 5000n)).toBe(5000n);
  });

  it('uses the posting guild’s skill, bands and counter for another board', () => {
    const { w, answer } = visit();
    const mage = registry.guilds.get('guild:mages')!;
    const second = { ...policy, npc: mage.desk!, grades: [{ id: 'white', level: 3 }],
      bands: [policy.bands[0]!, { after: 1, divisor: 4, label: 'Quarter pay' }] };
    const source = registry.quests.get('quest:ashguard_shore')!;
    const content = { ...registry, guilds: new Map(registry.guilds).set(mage.id, { ...mage, board: second }),
      quests: new Map(registry.quests).set('quest:example', { ...source, id: 'quest:example', giver: second.npc,
        contract: { board: second.npc, grade: 'white', order: 1 } }) };
    const npc = BigInt(registry.npcs.get(second.npc)!.runtimeId);
    expect(boardRows(w.ctx, content, npc, () => 2, () => w.tick)).toMatchObject([{ lock: 'Magic 3' }]);
    answer('shore');
    expect(contractRefusal(w.ctx, content, w.identity, 'ashguard_roost', () => 3)).toBeTruthy();
    expect(contractRefusal(w.ctx, content, w.identity, 'example', () => 3)).toBeUndefined();
    payContract(w.ctx, w.identity, policy, 'white', 1000n);
    expect(payContract(w.ctx, w.identity, second, 'white', 1000n)).toBe(1000n);
    expect(boardRows(w.ctx, content, npc, () => 3, () => w.tick)).toMatchObject([{ amount: 250n, note: 'Quarter pay' }]);
  });

  it('lets other guilds take contracts, keeps grades separate and resets prices on the UTC day', () => {
    const { w, answer, menu, shore, member } = visit();
    joinPlayerGuild(w.ctx, registry, w.identity, 'guild:mages', true);
    expect(menu().filter(row => row.sign === 'locked').map(row => row.note)).toEqual(Array(3).fill('Combat 12'));
    expect(menu().find(row => row.label.includes('Ash Shore'))).toMatchObject({ label: 'White · Ash Shore · 10 silver', note: 'Full pay, 2 left today' });
    expect(() => acceptQuest(w.ctx, w.services, 'ashguard_road', w.tick)).toThrow('quest_not_available');
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(n => payFor(policy, 5000n, n))).toEqual([5000n, 5000n, 2500n, 2500n, 1250n, 1250n, 500n, 500n]);
    const titles = () => menu().map(row => row.label.split(' · ')[1]);
    const order = ['Ash Shore', 'Skull Roost', 'Shore and Roost', 'Twice at the Roost', 'Caldera Warden'];
    expect(titles()).toEqual(order);
    for (let n = 0; n < 3; n++) {
      shore();
      expect(titles()).toEqual(order);
      expect(menu()[0]).toMatchObject({ sign: 'done', note: n === 0 ? 'Done today' : 'Done' });
      if (n > 0) expect(menu()[1]).toMatchObject({ note: 'Half pay', resetMicros: (w.nowMicros / GUILD_REAL_DAY_MICROS + 1n) * GUILD_REAL_DAY_MICROS });
      w.tick += 18_000n;
    }
    expect(w.bronze).toBe(2500n);
    expect(member()).toBeUndefined();
    expect(() => acceptQuest(w.ctx, w.services, 'ashguard_oath', w.tick)).toThrow('quest_not_available');
    w.experience.set('combat', 1_000_000n);
    answer('road');
    w.count('quest_actions', 'hearth_ash_shore_cleared');
    expect(w.quest('ashguard_road')?.state).toBe('active');
    w.count('quest_actions', 'cinder_skull_roost_cleared');
    answer('road');
    expect(w.bronze).toBe(7500n);
    w.nowMicros += GUILD_REAL_DAY_MICROS;
    for (const { id } of policy.grades) expect(contractDay(w.ctx, w.identity, policy, id).completed).toBe(0);
    shore();
    expect(w.bronze).toBe(8500n);
  });

  it('brings the traveller to the gate and starts over on a knockout', () => {
    const { w, answer, member } = visit();
    joinPlayerGuild(w.ctx, registry, w.identity, ASHGUARD, true);
    answer('home');
    const traveller = questOwnNpcId('ashguard_home', 'traveller').toString();
    w.count('quest_npc_talks', traveller);
    expect(w.run('ashguard_home')?.stage).toBe('lead');
    w.count('times_knocked_out', '');
    expect(w.run('ashguard_home')?.stage).toBe('find');
    w.count('quest_npc_talks', traveller);
    w.stand(0, 675.5 * T, 174.5 * T);
    w.count('quest_locations_reached', 'ashguard_home:gate');
    answer('home');
    expect(w.bronze).toBe(3000n);
    expect(member()?.standing).toBe(10);
  });

  it('restarts a broken watch, accepts an oath, grants Guard and remembers bouts and the old trial', () => {
    const { w, answer, wait, shore, member } = visit();
    shore();
    answer('oath');
    w.stand(0, 677.5 * T, 169.5 * T);
    w.count('quest_locations_reached', 'ashguard_oath:yard');
    wait(30);
    w.count('quest_actions', 'ashguard_strike');
    wait(31);
    expect(w.run('ashguard_oath')?.stage).toBe('hold');
    wait(30);
    answer('oath', 'b');
    expect(member()).toBeUndefined();
    answer('oath');
    expect(w.learned).toContain('spell:taunt');
    expect(member()).toMatchObject({ rank: 1, standing: 0 });
    leavePlayerGuild(w.ctx, w.identity, ASHGUARD, true);
    answer('return'); answer('return');
    expect(member()?.timesJoined).toBe(2);
    const shelf = () => {
      answer('shelf'); w.put('iron_bar', 3); refreshQuests(w.ctx, w.services, w.identity, ++w.tick);
      answer('shelf'); w.tick += 18_000n;
    };
    for (let n = 0; n < 11; n++) shelf();
    expect(member()).toMatchObject({ standing: 100, dutyStandingCount: 10 });
    answer('trial');
    const block = { kind: 'block', startedTick: 10n, facingX: -1, facingY: 0 };
    Object.assign(w.ctx.db, { player_combat_state: { identity: { find: () => block } } });
    const figure = { ...site(0, 678, 169), identity: w.identity } as Parameters<typeof drillSecond>[2];
    expect(drillSecond(w.ctx, registry, figure, 80n)).toBe(false);
    block.facingX = 1;
    expect(drillSecond(w.ctx, registry, figure, 69n)).toBe(false);
    expect(drillSecond(w.ctx, registry, figure, 70n)).toBe(true);
    const south = { ...figure, ...site(0, 677, 170) };
    block.facingX = 0;
    block.facingY = -1;
    expect(drillSecond(w.ctx, registry, south, 70n)).toBe(true);
    block.facingY = 1;
    expect(drillSecond(w.ctx, registry, south, 70n)).toBe(false);
    w.stand(0, 671.5 * T, 160.5 * T);
    w.count('quest_actions', 'ashguard_block');
    expect(w.quest('ashguard_trial')?.state).toBe('active');
    w.stand(0, figure.x, figure.y);
    w.count('quest_actions', 'ashguard_block');
    w.experience.set('combat', 100_000n);
    answer('trial');
    expect(member()?.rank).toBe(2);
    leavePlayerGuild(w.ctx, w.identity, ASHGUARD, true);
    expect(() => acceptQuest(w.ctx, w.services, 'ashguard_return', w.tick)).toThrow('quest_not_available');
    answer('bouts');
    w.stand(0, 671.5 * T, 160.5 * T);
    for (let n = 1; n <= 3; n++) {
      expect(w.run('ashguard_bouts')?.stage).toBe('guard' + n);
      w.count('quest_actions', 'ashguard_block');
      w.count('quest_actions', 'ashguard_reply');
    }
    w.nowMicros += GUILD_REAL_DAY_MICROS;
    answer('bouts');
    expect(member()).toMatchObject({ rank: 1, standing: 0 });
    shelf();
    expect(member()).toMatchObject({ rank: 1, standing: 30 });
    shelf(); shelf(); shelf();
    expect(member()).toMatchObject({ rank: 2, standing: 120 });
    shelf();
    expect(member()?.standing).toBe(130);
  });

  it('keeps the shield drill directional, and the bed for a current member', () => {
    const { w } = visit();
    const pos = (x: number, y: number, spaceId = 0) => ({ ...site(spaceId, x, y), moving: false, identity: w.identity }) as Parameters<typeof drillSecond>[2];
    expect(drillStrike(registry, pos(677, 169), false)).toBe('ashguard_strike');
    expect(drillStrike(registry, pos(671, 160), true)).toBe('ashguard_reply');
    expect(drillStrike(registry, pos(680, 155), true)).toBeUndefined();
    expect(ownBed(w.ctx, registry, pos(4, 13, hall))).toBeUndefined();
    joinPlayerGuild(w.ctx, registry, w.identity, ASHGUARD, true);
    expect(ownBed(w.ctx, registry, pos(4, 13, hall))).toMatchObject({ place: 0 });
    expect(ownBed(w.ctx, registry, pos(16, 16, hall))).toBeUndefined();
  });
});
