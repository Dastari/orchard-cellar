import { abilityPlaces, bootstrapContentRegistry, commitAbility, TILE_SIZE_FIXED as T, type CombatAbilityDefinitionId } from '@orchard/sim';
import { takes, type WorldSound } from '@orchard/engine/audio/recorded';
import { BOSS_ART } from '@orchard/engine/boss-art';
import { describe, expect, it } from 'vitest';
import { blowCues, BossSounds } from './boss-sounds.js';

const registry = bootstrapContentRegistry(), ability = (slug: string) => registry.combatAbilities.get(`combat_ability:${slug}` as CombatAbilityDefinitionId)!;
const cast = (slug: string) => commitAbility(ability(slug), 7n, 1_000n, { x: 100 * T, y: 100 * T }, { x: 106 * T, y: 100 * T });
const foes = [...registry.enemies.values()].filter(enemy => enemy.rank === 'boss' && Object.hasOwn(BOSS_ART, enemy.npcKind));

describe('what a great foe sounds like', () => {
  it('is heard when a blow begins and at every place where it comes down', () => {
    const three = ability('giant_throw_three'), thrown = cast('giant_throw_three'), cues = blowCues('river_giant', three, thrown);
    expect(cues[0]).toMatchObject({ at: 0, x: 100 * T });
    expect(cues.slice(1).map(({ at, x, y }) => ({ at, x, y }))).toEqual(abilityPlaces(three, thrown).map((place, index) => ({ at: three.windUpTicks + index * three.everyTicks!, x: place.x, y: place.y })));
  });
  it('has a voice and a landing of its own for every blow of every great foe', () => {
    expect(foes.length).toBeGreaterThanOrEqual(3);
    for (const foe of foes) for (const id of new Set((foe.phases ?? []).flatMap(phase => [...phase.abilities]))) {
      const slug = id.slice('combat_ability:'.length), cues = blowCues(foe.npcKind, ability(slug), cast(slug));
      expect(cues.length, slug).toBeGreaterThan(1);
      for (const { sound } of cues) expect(takes[sound.recording!], slug).toBeGreaterThan(0);
      if (ability(slug).projectile !== undefined) expect(cues[1]!.sound.recording, slug).not.toBe('sweep');
    }
    expect(blowCues('spider', ability('giant_slam'), cast('giant_slam'))).toEqual([]);
  });
  it('plays each cue once, and nothing to a player who comes late', () => {
    const heard: WorldSound[] = [], row = { npcId: 9n, ability: 'giant_slam', spaceId: 0, elevation: 0, ...cast('giant_slam') }, npc = { id: 9n, spaceId: 0, x: 100 * T, y: 100 * T, health: 900 };
    const one = { npcId: 9n, enemyKind: 'river_giant' };
    const view = (health = 900) => ({ outdoorEnemyProfiles: Object.assign([one], { get: () => one }), npcs: { get: () => ({ ...npc, health }) }, enemyAttacks: { get: () => row }, enemyFights: { get: () => undefined }, content: { registry } }) as never;
    const sounds = new BossSounds(sound => heard.push(sound)), end = ability('giant_slam').windUpTicks + 3;
    for (let tick = 0; tick <= end; tick += 1) { sounds.update(view(), 1_000n + BigInt(tick)); sounds.update(view(), 1_000n + BigInt(tick)); }
    expect(heard).toHaveLength(2);
    sounds.update(view(0), 1_100n); expect(heard).toHaveLength(4);
    const late: WorldSound[] = []; new BossSounds(sound => late.push(sound)).update(view(), 1_000n + BigInt(end + 5));
    expect(late).toEqual([]);
  });
});
