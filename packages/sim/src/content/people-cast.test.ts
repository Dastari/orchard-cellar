import { describe, expect, it } from 'vitest';
import { bootstrapContentRows } from './bootstrap-registry.js';
import { buildContentRegistry } from './registry.js';
import { campThingPlans } from '../camp-things.js';
import { PLAYER_HITBOX_FOOT_OFFSET } from '../movement.js';
import { positionCollidesObstacle } from '../movement.js';
import { placedObjectObstacles } from '../object-bounds.js';
import { TILE_SIZE_FIXED as tile } from '../state.js';

const { registry } = buildContentRegistry(bootstrapContentRows());
/** The guide on the quay lives in the town and only tells the hour, see below. */
const guide = registry.npcs.get('npc:willow_harbour_guide')!;
const settled = [...registry.npcs.values()].filter(npc => npc.remarks !== undefined && npc.child !== true && npc !== guide);
const FIRST_PEOPLE: ReadonlySet<string> = new Set(['marlow', 'farmer_bob', 'fisherman_fin', 'delve_quartermaster', 'willow_innkeeper', 'willow_cook', 'willow_smith', 'willow_carpenter',
  'willow_storekeeper', 'willow_furnisher', 'willow_archivist', 'willow_resident_farmer', 'willow_resident_gardener', 'willow_resident_orchard', 'willow_resident_reader'].map(name => `npc:${name}`));
const band = (id: string) => registry.encounters.get(`encounter:${id}`)!.members.map(member => registry.enemies.get(member.enemy)!);

describe('people who live outdoors', () => {
  it('each have a look, words for many moments and at least one for bad weather, the hour and something done', () => {
    expect(settled.length).toBeGreaterThanOrEqual(17);
    for (const npc of settled) {
      // The first people of the town have the clothes that `gameplay-residents.ts` gives them.
      if (!FIRST_PEOPLE.has(npc.id)) expect(npc.outfit, npc.id).toBeDefined();
      expect(npc.remarks!.length, npc.id).toBeGreaterThanOrEqual(8);
      expect(new Set(npc.remarks!.map(remark => remark.say)).size, npc.id).toBe(npc.remarks!.length);
      expect(npc.remarks!.some(remark => remark.weather !== undefined), `${npc.id} weather`).toBe(true);
      expect(npc.remarks!.some(remark => remark.hours !== undefined), `${npc.id} hour`).toBe(true);
      expect(npc.remarks!.some(remark => remark.statistic !== undefined || remark.quest !== undefined), `${npc.id} deed`).toBe(true);
    }
  });
  it('have something to say at every hour under every sky', () => {
    for (const npc of settled) expect(npc.remarks!.some(({ hours, weather, season, act, statistic, quest }) => [hours, weather, season, act, statistic, quest].every(limit => limit === undefined)), npc.id).toBe(true);
  });
  it('sleep at night when they have a day', () => {
    const dayed = settled.filter(npc => npc.rounds !== undefined); expect(dayed.length).toBeGreaterThanOrEqual(12);
    for (const npc of dayed) { expect(npc.work, npc.id).toBeDefined(); expect(npc.rounds!.some(round => round.act === 'work'), npc.id).toBe(true); }
    expect(dayed.filter(npc => npc.rounds!.some(round => round.act === 'sleep')).length).toBeGreaterThanOrEqual(12);
  });
});

describe('the guide on the quay', () => {
  it('has one line for every hour of the day', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const now = guide.remarks!.filter(({ hours }) => hours === undefined || (hours.from < hours.to ? hour >= hours.from && hour < hours.to : hour >= hours.from || hour < hours.to));
      expect(now, `${hour}`).toHaveLength(1);
    }
  });
});

describe('the robbers and the wreckers', () => {
  it.each(['road_camp', 'wreck_camp'])('%s has four or more roles and one leader, who has two or three abilities and speaks on entering', id => {
    const members = band(id), leaders = members.filter(enemy => enemy.rank === 'elite');
    expect(new Set(members.map(enemy => enemy.id)).size).toBeGreaterThanOrEqual(5); expect(leaders).toHaveLength(1);
    const [leader] = leaders; expect(leader!.abilities!.length).toBeGreaterThanOrEqual(2); expect(leader!.abilities!.length).toBeLessThanOrEqual(3);
    expect(leader!.voice!.entrance).toBeTruthy();
    const holds = members.map(enemy => enemy.outfit!.holds?.piece); expect(holds.filter(piece => piece === leader!.outfit!.holds!.piece)).toHaveLength(1);
  });
  it('each of them gives up before the end, says so, and only does what is written down', () => {
    for (const enemy of [...band('road_camp'), ...band('wreck_camp')]) {
      expect(enemy.givesUpBelowPermille, enemy.id).toBeGreaterThan(0); expect(enemy.voice?.givesUp, enemy.id).toBeTruthy(); expect(enemy.outfit, enemy.id).toBeDefined();
      expect(enemy.calls, enemy.id).toBeDefined();
      for (const ability of enemy.abilities ?? []) expect(registry.combatAbilities.has(ability), ability).toBe(true);
    }
  });
  it('one of each band heals or hides the others', () => {
    const does = (id: string, wanted: (ability: { readonly healing?: unknown; readonly ground?: string }) => boolean) => band(id).some(enemy => (enemy.abilities ?? []).some(ability => wanted(registry.combatAbilities.get(ability)! as never)));
    expect(does('road_camp', ability => JSON.stringify(ability).includes('smoke'))).toBe(true);
    expect(does('wreck_camp', ability => JSON.stringify(ability).includes('mend') || JSON.stringify(ability).includes('heal'))).toBe(true);
  });
});

describe('what stands where they live', () => {
  const owners = [...settled, ...['road_camp', 'wreck_camp'].map(id => registry.encounters.get(`encounter:${id}`)!)].filter(owner => owner.things !== undefined);
  it('is in the content, and nobody has to stand in it', () => {
    expect(owners.length).toBeGreaterThanOrEqual(12);
    const plans = campThingPlans(registry); expect(plans).toHaveLength(owners.reduce((sum, owner) => sum + owner.things!.length, 0));
    const obstacles = placedObjectObstacles(registry, plans.map(plan => ({ kind: plan.object.slice('object:'.length), definitionId: plan.object, tileX: plan.tileX, tileY: plan.tileY, open: false }))).flat();
    expect(obstacles.length).toBeGreaterThan(plans.length / 2);
    const blocked = (stands: readonly { readonly tileX: number; readonly tileY: number }[], foot: number) => stands.filter(({ tileX, tileY }) =>
      positionCollidesObstacle({ x: tileX * tile + tile / 2, y: tileY * tile + tile / 2 + foot }, { width: 0, height: 0, blocked: new Uint8Array(0), obstacles } as never));
    expect(blocked(settled.flatMap(npc => [npc.home, ...(npc.rounds ?? []).flatMap(round => round.stops)]), PLAYER_HITBOX_FOOT_OFFSET)).toEqual([]);
    // Fighters are born in the middle of their tile, and one that cannot be born keeps the whole camp away.
    const fighters = ['road_camp', 'wreck_camp'].flatMap(id => registry.encounters.get(`encounter:${id}`)!.members); expect(fighters.length).toBeGreaterThan(8);
    for (const foot of [0, PLAYER_HITBOX_FOOT_OFFSET]) expect(blocked(fighters, foot)).toEqual([]);
    // Whoever loses wakes up on free ground, and nobody's fire is lit there.
    expect(blocked(['road_camp', 'wreck_camp'].map(id => registry.encounters.get(`encounter:${id}`)!.ground!.recovery), PLAYER_HITBOX_FOOT_OFFSET)).toEqual([]);
  });
  it('comes back when nobody is in sight, not only when half the island is empty', () => {
    // A camp without levels waits until everybody is about 180 tiles away.
    for (const id of ['road_camp', 'wreck_camp']) expect(registry.encounters.get(`encounter:${id}`)!.levels, id).toBeDefined();
  });
});
