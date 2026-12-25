import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { abilityAreas, TILE_SIZE_FIXED, type AbilityCast, type CombatAbilityFields } from '@orchard/sim';
import { FOE_EFFECTS, FOE_MISSILES, foeMissilesAt, thrownTicks, type FoeMissileName } from './foe-missiles.js';

const T = TILE_SIZE_FIXED, cast: AbilityCast = { sequence: 3n, startedTick: 100n, originX: 10 * T, originY: 10 * T, targetX: 16 * T, targetY: 10 * T, tellTicks: 22, activeTicks: 2, recoveryTicks: 16 };
const lob = { form: 'lob', aim: 'target', reachTiles: 8, widthTiles: 1, projectile: 'foe_thrown_stone' } as unknown as CombatAbilityFields;
const at = (ability: CombatAbilityFields, tick: number, now = cast) => foeMissilesAt(ability, now, now.startedTick + BigInt(tick));

describe('what monsters throw', () => {
  it('comes down where and when the server strikes', () => {
    const strike = abilityAreas(lob, cast)[0]!, thrown = strike.from - thrownTicks(lob, cast.tellTicks);
    expect(at(lob, thrown - 1)).toEqual([]);
    expect(at(lob, thrown)[0]).toMatchObject({ animation: 'fly', x: 160, y: 160 });
    expect(at(lob, strike.from - 1)[0]!.animation).toBe('fly');
    expect(at(lob, strike.from)[0]).toMatchObject({ name: 'foe_stone_burst', animation: 'burst', seconds: 0, x: 256, y: 160, high: 0 });
    expect(at(lob, strike.from + 12)).toEqual([]);
    const heights = Array.from({ length: 9 }, (_, tick) => at(lob, thrown + tick)[0]!.high);
    expect(Math.max(...heights)).toBeGreaterThan(heights[0]!);
    expect(heights.at(-1)!).toBeLessThan(heights[0]!);
  });
  it('leaves a web on the ground as long as it holds somebody', () => {
    const web = { ...lob, projectile: 'foe_web_shot' } as CombatAbilityFields;
    expect(at(web, 22 + 25)[0]).toMatchObject({ name: 'foe_web_net', animation: 'burst' });
    expect(at(web, 22 + 30)).toEqual([]);
  });
  it('flies straight along the band of a shot, and one for each of a volley', () => {
    const shot = { ...lob, form: 'shot' } as CombatAbilityFields, long = { ...cast, activeTicks: 10 };
    expect(thrownTicks(shot, 22)).toBe(0);
    expect(at(shot, 21, long)).toEqual([]);
    expect(at(shot, 26, long)[0]).toMatchObject({ animation: 'fly', x: 208, y: 160 });
    expect(at({ ...shot, form: 'volley', degrees: 40, count: 3 } as CombatAbilityFields, 25, long)).toHaveLength(3);
  });
  it('leaves the missiles of others alone', () => {
    expect(at({ ...lob, projectile: 'icicle' } as CombatAbilityFields, 20)).toEqual([]);
  });
  it('knows a picture for every `foe_` missile of the content, and has every sprite with its groups', () => {
    const named = [...bootstrapContentRegistry().combatAbilities.values()].flatMap(ability => ability.projectile?.startsWith('foe_') ? [ability.projectile] : []);
    for (const name of named) expect(FOE_MISSILES[name as FoeMissileName], name).toBeDefined();
    for (const [name, { lands }] of Object.entries(FOE_MISSILES)) for (const [sprite, group] of [[name, 'fly'], [lands, 'burst']] as const) {
      const file = new URL(`../../assets/effects/${sprite}.sprite.json`, import.meta.url);
      expect(existsSync(file), sprite).toBe(true);
      expect((JSON.parse(readFileSync(file, 'utf8')) as { frames: Record<string, unknown[]> }).frames[group]?.length, `${sprite} ${group}`).toBeGreaterThan(0);
      expect(FOE_EFFECTS).toContain(sprite);
    }
  });
});
