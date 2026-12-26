/**
 * How the body goes with a blow. The arms and the weapon are drawn (families/weapons of the art workshop); legs, step and lean are
 * those of the walk, moved by whole pixels, so every pair of trousers fits.
 *
 * Six frames: 0 gathers, 1 is wound up, 2 and 3 strike, 4 follows through, 5 goes back. `along`: pixels towards where the actor
 * looks. `down`: how far the upper body sinks into the knees.
 */
interface Lean { readonly along: readonly number[]; readonly down: readonly number[]; /** The frame of the walk whose legs stand under the strike: 1 and 4 are wide steps. */ readonly step: readonly number[] }
const EVEN: Lean = { along: [0, -1, 1, 2, 1, 0], down: [0, 0, 0, 1, 1, 0], step: [-1, -1, 1, 1, 1, -1] };
const HARD: Lean = { along: [0, -1, 2, 3, 2, 0], down: [0, -1, 0, 2, 2, 1], step: [-1, -1, 1, 1, 1, -1] };
const FAR: Lean = { along: [-1, -2, 3, 4, 2, 0], down: [0, 1, 1, 1, 1, 0], step: [-1, 4, 1, 1, 1, -1] };
const STILL: Lean = { along: [0, 0, 0, -1, 0, 0], down: [0, 1, 1, 1, 0, 0], step: [-1, -1, -1, -1, -1, -1] };
const LEANS: Readonly<Record<string, Lean>> = { slash: EVEN, twin: EVEN, sweep: EVEN, chop: HARD, smash: HARD, stab: FAR, lance: FAR, bash: FAR, guard: STILL, pry: STILL };
/** In the walk the upper body stands one or two pixels higher than in somebody who stands. */
const WALK_LIFT = [-2, -1, 0, -2, -1, 0] as const;

export interface BlowStride { readonly group: string; readonly index: number; readonly bob: number; readonly shift: number }
export function blowStride(kind: string, face: 'down' | 'right' | 'up', frame: number, walk?: { readonly group: string; readonly index: number; readonly bob: number }): BlowStride {
  const lean = LEANS[kind.slice('blow_'.length).replace(/back$/, '')] ?? EVEN, at = Math.max(0, Math.min(5, frame));
  const along = lean.along[at]!, down = lean.down[at]!, step = lean.step[at]!;
  const legs = walk ?? (step < 0 ? { group: `idle_${face}`, index: 0, bob: 0 } : { group: `walk_${face}`, index: step, bob: WALK_LIFT[step]! + 1 });
  // Seen from the front or the back a step forward goes down or up the screen; two pixels are enough there.
  const flat = Math.max(-1, Math.min(2, along));
  return { group: legs.group, index: legs.index, bob: legs.bob + down + (face === 'down' ? flat : face === 'up' ? -flat : 0), shift: face === 'right' ? along : 0 };
}
