import type { LayerSquareInput } from './layer-square.mjs';

export interface GoldenLayers extends LayerSquareInput {
  readonly name: string;
  readonly x0: number;
  readonly y0: number;
}

export const SQUARES: readonly GoldenLayers[];
export function run(squares: readonly GoldenLayers[]): string[];
