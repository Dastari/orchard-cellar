import { describe, expect, it } from 'vitest';
import { groundReached } from './blow-ground.js';
import { blowSource, commitAbility, shapeHolds, abilityAreas, shelteredBy } from './combat-ability.js';
import type { CombatPoint } from './combat-actions.js';
import { parseCombatAbilityFields } from './content/combat-ability-definition.js';
import { shotObstructed } from './ranged.js';
import { TILE_SIZE_FIXED as T, type CollisionMap } from './state.js';

const row = (fields: object) => parseCombatAbilityFields({ name: 'Test', reachTiles: 8, windUpTicks: 12, activeTicks: 4, recoveryTicks: 10, cooldownTicks: 60, ...fields });
const at = (x: number, y: number) => ({ x: x * T, y: y * T });
const open: CollisionMap = { width: 40, height: 40, blocked: new Uint8Array(1600) };
/** A wall two tiles wide and high. */
const walled: CollisionMap = { ...open, obstacles: [{ left: 24 * T, right: 26 * T, top: 19 * T, bottom: 21 * T }] };
const origin = at(20, 20), stone = { ...at(24, 20), radius: T };
const inside = (outline: readonly CombatPoint[], { x, y }: CombatPoint): boolean => {
  let result = false;
  outline.forEach((b, index) => { const a = outline[(index + outline.length - 1) % outline.length]!;
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) result = !result; });
  return result;
};
const forms = { shot: { form: 'shot', widthTiles: 6 }, line: { form: 'line', widthTiles: 2 }, ring: { form: 'ring' }, cone: { form: 'cone', degrees: 70 }, arc: { form: 'arc', degrees: 200 } };

describe('the ground a blow gets to', () => {
  it('is all of it when nothing lies in the way, and is never asked for what falls from above or for a body', () => {
    const over = commitAbility(row({ form: 'shot', widthTiles: 6 }), 1n, 100n, origin, at(28, 20));
    expect(groundReached(row({ form: 'shot', widthTiles: 6 }), over, [], open)).toBeNull();
    expect(groundReached(row({ form: 'shot', widthTiles: 6 }), over, [{ ...at(10, 20), radius: T }], open)).toBeNull();
    for (const form of ['lob', 'leap', 'charge']) expect(groundReached(row({ form, widthTiles: 2 }), over, [stone], walled), form).toBeNull();
  });
  it('a wave six tiles wide is stopped behind the stone alone, not beside it', () => {
    const wave = row(forms.shot), ground = groundReached(wave, commitAbility(wave, 1n, 100n, origin, at(28, 20)), [stone], open)!;
    expect([at(27, 20), at(27, 20.5), at(27, 19.5)].map(place => inside(ground, place))).toEqual([false, false, false]);
    expect([at(23, 20), at(27, 21.5), at(27, 18.5), at(19, 20)].map(place => inside(ground, place))).toEqual([true, true, true, true]);
  });
  it('a wave runs over an edge one step high and ends at one of two, as every shot does', () => {
    const wave = row(forms.shot), over = commitAbility(wave, 1n, 100n, origin, at(28, 20)), rises = (steps: number): CollisionMap => ({ ...open, elevations: Uint8Array.from({ length: 1600 }, (_, cell) => cell % 40 >= 25 ? steps : 0) });
    expect(groundReached(wave, over, [], rises(1))).toBeNull();
    const ground = groundReached(wave, over, [], rises(2))!;
    expect([inside(ground, at(24.5, 20)), inside(ground, at(26, 20)), inside(ground, at(26, 22))]).toEqual([true, false, false]);
  });
  // What is shown as safe must be safe: everywhere, for every form, behind stones and walls, straight and aslant.
  for (const [name, fields] of Object.entries(forms)) for (const aim of [at(28, 20), at(27, 23)]) for (const [what, things, land] of [['a stone', [stone], open], ['a wall', [], walled]] as const) {
    it(`never shows a ${name} shorter than it is behind ${what}, aimed at ${aim.x / T},${aim.y / T}`, () => {
      const ability = row(fields), cast = commitAbility(ability, 1n, 100n, origin, aim), ground = groundReached(ability, cast, things, land)!;
      expect(ground).not.toBeNull();
      let safe = 0, harmed = 0;
      for (let y = 11; y <= 29; y += 0.23) for (let x = 11; x <= 30; x += 0.23) {
        const place = at(x, y), from = blowSource(ability, cast, place);
        if (!abilityAreas(ability, cast).some(({ shape }) => shapeHolds(shape, place))) continue;
        const free = shotObstructed(from, place, land) || things.some(thing => shelteredBy(thing, from, place));
        if (free) { if (!inside(ground, place)) safe++; } else { harmed++; expect(inside(ground, place), `${x},${y}`).toBe(true); }
      }
      expect(safe).toBeGreaterThan(5); expect(harmed).toBeGreaterThan(10);
    });
  }
});
