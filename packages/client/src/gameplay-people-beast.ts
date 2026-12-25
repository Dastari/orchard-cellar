import { drawHorsePack, drawOverworldHorse, drawSheepdog, type OverworldArt } from '@orchard/engine/overworld-art';
import type { Direction, PersonBeast } from '@orchard/sim';

/**
 * The animal of somebody who travels with one: it walks in their steps, a little behind, so that it never takes a way
 * they did not take. It is only drawn; the world knows nothing of it.
 */
export interface BeastSpot { readonly x: number; readonly y: number; readonly facing: Direction; readonly moving: boolean; /** Since when it has not moved, in milliseconds. */ readonly still: number }
interface Owner { readonly x: number; readonly y: number; readonly facing: Direction }
interface Trail { steps: { x: number; y: number }[]; spot: BeastSpot; movedAt: number }

/** Pixels between the two, along the way. */
export const BEAST_BEHIND = 27;
export const DOG_BEHIND = 13;
/** After this long without a step a dog lies down. */
export const LIES_AFTER_MS = 2_500;
/** Further than anybody walks between two pictures: they were somewhere else before, or out of sight. */
const JUMP = 48, SETTLE_MS = 180;

const side = (facing: Direction): 1 | -1 => /left/iu.test(facing) ? 1 : -1;
const waiting = ({ x, y, facing }: Owner, behind: number): BeastSpot => ({ x: x + side(facing) * behind, y: y + 1, facing: side(facing) === 1 ? 'left' : 'right', moving: false, still: Infinity });
function towards(dx: number, dy: number, before: Direction): Direction {
  if (Math.abs(dx) > Math.abs(dy) * 1.2) return dx < 0 ? 'left' : 'right';
  if (Math.abs(dy) > Math.abs(dx) * 1.2) return dy < 0 ? 'up' : 'down';
  return before;
}

export class Beasts {
  private readonly trails = new Map<string, Trail>();

  /** Where the animal is now that its owner is here. `now` in milliseconds. */
  follow(id: string, owner: Owner, now: number, behind = BEAST_BEHIND): BeastSpot {
    const trail = this.trails.get(id), last = trail?.steps[0];
    if (trail === undefined || last === undefined || Math.hypot(owner.x - last.x, owner.y - last.y) > JUMP) {
      const spot = waiting(owner, behind); this.trails.set(id, { steps: [{ x: owner.x, y: owner.y }, { x: spot.x, y: spot.y }], spot, movedAt: Number.NEGATIVE_INFINITY }); return spot;
    }
    if (Math.hypot(owner.x - last.x, owner.y - last.y) >= 1) trail.steps.unshift({ x: owner.x, y: owner.y });
    let left = behind, at = trail.steps.at(-1)!;
    for (let index = 0; index + 1 < trail.steps.length; index += 1) {
      const from = trail.steps[index]!, to = trail.steps[index + 1]!, long = Math.hypot(to.x - from.x, to.y - from.y);
      if (long >= left) { const part = long === 0 ? 0 : left / long; at = { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }; trail.steps.length = index + 2; break; }
      left -= long;
    }
    const dx = at.x - trail.spot.x, dy = at.y - trail.spot.y, walked = Math.hypot(dx, dy) > 0.05;
    if (walked) trail.movedAt = now;
    trail.spot = { ...(walked ? { x: at.x, y: at.y, facing: towards(dx, dy, trail.spot.facing) } : trail.spot), moving: now - trail.movedAt < SETTLE_MS, still: now - trail.movedAt };
    return trail.spot;
  }
  /** Forget whoever is no longer about. */
  keep(ids: ReadonlySet<string>): void { for (const id of this.trails.keys()) if (!ids.has(id)) this.trails.delete(id); }
}
export const peopleBeasts = new Beasts();

/** Every so often it puts its head down. */
const grazes = (clock: number, moving: boolean): boolean => !moving && Math.floor(clock / 40) % 3 === 1;

export function drawBeast(context: CanvasRenderingContext2D, art: OverworldArt, beast: PersonBeast, spot: BeastSpot, clock: number, cameraX: number, cameraY: number, zoom: number): void {
  if (beast.kind === 'dog') { drawSheepdog(context, art, spot.x, spot.y, spot.facing, spot.moving ? 'walk' : spot.still < LIES_AFTER_MS ? 'idle' : 'lie', clock, cameraX, cameraY, zoom); return; }
  const graze = grazes(clock, spot.moving) && !beast.pack;
  drawOverworldHorse(context, art, spot.x, spot.y, spot.facing, spot.moving, clock, cameraX, cameraY, zoom, false, undefined, beast.coat, graze ? 'graze' : 'idle');
  if (beast.pack) drawHorsePack(context, art, spot.x, spot.y, spot.facing, spot.moving, clock, cameraX, cameraY, zoom);
}
