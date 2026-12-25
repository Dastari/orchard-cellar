import type { WorldSound } from '@orchard/engine/audio/recorded';
import { blowTrail, hitSparks, trailForm, TRAIL_DETAIL, TRAIL_FRAME_MS, TRAIL_FRAMES, type TrailTint } from '@orchard/engine/blow-trail';
import { WEAPON_TRAILS } from '@orchard/ui/wardrobe/weapon-looks';
import { blowFrame, LONGEST_WINDUP_TICKS, type WeaponBlow } from '@orchard/sim/blows';
import type { ContentRegistry } from '@orchard/sim/content/registry';
import { AUTHORITY_TICK_MS } from '@orchard/sim/net-timing';
import { parseBlowAction, seenBlow, type SeenMove } from '@orchard/sim/weapon-kinds';

/** What one sees of a blow (wiki: Systems/Weapon Kinds): the pose, the trail in the air, the sparks and the short stop of a hit. */
export interface BlowView {
  readonly blow: WeaponBlow;
  /** For the figure: `blow_slash`, or `blow_slashback` for the blow from the other side. */
  readonly action: { readonly kind: string; readonly frame: number };
  /** Since it fell, or null while it is wound up. */
  readonly struckMs: number | null;
  /** The colour of the air behind it, or null for plain steel. */
  readonly tint: TrailTint | null;
  /** A heavy blow that is fully gathered: since when. */
  readonly readyMs: number | null;
}
/** Any shield will do for the look of a push; which one it was only its bearer knows. */
function pushOf(registry: ContentRegistry): WeaponBlow | null { for (const kind of registry.weaponKinds.values()) if (kind.guard !== undefined) return kind.guard.push; return null; }
export function blowView(registry: ContentRegistry, actionKind: string, weaponKind: string, elapsedMs: number): BlowView | null {
  const seen = parseBlowAction(actionKind); if (seen === null || elapsedMs < 0) return null;
  const blow = seen.move === 'push' ? pushOf(registry) : seenBlow(registry, seen.move, weaponKind, ''); if (blow === null) return null;
  const tint = seen.move === 'push' ? null : WEAPON_TRAILS[weaponKind] ?? null;
  const ticks = elapsedMs / AUTHORITY_TICK_MS, kind = `blow_${blow.pose}${blow.back === true ? 'back' : ''}`;
  if (!seen.struck) return ticks > LONGEST_WINDUP_TICKS + blow.windup ? null : { blow, action: { kind, frame: blowFrame(blow, ticks) }, struckMs: null, tint, readyMs: seen.move === 'heavy' && ticks >= blow.windup ? elapsedMs - blow.windup * AUTHORITY_TICK_MS : null };
  if (ticks >= blow.strike * (blow.strikes ?? 1) + blow.recovery) return null;
  return { blow, action: { kind, frame: blowFrame(blow, blow.windup, ticks) }, struckMs: elapsedMs, tint, readyMs: null };
}

const ANGLES: Readonly<Record<string, number>> = { right: 0, downRight: 45, down: 90, downLeft: 135, left: 180, upLeft: 225, up: 270, upRight: 315 };
const pictures = new Map<string, { readonly image: OffscreenCanvas | HTMLCanvasElement; readonly x: number; readonly y: number } | null>();
const MOST_PICTURES = 400;
function picture(blow: WeaponBlow, facing: string, frame: number, tint: TrailTint | null): ReturnType<typeof pictures.get> {
  const key = `${blow.pose}/${blow.back === true}/${JSON.stringify(blow.shape)}/${facing}/${frame}/${tint}`; let known = pictures.get(key);
  if (known === undefined) {
    const trail = blowTrail(blow, (ANGLES[facing] ?? 90) * Math.PI / 180, frame, /left/i.test(facing), tint); known = null;
    if (trail !== null && typeof document !== 'undefined') {
      const image = document.createElement('canvas'); image.width = trail.width; image.height = trail.height; const paint = image.getContext('2d')!, data = paint.createImageData(trail.width, trail.height);
      data.data.set(trail.rgba); paint.putImageData(data, 0, 0); known = { image, x: trail.originX, y: trail.originY };
    }
    if (pictures.size >= MOST_PICTURES) pictures.delete(pictures.keys().next().value!); pictures.set(key, known);
  }
  return known;
}
/** The trail of a blow at the feet of the striker. Each hit of a flurry has its own. */
export function drawBlowTrail(context: CanvasRenderingContext2D, view: BlowView, facing: string, x: number, y: number, cameraX: number, cameraY: number, scale: number): void {
  if (view.struckMs === null) return;
  const strikeMs = view.blow.strike * AUTHORITY_TICK_MS, hit = Math.min((view.blow.strikes ?? 1) - 1, Math.floor(view.struckMs / strikeMs)), frame = Math.floor((view.struckMs - hit * strikeMs) / TRAIL_FRAME_MS);
  if (frame >= TRAIL_FRAMES) return;
  const shown = picture(hit % 2 === 1 ? { ...view.blow, back: view.blow.back !== true } : view.blow, facing, frame, view.tint); if (shown == null) return;
  const side = scale / TRAIL_DETAIL;
  context.drawImage(shown.image, Math.round((x - shown.x) * scale) - Math.round(cameraX * scale), Math.round((y - shown.y) * scale) - Math.round(cameraY * scale), shown.image.width * side, shown.image.height * side);
}
const BLADES = /^weapon_kind:(sword|thin_sword|great_sword|halberd|dagger|dagger_pair)$/;
/** The sound of a blow, from what is recorded: the longer the arm needs, the deeper it goes; a lash snaps, and what strikes the ground thuds. */
export function blowSounds(blow: WeaponBlow, kindId: string): readonly WorldSound[] {
  const form = trailForm(blow), pitch = Math.max(.72, Math.min(1.3, 1.34 - (blow.windup + blow.recovery) * .035)), gain = blow.damage > 150 ? 1.15 : 1;
  if (form === null) return [{ action: 'swing', recording: 'blade', pitch: 1.12, gain: .5 }];
  if (form === 'lash') return [{ action: 'swing', recording: 'sweep', pitch: 1.3, gain: .5 }, { action: 'swing', recording: 'sailcloth', pitch: 1.65, gain: .8, delay: .07 }];
  if (form === 'dust') return [{ action: 'swing', recording: 'sweep', pitch, gain }, { action: 'swing', recording: 'stone', pitch: .7, gain: 1.1, delay: .06 }];
  return [{ action: 'swing', recording: BLADES.test(kindId) ? 'blade' : 'sweep', pitch, gain }];
}
/** The glint on a raised weapon says that the heavy blow can fall: a star of four points that opens and closes once. */
export const GLINT_MS = 260;
export function drawReadyGlint(context: CanvasRenderingContext2D, view: BlowView, facing: string, x: number, y: number, cameraX: number, cameraY: number, scale: number): void {
  if (view.readyMs === null || view.readyMs >= GLINT_MS) return;
  const angle = (ANGLES[facing] ?? 90) * Math.PI / 180, dot = Math.max(1, Math.round(scale / TRAIL_DETAIL)), long = Math.round(Math.sin(view.readyMs / GLINT_MS * Math.PI) * 6), before = context.fillStyle;
  // The weapon is lifted behind the shoulder, away from the look.
  const left = Math.round((x - Math.cos(angle) * 9 - cameraX) * scale), top = Math.round((y - 23 - Math.sin(angle) * 2 - cameraY) * scale);
  context.fillStyle = 'rgba(255,246,214,.95)'; context.fillRect(left - long * dot, top, (long * 2 + 1) * dot, dot); context.fillRect(left, top - long * dot, dot, (long * 2 + 1) * dot);
  if (long > 2) { context.fillStyle = 'rgba(255,255,255,1)'; context.fillRect(left - dot, top - dot, dot * 3, dot * 3); }
  context.fillStyle = before;
}
/** Splinters at the breast of whoever was hit. */
export function drawHitSparks(context: CanvasRenderingContext2D, seed: number, ageMs: number, strong: boolean, x: number, y: number, cameraX: number, cameraY: number, scale: number): void {
  const before = context.fillStyle, dot = Math.max(1, Math.round(scale / TRAIL_DETAIL));
  for (const spark of hitSparks(seed, ageMs, strong)) {
    context.fillStyle = spark.ink; const long = spark.long * dot;
    context.fillRect(Math.round((x + spark.x - cameraX) * scale), Math.round((y + spark.y - cameraY) * scale), spark.across ? long * 2 : dot, spark.across ? dot : long * 2);
  }
  context.fillStyle = before;
}

/** The moment the edge meets something it stands still for a blink, and the arm with it. Only for the one who strikes. */
const STOP_MS = 70, HARD_STOP_MS = 120, STILL_THAT_BLOW_MS = 420;
export class HitStop {
  #struck = -Infinity; #hard = false; #from = -Infinity; #lasts = 0; #stopped = false;
  strike(move: SeenMove, now: number): void { this.#struck = now; this.#hard = move === 'heavy' || move === 'special'; this.#stopped = false; this.#from = -Infinity; this.#lasts = 0; }
  /** Something was hurt. Whether it was this blow only its time tells. */
  hit(now: number): void { if (this.#stopped || now - this.#struck > STILL_THAT_BLOW_MS) return; this.#stopped = true; this.#from = now; this.#lasts = this.#hard ? HARD_STOP_MS : STOP_MS; }
  /** How much of the time since the blow was spent standing still. */
  held(now: number): number { return now < this.#from ? 0 : Math.min(this.#lasts, now - this.#from) || 0; }
}
export const ownHitStop = new HitStop();
