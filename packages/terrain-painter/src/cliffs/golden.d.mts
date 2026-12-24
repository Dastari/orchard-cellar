import type { WallSquareInput, WallWay } from './square.mjs';

export interface GoldenSquare {
  readonly name: string;
  readonly x0: number;
  readonly y0: number;
  readonly rows: readonly string[];
  readonly rock: readonly string[];
  readonly rocks: Readonly<Record<string, string>>;
  readonly stairs: readonly { readonly level: number; readonly x: number; readonly y: number; readonly look?: 'ramp' }[];
  readonly ways?: readonly WallWay[];
  readonly sand?: boolean;
  readonly key: string | null;
  readonly hash: string;
}

export function input(square: GoldenSquare): WallSquareInput;
export function run(squares: readonly GoldenSquare[]): { key: string | null; hash: string }[];
