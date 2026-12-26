import { describe, expect, it } from 'vitest';
import { childAsleep, childHome, childRound, childrenOf, isBreadDay, isChild, keptWhole } from './children.js';
import { bootstrapContentRows } from './content/bootstrap-registry.js';
import { CHILDREN_OUT } from './content/people-life-definition.js';
import { parseNpcDefinition } from './content/npc-definition.js';
import { buildContentRegistry } from './content/registry.js';
import { PLAYER_HITBOX_FOOT_OFFSET, positionCollides } from './movement.js';
import { roomAt } from './room-plan.js';
import { roomPlanCollisionForSpace, roomPlanForSpace } from './room-plan-space.js';
import { TILE_SIZE_FIXED } from './state.js';
import { AUTHORITY_TICKS_PER_DAY } from './time.js';

const { registry } = buildContentRegistry(bootstrapContentRows()), children = [...childrenOf(registry).values()];
const amye = children.find(({ displayName }) => displayName === 'Amye')!, row = (extra = {}) => ({ id: BigInt(amye.runtimeId), health: amye.health, lastHitCritical: false, x: 4, ...extra });
const source = JSON.parse(JSON.stringify(amye)) as Record<string, unknown>;

describe('the children of the town', () => {
  it('are ten, each with a name, a family, a home, a day and words of their own', () => {
    expect(children).toHaveLength(10); expect(new Set(children.map(({ actorAsset }) => actorAsset)).size).toBe(10);
    for (const child of children) {
      expect(child.familyName, child.id).toBeTruthy(); expect(child.home.spaceId, child.id).toBeGreaterThan(0); expect(child.rounds, child.id).toBeDefined();
      expect(child.remarks!.length, child.id).toBeGreaterThanOrEqual(6); expect(child.remarks!.some(({ hours, weather, season, act }) => [hours, weather, season, act].every(limit => limit === undefined)), child.id).toBe(true);
    }
    expect(new Set(children.flatMap(({ remarks }) => remarks!.map(({ say }) => say))).size).toBe(children.flatMap(({ remarks }) => remarks!).length);
  });
  it('are out from three to eight, on bread day all day, and asleep at night', () => {
    const out = (breadDay: boolean) => Array.from({ length: 24 }, (_, hour) => hour).filter(hour => !childRound(amye, hour, breadDay).home);
    expect(out(false)).toEqual([15, 16, 17, 18, 19]); expect(out(true)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]); expect(CHILDREN_OUT).toEqual({ from: 15, to: 20 });
    for (const hour of [21, 23, 0, 6]) expect(childRound(amye, hour, true)).toMatchObject({ home: true, act: 'sleep' });
    for (const hour of [7, 12, 20]) expect(childRound(amye, hour)).toMatchObject({ home: true, act: 'stand' });
  });
  it('have bread day every fifth day, from its first tick to its last', () => {
    const day = BigInt(AUTHORITY_TICKS_PER_DAY), days = Array.from({ length: 22 }, (_, index) => index + 1);
    expect(days.filter(number => isBreadDay(BigInt(number - 1) * day))).toEqual([5, 10, 15, 20]);
    expect([4n * day - 1n, 4n * day, 5n * day - 1n, 5n * day].map(isBreadDay)).toEqual([false, true, true, false]);
  });
  it('sleep below the pillow of their bed, or on a bedroll at home', () => {
    const bed = { ...amye, day: { bed: { spaceId: 77, tileX: 5, tileY: 6 } } }, without = { ...amye, day: undefined } as unknown as typeof amye;
    expect(childRound(bed, 23).stops[0]).toMatchObject({ tileX: 5, tileY: 7 }); expect([childHome(bed, true), childHome(bed, false)]).toEqual([77, amye.home.spaceId]);
    expect(childRound(without, 23).stops[0]).toMatchObject({ tileX: amye.home.tileX, tileY: amye.home.tileY });
  });
});

describe('nothing ever happens to a child', () => {
  it('they stay whole and unafraid, and nobody rides or slays them, whatever is written', () => {
    for (const harm of [{ health: 1 }, { health: 0 }, { lastHitCritical: true }, { rider: 'somebody' }, { panicUntilTick: 9n }, { panicSource: 'somebody' }]) {
      expect(keptWhole(registry, row(harm))).toEqual({ ...row(), rider: undefined, panicUntilTick: undefined, panicSource: undefined });
    }
  });
  it('they may still walk about', () => { const walks = row({ x: 9 }); expect(keptWhole(registry, walks)).toBe(walks); });
  it('nobody else is kept whole', () => {
    const mara = [...registry.npcs.values()].find(({ id }) => id === 'npc:willow_innkeeper')!, hurt = { ...row({ health: 1 }), id: BigInt(mara.runtimeId) };
    expect(isChild(registry, hurt)).toBe(false); expect(keptWhole(registry, hurt)).toBe(hurt);
  });
  it.each([
    ['is no mount', { mount: { adapter: 'boat', reachFixed: 1 } }], ['is no animal', { wildlifeProfile: { species: 'sheep', variant: 0, packId: '1', habitat: 'field' } }],
    ['is not made by a fight', { spawnPolicy: 'dynamic' }], ['has no shop', { shop: 'shop:willow_inn' }], ['sells nothing', { commerce: {} }], ['does not work', { work: { act: 'dig' } }],
    ['is not out at night', { rounds: [{ from: 19, to: 22, act: 'play', stops: [{ tileX: 1, tileY: 1 }] }] }], ['does not work outside', { rounds: [{ from: 15, to: 16, act: 'work', stops: [{ tileX: 1, tileY: 1 }] }] }],
    ['is a child or is not', { child: false }],
  ])('a child %s, or the content is refused', (_, wrong) => {
    expect(parseNpcDefinition(source).child).toBe(true); expect(() => parseNpcDefinition({ ...source, ...wrong })).toThrow();
  });
});

describe('children can be spoken to', () => {
  it('nobody wakes one who sleeps, and grown-ups are not meant', () => {
    expect(childAsleep(registry, { id: children[0]!.runtimeId, wanderDirection: 'sleep' })).toBe(true); expect(childAsleep(registry, { id: children[0]!.runtimeId, wanderDirection: 'stand' })).toBe(false);
    expect(childAsleep(registry, { id: registry.npcs.get('npc:willow_innkeeper')!.runtimeId, wanderDirection: 'sleep' })).toBe(false);
  });
  it.each(children.map(child => [child.displayName, child] as const))('%s has words of their own and nothing to sell', (_, child) => {
    const talk = registry.dialogues.get(child.dialogue!)!; expect(talk.shop).toBeUndefined(); expect(Object.keys(talk.nodes)).toHaveLength(2);
  });
  it('a dare gives one button and a little experience, never a coin, and is asked for from eight to eight, before three at home', () => {
    const dares = [...registry.quests.values()].filter(({ giver }) => registry.npcs.get(giver)?.child === true); expect(dares.length).toBeGreaterThan(0);
    for (const { id, offerWhen, prerequisites, endings } of dares) {
      expect(offerWhen!.slice(0, 1), id).toEqual([{ timeOfDay: { fromMinute: 8 * 60, toMinute: 20 * 60 } }]); expect(prerequisites, id).toBeUndefined();
      expect(endings.map(({ reward }) => reward), id).toEqual([{ bronze: 0, experience: [{ skill: 'explorer', amount: 25 }], items: [{ item: 'item:button', count: 1 }] }]);
    }
  });
  it('whoever has a dare stands at home on a free tile of a room that is open to visitors', () => {
    const givers = new Set([...registry.quests.values()].map(({ giver }) => giver)), daring = children.filter(({ id }) => givers.has(id)); expect(daring).toHaveLength(7);
    for (const { id, home } of daring) {
      const { plan } = roomPlanForSpace(registry, home.spaceId)!, room = roomAt(plan, home.tileX * 16 + 8, home.tileY * 16 + 8);
      expect(positionCollides({ x: (home.tileX + .5) * TILE_SIZE_FIXED, y: (home.tileY + .5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET }, roomPlanCollisionForSpace(registry, home.spaceId)!), id).toBe(false);
      expect(['shop', 'hut', 'forge', 'guest'], id).toContain(room && 'id' in room ? room.id : undefined);
    }
  });
});
