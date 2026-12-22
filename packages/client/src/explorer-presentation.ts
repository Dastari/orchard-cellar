import { CAVE_WHISPERER_STILL_MS, nightEyesLight, type ExplorerEntrance } from '@orchard/sim';
import type { CelestialLighting } from '@orchard/engine/celestial-lighting';

interface Rect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
interface Point { readonly x: number; readonly y: number }

/** Night Eyes: the lifted sky every lighting model reads. Diffuse light rises by the same step as the whole, so sun and
 * moon shadows keep their shape and full daylight stays as it was. */
export function nightEyesSky(sky: CelestialLighting, rank: number): CelestialLighting {
  if (rank <= 0) return sky;
  const combined = nightEyesLight(sky.combined, rank);
  const raise = (channel: 'r' | 'g' | 'b') => Math.min(255, sky.diffuse[channel] + combined[channel] - sky.combined[channel]);
  return { ...sky, combined, diffuse: { r: raise('r'), g: raise('g'), b: raise('b') } };
}

/** Where an entrance sits on the minimap: at its place, or held at the edge in its direction when it is farther out. */
export function minimapEntrancePoint(rect: Rect, pixelsPerTile: number, tilesX: number, tilesY: number, inset = 4): Point {
  const halfWidth = rect.width / 2 - inset, halfHeight = rect.height / 2 - inset;
  const x = tilesX * pixelsPerTile, y = tilesY * pixelsPerTile;
  const shrink = Math.max(1, Math.abs(x) / halfWidth, Math.abs(y) / halfHeight);
  return { x: rect.x + rect.width / 2 + x / shrink, y: rect.y + rect.height / 2 + y / shrink };
}

const ENTRANCE_COLORS: Readonly<Record<ExplorerEntrance['leads'], string>> = {
  underground: '#c49bff', building: '#f2c66d', outside: '#8fe08a',
};
/** Keen Senses: a small doorway for each entrance, so it reads apart from the square people and ore marks. */
export function drawEntranceMarker(context: CanvasRenderingContext2D, point: Point, leads: ExplorerEntrance['leads']): void {
  const x = Math.round(point.x), y = Math.round(point.y);
  context.fillStyle = '#2b1914';
  context.fillRect(x - 3, y - 2, 7, 6);
  context.fillRect(x - 2, y - 3, 5, 1);
  context.fillStyle = ENTRANCE_COLORS[leads];
  context.fillRect(x - 2, y - 1, 5, 4);
  context.fillRect(x - 1, y - 2, 3, 1);
  context.fillStyle = '#2b1914';
  context.fillRect(x, y + 1, 1, 2);
}

/** How long the player has stood on the same spot. */
export class StandingStill {
  private last: Point | null = null;
  private sinceMs = 0;
  observe(position: Point, nowMs: number): number {
    if (this.last === null || this.last.x !== position.x || this.last.y !== position.y) {
      this.last = { x: position.x, y: position.y };
      this.sinceMs = nowMs;
    }
    return nowMs - this.sinceMs;
  }
}

/** Fades in after the still second. Zero hides the arrow. */
export function whisperArrowAlpha(stillMs: number): number {
  return Math.max(0, Math.min(0.85, (stillMs - CAVE_WHISPERER_STILL_MS) / 400));
}

/** Cave Whisperer: a chevron beside the player, on whole pixels, pointing toward the target. */
export function drawWhisperArrow(
  context: CanvasRenderingContext2D, x: number, y: number, pixel: number, towardX: number, towardY: number, alpha: number,
): void {
  const length = Math.hypot(towardX, towardY);
  if (alpha <= 0 || length === 0) return;
  const unit = Math.max(1, Math.round(pixel)), dx = towardX / length, dy = towardY / length;
  context.save();
  context.globalAlpha = alpha;
  for (const [color, grow] of [['#2b1914', 1], ['#c49bff', 0]] as const) {
    context.fillStyle = color;
    for (let step = 0; step <= 4; step += 1) for (const side of step === 0 ? [0] : [-1, 1]) {
      const forward = 24 - step, across = step * side;
      context.fillRect(
        Math.round(x + (dx * forward - dy * across) * unit) - grow * unit,
        Math.round(y + (dy * forward + dx * across) * unit) - grow * unit,
        (1 + grow * 2) * unit, (1 + grow * 2) * unit,
      );
    }
  }
  context.restore();
}

/** Reports the Explorer experience of a fresh discovery once. Other rewards announce themselves. */
export class DiscoveryWatch {
  private seen: bigint | null = null;
  /** The reward that was just given, or null. */
  observe(experience: bigint | undefined, rewards: readonly bigint[]): bigint | null {
    if (experience === undefined) return null;
    const gained = this.seen === null ? 0n : experience - this.seen;
    this.seen = experience;
    return gained > 0n && rewards.includes(gained) ? gained : null;
  }
}
