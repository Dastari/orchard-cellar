import { commitAbility, TILE_SIZE_FIXED as T, type CollisionMap, type CombatAbilityFields } from '@orchard/sim';
import { expect, it } from 'vitest';
import { WarningCover } from './warning-cover.js';

it('keeps the ground of a blow until a stone comes or goes, the land changes, or the next blow begins', () => {
  const wave: CombatAbilityFields = { name: 'Wave', form: 'shot', widthTiles: 4, reachTiles: 8, windUpTicks: 12, activeTicks: 4, recoveryTicks: 10, cooldownTicks: 60, aim: 'target' };
  const land: CollisionMap = { width: 40, height: 40, blocked: new Uint8Array(1600) }, stone = { id: 1n, x: 14 * T, y: 10 * T, radius: T };
  const cast = commitAbility(wave, 1n, 100n, { x: 10 * T, y: 10 * T }, { x: 18 * T, y: 10 * T }), cover = new WarningCover();
  const first = cover.reached('7', wave, cast, [stone], land);
  expect(first).not.toBeNull();
  // The rows of attacks are new objects each tick, the blow is the same.
  expect(cover.reached('7', wave, { ...cast }, [{ ...stone }], land)).toBe(first);
  expect(cover.reached('7', wave, cast, [], land)).toBeNull();
  expect(cover.reached('7', wave, cast, [stone], land)).not.toBe(first);
  const again = cover.reached('7', wave, cast, [stone], land);
  expect(cover.reached('7', wave, cast, [stone], { ...land })).not.toBe(again);
  cover.keep(new Set(['8']));
  expect(cover.reached('7', wave, cast, [stone], land)).not.toBe(again);
});
