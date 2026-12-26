/**
 * Quiet work with small tools: a blowpipe, a lock, a vial and a blade, a cosh, a cloth, a line between two hands, and dragging somebody who
 * sleeps. Arms and tools are drawn (families/quiet-tools of the art workshop); legs, step and depth are those of the low walk, as with the blows.
 */
export const QUIET_FRAMES = { pipe: 7, coat: 6, pick: 6, cosh: 6, cloth: 7, line: 7, drag: 1 } as const;
export type QuietMove = keyof typeof QUIET_FRAMES;
/** How far the upper body sinks, and in `along` how far it leans towards where the actor looks (from the side only). */
interface Lean { readonly down: readonly number[]; readonly along?: readonly number[] }
const LEANS: Readonly<Record<QuietMove, Lean>> = {
  pipe: { down: [3, 3, 3, 3, 3, 3, 3] },
  coat: { down: [0, 0, 0, 0, 0, 0] },
  pick: { down: [4, 4, 4, 4, 4, 4] },
  cosh: { down: [3, 2, 1, 1, 1, 2], along: [0, 0, 0, 1, 1, 0] },
  cloth: { down: [3, 1, 1, 1, 2, 5, 0], along: [0, 0, 1, 1, 1, 1, 0] },
  line: { down: [3, 1, 0, 1, 2, 4, 0], along: [0, 0, 0, -1, -1, 0, 0] },
  drag: { down: [4], along: [1] },
};
export const isQuietMove = (move: string): move is QuietMove => Object.hasOwn(QUIET_FRAMES, move);
/** From this depth on the knees are bent, and the legs are those of somebody who stands low. */
const LOW = 2;
/** `steps`: the frame of the walk of somebody who drags; they go backwards, so the steps run the other way. */
export function quietStride(move: QuietMove, face: 'down' | 'right' | 'up', frame: number, steps?: number): { readonly group: string; readonly index: number; readonly bob: number; readonly shift: number } {
  const { down, along } = LEANS[move], at = Math.max(0, Math.min(down.length - 1, frame)), bob = down[at]!, shift = face === 'right' ? along?.[at] ?? 0 : 0;
  if (steps !== undefined) return { group: `sneak_${face}`, index: (5 - steps % 6) % 6, bob, shift };
  return { group: `${bob >= LOW ? 'crouch' : 'idle'}_${face}`, index: 0, bob, shift };
}
