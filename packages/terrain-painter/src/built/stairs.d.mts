/** What the pen draws on: `mark` files every px. */
export interface PenTarget {
  readonly width: number;
  readonly height: number;
  /** Place of its top left corner, in px of the map. */
  readonly ox: number;
  readonly oy: number;
  readonly mark: (x: number, y: number, colour: ArrayLike<number>, strength: number) => void;
}
export type BuiltKind = 'wood' | 'stone';
export function runOf(steps: number): number;
export function fromSouth(target: PenTarget, kind: BuiltKind, x0: number, x1: number, lip: number, foot: number): void;
export function fromSide(target: PenTarget, kind: BuiltKind, low: number, dir: 1 | -1, back: number, front: number, steps: number): void;
