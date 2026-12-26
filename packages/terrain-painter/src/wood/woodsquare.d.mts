import type { PainterCell } from '../pack.js';

export interface WoodPicture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
/** A tree with its trunk and its crown; both pictures have the same foot. */
export interface WoodTree { readonly size: number; readonly trunk: WoodPicture | null; readonly crown: WoodPicture | null; readonly foot: readonly [number, number] }
export interface WoodPlant { readonly im: WoodPicture; readonly foot: readonly [number, number] }
/** The trees of one kind of forest, and how it is planted. */
export interface WoodSet {
  readonly plan?: readonly unknown[];
  readonly mood?: Readonly<Record<string, unknown>>;
  readonly trees: readonly WoodTree[]; readonly low: readonly WoodPlant[]; readonly bush: readonly WoodPlant[];
}

/** A tile of a forest square. `roof`: it is not in this picture but in the closed roof of that kind, `at` counts there, 32 tiles a row. */
export interface WoodCell extends PainterCell { readonly whole?: true; readonly roof?: string }
export interface WoodSquare {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  readonly cells: readonly WoodCell[];
  /** Map tiles that are closed in part, in rows of quarter tiles from north to south. */
  readonly solid: readonly { readonly x: number; readonly y: number; readonly rows: readonly string[] }[];
}
type Ask<V> = (x: number, y: number) => V;
export function roofOf(set: WoodSet): WoodPicture;
export function woodSquare(input: {
  readonly covered?: Ask<boolean>; readonly entrance?: Ask<boolean>;
  readonly x0: number; readonly y0: number; readonly level: Ask<number>; readonly tree: Ask<number>; readonly under: Ask<number>; readonly walk: Ask<boolean>;
  readonly set: { readonly sets: Readonly<Record<string, WoodSet>> }; readonly kind: Ask<string>; readonly roof: Readonly<Record<string, WoodPicture>>;
}): WoodSquare;
export const VERSION: number;
