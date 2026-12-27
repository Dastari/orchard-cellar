import { coveredForest, forestBit, forestSquare, forestTile, marked, openForest, type ForestMemory, type ForestTest } from '@orchard/sim/forest-path';
import { markCanvasRevision } from '@orchard/engine/webgl/hooks';
import { terrainIndexAt } from '@orchard/engine/terrain-index';
import { terrainElevationAt, BIOME_COLORS, SURVIVAL_BIOMES, type TerrainArray } from '@orchard/engine/terrain-sampling';
import { groundPicturesVersion, pictureImages, terrainPictureKey } from '@orchard/engine/ground-pictures';
import { WorldItemKind, type WorldDepthItem } from '@orchard/engine/renderer';

export const FOREST = SURVIVAL_BIOMES.indexOf('forest');
export const forestColor = BIOME_COLORS[FOREST]!;
export const mappedWood = (terrain: TerrainArray, x: number, y: number) =>
  terrain.cellParts?.get(terrainIndexAt(terrain, x, y))?.some(p => p.slot === 'forest') === true;

export interface ForestSight {
  readonly covered: ForestTest;
  readonly known: ForestTest;
  readonly open: ReadonlySet<number>;
  readonly distance: ReadonlyMap<number, number>;
  readonly reach: number;
  readonly dark: boolean;
}
export const forestAllows = (forest: ForestSight | undefined, x: number, y: number) =>
  !forest || (forest.open.size ? forest.open.has(forestTile(Math.floor(x), Math.floor(y))) : !forest.covered(Math.floor(x), Math.floor(y)));
export const forestMarker = (forest: ForestSight | undefined, x: number, y: number) =>
  !forest || (!forest.open.size && !forest.covered(Math.floor(x), Math.floor(y)));

function rememberedTiles(memory: ForestMemory | undefined): ForestTest {
  const pages = new Map<number, ArrayLike<number>>();
  for (const row of memory?.squares ?? []) pages.set(row.square, row.bits);
  return (x, y) => marked(pages.get(forestSquare(x, y)), forestBit(x, y));
}

/** The streamed window is unchanged. Only a step or a change in sight can start another walk. */
export class ForestPaths {
  private terrain?: TerrainArray;
  private outside: ForestSight | undefined;
  private last: ForestSight | undefined;
  private at = -1;
  private reach = -1;
  private who: string | null = null;
  private memory: ForestMemory | undefined;

  update(terrain: TerrainArray | undefined, who: string | null, x: number, y: number, memory: ForestMemory | undefined, dark: boolean): ForestSight | undefined {
    if (!terrain) { this.last = undefined; return; }
    if (terrain !== this.terrain) {
      this.terrain = terrain;
      this.outside = undefined;
      this.last = undefined;
      for (const parts of terrain.cellParts?.values() ?? []) if (coveredForest(parts)) {
        this.outside = { covered: (x, y) => coveredForest(terrain.cellParts?.get(terrainIndexAt(terrain, x, y))), known: () => false, open: new Set(), distance: new Map(), reach: 0, dark: false };
        break;
      }
    }
    const outside = this.outside;
    if (!outside?.covered(x, y)) return this.last = outside;
    const at = forestTile(x, y), steps = memory?.steps ?? 3, reach = dark ? -steps : steps;
    // Acknowledging the step underfoot must not extend sight while standing still.
    if (this.last?.open.size && this.at === at && this.reach === reach && who === this.who && !!memory === !!this.memory) return this.last;
    // A retraced step changes the opening but keeps the same immutable memory snapshot.
    const known = this.last?.open.size && who === this.who && memory === this.memory
      ? this.last.known : rememberedTiles(memory);
    this.at = at; this.reach = reach; this.who = who; this.memory = memory;
    const distance = new Map<number, number>();
    const open = openForest(x, y, outside.covered, known, steps, dark, distance);
    return this.last = { ...outside, known, open, distance, reach: dark ? Math.floor(steps * 2 / 3) : steps, dark };
  }
}

/** The closed forest is already in painter order. Only visible figures and loose things go above the opening. */
export function forestLayers(items: readonly WorldDepthItem[]) {
  const under: WorldDepthItem[] = [], over: WorldDepthItem[] = [];
  for (const item of items) {
    const actor = item.kind !== undefined && item.kind !== WorldItemKind.Static;
    (actor || /^(item|resource|missile|projectile|crop):/.test(item.debugTie ?? String(item.tie)) ? over : under).push(item);
  }
  return { under, over };
}

interface Patch { canvas: HTMLCanvasElement; left: number; top: number }
const stipple = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const shade = 209;

// At one sample per game pixel, the same four-by-four stipple as the cutaway.
// The upper strip follows the trees behind each tile. Give the front branches a little overlap.
// Build the distance ramps once. Walk contiguous rows when stamping a tile, without allocating per pixel.
function makeFringe(north: number): Uint8Array {
  const distances = new Uint8Array(80 * 96);
  for (let y = -48; y < 48; y++) for (let x = -32; x < 48; x++) {
    const dx = Math.max(-x, 0, x - 15);
    const front = 13 - Math.abs(8 - (x & 15)) * .45;
    const dy = Math.max(-north - y, 0, y - front);
    distances[(y + 48) * 80 + x + 32] = Math.min(32, Math.round(Math.sqrt(dx * dx + dy * dy * .64)));
  }
  return distances;
}
const treesBehind = makeFringe(20), pathBehind = makeFringe(6);

function stampTile(edges: Uint8Array, light: Uint8Array, width: number, base: number, fringe: Uint8Array, brightness: number) {
  for (let row = 0, p = 0; row < 96; row++, base += width) {
    for (let i = base; i < base + 80; i++) {
      const d = fringe[p++]!;
      if (d < edges[i]!) edges[i] = d;
      const k = brightness - d * 7;
      if (k > light[i]!) light[i] = k;
    }
  }
}

interface MaskStamp {
  readonly base: number;
  readonly fringe: Uint8Array;
  readonly brightness: number;
}

function maskBuffers(painter: CanvasRenderingContext2D, width: number, height: number) {
  return {
    stamps: [] as readonly MaskStamp[], dark: false,
    edge: new Uint8Array(width * height), light: new Uint8Array(width * height),
    cut: painter.createImageData(width, height), tint: painter.createImageData(width, height),
  };
}

// The masks depend only on the stamps in canvas coordinates. A step can move
// the trail under an identical opening, so keep drawing the trail separately.
function updateMasks(buffers: ReturnType<typeof maskBuffers>, stamps: readonly MaskStamp[], dark: boolean) {
  const { width, height } = buffers.cut;
  const { edge, light, cut, tint, stamps: previous } = buffers;
  if (buffers.dark === dark && previous.length === stamps.length && stamps.every(({ base, fringe, brightness }, i) => {
    const prior = previous[i]!;
    return prior.base === base && prior.fringe === fringe && prior.brightness === brightness;
  })) return;

  edge.fill(32);
  light.fill(0);
  for (const { base, fringe, brightness } of stamps) stampTile(edge, light, width, base, fringe, brightness);
  // Both masks are computed from the walk. No canvas or world pixels need to be read.
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, e = edge[i]!, k = light[i]! / 255;
    const rim = e < 1 ? 16 : e < 4 ? 11 : e < 7 ? 6 : e < 10 ? 2 : 0;
    const on = stipple[(y & 3) * 4 + (x & 3)]! < rim * Math.min(1, k * 2);
    const dim = dark ? shade : Math.min(shade, 60 + 5 * e);
    const level = Math.max(dark ? .84 : .36, k);
    const q = i * 4;
    cut.data[q + 3] = on ? 255 : 0;
    tint.data[q] = 6;
    tint.data[q + 1] = 10;
    tint.data[q + 2] = 26;
    tint.data[q + 3] = on ? (1 - level) * 255 : dim;
  }
  buffers.stamps = stamps;
  buffers.dark = dark;
}

interface OpeningMask {
  canvas: HTMLCanvasElement;
  buffers: ReturnType<typeof maskBuffers> | undefined;
}

function paintOpening(terrain: TerrainArray, sight: ForestSight, canvas: HTMLCanvasElement, scratch: OpeningMask): Patch {
  const tiles = [...sight.open].map(key => {
    const x = key % 65536, y = Math.floor(key / 65536);
    const known = sight.known(x, y), reach = known ? Math.max(sight.reach, 5) : sight.reach;
    const brightness = Math.round(255 - 158 * sight.distance.get(key)! / (reach + .5));
    // Six pixels join successive rows under the overlapping boughs. Only the trees need the tall strip.
    const fringe = sight.covered(x, y - 1) ? pathBehind : treesBehind;
    return { x, y, row: y - terrainElevationAt(terrain, x, y), known, brightness, fringe, base: 0 };
  });
  const xs = tiles.map(t => t.x), ys = tiles.map(t => t.row), left = Math.min(...xs) - 2, top = Math.min(...ys) - 3;
  const width = (Math.max(...xs) - left + 3) * 16, height = (Math.max(...ys) - top + 3) * 16;
  // Resizing clears the canvas. Otherwise erase the previous trail before copying transparent pieces.
  const sameSize = canvas.width === width * 2 && canvas.height === height * 2;
  if (canvas.width !== width * 2) canvas.width = width * 2;
  if (canvas.height !== height * 2) canvas.height = height * 2;
  const ctx = canvas.getContext('2d')!;
  if (sameSize) ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Copy whole pieces across square boundaries, so roots and leaves stay together.
  for (let sy = top >> 4; sy <= (top + height / 16 - 1) >> 4; sy++) {
    for (let sx = left >> 4; sx <= (left + width / 16 - 1) >> 4; sx++) {
      const picture = terrain.woodPictures?.get(terrainPictureKey(sx, sy));
      if (!picture) continue;
      const images = pictureImages(picture);
      if (!images || images === 'pending') continue;
      for (const p of picture.pieces) if (p.layer === 'trail') {
        ctx.drawImage(images[p.image ?? 0]!, p.sheetX * 32, p.sheetY * 32, p.w * 32, p.h * 32,
          (sx * 16 + p.x - left) * 32, (sy * 16 + p.y - top) * 32, p.w * 32, p.h * 32);
      }
    }
  }
  // Both fading pictures share one scratch mask. Each putImageData replaces every pixel.
  const mask = scratch.canvas;
  if (mask.width !== width) mask.width = width;
  if (mask.height !== height) mask.height = height;
  const painter = mask.getContext('2d')!;
  if (scratch.buffers?.cut.width !== width || scratch.buffers.cut.height !== height) {
    scratch.buffers = maskBuffers(painter, width, height);
  }
  const { cut, tint } = scratch.buffers;
  for (const tile of tiles) {
    const { x, y, row, known } = tile;
    tile.base = ((row - top) * 16 - 48) * width + (x - left) * 16 - 32;
    if (known) {
      ctx.fillStyle = 'rgba(231,194,117,.13)';
      let seed = forestTile(x, y);
      for (let i = 0; i < 38; i++) {
        seed = Math.imul(seed, 1664525) + 1013904223 | 0;
        ctx.fillRect((x - left) * 32 + 4 + (seed >>> 16) % 22, (row - top) * 32 + 3 + (seed >>> 8) % 24, 3, 2);
      }
    }
  }
  updateMasks(scratch.buffers, tiles, sight.dark);
  ctx.imageSmoothingEnabled = false;
  painter.putImageData(cut, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);
  painter.putImageData(tint, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);
  return { canvas, left: left * 16, top: top * 16 };
}

export class ForestOpening {
  private current: ForestSight | undefined;
  private patch: Patch | undefined;
  private before: Patch | undefined;
  private start = 0;
  private version = -1;
  private readonly canvases: HTMLCanvasElement[] = [];
  private mask: OpeningMask | undefined;
  private revision = 0;
  active(sight: ForestSight | undefined, now: number): boolean {
    return !!sight && (!!sight.open.size || !!this.current || (!!this.before && now - this.start < 250));
  }

  draw(ctx: CanvasRenderingContext2D, terrain: TerrainArray, sight: ForestSight | undefined, cameraX: number, cameraY: number, scale: number, width: number, height: number, now: number) {
    const next = sight?.open.size ? sight : undefined;
    if (this.current !== next) {
      this.before = sight ? this.patch : undefined;
      if (!next && this.mask) this.mask.buffers = undefined;
      this.patch = undefined; this.current = next; this.start = now;
    }
    if (next && (!this.patch || this.version !== groundPicturesVersion())) {
      // The outgoing picture must survive even when a step interrupts a fade.
      // Reuse the other texture and upload it only when its pixels change.
      const slot = this.before && this.before.canvas === this.canvases[0] ? 1 : 0;
      const canvas = this.canvases[slot] ??= document.createElement('canvas');
      this.mask ??= { canvas: document.createElement('canvas'), buffers: undefined };
      this.patch = paintOpening(terrain, next, canvas, this.mask);
      markCanvasRevision(canvas, ++this.revision);
      this.version = groundPicturesVersion();
    }
    const fade = Math.min(1, (now - this.start) / 250);
    if (fade === 1) this.before = undefined;
    if (!this.patch && !this.before) return;
    ctx.save();
    ctx.fillStyle = '#060a1a';
    const draw = ({ canvas, left, top }: Patch, alpha: number) => {
      const x = Math.round((left - cameraX) * scale), y = Math.round((top - cameraY) * scale);
      const w = Math.round(canvas.width * scale / 2), h = Math.round(canvas.height * scale / 2);
      ctx.globalAlpha = alpha * shade / 255;
      if (y > 0) ctx.fillRect(0, 0, width, y);
      if (y + h < height) ctx.fillRect(0, y + h, width, height - y - h);
      if (x > 0) ctx.fillRect(0, y, x, h);
      if (x + w < width) ctx.fillRect(x + w, y, width - x - w, h);
      ctx.globalAlpha = alpha;
      ctx.drawImage(canvas, x, y, w, h);
    };
    if (this.before) draw(this.before, this.patch ? 1 : 1 - fade);
    if (this.patch) draw(this.patch, fade);
    ctx.restore();
  }
}
