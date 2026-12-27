import { AUTHORITY_HZ, GIVES_UP, type ContentRegistry, type Direction, type EnemyAttackPattern } from '@orchard/sim';
import { runtimeHearthEnemyDefinition, type HearthEnemyProfile } from '@orchard/sim/hearth-encounters';
import { drawPlayerFigure, withFigureGuise, withPlayerArt } from '@orchard/engine/player-figure';
import { actorPose, facesLeft, outfitLook, wardrobeArt, type ActorMotion, type Wardrobe, type WardrobeLook } from '@orchard/ui/wardrobe';
import { CALM_ACTIVITIES } from './watch-marks.js';

/**
 * How people who fight move: robbers, wreckers, guards. They have the figure and the weapons of the players, so each
 * moment of a fight is one of the poses that every piece of clothing is drawn for.
 */
export type FightClip = 'blow' | 'rush' | 'shoot' | 'throw' | 'call' | 'guard';
export interface FightMoment {
  readonly facing: Direction;
  readonly moving: boolean;
  /** What the world says they do: `NpcRow.wanderDirection`. */
  readonly activity: string;
  readonly health: number;
  /** Eight a second, for walking and standing. */
  readonly clock: number;
  /** Seconds since the last blow that hit them. */
  readonly hitAge: number;
  /** Seconds since they fell or gave up. */
  readonly downFor: number;
  readonly attack?: { readonly clip: FightClip; readonly phase: 'tell' | 'act' | 'end'; /** 0 to 1 within the phase. */ readonly progress: number };
}
export interface FightFrame {
  readonly motion: ActorMotion;
  /** World pixels off the place where they stand. */
  readonly right: number;
  readonly lower: number;
  readonly solid: number;
  /** The weapon lies on the ground, or both hands are empty. */
  readonly disarmed: boolean;
}
/** Whoever gives up stands with both hands up, turns round and runs. All of it is seen, nobody is left lying. */
export const HANDS_UP_SECONDS = 1.6;
const RUN_OFF_SECONDS = 2.4, RUN_OFF_PIXELS_PER_SECOND = 62;
/** Falls on the seat, then on the back, and is carried off. */
const FALL_SECONDS = 0.35, SEAT_SECONDS = 0.5, LIE_SECONDS = 4;
const FLINCH_SECONDS = 0.18, LUNGE_PIXELS = 4;
const AWAY: Readonly<Record<string, readonly [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], upLeft: [-.7, -.7], upRight: [.7, -.7], downLeft: [-.7, .7], downRight: [.7, .7] };
const BACK: Readonly<Record<string, Direction>> = { up: 'down', down: 'up', left: 'right', right: 'left', upLeft: 'downRight', upRight: 'downLeft', downLeft: 'upRight', downRight: 'upLeft' };
const NOTHING = { right: 0, lower: 0, solid: 1, disarmed: false } as const;
const SWINGS = ['swing_sword', 'swing_axe', 'swing_pickaxe', 'swing_hoe'] as const;

/** The blow that the weapon in the hand is drawn for. */
export function weaponSwing(look: WardrobeLook, wardrobe: Wardrobe | undefined): { readonly kind: string; readonly frames: number } {
  const design = look.held?.design, sheet = design === undefined ? undefined : wardrobe?.held[design]?.sheet, groups = sheet === undefined ? undefined : wardrobe?.sheets.get(sheet)?.groups;
  const kind = SWINGS.find(name => groups?.has(`${name}_right`)) ?? 'swing_sword';
  return { kind, frames: kind === 'swing_sword' ? 4 : 6 };
}

/** Somebody sleeps on their back, and breathes: a pixel up and down every two seconds. */
export const ASLEEP_FRAME = (facing: Direction, clock: number): FightFrame => ({ ...NOTHING, disarmed: true, right: -3, lower: Math.floor(clock / 8) % 2 === 0 ? 12 : 11.5, motion: { facing, moving: false, frame: 0, task: 'lie' } });
export function fightFrame(moment: FightMoment, swing: { readonly kind: string; readonly frames: number }): FightFrame | null {
  const { facing, moving, activity, health, clock, attack, downFor } = moment, still = { facing, moving: false, frame: clock } as const;
  if (health === 0 && activity === GIVES_UP) {
    if (downFor < 0.2) return { ...NOTHING, motion: { ...still, action: { kind: 'jump', frame: 0 } } };
    if (downFor < HANDS_UP_SECONDS) return { ...NOTHING, disarmed: true, motion: { ...still, low: true, cast: { gesture: 'call', released: true } } };
    const run = downFor - HANDS_UP_SECONDS; if (run >= RUN_OFF_SECONDS) return null;
    const [x, y] = AWAY[BACK[facing]!]!, way = run * RUN_OFF_PIXELS_PER_SECOND;
    return { disarmed: true, right: x * way, lower: y * way, solid: Math.min(1, (RUN_OFF_SECONDS - run) / 0.9), motion: { facing: BACK[facing]!, moving: true, frame: Math.floor(downFor * 14) } };
  }
  if (health === 0) {
    if (downFor < FALL_SECONDS) return { ...NOTHING, disarmed: true, motion: { ...still, low: true } };
    if (downFor < FALL_SECONDS + SEAT_SECONDS) return { ...NOTHING, disarmed: true, lower: 6, motion: { ...still, frame: 0, task: 'sit' } };
    const lain = downFor - FALL_SECONDS - SEAT_SECONDS; if (lain >= LIE_SECONDS) return null;
    return { ...NOTHING, disarmed: true, right: -3, lower: 12, solid: Math.min(1, LIE_SECONDS - lain), motion: { ...still, frame: 0, task: 'lie' } };
  }
  if (activity === 'asleep') return ASLEEP_FRAME(facing, clock);
  if (attack !== undefined) return attackFrame(moment, attack, swing);
  if (moment.hitAge < FLINCH_SECONDS) return { ...NOTHING, motion: { ...still, action: { kind: 'jump', frame: moment.hitAge < FLINCH_SECONDS / 2 ? 1 : 0 }, hold: 'ready' } };
  const awake = activity !== 'idle' && activity !== 'returning' && activity !== 'dormant' && !CALM_ACTIVITIES.has(activity);
  // Whoever has seen you runs, weapon in hand; the others stroll with it on the back.
  return { ...NOTHING, motion: { facing, moving, frame: moving && awake ? Math.floor(clock * 1.5) : clock, hold: awake ? 'ready' : 'rest', ...(awake && !moving && activity === 'guard' ? { low: true } : {}) } };
}
function attackFrame({ facing, clock }: FightMoment, { clip, phase, progress }: NonNullable<FightMoment['attack']>, swing: { readonly kind: string; readonly frames: number }): FightFrame {
  const base = { facing, moving: false, frame: clock, hold: 'ready' } as const, [x, y] = AWAY[facing]!;
  const at = (motion: Partial<ActorMotion>, lunge = 0): FightFrame => ({ ...NOTHING, right: x * lunge, lower: y * lunge, motion: { ...base, ...motion } });
  if (clip === 'shoot') return at({ action: { kind: 'ranged_weapon', ...(phase === 'tell' ? { frame: Math.min(2, Math.floor(progress * 3)), drawing: true } : { frame: phase === 'act' ? 4 : 5 }) } });
  if (clip === 'throw') return phase === 'end' && progress > 0.5 ? at({}) : at({ cast: { gesture: 'thrust', released: phase !== 'tell' } });
  if (clip === 'call') return phase === 'end' ? at({}) : at({ cast: { gesture: 'call', released: true } });
  if (clip === 'guard') return at({ low: true });
  if (clip === 'rush') {
    if (phase === 'tell') return at({ low: true }, -2 * progress);
    if (phase === 'act') return at({ moving: true, frame: Math.floor(clock * 2) });
  }
  // Gathers for as long as the warning is seen, strikes within the blow, and stands open after it.
  if (phase === 'tell') return progress < 0.25 ? at({}) : at({ action: { kind: swing.kind, frame: 0 } }, -2 * progress);
  const strike = Math.min(swing.frames, 4) - 1;
  if (phase === 'act') return at({ action: { kind: swing.kind, frame: 1 + Math.min(strike - 1, Math.floor(progress * strike)) } }, LUNGE_PIXELS * Math.min(1, 0.4 + progress));
  return progress < 0.45 ? at({ action: { kind: swing.kind, frame: strike } }, LUNGE_PIXELS * (1 - progress)) : at({ low: true });
}

/** They have run off or been carried away; nothing of them is left to draw. */
export function fightOver({ health, wanderDirection }: { readonly health: number; readonly wanderDirection: string }, downFor: number): boolean {
  return health === 0 && downFor >= (wanderDirection === GIVES_UP ? HANDS_UP_SECONDS + RUN_OFF_SECONDS : FALL_SECONDS + SEAT_SECONDS + LIE_SECONDS);
}

/** The movement for an ability, or for the old attack patterns of an enemy that has none. */
export function fightClip(form: string, clip: string | undefined, shoots: boolean): FightClip {
  if (clip === 'shoot' || clip === 'throw' || clip === 'call' || clip === 'guard' || clip === 'rush' || clip === 'blow') return clip;
  if (form === 'shot' || form === 'volley' || form === 'bolt') return shoots ? 'shoot' : 'throw';
  if (form === 'lob' || form === 'patch' || form === 'burst') return shoots ? 'shoot' : 'throw';
  return form === 'charge' ? 'rush' : form === 'self' ? 'call' : 'blow';
}
interface AttackRow { readonly startedTick: bigint; readonly tellTicks: number; readonly activeTicks: number; readonly recoveryTicks: number; readonly pattern: string; readonly ability?: string }
/** Where in its attack somebody is. `tick` may lie between two steps of the world. */
export function attackMoment(row: AttackRow, tick: number, registry: ContentRegistry, shoots: boolean): FightMoment['attack'] {
  const passed = tick - Number(row.startedTick), { tellTicks, activeTicks, recoveryTicks } = row;
  if (passed < 0 || passed >= tellTicks + activeTicks + recoveryTicks) return undefined;
  const ability = row.ability ? registry.combatAbilities.get(`combat_ability:${row.ability}`) : undefined, clip = fightClip(ability?.form ?? row.pattern as EnemyAttackPattern, ability?.clip, shoots);
  const part = (phase: 'tell' | 'act' | 'end', from: number, ticks: number) => ({ clip, phase, progress: Math.min(1, (passed - from) / Math.max(1, ticks)) });
  return passed < tellTicks ? part('tell', 0, tellTicks) : passed < tellTicks + activeTicks ? part('act', tellTicks, activeTicks) : part('end', tellTicks + activeTicks, recoveryTicks);
}

/** The person behind an enemy row, or null for a creature. */
export function personEnemy(registry: ContentRegistry, enemyKind: string | undefined): HearthEnemyProfile | null {
  const definition = enemyKind === undefined ? null : runtimeHearthEnemyDefinition(registry, enemyKind);
  return definition?.outfit === undefined ? null : definition;
}
/** The look for the picture beside their Health; undefined for beasts. */
export function personEnemyLook(registry: ContentRegistry, enemyKind: string | undefined): { readonly figure: WardrobeLook } | undefined {
  const outfit = personEnemy(registry, enemyKind)?.outfit; return outfit && { figure: outfitLook(outfit) };
}
const unarmed = new WeakMap<WardrobeLook, WardrobeLook>();
function emptyHanded(look: WardrobeLook): WardrobeLook {
  let bare = unarmed.get(look);
  if (bare === undefined) { const { held, ...rest } = look; void held; unarmed.set(look, bare = rest); }
  return bare;
}
export interface FightingPerson {
  readonly definition: HearthEnemyProfile;
  readonly npc: { readonly facing: string; readonly moving: boolean; readonly wanderDirection: string; readonly health: number; readonly authorityTick: bigint };
  readonly facing: Direction;
  readonly attack: AttackRow | undefined;
  readonly tick: number;
  readonly clock: number;
  readonly hitAge: number;
}
export function fightingFrame(person: FightingPerson, registry: ContentRegistry, wardrobe: Wardrobe | undefined): { readonly look: WardrobeLook; readonly frame: FightFrame } | null {
  const { definition, npc, facing, tick, clock, hitAge } = person, look = outfitLook(definition.outfit!), carry = look.held?.design === undefined ? undefined : wardrobe?.held[look.held.design]?.carry;
  const attack = person.attack === undefined || npc.health === 0 ? undefined : attackMoment(person.attack, tick, registry, carry === 'bow' || carry === 'crossbow');
  const frame = fightFrame({ facing, moving: npc.moving, activity: npc.wanderDirection, health: npc.health, clock, hitAge, downFor: Math.max(0, tick - Number(npc.authorityTick)) / AUTHORITY_HZ, ...(attack === undefined ? {} : { attack }) }, weaponSwing(look, wardrobe));
  return frame === null ? null : { look: frame.disarmed ? emptyHanded(look) : look, frame };
}
/** False = their clothes are not here yet, or they are gone. */
export function drawFightingPerson(context: CanvasRenderingContext2D, person: FightingPerson, registry: ContentRegistry, x: number, y: number, cameraX: number, cameraY: number, zoom: number, flash: boolean): boolean {
  const shown = fightingFrame(person, registry, wardrobeArt.wardrobe); if (shown === null) return false;
  const { look, frame } = shown, pose = actorPose(look, frame.motion, wardrobeArt.wardrobe), place = { x: x + frame.right, y: y + frame.lower, cameraX, cameraY, zoom };
  const filter = context.filter; if (flash) context.filter = 'brightness(1.7) saturate(0.6)';
  try {
    return withFigureGuise(undefined, frame.solid, () => withPlayerArt(context, look, () => drawPlayerFigure(context, look, pose, facesLeft(frame.motion.facing), place))) !== undefined;
  } finally { if (flash) context.filter = filter; }
}

/**
 * What they say when they come for somebody, and when they give up. Each once, for as long as other words stand. When a
 * whole camp comes, one of them speaks for all: the next first words are heard a while after the last ones.
 */
export class FightVoices {
  readonly #said = new Map<bigint, { readonly line: string; readonly since: number }>();
  #lastEntrance = -Infinity;
  observe(people: Iterable<{ readonly id: bigint; readonly health: number; readonly wanderDirection: string; readonly voice: HearthEnemyProfile['voice'] }>, now: number): ReadonlyMap<bigint, string> {
    const words = new Map<bigint, string>(), here = new Set<bigint>();
    for (const { id, health, wanderDirection: activity, voice } of people) {
      here.add(id); if (voice === undefined) continue;
      const calm = health > 0 && (activity === 'idle' || activity === 'returning' || activity === 'dormant' || activity === 'asleep' || CALM_ACTIVITIES.has(activity));
      const line = calm ? undefined : health > 0 ? voice.entrance : activity === GIVES_UP ? voice.givesUp : undefined;
      if (line === undefined) { if (calm) this.#said.delete(id); continue; }
      let said = this.#said.get(id);
      if (said?.line !== line) {
        const unheard = health > 0 && now - this.#lastEntrance < ENTRANCE_REST_MS;
        if (health > 0 && !unheard) this.#lastEntrance = now;
        this.#said.set(id, said = { line, since: unheard ? -Infinity : now });
      }
      if (now - said.since < SAID_MS) words.set(id, line);
    }
    for (const id of this.#said.keys()) if (!here.has(id)) this.#said.delete(id);
    return words;
  }
}
export const SAID_MS = 4_000;
export const ENTRANCE_REST_MS = 8_000;
/** While one of a band speaks a line of their own, none of the band calls out what every watcher calls (`watch-call:`). */
export function ownLineFirst(bubbles: { readonly id: string }[], band: Iterable<bigint>): void {
  for (const id of band) {
    const call = bubbles.findIndex(bubble => bubble.id === `watch-call:${id}`);
    if (call >= 0) bubbles.splice(call, 1);
  }
}
