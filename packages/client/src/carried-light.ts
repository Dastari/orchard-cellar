import { playerLightPosition, type PointLight } from '@orchard/engine/lighting';
import { deterministicFlameFlicker } from '@orchard/engine/light-sources';
import type { ItemContentDefinition } from '@orchard/sim';

/** The light of a lantern or torch in somebody's hand, the same for players and for guards. `(x, y)` is where they stand; a flame of its own `seed` flickers with `tick`. */
export function carriedPointLight(light: NonNullable<ItemContentDefinition['light']>, x: number, y: number, seed: bigint, tick: number | bigint, fartherTiles = 0): PointLight {
  const [worldX, worldY] = playerLightPosition(x, y), radiusTiles = light.radiusTiles + fartherTiles, [r, g, b] = light.color;
  const flicker = light.profile === 'flicker' ? deterministicFlameFlicker(seed, tick) : { radiusOffset: 0, strengthPerMille: 1000 };
  return {
    worldX, worldY, receiverDirectionWorldY: y,
    radiusTiles: radiusTiles + flicker.radiusOffset,
    steady: { radiusTiles, strengthPerMille: 1000 },
    color: { r, g, b }, strengthPerMille: flicker.strengthPerMille,
    profile: light.profile === 'flicker' ? 'flame' : 'steady',
  };
}
