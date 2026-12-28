import type { Direction, NpcContentDefinition, NpcOutfitContentDefinition, PersonWork } from '@orchard/sim';
import { drawPlayerFigure, withPlayerArt } from '@orchard/engine/player-figure';
import { actorPose, facesLeft, outfitLook, wardrobeArt, type ActorMotion, type Wardrobe, type WardrobeLook } from '@orchard/ui/wardrobe';
import { weaponSwing } from './gameplay-people-fight.js';

/**
 * What people with an outfit do all day. They have the figure of the players, so each work is a loop of the poses that
 * every piece of clothing is drawn for: gather, strike, follow through, breathe.
 */
export interface LifeFrame {
  readonly motion: ActorMotion;
  /** `bare`: what they hold is put away. `night`: in shirt and trousers, under the blanket of a bedroll. */
  readonly wears: 'work' | 'own' | 'bare' | 'night';
  readonly right: number;
  readonly lower: number;
}
/** Steps of the loops; the clock of the world makes eight a second. R: the tool is held ready. */
const R = -1;
const STRIKE = [0, 0, 0, 1, 2, 3, 3, 4, R, R, R, R] as const;
/** Four blows and a breath, so that nobody works like a mill. */
const BLOWS = [...STRIKE, ...STRIKE, ...STRIKE, ...STRIKE, R, R, R, R, R, R, R, R, R, R, R, R] as const;
/** The fork goes low into the hay, comes up with a load and lets it fall. The wind-up of the hoe is left out: it holds a long fork
 * sideways behind the head, with no hand on it, so from the front it seemed to grow out of the hair. */
const FORK_LOAD = [1, 1, 1, 2, 3, 3, 3, 3, 2, 1] as const;
const FORK = [...FORK_LOAD, ...FORK_LOAD, ...FORK_LOAD, R, R, R, R, R, R, R, R, R, R] as const;
/** The arm goes round, or along a line, between the first and the last frame of the pouring pose, where it is low; at rest in between. */
const ROUND = [0, 0, R, R, 5, 5, R, R] as const, STILL = [R, R, R, R, R, R, R, R] as const;
const STIR = [...ROUND, ...ROUND, ...ROUND, ...ROUND, ...STILL] as const, WRITE = [...ROUND, ...ROUND, ...ROUND, ...STILL, ...STILL] as const;
/** Two handfuls and a look at who comes to eat. */
const FEED = [0, 0, 0, 1, 1, 1, R, R, R, 0, 0, 0, 1, 1, 1, R, R, R, R, R, R, R, R, R] as const;
/** A cast, the wait with the line in the water, the strike and a rest, in steps. */
const CAST = 40, WAIT = 72, REEL = 8, REST = 24;
const DRAW = 6, AIM = 10, LOOSE = 3, NOCK = 13;
const TALK = [2, 2, 2, 2, R, R, R, R, R, R, 1, 1, 1, R, R, R, R, R, R, R, R, R, R, R, R, R] as const;
const BLOW_OF: Readonly<Partial<Record<PersonWork, string>>> = { hammer: 'swing_axe', chop: 'swing_axe', dig: 'swing_pickaxe' };
const at = <T>(loop: readonly T[], clock: number): T => loop[((clock % loop.length) + loop.length) % loop.length]!;
/** Haying, for everybody who does it: the people of the village and the hired hands of a farm. */
export function forkMotion(base: ActorMotion, clock: number): ActorMotion {
  const frame = at(FORK, clock);
  return { ...base, hold: 'ready', ...(frame === R ? {} : { action: { kind: 'swing_hoe', frame } }) };
}

function workMotion(work: PersonWork, base: ActorMotion, clock: number, blow: { readonly kind: string; readonly frames: number }, shoots: boolean): ActorMotion {
  const swing = (kind: string, frame: number): ActorMotion => frame === R ? { ...base, hold: 'ready' } : { ...base, hold: 'ready', action: { kind, frame } };
  if (work === 'practise' && shoots) {
    const step = clock % (DRAW + AIM + LOOSE + NOCK);
    return step < DRAW + AIM ? { ...base, hold: 'ready', action: { kind: 'ranged_weapon', frame: Math.min(2, Math.floor(step / 2)), drawing: true } }
      : step < DRAW + AIM + LOOSE ? { ...base, hold: 'ready', action: { kind: 'ranged_weapon', frame: 4 } } : { ...base, hold: 'ready' };
  }
  if (work === 'practise') { const frame = at(BLOWS, clock); return swing(blow.kind, frame >= blow.frames ? R : frame); }
  if (work === 'stir' || work === 'write') return swing('water', at(work === 'stir' ? STIR : WRITE, clock));
  if (work === 'feed') { const frame = at(FEED, clock); return frame === R ? base : { ...base, cast: { gesture: 'thrust', released: frame === 1 } }; }
  if (work === 'cast') {
    const step = clock % (CAST + WAIT + REEL + REST);
    if (step < CAST + WAIT) return { ...base, hold: 'ready', action: { kind: 'fish_cast', frame: Math.min(CAST - 1, step) } };
    return step < CAST + WAIT + REEL ? { ...base, hold: 'ready', action: { kind: 'fish_reel', frame: step - CAST - WAIT } } : { ...base, hold: 'ready' };
  }
  if (work === 'fork') return forkMotion(base, clock);
  const kind = BLOW_OF[work];
  // Carrying and standing guard: the thing is in the hands, and they breathe.
  return kind === undefined ? { ...base, hold: 'ready' } : swing(kind, at(BLOWS, clock));
}

export interface LifeMoment { readonly activity: string; readonly work: PersonWork | undefined; readonly facing: Direction; readonly moving: boolean; readonly clock: number }
export function lifeFrame({ activity, work, facing, moving, clock }: LifeMoment, blow: { readonly kind: string; readonly frames: number }, shoots: boolean): LifeFrame {
  const base: ActorMotion = { facing, moving, frame: clock }, still = { right: 0, lower: 0 } as const;
  if (moving) return { ...still, motion: base, wears: 'own' };
  if (activity === 'sleep') return { right: 0, lower: 6, wears: 'night', motion: { ...base, task: 'lie' } };
  if (activity === 'sit' || activity === 'eat') return { right: 0, lower: 8, wears: 'bare', motion: { ...base, facing: facing === 'up' ? 'down' : facing, task: 'sit' } };
  if (activity === 'talk') { const hand = at(TALK, clock); return { ...still, wears: 'bare', motion: hand === R ? base : { ...base, cast: { gesture: hand === 2 ? 'call' : 'thrust', released: true } } }; }
  if ((activity === 'work' || activity === 'working') && work !== undefined) return { ...still, wears: work === 'feed' ? 'bare' : 'work', motion: workMotion(work, base, clock, blow, shoots) };
  return { ...still, motion: base, wears: 'own' };
}

const looks = new WeakMap<NpcContentDefinition, Readonly<Record<LifeFrame['wears'], WardrobeLook>>>();
function wornFor(definition: NpcContentDefinition, outfit: NpcOutfitContentDefinition): Readonly<Record<LifeFrame['wears'], WardrobeLook>> {
  let known = looks.get(definition);
  if (known === undefined) {
    const own = outfitLook(outfit), { held, ...bare } = own, tool = definition.work?.tool, asleep = { looks: outfit.looks, wears: { cloak: { piece: 'cloak_bedroll' } } };
    void held;
    known = { own, bare, night: outfitLook(asleep), work: tool === undefined ? own : outfitLook({ ...outfit, holds: tool }) };
    looks.set(definition, known);
  }
  return known;
}
/** Null for everybody who is not of this kind: the villagers have drawings of their own. */
export function personLife(definition: NpcContentDefinition | null, moment: Omit<LifeMoment, 'work'>, wardrobe: Wardrobe | undefined = wardrobeArt.wardrobe): { readonly look: WardrobeLook; readonly frame: LifeFrame } | null {
  if (definition?.outfit === undefined || (definition.rounds === undefined && definition.work === undefined)) return null;
  // Whoever lives in a house (`day`) eats, sits and sleeps as the villagers do. Only their work is a loop of poses.
  if (definition.rounds === undefined && definition.day !== undefined && moment.activity !== 'working') return null;
  const worn = wornFor(definition, definition.outfit), design = worn.work.held?.design, carry = design === undefined ? undefined : wardrobe?.held[design]?.carry;
  const frame = lifeFrame({ ...moment, work: definition.work?.act }, weaponSwing(worn.work, wardrobe), carry === 'bow' || carry === 'crossbow');
  return { look: worn[frame.wears], frame };
}

export type LivingPerson = NonNullable<ReturnType<typeof personLife>>;
export function drawLivingPerson(context: CanvasRenderingContext2D, { look, frame }: LivingPerson, x: number, y: number, cameraX: number, cameraY: number, zoom: number): boolean {
  const pose = actorPose(look, frame.motion, wardrobeArt.wardrobe), place = { x: x + frame.right, y: y + frame.lower, cameraX, cameraY, zoom };
  return withPlayerArt(context, look, () => drawPlayerFigure(context, look, pose, facesLeft(frame.motion.facing), place)) !== undefined;
}
