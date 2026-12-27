import type { WorldDepthItem } from '@orchard/engine/renderer';
import type { WorldSound } from '@orchard/engine/audio/recorded';
import { AUTHORITY_TICK_MS, cracksNow, forceMove, goodPoint, lockForce, PRY_ACTION, reachesGood, realDay, townLawOf, townLock, wildChest, type ContentRegistry, type LockCracks, type TownLock, type Vec2Fixed } from '@orchard/sim';
import { blowAction } from '@orchard/sim/weapon-kinds';
import type { TownRecord } from './town-law.js';

/** Chests in the wild that are broken open with a great hammer or a pry bar: what the key offers, the cracks, the splinters. Whether a blow counts is said by the world.
 * The look is the picture on the wiki page `Roadmap/Stealth and Thievery/Noise and Force`, section 4. */
export interface BreakingView {
  readonly registry: ContentRegistry; readonly spaceId: number; readonly tick: number; /** Real time. */ readonly micros: bigint;
  /** What the own hand holds. */ readonly inHand: string; readonly position: Vec2Fixed | null;
  /** With all that one wears. */ readonly strength: () => number;
}
interface Host {
  readonly crack: () => LockCracks | undefined;
  readonly town: () => TownRecord | undefined;
  readonly strike: (lock: TownLock, action: string) => void;
  readonly tell: (words: string, tone: 'info' | 'success' | 'failure') => void;
  readonly sound: (sound: WorldSound, place: Vec2Fixed, space: number) => void;
}
export interface BreakingScene {
  readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  readonly enqueue: (x: number, y: number, item: WorldDepthItem) => void;
}
const INK = '#1d1016', LIGHT = '#c79a63', SPLINTER = '#8a4f2c';
/** Lines on the picture of a chest, in half pixels from its upper left corner. They come one after the other as the lock gives. */
const CRACKS = [[[27, 3], [25, 6], [28, 9], [24, 12], [26, 15]], [[25, 6], [20, 8], [18, 11]], [[28, 9], [33, 11], [36, 14]], [[36, 24], [38, 27], [36, 30], [39, 33]], [[16, 24], [14, 28], [17, 31], [15, 34]]] as const;
/** Where that corner lies from the foot of the chest, in half pixels. */
const CORNER = { x: -26, y: -44 };
const SPLINTERS = [[-26, -4, 4], [-20, 0, 3], [-14, -6, 3], [14, 0, 3], [20, -3, 5], [25, -6, 3]] as const;
/** How long the splinters lie, in ticks. */
export const SPLINTER_TICKS = 160;
/** So many of the lines show after so many of the blows. Two after the first, all before the last. */
export const crackLines = (cracks: number, blows: number): number => cracks <= 0 ? 0 : blows <= 2 ? CRACKS.length : Math.min(CRACKS.length, 2 + Math.floor((cracks - 1) * (CRACKS.length - 2) / (blows - 2)));

/** The six pictures of levering fill one pull, without a weapon trail or a hit. */
export function pryPose(registry: ContentRegistry, action: string, tool: string, elapsedMs: number) {
  if (action !== PRY_ACTION || elapsedMs < 0) return null;
  const move = forceMove(registry, tool), duration = move.ticks * AUTHORITY_TICK_MS;
  return !move.lever || elapsedMs >= duration ? null : { kind: PRY_ACTION, frame: Math.floor(elapsedMs * 6 / duration) };
}

export class LockBreaking {
  private last: { readonly lock: string; readonly cracks: number; readonly struck: bigint } | null = null;
  private broken: { readonly lock: string; readonly tick: number } | null = null;
  constructor(private readonly host: Host) {}

  private opened(id: string, view: BreakingView): boolean {
    const record = this.host.town(), day = realDay(view.micros);
    return record !== undefined && record.takenGoods.some((good, at) => good === id && record.takenDays[at] === day);
  }
  private here(view: BreakingView): readonly TownLock[] {
    return (townLawOf(view.registry)?.locked ?? []).filter(lock => wildChest(lock) && view.registry.spaces.get(lock.space)?.spaceId === view.spaceId);
  }
  /** The chest one would strike at now, and what it takes. */
  private target(view: BreakingView) {
    if (view.position === null) return null;
    for (const lock of this.here(view)) {
      const force = lockForce(view.registry, view.inHand, lock.lock);
      if (force !== null && reachesGood(view.position, lock) && !this.opened(lock.id, view)) return { lock, force, cracks: cracksNow(this.host.crack(), lock.id, BigInt(Math.floor(view.tick))) };
    }
    return null;
  }
  prompt(view: BreakingView): string | null {
    const at = this.target(view); if (at === null) return null;
    const { force, cracks } = at, strength = view.strength(), left = force.blows - cracks;
    // Said before the first blow, not after it. The hint for the other key stands before this one and names the chest.
    if (strength < force.strength) return `[F] Too strong for you: Strength ${force.strength}, you have ${strength}`;
    if (forceMove(view.registry, view.inHand).lever) return cracks === 0 ? `[F] Pry it open. Heard for ${force.noiseTiles} tiles` : `[F] Pull again. ${left} more ${left === 1 ? 'pull' : 'pulls'}`;
    return cracks === 0 ? '[F] Break it open. It is loud' : `[F] Strike again. ${left} more ${left === 1 ? 'blow' : 'blows'}`;
  }
  /** Strikes once. False when no chest is there to break, so that the key does what it always does. */
  use(view: BreakingView): boolean {
    const at = this.target(view); if (at === null) return false;
    const { lock, force } = at, strength = view.strength(), row = this.host.crack();
    if (strength < force.strength) { this.host.tell(`You need Strength ${force.strength}, and you have ${strength}`, 'failure'); return true; }
    // Wait for the whole swing or pull before starting another.
    const move = forceMove(view.registry, view.inHand);
    if (row === undefined || view.tick >= Number(row.struckTick) + move.ticks) this.host.strike(lock, move.lever ? PRY_ACTION : blowAction('light', true));
    return true;
  }
  /** Notices a new blow of the world: wood that cracks, and the last one that opens it. */
  update(view: BreakingView): void {
    const row = this.host.crack(), last = this.last;
    this.last = row === undefined ? { lock: '', cracks: 0, struck: -1n } : { lock: row.lock, cracks: row.cracks, struck: row.struckTick };
    if (last === null || row === undefined || row.struckTick === last.struck) return;
    const lock = this.here(view).find(({ id }) => id === row.lock); if (lock === undefined) return;
    const open = this.opened(lock.id, view), at = goodPoint(lock);
    const lever = forceMove(view.registry, view.inHand).lever;
    if (lever) this.host.sound({ action: 'strike', recording: 'pry_bar' }, at, view.spaceId);
    const delay = lever ? .75 : 0;
    this.host.sound({ action: 'strike', recording: open ? 'wood_gives' : row.cracks === 1 ? 'wood_first' : 'wood_deeper', delay }, at, view.spaceId);
    if (open) this.host.sound({ action: 'strike', recording: 'iron_band', delay: delay + .16 }, at, view.spaceId);
    if (open) { this.broken = { lock: lock.id, tick: view.tick }; this.host.tell('The lock gives. It is open', 'success'); }
  }
  /** Cracks over the shut chest, and splinters round the open one. Only the one who strikes sees them. */
  enqueue(view: BreakingView, scene: BreakingScene): void {
    const row = this.host.crack(), tick = BigInt(Math.floor(view.tick));
    for (const lock of this.here(view)) {
      const open = this.opened(lock.id, view), cracks = open ? 0 : cracksNow(row, lock.id, tick), blows = lockForce(view.registry, view.inHand, lock.lock)?.blows ?? cracks + 1;
      const splinters = open && this.broken?.lock === lock.id && view.tick < this.broken.tick + SPLINTER_TICKS;
      if (cracks === 0 && !splinters) continue;
      const foot = lock.y + .25;
      scene.enqueue(lock.x, foot, { footY: foot, tie: `lock_crack:${lock.id}`, draw: () => { if (splinters) drawSplinters(scene, lock); else drawCracks(scene, lock, crackLines(cracks, blows)); } });
    }
  }
}
type Dot = (x: number, y: number, wide: number, high: number, colour: string) => void;
/** Paints blocks of half pixels, counted from the foot of the chest. */
function dots({ context, cameraX, cameraY, scale }: Omit<BreakingScene, 'enqueue'>, foot: { readonly x: number; readonly y: number }): Dot {
  const place = (value: number, from: number, camera: number): number => Math.round((from + value / 2 - camera) * scale);
  return (x, y, wide, high, colour) => {
    const left = place(x, foot.x, cameraX), top = place(y, foot.y, cameraY);
    context.fillStyle = colour; context.fillRect(left, top, Math.max(1, place(x + wide, foot.x, cameraX) - left), Math.max(1, place(y + high, foot.y, cameraY) - top));
  };
}
function drawCracks(scene: BreakingScene, foot: { readonly x: number; readonly y: number }, lines: number): void {
  const dot = dots(scene, foot);
  for (const line of CRACKS.slice(0, lines)) for (let at = 1; at < line.length; at += 1) {
    const [x, y] = line[at - 1]!, [toX, toY] = line[at]!, steps = Math.max(Math.abs(toX - x), Math.abs(toY - y));
    for (let step = 0; step <= steps; step += 1) {
      const px = CORNER.x + Math.round(x + (toX - x) * step / steps), py = CORNER.y + Math.round(y + (toY - y) * step / steps);
      dot(px + 1, py, 1, 1, LIGHT); dot(px, py, 1, 1, INK);
    }
  }
}
function drawSplinters(scene: BreakingScene, foot: { readonly x: number; readonly y: number }): void {
  const dot = dots(scene, foot);
  for (const [x, y, size] of SPLINTERS) { dot(x - 1, y - 1, size + 2, 5, INK); dot(x, y, size, 3, SPLINTER); dot(x, y, size, 1, LIGHT); }
}

/** Two scuffs in the ash, measured from the foot of the wreck chest in half pixels. */
export function drawWreckTrail(registry: ContentRegistry, scene: Omit<BreakingScene, 'enqueue'>, width: number, height: number): void {
  const law = townLawOf(registry), chest = law && townLock(law, 'wild_wreck');
  if (!chest || chest.x + 86 < scene.cameraX || chest.y + 20 < scene.cameraY
    || chest.x > scene.cameraX + width / scene.scale || chest.y - 6 > scene.cameraY + height / scene.scale) return;
  const dot = dots(scene, chest);
  for (const offset of [-9, 8]) for (let i = 0; i < 90; i += 1) {
    if (i % 11 === 0) continue;
    const t = i / 90, x = Math.round((163 - 154 * t) / 2) * 2, y = Math.round((19 + offset - 16 * t + Math.sin(t * 5) * 5) / 2) * 2;
    dot(x, y, 4, 5, '#15111c'); dot(x, y + 5, 4, 2, '#7a6f88');
  }
}
