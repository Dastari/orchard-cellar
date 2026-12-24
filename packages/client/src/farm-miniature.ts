import { homesteadMarkerPlacementTiles, type ContentRegistry } from '@orchard/sim';
import {
  halveMiniature, MINIATURE_CELL, MINIATURE_HEAD, MINIATURE_HEIGHT, MINIATURE_WIDTH, paintFarmMiniature, paintFarmPlot, PLOT_BLOCK_HEIGHT, PLOT_BLOCK_WIDTH, PLOT_CELL, PLOT_HEIGHT, PLOT_ROOM,
  PLOT_SIDE, PLOT_WIDTH, shrinkForMiniature,
  type MiniaturePicture, type MiniatureSource, type MiniatureStanding,
} from '@orchard/engine/farm-miniature-pixels';
import { markCanvasRevision } from '@orchard/engine/webgl/hooks';
import { markCanvasDensity } from '@orchard/engine/world-detail';
import { loadGeneratedAsset, selectAtlasFrame, worldArt, type LoadedAsset } from '@orchard/ui';
import { farmMiniaturePlan, type FarmPiece, type FarmPlan } from './farm-miniature-plan.js';

/**
 * The small pictures of farms on the island: the real farm, drawn from the game's own art a tenth as large, without
 * anybody on it. Each is made once from the layout the server keeps (`homestead_layout`) and stays until that changes.
 * The work is cut into small steps between frames, one farm at a time, and a drawing that was made small once serves
 * every farm. Until its picture is ready a farm shows its tent, or the picture it had before.
 */
export interface FarmLayoutRow { readonly spaceId: number; readonly revision: number; readonly layout: string }
export interface FarmMiniature {
  readonly canvas: HTMLCanvasElement;
  /** Native pixels: where the picture begins from the middle of the marker's foot line, and its size. */
  readonly left: number; readonly top: number; readonly width: number; readonly height: number;
  /** Small lights at night, from the same point. */
  readonly lights: readonly { readonly x: number; readonly y: number }[];
}
/** The small picture of a farm on the land of the island: one piece for each of its 25 island tiles, side by side on one canvas. */
export interface FarmPlotPicture { readonly canvas: HTMLCanvasElement; readonly filled: ReadonlySet<number>; /** Lights, by their island tile, in native pixels from its north-west corner. */ readonly lamps: readonly { readonly tile: number; readonly x: number; readonly y: number }[] }
interface Door { readonly x: number; readonly y: number }
export type FarmDetail = 1 | 2;
const NATIVE_TILE = 16, NATIVE = 2; // picture pixels for one native pixel of the island
const LEFT = -24, LAND_BOTTOM = MINIATURE_HEAD + MINIATURE_WIDTH;
/** Time for this in one frame, the pictures kept, and how long redrawn art may take before the native drawing does. */
export const FARM_WORK_MS = 2;
const KEPT = 96, PATIENCE_MS = 6_000;

interface Entry { key: string; picture: FarmMiniature | null; plot: FarmPlotPicture | null; house: Door | undefined; wanted: string; row: FarmLayoutRow; registry: ContentRegistry; detail: FarmDetail; asked: number }
interface Job { readonly entry: Entry; readonly key: string; readonly plan: FarmPlan; readonly missing: FarmPiece[]; readonly since: number }
type Read = (asset: LoadedAsset, piece: FarmPiece, detail: FarmDetail, patient: boolean) => MiniatureSource | 'pending' | null;

export class FarmMiniatures {
  readonly #farms = new Map<number, Entry>();
  readonly #assets = new Map<string, LoadedAsset | null | 'loading'>();
  readonly #shrunk = new Map<string, MiniaturePicture | null>();
  #job: Job | null = null;
  #longest = 0;
  constructor(private readonly load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset,
    private readonly read: Read = readPiece, private readonly now: () => number = () => performance.now(),
    private readonly canvas: (rgba: Uint8ClampedArray, detail: FarmDetail, width: number, height: number) => HTMLCanvasElement | null = createPicture) {}

  /** The picture of a farm in view, or null while there is none and the tent stands there. */
  of(row: FarmLayoutRow, registry: ContentRegistry, detail: FarmDetail): FarmMiniature | null { return this.#entry(row, registry, detail).picture; }
  /** The same for a farm on the land of the island, whose house has its door on tile `house` of its land. */
  plotOf(row: FarmLayoutRow, registry: ContentRegistry, detail: FarmDetail, house: Door): FarmPlotPicture | null { return this.#entry(row, registry, detail, house).plot; }
  #entry(row: FarmLayoutRow, registry: ContentRegistry, detail: FarmDetail, house?: Door): Entry {
    const wanted = `${row.revision}:${detail}:${registry.contentHash}${house === undefined ? '' : `:${house.x}:${house.y}`}`, now = this.now();
    let entry = this.#farms.get(row.spaceId);
    if (entry === undefined) this.#farms.set(row.spaceId, entry = { key: '', picture: null, plot: null, house, wanted, row, registry, detail, asked: now });
    if (entry.wanted !== wanted || entry.row !== row) Object.assign(entry, { wanted, row, registry, detail, house });
    entry.asked = now;
    return entry;
  }
  /** Does a little of what is left to do. Called once a frame. */
  work(budget = FARM_WORK_MS): void {
    const started = this.now(), done = () => this.now() - started >= budget;
    if (this.#job !== null && this.#job.key !== this.#job.entry.wanted) this.#job = null;
    // Reading a layout and laying the pieces down are the two larger steps: each has a frame of its own.
    if (this.#job === null) { this.#job = this.#next(); this.#longest = Math.max(this.#longest, this.now() - started); return; }
    const small = this.#job.missing.length > 0;
    // What has not arrived yet goes to the back of the line, so that everything is asked for at once.
    for (let waiting = 0; this.#job !== null && !done();) {
      const job = this.#job, piece = job.missing.at(-1);
      if (piece === undefined) { if (!small) { this.#finish(job); this.#job = null; } break; }
      job.missing.pop();
      if (this.#shrink(piece, job) !== 'pending') { waiting = 0; continue; }
      job.missing.unshift(piece);
      waiting += 1;
      if (waiting >= job.missing.length) break;
    }
    this.#longest = Math.max(this.#longest, this.now() - started);
  }
  diagnostics() {
    let pictures = 0;
    for (const { picture, plot } of this.#farms.values()) if (picture !== null || plot !== null) pictures += 1;
    return { farms: this.#farms.size, pictures, pieces: this.#shrunk.size, busy: this.#job !== null, longestMs: this.#longest };
  }

  /** The farm that was looked at last comes first. */
  #next(): Job | null {
    let entry: Entry | undefined;
    for (const candidate of this.#farms.values()) if (candidate.key !== candidate.wanted && (entry === undefined || candidate.asked > entry.asked)) entry = candidate;
    if (entry === undefined) return null;
    const key = entry.wanted, plan = farmMiniaturePlan(entry.row.layout, entry.registry, entry.house);
    if (plan === null) { entry.key = key; entry.picture = null; entry.plot = null; return null; }
    const missing = new Map<string, FarmPiece>();
    for (const piece of plan.pieces) {
      const id = pieceKey(piece, entry);
      if (this.#shrunk.has(id) || missing.has(id)) continue;
      missing.set(id, piece); this.#ask(piece.asset);
    }
    return { entry, key, plan, missing: [...missing.values()], since: this.now() };
  }
  #ask(name: string): void {
    if (this.#assets.has(name)) return;
    this.#assets.set(name, 'loading');
    this.load(name).then(asset => { this.#assets.set(name, asset.assetId === 0 ? null : asset); }, () => { this.#assets.set(name, null); });
  }
  #shrink(piece: FarmPiece, job: Job): 'pending' | void {
    const asset = this.#assets.get(piece.asset), id = pieceKey(piece, job.entry);
    if (asset === 'loading') return 'pending';
    const source = asset === null || asset === undefined ? null : this.read(asset, piece, job.entry.detail, this.now() - job.since < PATIENCE_MS);
    if (source === 'pending') return source;
    this.#shrunk.set(id, source === null ? null : shrinkForMiniature(source, piece.role, job.entry.house === undefined ? MINIATURE_CELL : PLOT_CELL));
  }
  #finish({ entry, key, plan }: Job): void {
    const standing = plan.pieces.flatMap((piece): MiniatureStanding[] => {
      const picture = this.#shrunk.get(pieceKey(piece, entry));
      return picture == null ? [] : [{ picture, x: piece.x, y: piece.y }];
    });
    entry.key = key;
    if (entry.house !== undefined) {
      const { rgba, filled } = paintFarmPlot(plan.soil, standing), plot = this.canvas(rgba, entry.detail, PLOT_WIDTH, PLOT_HEIGHT), block = NATIVE_TILE * NATIVE / PLOT_CELL;
      entry.plot = plot === null ? null : { canvas: plot, filled: new Set(filled), lamps: plan.lights.map(({ x, y }) => ({
        tile: Math.floor(y / block) * PLOT_SIDE + Math.floor(x / block), x: (x % block + .5) * PLOT_CELL / NATIVE, y: (y % block) * PLOT_CELL / NATIVE })) };
      this.#forget();
      return;
    }
    const canvas = this.canvas(paintFarmMiniature(plan.soil, standing), entry.detail, MINIATURE_WIDTH, MINIATURE_HEIGHT);
    entry.picture = canvas === null ? null : {
      canvas, left: LEFT, top: -LAND_BOTTOM / NATIVE, width: MINIATURE_WIDTH / NATIVE, height: MINIATURE_HEIGHT / NATIVE,
      lights: plan.lights.map(({ x, y }) => ({ x: LEFT + (x + .5) * MINIATURE_CELL / NATIVE, y: (y * MINIATURE_CELL - MINIATURE_WIDTH) / NATIVE })),
    };
    this.#forget();
  }
  #forget(): void {
    if (this.#farms.size <= KEPT) return;
    let oldest: Entry | undefined;
    for (const candidate of this.#farms.values()) if (oldest === undefined || candidate.asked < oldest.asked) oldest = candidate;
    if (oldest !== undefined) this.#farms.delete(oldest.row.spaceId);
  }
}
const pieceKey = ({ asset, animation, frame, role }: FarmPiece, { detail, house }: Pick<Entry, 'detail' | 'house'>): string => `${asset}/${animation}/${frame}/${role}/${detail}${house === undefined ? '' : '/plot'}`;

let scratch: CanvasRenderingContext2D | null | undefined;
/** The pixels of one drawing: redrawn where the world is shown in detail, else native, so the farm looks like the farm. */
function readPiece(asset: LoadedAsset, piece: FarmPiece, detail: FarmDetail, patient: boolean): MiniatureSource | 'pending' | null {
  const { animations } = asset.metadata, pose = [piece.animation, piece.animation.replace(/_[a-z]+$/u, ''), 'base', 'idle', Object.keys(animations)[0] ?? 'base'];
  const name = pose.find(candidate => selectAtlasFrame(asset.metadata, candidate, piece.frame) !== null);
  const frame = name === undefined ? null : selectAtlasFrame(asset.metadata, name, piece.frame);
  if (frame === null) return null;
  const art = detail === 1 ? null : worldArt(asset.image, frame.y, frame.height, detail);
  if (art === 'pending' && patient) return 'pending';
  const { image, density, y } = art === null || art === 'pending' ? { image: asset.image, density: 1, y: 0 } : art;
  const width = frame.width * density, height = frame.height * density;
  scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (scratch == null) return null;
  if (scratch.canvas.width < width) scratch.canvas.width = width;
  if (scratch.canvas.height < height) scratch.canvas.height = height;
  scratch.clearRect(0, 0, width, height);
  scratch.imageSmoothingEnabled = false;
  scratch.drawImage(image, frame.x * density, (frame.y - y) * density, width, height, 0, 0, width, height);
  return { width, height, density, anchorX: piece.anchor?.[0] ?? asset.anchor[0], anchorY: piece.anchor?.[1] ?? asset.anchor[1] + 1, rgba: scratch.getImageData(0, 0, width, height).data };
}
function createPicture(rgba: Uint8ClampedArray, detail: FarmDetail, width: number, height: number): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas'), half = detail === 1;
  canvas.width = half ? width / 2 : width; canvas.height = half ? height / 2 : height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  const image = context.createImageData(canvas.width, canvas.height);
  image.data.set(half ? halveMiniature(rgba, width, height) : rgba);
  context.putImageData(image, 0, 0);
  if (!half) markCanvasDensity(canvas, detail);
  markCanvasRevision(canvas);
  return canvas;
}

/** The tiles under farms that show a picture. The grass and flowers of the island would stand there as giants, because
 * the ground of a small farm is the island's own. */
export function farmGroundTiles(markers: Iterable<{ readonly tileX: number; readonly tileY: number; readonly farm: FarmMiniature | null }>): ReadonlySet<string> {
  const tiles = new Set<string>();
  for (const { farm, tileX, tileY } of markers) if (farm !== null) for (const tile of homesteadMarkerPlacementTiles(tileX, tileY)) tiles.add(`${tile.tileX}:${tile.tileY}`);
  return tiles;
}

/** Draws a farm where its marker stands. `x`, `y` are the middle of the marker's foot line, in native world pixels. */
export function drawFarmMiniature(context: CanvasRenderingContext2D, { canvas, left, top, width, height }: FarmMiniature,
  x: number, y: number, cameraX: number, cameraY: number, scale: number): void {
  context.drawImage(canvas, 0, 0, width, height, Math.round((x + left) * scale) - Math.round(cameraX * scale),
    Math.round((y + top) * scale) - Math.round(cameraY * scale), width * scale, height * scale);
}

/** Draws what stands on one island tile of a plot. `x`, `y` are the north-west corner of that tile, in native world pixels. */
export function drawFarmPlotTile(context: CanvasRenderingContext2D, { canvas }: FarmPlotPicture, tile: number, x: number, y: number, cameraX: number, cameraY: number, scale: number): void {
  const width = PLOT_BLOCK_WIDTH / NATIVE, height = PLOT_BLOCK_HEIGHT / NATIVE;
  context.drawImage(canvas, tile % PLOT_SIDE * width, Math.floor(tile / PLOT_SIDE) * height, width, height,
    Math.round((x - PLOT_ROOM.side / NATIVE) * scale) - Math.round(cameraX * scale), Math.round((y - PLOT_ROOM.head / NATIVE) * scale) - Math.round(cameraY * scale), width * scale, height * scale);
}
