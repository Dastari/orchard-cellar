import type { Direction } from '@orchard/sim';
import { actionToolFlipsForDirection, characterSheetFacing } from '@orchard/sim/character-animation';
import { blowStride } from './blow-stride.js';
import { isQuietMove, quietStride } from './quiet-moves.js';
import { grips, swing } from '../rig-anchors.js';
import type { CarryClass, Wardrobe } from './catalogue.js';
import { FIGURE_FOOT, FIGURE_SIZE, type FigureOptions } from './compose.js';
import type { FigurePose } from './figures.js';
import { carryClass } from './layers.js';
import type { WardrobeLook } from './look.js';

/**
 * What somebody does with the thing they have selected. `rest`: it is on the back or at the belt and both arms hang down.
 * `ready`: it is in the hand, before or after its use. `reach`: the short moment in between, with the hand over the shoulder.
 * Lights, pails, small and big things are always in the hand, so they know no difference.
 */
export type HoldState = 'rest' | 'reach' | 'ready';
export interface ActorMotion {
  readonly facing: Direction;
  readonly moving: boolean;
  /** Frame of the walk, or a slow clock while standing. */
  readonly frame: number;
  /** The clock of a flame; it does not follow the steps. */
  readonly flame?: number;
  readonly hold?: HoldState;
  /** `drawing`: a bow that is still being drawn; its frames are 0 to 2. */
  readonly action?: { readonly kind: string; readonly frame: number; readonly drawing?: boolean } | null;
  readonly cast?: { readonly gesture: CastGesture; readonly released: boolean } | null;
  /** Both hands are on a wall or a rope; `frame` goes on with the way. Whatever was in the hand is put away. */
  readonly climbing?: boolean;
  /** They walk or stand low. Heavy work is still done upright. */
  readonly low?: boolean;
  /** What somebody of the village does on the spot. Only their own clothes have drawings for work, meals and washing. */
  readonly task?: 'work' | 'eat' | 'wash' | 'sit' | 'lie';
}
/** Somebody who sits changes a little every third step of the clock. */
const SIT_STEPS = 3;
/** `thrust`: the staff is gathered and then points at the target, for what is thrown. `call`: both arms go up, for what is called. */
export type CastGesture = 'thrust' | 'call';
/** The upper body in each frame of a jump: down for the leap, up in the air. */
const JUMP_BOB = [1, 2, -6, -6, -4, -2] as const;
/** The upper body is higher in a walk than in somebody who stands, and sinks with each step. */
export function strideBob(frame: number): number { return ((Math.floor(frame) % 6 + 6) % 6) % 3 - 2; }
type Stride = NonNullable<FigureOptions['stride']>;
/** The upper body in the low walk and in somebody who stands low, against one who stands upright. */
const SNEAK_BOB = [2, 3, 3, 2, 3, 3] as const, CROUCH_BOB = [3, 3, 4, 4, 4, 3] as const;
function lowStride(face: string, moving: boolean, frame: number): Stride { const index = frame % 6; return moving ? { group: `sneak_${face}`, index, bob: SNEAK_BOB[index]! } : { group: `crouch_${face}`, index, bob: CROUCH_BOB[index]! }; }
function jumpStride(face: string, frame: number): Stride { const index = Math.min(5, Math.max(0, frame)); return { group: `jump_${face}`, index, bob: JUMP_BOB[index]! }; }
/** A blow out of the low walk is a short thrust: drawn back on bent knees, one step into it, held, and down again. The arms keep the thing as it is held
 * ready, so it fits everything that is carried so, and there is no white arc of an open swing. The legs are those of the low walk, so it fits all clothes. */
const THRUST = {
  right: [['crouch', 2, 4, -3], ['sneak', 1, 2, 4], ['sneak', 1, 3, 5], ['crouch', 0, 3, 1]],
  up: [['crouch', 2, 5, 0], ['sneak', 1, 0, 0], ['sneak', 1, -1, 0], ['crouch', 0, 3, 0]],
  down: [['crouch', 2, 1, 0], ['sneak', 1, 5, 0], ['sneak', 1, 6, 0], ['crouch', 0, 3, 0]],
} as const;
function thrustStride(face: 'down' | 'right' | 'up', frame: number): Stride {
  const steps = THRUST[face], [legs, index, bob, shift] = steps[Math.min(steps.length - 1, Math.max(0, frame))]!;
  return { group: `${legs}_${face}`, index, bob, shift };
}
/** The frames of a bow: 0 ready, 1 to 3 drawing, 4 loosed, 5 lowering. A shot has been drawn before, so it is only loosed. */
const DRAWN = [1, 2, 3] as const, LOOSED = 4, LOWERED = 5;
const BLOW = /^swing_(axe|pickaxe|hoe)$/;
/** After the blow the thing goes straight back to where it is held ready. */
const BLOW_FRAMES = 4;

/** How the hands move at a trade bench: pictures of heavier work, played slowly and to and fro. `fps` is their own speed. */
export const BENCH_POSES: Readonly<Record<string, { readonly fps: number; readonly steps: readonly (readonly [group: string, index: number])[] }>> = {
  work_scrape: { fps: 6, steps: [['swing_hoe', 3], ['swing_hoe', 2], ['swing_hoe', 1], ['swing_hoe', 1], ['swing_hoe', 2], ['swing_hoe', 3]] },
  work_stitch: { fps: 4, steps: [['idle_carry', 0], ['idle_carry', 0], ['water', 2], ['water', 3], ['water', 3], ['water', 2]] },
  work_turn: { fps: 6, steps: [['swing_axe', 3], ['swing_axe', 2], ['swing_axe', 1], ['swing_axe', 2], ['swing_axe', 3], ['swing_axe', 4]] },
  work_stir: { fps: 5, steps: [['water', 2], ['water', 5], ['water', 3], ['water', 4], ['water', 5], ['water', 2]] },
  work_hammer: { fps: 7, steps: [['swing_pickaxe', 4], ['swing_pickaxe', 0], ['swing_pickaxe', 0], ['swing_pickaxe', 1], ['swing_pickaxe', 1], ['swing_pickaxe', 2], ['swing_pickaxe', 3]] },
  work_saw: { fps: 8, steps: [['swing_hoe', 3], ['swing_hoe', 2], ['swing_hoe', 1], ['swing_hoe', 2]] },
};
/** The arms for a thing in the hand, or undefined when there is none. */
function handPose(look: WardrobeLook, wardrobe: Wardrobe | undefined, carry: CarryClass | undefined, facing: Direction): string | undefined {
  const size = look.held?.thing === undefined ? undefined : wardrobe?.things[look.held.thing];
  if (carry?.ready === 'bow') return facing === 'upLeft' || facing === 'upRight' ? 'bow_high' : facing === 'downLeft' || facing === 'downRight' ? 'bow_low' : 'bow';
  return carry?.ready ?? (size === undefined ? undefined : size === 'big' ? 'carry' : 'small');
}
/** The pose of somebody on foot. This is the only place that decides it: the world, the camp, the character window and Studio all ask here. */
export function actorPose(look: WardrobeLook, motion: ActorMotion, wardrobe: Wardrobe | undefined): FigurePose {
  const face = characterSheetFacing(motion.facing), { action, moving, cast, hold = 'rest' } = motion, frame = Math.max(0, Math.floor(motion.frame));
  const carry = carryClass(look, wardrobe), hand = handPose(look, wardrobe, carry, motion.facing), jump = action?.kind === 'jump';
  // There is no picture of a climber who looks at us: that side of a hill is never seen.
  if (motion.climbing && wardrobe?.sheets.get('base')?.groups.has(`climb_${face}`)) return { group: `climb_${face}`, index: frame % 6 };
  if (motion.task === 'sit') return { group: `sitting_${face}`, index: Math.floor(frame / SIT_STEPS) % 2 };
  if (motion.task === 'lie') return { group: 'lying_right', index: Math.floor(frame / SIT_STEPS) % 2 };
  // The legs stand still, so that they are those of every other pair of trousers.
  if (motion.task) return { group: `${motion.task}_${face}`, index: frame % 6, stride: { group: `idle_${face}`, index: 0, bob: 0 } };
  const low = motion.low && !jump ? lowStride(face, moving, frame) : undefined;
  const stride = jump ? jumpStride(face, action.frame) : low ?? (moving ? { group: `walk_${face}`, index: frame % 6, bob: strideBob(frame) } : undefined);
  // The arms of somebody who walks low stay above the knee, and what they hold off the ground.
  const arms = (name: string, index = 0): FigurePose => ({ group: `${low ? 'low' : 'idle'}_${name}_${face}`, index, ...(stride ? { stride } : {}) });
  if (cast) return arms('cast', cast.gesture === 'call' ? 2 : cast.released ? 1 : 0);
  // The first moment of a use, when the thing comes off the back.
  if (action && !jump && hold === 'reach' && carry?.rest === 'back') return arms('reach');
  if (action && action.kind.startsWith('quiet_')) {
    const move = action.kind.slice('quiet_'.length);
    if (isQuietMove(move)) return { group: `quiet_${move}_${face}`, index: action.frame, stride: quietStride(move, face, action.frame, move === 'drag' && moving ? frame : undefined) };
  }
  if (action && action.kind.startsWith('blow_')) {
    const lean = blowStride(action.kind, face, action.frame, moving ? { group: `walk_${face}`, index: frame % 6, bob: strideBob(frame) } : undefined);
    return { group: `${action.kind}_${face}`, index: action.frame, stride: lean };
  }
  if (action && !jump) {
    const bench = BENCH_POSES[action.kind]?.steps;
    if (bench) { const [group, index] = bench[action.frame % bench.length]!; return { group: `${group}_${face}`, index }; }
    if (action.kind === 'ranged_weapon') {
      const step = action.drawing ? DRAWN[Math.min(2, action.frame)]! : action.frame >= LOWERED ? LOWERED : LOOSED;
      // A sling has no string to draw: it is gathered and thrown.
      return carry?.ready === 'bow' || !hand ? arms(hand ?? 'bow', step) : step === LOWERED ? arms(hand) : arms('cast', step === LOOSED ? 1 : 0);
    }
    if (hand && carry?.rest !== 'hand' && BLOW.test(action.kind) && action.frame >= BLOW_FRAMES) return arms(hand);
    if (low && action.kind === 'swing_sword' && (hand === 'one' || hand === 'two')) return { group: `low_${hand}_${face}`, index: 0, stride: thrustStride(face, action.frame) };
    return { group: `${action.kind}_${face}`, index: action.frame };
  }
  const flame = Math.max(0, Math.floor(motion.flame ?? frame)) % 6;
  if (hand && (carry === undefined || carry.rest === 'hand')) return arms(hand, carry === undefined ? 0 : flame);
  if (hand && hold === 'ready') return arms(hand);
  if (carry?.rest === 'back' && hold === 'reach') return arms('reach');
  if (low) return { group: low.group, index: low.index };
  return jump ? { group: `jump_${face}`, index: action.frame } : { group: `${moving ? 'walk' : 'idle'}_${face}`, index: frame % 6 };
}
/** Where the upper body of a rider is in every frame of `mount`, against somebody who stands. */
const SADDLE_BOB = [-9, -8, -8, -7, -9, -8], TROT_BOB = [-9, -8, -8, -9, -9, -9], SADDLE_SHIFT = { down: 1, right: -3, up: 1 } as const;
/** The pose of a rider: the thing is on the back, and only a bow comes to the hands. `index` is the frame of the `mount` group. */
export function riderPose(look: WardrobeLook, motion: Pick<ActorMotion, 'facing' | 'hold' | 'action'>, index: number, wardrobe: Wardrobe | undefined): FigurePose {
  const shooting = motion.action?.kind === 'ranged_weapon'; if (!shooting && (motion.hold !== 'ready' || carryClass(look, wardrobe)?.ready !== 'bow')) return { group: 'mount', index };
  const pose = actorPose(look, { ...motion, hold: 'ready', moving: false, frame: 0, low: false, climbing: false }, wardrobe);
  return { ...pose, stride: { group: 'mount', index, bob: (index < 6 ? SADDLE_BOB : TROT_BOB)[index % 6]!, shift: SADDLE_SHIFT[characterSheetFacing(motion.facing)] } };
}

export interface FigureAnchor { readonly x: number; readonly y: number }
type Table = Readonly<Record<'down' | 'right' | 'up', readonly (readonly number[])[]>>;
/** The hand at the side of the body that carries tools, staffs and lights. */
const HOLD: Readonly<Record<string, readonly [number, number]>> = { down: [25, 35], right: [26, 34], up: [38, 35] };
/** Hand and tip of the held thing in the 64x64 cell, mirrored for an actor that looks left. `end` is the far end of a thing in the hand. */
export function figureAnchors(pose: FigurePose, flip: boolean, hands: Wardrobe['hands'], end?: readonly [number, number]): { readonly hand: FigureAnchor; readonly tip?: FigureAnchor } {
  const cut = pose.group.lastIndexOf('_'), kind = pose.group.slice(0, cut), face = pose.group.slice(cut + 1) as keyof Table;
  const table: Table | undefined = kind === 'idle' || kind === 'walk' ? grips[kind] : kind === 'swing_axe' || kind === 'swing_sword' ? swing[kind] : undefined;
  const rows = hands[pose.group] ?? table?.[face], [x, y, tipX, tipY] = rows?.[pose.index % rows.length] ?? HOLD[face] ?? [32, 34];
  const [endX, endY] = end ?? (kind.startsWith('swing') ? [tipX, tipY] : []);
  const down = pose.stride?.bob ?? 0, right = pose.stride?.shift ?? 0, point = (px: number, py: number): FigureAnchor => ({ x: flip ? FIGURE_SIZE - 1 - px - right : px + right, y: py + down });
  return { hand: point(Math.round(x!), Math.round(y!)), ...(endX === undefined || endY === undefined ? {} : { tip: point(endX, endY) }) };
}
export function facesLeft(facing: Direction): boolean { return actionToolFlipsForDirection(facing); }
/** Column of the actor's foot after mirroring. */
export function footColumn(flip: boolean): number { return flip ? FIGURE_SIZE - 1 - FIGURE_FOOT[0] : FIGURE_FOOT[0]; }
