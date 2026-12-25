import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { FOE_BODY_LIMITS, foeTargetBox, nearestOfFoe } from './foe-body.js';
import { runtimeHearthEnemyDefinition } from './hearth-encounters.js';
import { TILE_SIZE_FIXED as T } from './state.js';
import { toolSwingContains } from './tool-swing.js';

const at = { x: 50 * T, y: 50 * T }, giant = { wideTiles: 4, highTiles: 6 }, swing = { rangeFixed: 1.5 * T, arcDegrees: 90 };
describe('the body of a great foe', () => {
  it('is reached by a sword at its feet, not only between them', () => {
    const beside = { x: 47 * T, y: 50 * T };
    expect(toolSwingContains(beside, 'right', nearestOfFoe(undefined, at, beside), swing)).toBe(false);
    expect(nearestOfFoe(giant, at, beside)).toEqual({ x: 48 * T, y: 50 * T });
    expect(toolSwingContains(beside, 'right', nearestOfFoe(giant, at, beside), swing)).toBe(true);
    expect(toolSwingContains(beside, 'left', nearestOfFoe(giant, at, beside), swing)).toBe(false);
  });
  it('is half as deep as it is wide, and somebody between its feet touches it at once', () => {
    expect(nearestOfFoe(giant, at, { x: 50 * T, y: 54 * T })).toEqual({ x: 50 * T, y: 51 * T });
    const under = { x: 50.5 * T, y: 50.2 * T }; expect(nearestOfFoe(giant, at, under)).toEqual(under);
  });
  it('takes an arrow where it is seen', () => expect(foeTargetBox(giant, at)).toEqual({ left: 48 * T, right: 52 * T, top: 44 * T, bottom: 51 * T }));
  it('belongs to each boss in the content, and to nobody who is no larger than a person', () => {
    const registry = bootstrapContentRegistry();
    for (const kind of ['river_giant', 'parasol_queen', 'rime_stag']) {
      const body = runtimeHearthEnemyDefinition(registry, kind)!.body!;
      expect(body.wideTiles, kind).toBeGreaterThan(2); expect(body.wideTiles).toBeLessThanOrEqual(FOE_BODY_LIMITS.wideTiles);
    }
    expect(runtimeHearthEnemyDefinition(registry, 'sporeling')!.body).toBeUndefined();
  });
});
