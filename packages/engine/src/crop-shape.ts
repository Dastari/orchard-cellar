import type { LoadedAsset } from '@orchard/ui';
import { weatherCellNoise } from './weather-effects.js';

/** The shapes a crop can be drawn in. A picture without the later ones always grows in its first shape. */
const SHAPES = ['base', 'shape_2', 'shape_3'] as const;
const TILE = 16;

/**
 * Which shape the plant on this spot has. It depends on the place alone, so a plant keeps its shape while it grows and
 * everybody sees the same field.
 */
export function cropShape(asset: LoadedAsset, x: number, y: number): string {
  const shapes = SHAPES.filter(shape => (asset.metadata.animations[shape]?.length ?? 0) > 0);
  if (shapes.length < 2) return 'base';
  return shapes[Math.floor(weatherCellNoise(Math.floor(x / TILE), Math.floor(y / TILE), 0x43524f50) * shapes.length)]!;
}
