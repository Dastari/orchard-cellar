import type { WoodSet } from './woodsquare.mjs';
export interface WoodCase { readonly name: string; readonly x0: number; readonly y0: number; readonly level: (x: number, y: number) => number; readonly wood: (x: number, y: number) => string | null; readonly dry: (x: number, y: number) => boolean; readonly roof?: true }
export const CASES: readonly WoodCase[];
export function run(square: WoodCase, sets: (kind: string) => WoodSet): string;
export function patch(x: number, y: number, seed: number, share?: number): 0 | 1;
