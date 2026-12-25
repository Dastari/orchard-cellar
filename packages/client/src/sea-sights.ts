import { artSlot } from '@orchard/engine/lazy-art';
import { groundSpriteSource } from '@orchard/engine/ground-light-source';
import type { PointLight } from '@orchard/engine/lighting';
import { seaLife, type SeaConditions, type SeaLife, type SeaLifeView, type SeaSight } from '@orchard/engine/sea-life';
import { worldAssetFrameSource } from '@orchard/engine/world-asset-presentation';
import type { SeaBeaconData } from '@orchard/sim/content/sea-definition';
import { groundOpen, type Sea } from '@orchard/sim/sea-streams';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import { selectAtlasFrame } from '@orchard/ui';

/** Everything one sees on the sea besides ships and waves: its animals, the buoys, and what drifts. */
export interface Drifting { readonly id: bigint; readonly spaceId: number; readonly x: number; readonly y: number; readonly kind: string; readonly left: number; readonly diveTick: bigint }
export interface SeaHere {
  readonly sea: Sea | null; readonly spaceId: number;
  /** Seconds of the world's clock, the same for everybody. */ readonly seconds: number;
  readonly season: string; readonly hour: number; readonly foul: boolean;
  readonly deep: SeaConditions['deep'];
  /** Whether something solid stands on a tile: a beam without its tower would come out of nothing. */ readonly stands?: (tileX: number, tileY: number) => boolean;
  readonly drifting: Iterable<Drifting>;
  /** Somebody asked for less movement: animals stay away. */ readonly calm: boolean;
  /** Nets in the water, in map tiles. */ readonly nets: readonly { readonly x: number; readonly y: number }[];
}
export interface SeaScene { readonly low: readonly SeaSight[]; readonly high: readonly SeaSight[]; readonly standing: readonly SeaSight[]; readonly lights: readonly PointLight[] }

/** Pools of light in one beam, and how flat the world lies under the eye. */
const POOLS = 7, FLAT = .8;
const PIXELS = 16, SLOW = 5;
const swims = ({ x, y }: { readonly x: number; readonly y: number }, view: SeaLifeView, room = 6): boolean => x > view.left - room && x < view.right + room && y > view.top - room && y < view.bottom + room;
/** Lit from the hour before dark until after sunrise. */
export const lampsLit = (hour: number): boolean => hour >= 18 || hour < 7;

/** The lamp of a lighthouse and its two beams, which turn together: pools of light that grow and fade the farther they are out. */
export function beaconLights({ at: [tileX, tileY], up, reach, turn }: SeaBeaconData, seconds: number, view: SeaLifeView): readonly PointLight[] {
  const x = tileX + .5, y = tileY + .5, colour = { r: 255, g: 226, b: 160 }, lights: PointLight[] = [];
  if (!swims({ x, y }, view, reach + 8)) return lights;
  if (swims({ x, y: y - up / PIXELS }, view)) lights.push({ worldX: x * PIXELS, worldY: y * PIXELS - up, radiusTiles: 5, color: colour, strengthPerMille: 1_000 });
  const way = seconds / turn * Math.PI * 2;
  for (const side of [0, Math.PI]) for (let pool = 1; pool <= POOLS; pool += 1) {
    const part = pool / POOLS, far = part * reach, at = { x: x + Math.cos(way + side) * far, y: y + Math.sin(way + side) * far * FLAT };
    if (swims(at, view)) lights.push({ worldX: at.x * PIXELS, worldY: at.y * PIXELS, radiusTiles: 1.8 + part * 3.4, color: colour, strengthPerMille: Math.round(620 - part * 420) });
  }
  return lights;
}

export function seaScene(view: SeaLifeView, here: SeaHere): SeaScene {
  const { sea, hour, seconds } = here;
  if (sea === null) return { low: [], high: [], standing: [], lights: [] };
  const fish = [...sea.grounds.filter(ground => groundOpen(ground, here)).map(({ at: [x, y], radius }) => ({ x: x + .5, y: y + .5, radius })), ...here.nets.map(({ x, y }) => ({ x, y, radius: 3 }))];
  const life: SeaLife = here.calm ? { low: [], high: [], glows: [] } : seaLife(view, seconds, { ...here, fish }), standing: SeaSight[] = [], lights: PointLight[] = life.glows.map(({ x, y, radius, colour, strength }) => ({ worldX: x * PIXELS, worldY: y * PIXELS, radiusTiles: radius, color: { r: colour[0], g: colour[1], b: colour[2] }, strengthPerMille: Math.round(strength * 1_000) }));
  sea.buoys.forEach(({ at: [tileX, tileY], side }, one) => {
    const x = tileX + .5, y = tileY + .5;
    if (!swims({ x, y }, view)) return;
    standing.push({ asset: 'sea_buoy', group: side === 'port' ? 'red' : 'green', frame: Math.floor(seconds * SLOW + one * 5), x, y, up: 0, alpha: 1 });
    // Each blinks in its own time, so one can tell them apart from afar.
    if (lampsLit(hour) && (seconds / 3 + one * .37) % 1 < .62) lights.push({ worldX: x * PIXELS, worldY: y * PIXELS - 28, radiusTiles: 3.4, color: side === 'port' ? { r: 255, g: 84, b: 72 } : { r: 84, g: 240, b: 140 }, strengthPerMille: 900 });
  });
  for (const beacon of sea.beacons) {
    const { at: [tileX, tileY], signal } = beacon;
    if (here.stands?.(tileX, tileY) === false) continue;
    if (lampsLit(hour)) lights.push(...beaconLights(beacon, seconds, view));
    // Cones and a red pennant go up when the sea runs high, a pale one hangs there in fair weather. Drawn over the tower, whose foot ends with its tile.
    if (signal !== undefined && swims({ x: tileX, y: tileY }, view, 12)) standing.push({ asset: 'sea_signal', group: here.foul ? 'foul' : 'fair', frame: Math.floor(seconds * (here.foul ? 9 : 5)), x: tileX + .5 + signal[0] / PIXELS, y: tileY + 1.02, up: signal[1] + PIXELS * .52, alpha: 1 });
  }
  for (const { id, spaceId, x: fixedX, y: fixedY, kind } of here.drifting) {
    const x = fixedX / TILE_SIZE_FIXED, y = fixedY / TILE_SIZE_FIXED;
    if (spaceId === here.spaceId && swims({ x, y }, view)) standing.push({ asset: `sea_${kind}`, group: 'base', frame: Math.floor(seconds * (kind === 'wreck' ? 3 : SLOW) + Number(id % 9n)), x, y, up: 0, alpha: 1 });
  }
  return { low: life.low, high: life.high, standing, lights };
}

/** Draws one sight with its anchor at its place on the water. Returns how much was drawn. */
export function drawSeaSight(context: CanvasRenderingContext2D, { asset: name, group, frame: at, x, y, up, alpha }: SeaSight, cameraX: number, cameraY: number, zoom: number): number {
  const asset = artSlot(name).loaded, frame = asset === undefined ? null : selectAtlasFrame(asset.metadata, group, at);
  if (asset === undefined || frame === null) return 0;
  const part = worldAssetFrameSource(context, asset, frame);
  if (part === null) return 0;
  const worldX = x * PIXELS - asset.anchor[0], worldY = y * PIXELS - asset.anchor[1] - up, source = groundSpriteSource(context, part, worldX, worldY), before = context.globalAlpha;
  if (alpha < 1) context.globalAlpha = before * alpha;
  context.drawImage(source.image, source.x, source.y, source.width, source.height, Math.round(worldX * zoom) - Math.round(cameraX * zoom), Math.round(worldY * zoom) - Math.round(cameraY * zoom), frame.width * zoom, frame.height * zoom);
  if (alpha < 1) context.globalAlpha = before;
  return 1;
}
/** The shade of a bird on the water below it. */
export function drawGullShade(context: CanvasRenderingContext2D, { x, y, up }: SeaSight, cameraX: number, cameraY: number, zoom: number): void {
  context.fillStyle = 'rgba(10, 30, 60, 0.22)';
  context.beginPath(); context.ellipse((x * PIXELS + up * .3 - cameraX) * zoom, (y * PIXELS - cameraY) * zoom, 4 * zoom, 1.8 * zoom, 0, 0, Math.PI * 2); context.fill();
}

interface Stack { readonly itemKind: string; readonly quantity: number }
const count = (cells: readonly Stack[]): Map<string, number> => { const all = new Map<string, number>(); for (const { itemKind, quantity } of cells) all.set(itemKind, (all.get(itemKind) ?? 0) + quantity); return all; };
/** Tells whoever steers what the crew hauls aboard, how a wreck is worked, and when nothing more fits. */
export class SeaHaul {
  private near = new Map<bigint, number>(); private aboard: Map<string, number> | null = null; private boat: bigint | null = null;
  private due = 0; private held = 0; private told = new Set<bigint>();
  /** `now` in seconds; `place` in fixed units. */
  tell(boat: bigint | null, cells: readonly Stack[], place: { readonly x: number; readonly y: number }, drifting: Iterable<Drifting>, now: number, name: (itemKind: string) => string): string | null {
    if (boat === null) { this.boat = null; return null; }
    const first = boat !== this.boat, have = count(cells), before = first || this.aboard === null ? have : this.aboard, near = new Map<bigint, number>();
    let news: string | null = null, touching = false;
    for (const row of drifting) {
      const far = Math.hypot(row.x - place.x, row.y - place.y) / TILE_SIZE_FIXED;
      if (far < 7) near.set(row.id, row.left);
      if (row.kind === 'wreck' ? far < 6 && !this.told.has(row.id) : false) { this.told.add(row.id); news = 'A wreck. Take in the sails beside it and the crew dives'; }
      touching ||= row.kind !== 'wreck' && far < .9;
    }
    if (!first) for (const [id, left] of this.near) if ((near.get(id) ?? -1) < left) this.due = now + 2;
    const gained = [...have].flatMap(([itemKind, many]) => { const more = many - (before.get(itemKind) ?? 0); return more > 0 ? [`${more} ${name(itemKind)}`] : []; });
    if (gained.length > 0 && now < this.due) { news = `Hauled aboard: ${gained.join(', ')}`; this.due = 0; }
    if (!touching) this.held = now; else if (now - this.held > 1.5) { news = 'No room in the hold for this'; this.held = now + 6; }
    this.near = near; this.aboard = have; this.boat = boat;
    return news;
  }
}
