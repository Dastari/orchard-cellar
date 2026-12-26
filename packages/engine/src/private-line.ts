import { paintPrivateLine } from '@orchard/ui/game';

/** The line of a private area on the floor of a picture of the world, the same one that players see. `mark`: with the palm or the blades in the middle of it. */
export function drawPrivateLineOnFloor(context: CanvasRenderingContext2D, line: 'yellow' | 'red', from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, scale: number, mark: boolean): void {
  context.save(); paintPrivateLine(context, from, to, scale, mark, line === 'red' ? 'attacked' : 'asked'); context.restore();
}
