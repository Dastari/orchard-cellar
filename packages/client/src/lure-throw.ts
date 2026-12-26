import type { WorldSound } from '@orchard/engine/audio/recorded';
import { hearsNoise, type ItemLure } from '@orchard/sim';
import type { Standing } from '@orchard/sim/deck';
import { lureLanding } from '@orchard/sim/lure';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, TILE_SIZE_PIXELS as TILE, type CollisionMap, type Vec2Fixed } from '@orchard/sim/state';
import { behindWall } from './game-audio.js';
import { EARS, FADES, FRESH_TICKS, groundLoudness, type HeardFrom } from './others-heard.js';

/** Pebbles that are thrown to draw others away: where one would land, the flight, the clack. Where it lands is said by the world.
 * The look is the picture on the wiki page `Roadmap/Stealth and Thievery/Noise and Force`, section 2. */
export interface LureRow {
  readonly id: bigint; /** One threw it oneself. */ readonly own: boolean; readonly item: string; readonly spaceId: number;
  readonly fromX: number; readonly fromY: number; readonly x: number; readonly y: number; readonly deck: boolean; readonly thrownTick: bigint; readonly landsTick: bigint;
}
interface Host {
  readonly rows: () => Iterable<LureRow>;
  readonly lureOf: (itemKind: string) => ItemLure | undefined;
  readonly nameOf: (itemKind: string) => string;
  readonly canThrow: () => boolean;
  readonly throwAt: (aim: Vec2Fixed) => void;
  readonly sound: (sound: WorldSound, place: Vec2Fixed, space: number) => void;
}
export interface HeardLure extends Pick<HeardFrom, 'groundAt' | 'raining'> { readonly space: number; readonly listener: Vec2Fixed; readonly tick: bigint; readonly walls: Parameters<typeof behindWall>[2] }
export interface LureScene {
  readonly context: CanvasRenderingContext2D; readonly spaceId: number; readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  /** Fine enough for a flight: with its fraction. */ readonly tick: number;
  /** Where a place of the map is drawn. */ readonly projectedY: (x: number, y: number, deck: boolean) => number;
}

/** From the hand up and down to the ground, in pixels of the map. */
const HAND = 12, INK = '#0c0f24', LIGHT = '#fffaee', RING = '#cfe6f2';
export function lurePoint(from: Vec2Fixed, to: Vec2Fixed, share: number): { readonly x: number; readonly y: number; readonly up: number } {
  const x = from.x + (to.x - from.x) * share, y = from.y + (to.y - from.y) * share, far = Math.hypot(to.x - from.x, to.y - from.y) / FIXED_UNITS_PER_PIXEL;
  return { x: x / FIXED_UNITS_PER_PIXEL, y: y / FIXED_UNITS_PER_PIXEL, up: HAND * (1 - share) + Math.sin(Math.PI * share) * (6 + far * .16) };
}
/** How long the rings are seen after it landed, in ticks. */
export const RING_TICKS = 14;
/** The rings that run out from where it landed: how wide, and how strong. The outermost ends where it is heard no more. */
export function lureRings(since: number, reach: number, calm = false): readonly { readonly radius: number; readonly alpha: number }[] {
  if (since < 0 || since >= RING_TICKS) return [];
  const share = since / RING_TICKS;
  if (calm) return [{ radius: reach, alpha: 1 - share }];
  return [0, .16, .32].flatMap(later => { const at = (share - later) / (1 - later); return at <= 0 ? [] : [{ radius: reach * (1 - (1 - at) ** 2), alpha: (1 - at) * (1 - later) }]; });
}

export class LureThrows {
  private readonly heard = new Set<bigint>();
  constructor(private readonly host: Host) {}

  prompt(selected: string): string | null { return this.host.lureOf(selected) === undefined || !this.host.canThrow() ? null : `[F] Throw the ${this.host.nameOf(selected).toLowerCase()}`; }
  /** Throws what is in the hand. False when it is nothing one throws like that. */
  use(selected: string, aim: Vec2Fixed | null): boolean {
    if (this.host.lureOf(selected) === undefined || !this.host.canThrow()) return false;
    if (aim !== null) this.host.throwAt(aim);
    return true;
  }
  /** The clack, for whoever is near enough by the rule of noise. The one who threw it always hears it. */
  listen(from: HeardLure): void {
    const here = new Set<bigint>();
    for (const row of this.host.rows()) {
      here.add(row.id);
      if (row.landsTick > from.tick || this.heard.has(row.id)) continue;
      this.heard.add(row.id);
      const tiles = this.host.lureOf(row.item)?.noiseTiles;
      if (tiles === undefined || row.spaceId !== from.space || from.tick > row.landsTick + FRESH_TICKS) continue;
      const reach = from.raining ? tiles / 2 : tiles;
      if (!row.own && !hearsNoise(from.listener, EARS, { x: row.x, y: row.y, reach: reach * TILE_SIZE_FIXED }, () => behindWall(from.listener, row, from.walls))) continue;
      const ground = groundLoudness(from.groundAt(Math.floor(row.x / TILE_SIZE_FIXED), Math.floor(row.y / TILE_SIZE_FIXED), row.deck));
      const recording = ground === 'boards' ? 'pebble_board' : ground === 'hard' ? 'pebble_stone' : 'pebble_grass';
      this.host.sound({ action: 'strike', recording, reach: (row.own ? tiles : reach) * FADES }, row, row.spaceId);
    }
    for (const id of this.heard) if (!here.has(id)) this.heard.delete(id);
  }
  /** Those in the air now, for the painter that sorts by depth. */
  flying(spaceId: number, tick: number): { readonly row: LureRow; readonly x: number; readonly y: number; readonly up: number }[] {
    const found: { row: LureRow; x: number; y: number; up: number }[] = [];
    for (const row of this.host.rows()) {
      const share = (tick - Number(row.thrownTick)) / Number(row.landsTick - row.thrownTick);
      if (row.spaceId === spaceId && share >= 0 && share < 1) found.push({ row, ...lurePoint({ x: row.fromX, y: row.fromY }, row, share) });
    }
    return found;
  }
  /** The rings of what has landed: as far as it is heard for the one who threw it, and small ones for everybody else. */
  drawRings(scene: LureScene, calm: boolean): number {
    let drawn = 0;
    for (const row of this.host.rows()) {
      if (row.spaceId !== scene.spaceId) continue;
      const tiles = this.host.lureOf(row.item)?.noiseTiles ?? 0, x = row.x / FIXED_UNITS_PER_PIXEL, y = scene.projectedY(x, row.y / FIXED_UNITS_PER_PIXEL, row.deck);
      for (const { radius, alpha } of lureRings(scene.tick - Number(row.landsTick), (row.own ? tiles : 1) * TILE, calm)) { ring(scene, x, y, radius, alpha); drawn += 1; }
    }
    return drawn;
  }
  /** The dots of the way it would fly, and a cross where it would land. Nothing when a wall is right before the hand. */
  drawAim(scene: LureScene, selected: string, from: Standing | null, aim: Vec2Fixed | null, map: CollisionMap): boolean {
    const lure = this.host.lureOf(selected), to = lure === undefined || !this.host.canThrow() || from === null || aim === null ? null : lureLanding(from, aim, lure, map);
    if (to === null) return false;
    const far = Math.hypot(to.x - from!.x, to.y - from!.y) / FIXED_UNITS_PER_PIXEL, dots = Math.max(4, Math.round(far / 7));
    for (let dot = 1; dot < dots; dot += 1) { const at = lurePoint(from!, to, dot / dots); block(scene, at.x, scene.projectedY(at.x, at.y, from!.deck === true) - at.up, 1); }
    const x = to.x / FIXED_UNITS_PER_PIXEL, y = scene.projectedY(x, to.y / FIXED_UNITS_PER_PIXEL, from!.deck === true);
    for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]] as const) block(scene, x + dx, y + dy, 1);
    return true;
  }
}
/** One light dot with ink round it. */
function block({ context, cameraX, cameraY, scale }: LureScene, x: number, y: number, size: number): void {
  const dot = Math.max(1, Math.round(scale * size)), rim = Math.max(1, Math.round(scale / 2)), left = Math.round((x - cameraX) * scale - dot / 2), top = Math.round((y - cameraY) * scale - dot / 2);
  context.fillStyle = INK; context.fillRect(left - rim, top - rim, dot + rim * 2, dot + rim * 2);
  context.fillStyle = LIGHT; context.fillRect(left, top, dot, dot);
}
function ring({ context, cameraX, cameraY, scale }: LureScene, x: number, y: number, radius: number, alpha: number): void {
  const dot = Math.max(1, Math.round(scale)), seen = new Set<string>(), steps = Math.max(8, Math.ceil(radius * 6.3));
  context.save(); context.globalAlpha = Math.max(0, Math.min(1, alpha)) * .8; context.fillStyle = RING;
  for (let step = 0; step < steps; step += 1) {
    const turn = step / steps * Math.PI * 2, px = Math.round(x + Math.cos(turn) * radius), py = Math.round(y + Math.sin(turn) * radius), key = `${px},${py}`;
    if (!seen.has(key)) { seen.add(key); context.fillRect(Math.round((px - cameraX) * scale), Math.round((py - cameraY) * scale), dot, dot); }
  }
  context.restore();
}
