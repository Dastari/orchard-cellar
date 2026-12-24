import type { Direction } from '@orchard/sim';
import { actionToolFlipsForDirection, characterSheetFacing } from '@orchard/sim/character-animation';
import { bowAnchors, grips, swing } from '../rig-anchors.js';
import type { Wardrobe } from './catalogue.js';
import { FIGURE_FOOT, FIGURE_SIZE, STRIDE_ROW } from './compose.js';
import type { FigurePose } from './figures.js';
import type { WardrobeLook } from './look.js';

export { STRIDE_ROW };
export interface ActorMotion {
  readonly facing: Direction;
  readonly moving: boolean;
  /** Frame of the walk, or a slow clock while standing. */
  readonly frame: number;
  /** The clock of a flame; it does not follow the steps. */
  readonly flame?: number;
  readonly action?: { readonly kind: string; readonly frame: number } | null;
  readonly cast?: { readonly gesture: CastGesture; readonly released: boolean } | null;
  /** Both hands are on a wall or a rope; `frame` goes on with the way. */
  readonly climbing?: boolean;
}
/** `thrust`: the staff goes back and then forward, for what is thrown. `call`: both arms go up, for what is called. */
export type CastGesture = 'thrust' | 'call';
/** A cast borrows the last and the first frame of a sword stroke, or the arms of a jump on standing legs. */
function castPose({ gesture, released }: NonNullable<ActorMotion['cast']>, face: string, moving: boolean, frame: number): FigurePose {
  const legs = moving ? { group: `walk_${face}`, index: frame % 6, bob: strideBob(frame) } : { group: `idle_${face}`, index: 0, bob: 0 };
  if (gesture === 'thrust') return { group: `swing_sword_${face}`, index: released ? 0 : 3, focus: true, ...(moving ? { stride: legs } : {}) };
  return { group: `jump_${face}`, index: released ? 3 : 2, focus: true, stride: { ...legs, bob: legs.bob + (released ? 5 : 6) } };
}
/** How a design is carried: a blade hangs at the side of the ordinary walk, everything else is held up in front. */
export function carriedInFront(look: WardrobeLook, wardrobe: Wardrobe | undefined): boolean {
  const design = look.held && wardrobe?.held[look.held.design], groups = design && wardrobe?.sheets.get(design.sheet)?.groups;
  return groups !== undefined && !groups.has('idle_down') && groups.has('hold_idle_down');
}
/** After a shot the front hand still holds the weapon and the other arm hangs down: that is how it is carried, seen from the side. */
const CARRIED_SHOT = { group: 'ranged_weapon_right', index: 5 } as const;
/** The upper body in each frame of a jump, against that pose: down for the leap, up in the air. */
const JUMP_BOB = [1, 2, -6, -6, -4, -2] as const;
/**
 * The carrying and jumping poses hold out the back arm, as for a torch. A bow, a crossbow or a sling is in the front hand and
 * points the way they look, so seen from the side the upper body takes another pose. Undefined = the ordinary pose is right.
 */
export function sideShotPose(look: WardrobeLook, legs: 'idle' | 'walk' | 'jump', index: number, wardrobe: Wardrobe | undefined): FigurePose | undefined {
  const design = look.held && wardrobe?.held[look.held.design];
  if (!design || !wardrobe.sheets.get(design.sheet)?.groups.has(CARRIED_SHOT.group)) return undefined;
  if (legs === 'idle') return CARRIED_SHOT;
  if (legs === 'walk') return { ...CARRIED_SHOT, stride: shotStride('right', index) };
  const step = index % 6, bob = JUMP_BOB[step]!; return { ...CARRIED_SHOT, stride: { group: 'jump_right', index: step, bob, from: STRIDE_ROW + bob } };
}
/** Walking legs under an upper body that shoots. A walker stands two pixels higher than a shooter, so the upper body comes up to the waist of the legs. */
export function shotStride(face: string, frame: number): NonNullable<FigurePose['stride']> {
  const bob = strideBob(frame) - 2; return { group: `walk_${face}`, index: frame % 6, bob, from: STRIDE_ROW + bob };
}
/** The upper body sinks by this much in each step of a walk. */
export function strideBob(frame: number): number { return ((Math.floor(frame) % 6 + 6) % 6) % 3; }

export function actorPose(look: WardrobeLook, motion: ActorMotion, wardrobe: Wardrobe | undefined): FigurePose {
  const face = characterSheetFacing(motion.facing), { action, moving } = motion, frame = Math.max(0, Math.floor(motion.frame));
  // Pictures from before there were climbers show them walking, as they did then.
  if (motion.climbing && wardrobe?.sheets.get('base')?.groups.has(`climb_${face}`)) return { group: `climb_${face}`, index: frame % 6 };
  if (motion.cast) return castPose(motion.cast, face, moving, frame);
  if (action) return { group: `${action.kind}_${face}`, index: action.frame,
    ...(moving && action.kind === 'ranged_weapon' ? { stride: shotStride(face, frame) } : {}) };
  const shot = face === 'right' ? sideShotPose(look, moving ? 'walk' : 'idle', frame, wardrobe) : undefined; if (shot) return shot;
  if (carriedInFront(look, wardrobe)) return moving ? { group: `hold_walk_${face}`, index: frame % 5 } : { group: `hold_idle_${face}`, index: Math.max(0, Math.floor(motion.flame ?? frame)) % 6 };
  return { group: `${moving ? 'walk' : 'idle'}_${face}`, index: frame % 6 };
}

export interface FigureAnchor { readonly x: number; readonly y: number }
type Table = Readonly<Record<'down' | 'right' | 'up', readonly (readonly number[])[]>>;
/** The hand at the side of the body that carries tools, staffs and lights. */
const HOLD: Readonly<Record<string, readonly [number, number]>> = { down: [25, 35], right: [26, 34], up: [38, 35] };
/** Hand and tip of the held thing in the 64x64 cell, mirrored for an actor that looks left. `top` is the highest pixel of the held thing. */
export function figureAnchors(pose: FigurePose, flip: boolean, top?: readonly [number, number]): { readonly hand: FigureAnchor; readonly tip?: FigureAnchor } {
  const cut = pose.group.lastIndexOf('_'), kind = pose.group.slice(0, cut), face = pose.group.slice(cut + 1) as keyof Table;
  const table: Table | undefined = kind === 'ranged_weapon' ? bowAnchors : kind === 'idle' || kind === 'walk' ? grips[kind] : kind === 'swing_axe' || kind === 'swing_sword' ? swing[kind] : undefined;
  const rows = table?.[face], [x, y, tipX, tipY] = rows?.[pose.index % rows.length] ?? HOLD[face] ?? [32, 34];
  const [endX, endY] = pose.focus ? top ?? [] : tipX !== undefined && tipY !== undefined ? [tipX, tipY] : kind.startsWith('hold') && top ? top : [];
  const down = pose.stride?.bob ?? 0, point = (px: number, py: number): FigureAnchor => ({ x: flip ? FIGURE_SIZE - 1 - px : px, y: py + down });
  return { hand: point(x!, y!), ...(endX === undefined || endY === undefined ? {} : { tip: point(endX, endY) }) };
}
export function facesLeft(facing: Direction): boolean { return actionToolFlipsForDirection(facing); }
/** Column of the actor's foot after mirroring. */
export function footColumn(flip: boolean): number { return flip ? FIGURE_SIZE - 1 - FIGURE_FOOT[0] : FIGURE_FOOT[0]; }
