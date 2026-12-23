import { farmLand, FARM_BLOCK, type FarmLand } from '@orchard/sim/farm-land';
import { farmGroundFromChunks, type FarmChunkSource, type FarmGround } from '@orchard/sim/farm-land-chunks';
import { farmPlotNotes } from '@orchard/sim/farm-land-notes';
import { FARM_PLOT, farmPlotAt, type FarmPlotPlace, type IslandTile, type TakenPlot } from '@orchard/sim/farm-land-plots';
import { FARM_LAND_TREE_CELL, paintFarmLand, type FarmLandTree } from '@orchard/engine/farm-land-picture';
import { shrinkForMiniature, type MiniaturePicture, type MiniatureSource } from '@orchard/engine/farm-miniature-pixels';
import { treeArtName } from '@orchard/engine/tree-art';
import { loadGeneratedAsset, selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import type { FarmDeedCardModel as UiFarmDeedModel, FarmDeedCardPicture as UiFarmDeedPicture } from '@orchard/ui';
import { farmPlotWords, farmRefusalWords } from './farm-deed-words.js';

/**
 * What the deed in the hand shows: whether a farm can lie under the pointer, the ways it would leave open, and its land in small. Whether a place is allowed is
 * known at once. The land takes longer to work out, so it follows when the pointer has come to rest, in steps of one a frame.
 */
export const FARM_DEED_REST_MS = 140;
const STAGE = { mature: 'big', young: 'medium', sapling: 'small' } as const;
const KEPT = 24;

export interface FarmDeedAim { readonly plot: FarmPlotPlace; readonly allowed: boolean; readonly lane: readonly IslandTile[]; readonly card: UiFarmDeedModel }
export interface FarmDeedWorld {
  readonly source: FarmChunkSource;
  /** Doors and ferries that only the world knows of, beside what stands on the map. */
  readonly doors: readonly IslandTile[];
  readonly taken: readonly TakenPlot[];
}
type Read = (asset: LoadedAsset) => MiniatureSource | null;
interface Entry { readonly aim: FarmDeedAim; readonly ground: FarmGround; readonly since: number; land: FarmLand | null; card: UiFarmDeedModel | null }

/** The plot that lies round the tile the player points at. */
export const farmPlotRound = (tileX: number, tileY: number): FarmPlotPlace => ({ tileX: tileX - (FARM_PLOT >> 1), tileY: tileY - (FARM_PLOT >> 1) });

export class FarmDeedPreview {
  readonly #entries = new Map<string, Entry>();
  readonly #trees = new Map<string, MiniaturePicture | null>();
  #world = '';
  constructor(private readonly read: Read, private readonly canvas: (rgba: Uint8ClampedArray, width: number, height: number) => UiFarmDeedPicture | null,
    private readonly load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset) {}

  /** Null while a piece of the map round the place is still on its way. Called once a frame while a deed is held. */
  at(tileX: number, tileY: number, world: FarmDeedWorld, now: number): FarmDeedAim | null {
    const stamp = `${world.source.manifest.sourceHash}|${world.taken.map(plot => `${plot.tileX},${plot.tileY}`).join(';')}`;
    if (stamp !== this.#world) { this.#world = stamp; this.#entries.clear(); }
    const plot = farmPlotRound(tileX, tileY), key = `${plot.tileX},${plot.tileY}`;
    let entry = this.#entries.get(key);
    if (entry === undefined) {
      const ground = farmGroundFromChunks(world.source, plot);
      if (ground === null) return null;
      const place = farmPlotAt(ground, plot, [...ground.places, ...world.doors], world.taken), refused = place.refused !== null;
      entry = { ground, since: now, land: null, card: null, aim: { plot, allowed: !refused, lane: refused ? [] : place.lane,
        card: refused ? { title: 'No farm here', lines: [farmRefusalWords(place.refused)], refused, picture: null } : { title: 'A farm here', lines: ['Looking at the land...'], refused, picture: null } } };
      this.#entries.set(key, entry);
      if (this.#entries.size > KEPT) this.#entries.delete(this.#entries.keys().next().value!);
      return entry.aim;
    }
    if (entry.aim.allowed && entry.card === null && now - entry.since >= FARM_DEED_REST_MS) this.#step(entry);
    return entry.card === null ? entry.aim : { ...entry.aim, card: entry.card };
  }

  #step(entry: Entry): void {
    const { plot, lane } = entry.aim;
    if (entry.land === null) { entry.land = farmLand(entry.ground, plot.tileX * FARM_BLOCK - 1, plot.tileY * FARM_BLOCK - 1, FARM_PLOT * FARM_BLOCK + 2, FARM_PLOT * FARM_BLOCK + 2); return; }
    const trees: FarmLandTree[] = [];
    let waiting = false;
    for (const { kind, stage, x, y } of entry.land.trees) {
      const picture = this.#tree(treeArtName(kind, STAGE[stage]));
      if (picture === undefined) waiting = true; else if (picture !== null) trees.push({ picture, x, y });
    }
    if (waiting) return;
    const { rgba, width, height } = paintFarmLand(entry.land, plot, trees);
    entry.card = { title: entry.aim.card.title, lines: farmPlotWords(farmPlotNotes(entry.land, plot, lane)), refused: false, picture: this.canvas(rgba, width, height) };
  }
  /** Undefined while it loads, null when there is no such drawing. */
  #tree(name: string): MiniaturePicture | null | undefined {
    if (this.#trees.has(name)) return this.#trees.get(name)!;
    if (this.#asked.has(name)) return undefined;
    this.#asked.add(name);
    this.load(name).then(asset => { const source = asset.assetId === 0 ? null : this.read(asset); this.#trees.set(name, source === null ? null : shrinkForMiniature(source, 'tree', FARM_LAND_TREE_CELL)); }, () => { this.#trees.set(name, null); });
    return undefined;
  }
  readonly #asked = new Set<string>();
}

/** Doors and other farms as the client knows them. A farm of today counts as the plot round its tent. */
export function farmDeedWorld(source: FarmChunkSource, portals: Iterable<{ readonly fromSpace: number; readonly fromTileX: number; readonly fromTileY: number; readonly kind?: string }>,
  homesteads: Iterable<{ readonly overworldTileX: number; readonly overworldTileY: number }>): FarmDeedWorld {
  return {
    source, taken: [...homesteads].map(home => farmPlotRound(home.overworldTileX, home.overworldTileY)),
    doors: [...portals].filter(({ fromSpace, kind }) => fromSpace === 0 && kind?.startsWith('homestead_enter:') !== true).map(({ fromTileX, fromTileY }) => ({ tileX: fromTileX, tileY: fromTileY })),
  };
}

const TILE = 16;
/** The line round the plot, and the ways through it that stay open for others. Each piece lies on the ground of its own tile, so the line climbs with a cliff. */
export function drawFarmPlot(context: CanvasRenderingContext2D, { plot, allowed, lane }: FarmDeedAim, projection: (tileX: number, tileY: number) => number, cameraX: number, cameraY: number, scale: number): void {
  const at = (tileX: number, tileY: number): readonly [number, number] => [Math.round((tileX * TILE - cameraX) * scale), Math.round((tileY * TILE - projection(tileX, tileY) - cameraY) * scale)];
  const size = Math.round(TILE * scale), thick = Math.max(1, Math.round(scale));
  context.save();
  context.fillStyle = 'rgba(126, 200, 255, 0.34)';
  for (const { tileX, tileY } of lane) { const [x, y] = at(tileX, tileY); context.fillRect(x, y, size, size); }
  for (const [colour, width] of [['rgba(20, 14, 22, 0.55)', thick * 3], [allowed ? '#fff3c4' : '#ff6b5a', thick]] as const) {
    context.fillStyle = colour;
    const inset = (thick * 3 - width) / 2;
    for (let n = 0; n < FARM_PLOT; n += 1) {
      const [top, topY] = at(plot.tileX + n, plot.tileY), [bottom, bottomY] = at(plot.tileX + n, plot.tileY + FARM_PLOT - 1), [left, leftY] = at(plot.tileX, plot.tileY + n), [right, rightY] = at(plot.tileX + FARM_PLOT - 1, plot.tileY + n);
      context.fillRect(top, topY + inset, size, width);
      context.fillRect(bottom, bottomY + size - width - inset, size, width);
      context.fillRect(left + inset, leftY, width, size);
      context.fillRect(right + size - width - inset, rightY, width, size);
    }
  }
  context.restore();
}

let scratch: CanvasRenderingContext2D | null = null;
/** The full-grown pose of a tree, from its sheet. */
function readTree(asset: LoadedAsset): MiniatureSource | null {
  const { animations } = asset.metadata, frame = ['base', 'idle', Object.keys(animations)[0] ?? 'base'].map(name => selectAtlasFrame(asset.metadata, name, 0)).find(found => found !== null);
  scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (frame === undefined || scratch === null) return null;
  const { width, height } = frame;
  scratch.canvas.width = width; scratch.canvas.height = height;
  scratch.drawImage(asset.image, frame.x, frame.y, width, height, 0, 0, width, height);
  return { width, height, density: 1, anchorX: asset.anchor[0], anchorY: asset.anchor[1] + 1, rgba: scratch.getImageData(0, 0, width, height).data };
}
/** Two picture pixels for each pixel of the interface. */
function picture(rgba: Uint8ClampedArray, width: number, height: number): UiFarmDeedPicture | null {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  const image = context.createImageData(width, height);
  image.data.set(rgba);
  context.putImageData(image, 0, 0);
  return { image: canvas, width: width / 2, height: height / 2 };
}
export const createFarmDeedPreview = (): FarmDeedPreview => new FarmDeedPreview(readTree, picture);
