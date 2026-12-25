import { bootstrapContentRegistry, commitAbility, FIXED_UNITS_PER_PIXEL, abilityPlaces, TILE_SIZE_FIXED, type CombatAbilityDefinitionId, type CombatAbilityFields } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { BOSS_ART, BOSS_EFFECTS } from './boss-art.js';
import { blowEffects, BlowStage, flightTicks, hasBlowEffect, type BlowRow } from './boss-effects.js';
import { eliteMarkOf, ELITE_MARKS } from './elite-mark.js';

const registry = bootstrapContentRegistry();
const ability = (slug: string): CombatAbilityFields => registry.combatAbilities.get(`combat_ability:${slug}` as CombatAbilityDefinitionId)!;
const T = TILE_SIZE_FIXED, cast = (slug: string, dx = 6, dy = 0) => commitAbility(ability(slug), 7n, 1_000n, { x: 100 * T, y: 100 * T }, { x: (100 + dx) * T, y: (100 + dy) * T });

describe('what a boss throws and raises', () => {
  it('brings every stone down where the server hits, at the tick it hits', () => {
    const three = ability('giant_throw_three'), thrown = cast('giant_throw_three');
    abilityPlaces(three, thrown).forEach((place, index) => {
      const lands = three.windUpTicks + index * three.everyTicks!, at = blowEffects(three, thrown, lands).filter(piece => piece.clip === 'bridge_stone_land');
      expect(at.some(piece => piece.x === place.x / FIXED_UNITS_PER_PIXEL && piece.y === place.y / FIXED_UNITS_PER_PIXEL && piece.frame === 0)).toBe(true);
    });
    const before = blowEffects(three, thrown, three.windUpTicks - 1);
    expect(before.every(piece => piece.clip === 'bridge_stone' && piece.lift > 0)).toBe(true);
    expect(blowEffects(three, thrown, three.windUpTicks - flightTicks(three) - 1)).toEqual([]);
  });
  it('runs the wave to the end of its band and turns it with the way it goes', () => {
    const wave = ability('giant_wave'), east = blowEffects(wave, cast('giant_wave'), wave.windUpTicks), west = blowEffects(wave, cast('giant_wave', -6), wave.windUpTicks), north = blowEffects(wave, cast('giant_wave', 0, -6), wave.windUpTicks);
    expect([east[0]!.clip, east[0]!.flip, west[0]!.flip, north[0]!.clip]).toEqual(['wave_side', false, true, 'wave_front']);
    const [last] = blowEffects(wave, cast('giant_wave'), wave.windUpTicks + wave.activeTicks - 1), end = (100 + wave.reachTiles) * 16;
    expect(last!.x).toBeGreaterThan(end - 10); expect(last!.x).toBeLessThanOrEqual(end);
  });
  it('fills a ring with ice and leaves its safe middle free', () => {
    const stamp = ability('stag_stamp'), pieces = blowEffects(stamp, cast('stag_stamp'), stamp.windUpTicks + 5);
    expect(pieces.length).toBeGreaterThan(12);
    for (const { x, y } of pieces) { const away = Math.hypot(x - 1_600, y - 1_600) / 16; expect(away).toBeGreaterThan(stamp.innerTiles!); expect(away).toBeLessThan(stamp.reachTiles + 0.5); }
  });
  it('goes on after the server has put the blow away, and never starts it again for the rest', () => {
    const slam = ability('giant_slam'), stage = new BlowStage(), row = { ...cast('giant_slam', 3), npcId: 9n, ability: 'giant_slam', spaceId: 0, elevation: 0 } satisfies BlowRow, over = 1_000n + BigInt(slam.windUpTicks + slam.activeTicks);
    const find = (slug: string) => ability(slug);
    expect(stage.update([row], 1_000n, find)).toHaveLength(1);
    // The club sticks: the row begins again with nothing but a rest.
    const [kept] = stage.update([{ ...row, startedTick: over, tellTicks: 0, activeTicks: 0 }], over, find);
    expect(kept!.cast.startedTick).toBe(1_000n);
    expect(stage.update([], over + 5n, find)).toHaveLength(1);
    expect(stage.update([], over + 60n, find)).toHaveLength(0);
  });
});

describe('the content of the bosses', () => {
  const bosses = ['river_giant', 'parasol_queen', 'rime_stag', 'walking_ruin', 'storm_bird', 'crystal_wyrm', 'sporeling'].map(kind => [kind, registry.enemies.get(`enemy:${kind}`)!] as const);
  it.each(bosses)('%s has a picture and an effect for all it can do', (kind, enemy) => {
    const art = BOSS_ART[kind]!, uses = [{ phase: 1, ids: enemy.abilities ?? [] }, ...(enemy.phases ?? []).map((phase, at) => ({ phase: at + 1, ids: [...phase.abilities, ...(phase.opens === undefined ? [] : [phase.opens])] }))];
    expect(uses.flatMap(use => use.ids).length).toBeGreaterThan(0);
    for (const { phase, ids } of uses) for (const id of ids) {
      const { clip, projectile } = registry.combatAbilities.get(id)!;
      // As the engine looks: a picture of its own for this phase, or the one for every phase. A blow of the last phase alone may have only the first kind.
      for (const part of ['tell', 'act', 'end']) expect([clip, ...(phase > 1 ? [`${clip}${phase}`] : [])].flatMap(name => [`${name}_${part}`, `${name}_${part}_down`]).some(name => art.clips[name] !== undefined), `${id} in phase ${phase}: ${clip}_${part}`).toBe(true);
      if (projectile !== undefined) expect(hasBlowEffect(registry.combatAbilities.get(id)!), `${id}: ${projectile}`).toBe(true);
    }
    for (const phase of enemy.phases ?? []) if (phase.enterClip !== undefined) expect(art.clips[phase.enterClip], phase.enterClip).toBeDefined();
  });
  it('gives every phase of a boss something it did not do before, and a moment to strike back', () => {
    for (const [kind, enemy] of bosses) {
      const seen = new Set<string>();
      for (const phase of enemy.phases ?? []) {
        expect(phase.abilities.some(id => !seen.has(id)) || phase.movement !== undefined || phase.speedPermille !== undefined, `${kind}: ${phase.name}`).toBe(true);
        phase.abilities.forEach(id => seen.add(id));
        expect(phase.abilities.some(id => registry.combatAbilities.get(id)!.opening !== undefined), `${kind}: ${phase.name}`).toBe(true);
      }
    }
  });
  it('marks every ability of an elite with a crest and a ring, and uses each of them', () => {
    const elite = [...registry.combatAbilities.keys()].filter(id => id.startsWith('combat_ability:elite_'));
    expect(elite.filter(id => eliteMarkOf(id) === undefined)).toEqual([]);
    expect(new Set(elite.map(eliteMarkOf))).toEqual(new Set(ELITE_MARKS));
    for (const mark of ELITE_MARKS) for (const name of [`crest_${mark}`, `ring_${mark}_s`, `ring_${mark}_m`, `ring_${mark}_l`]) expect(BOSS_EFFECTS.clips[name]?.loop, name).toBe(true);
    expect(eliteMarkOf('combat_ability:giant_slam')).toBeUndefined();
  });
});
