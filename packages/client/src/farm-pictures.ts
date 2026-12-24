import type { TerrainArray } from '@orchard/engine/terrain-array';
import { groundPictureArrived, seaPicturesOn } from '@orchard/engine/ground-pictures';
import type { TerrainTransition } from '@orchard/sim/terrain-elevation';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { TERRAIN_PICTURE_SQUARE as SQUARE, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import type { FarmPaintLand, FarmPaintLayer } from './farm-paint.js';
import type { FarmMadeSheet, FarmPaintAnswer, FarmPaintOrder } from './farm-paint.worker.js';
import { MADE_PICTURE, type MadePictures } from './terrain-picture-loader.js';

/**
 * Pictures of a farm's land that this game paints itself, square by square, when the view comes near them (wiki: Roadmap/Farms From the Land). To the renderer
 * they are pictures like those of the island: a square names its picture, and until that is here it shows tiles. The painting is done by workers, which also keep what is finished for the next visit.
 */
export interface FarmPaintWorker {
  onmessage: ((event: { readonly data: FarmPaintAnswer }) => void) | null;
  onerror: ((event: { readonly message?: string }) => void) | null;
  postMessage(order: FarmPaintOrder): void;
  terminate(): void;
}
export const farmPaintWorker = (): FarmPaintWorker => new Worker(new URL('./farm-paint.worker.ts', import.meta.url), { type: 'module', name: 'farm-paint' }) as FarmPaintWorker;
export type FarmMadePictures = Pick<TerrainArray, 'groundPictures' | 'wallPictures' | 'seaPictures' | 'woodPictures'>;
type Land = Pick<TerrainArray, 'spaceId'> & FarmPaintLand;
interface Want { readonly name: string; readonly layer: FarmPaintLayer; readonly squareX: number; readonly squareY: number; asked: number; state: 'open' | 'asked' | 'painting' | 'failed'; readonly eager: boolean }

/** Painters at work at the same time. One processor stays free for the game itself. */
export const farmPaintHands = (processors: number | undefined): number => Math.max(1, Math.min(3, (processors ?? 2) - 1));
/** Tiles of the screen: a tile of high ground is drawn as many rows further north as it is high. */
export interface FarmView { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
interface Hand { readonly worker: FarmPaintWorker; busy: { readonly job: number; readonly want: Want } | null }
/** No land is higher. */
const HIGHEST = 15;
/** Painters with nothing to do for so long are let go, with the memory they hold. */
const IDLE_MS = 20_000;

const LAYERS: readonly FarmPaintLayer[] = ['ground', 'sea', 'wall', 'wood'];
/** How far a square of each layer looks: a change further away leaves its picture as it is. High ground counts from further south, and the depth of the sea from the land round it. */
const LOOKS: Readonly<Record<FarmPaintLayer, { readonly side: number; readonly south: number }>> = { ground: { side: 13, south: 13 }, wall: { side: 13, south: 28 }, sea: { side: 64, south: 64 }, wood: { side: 17, south: 50 } };
/** Painted last costs most: walls and trees stand on ground that has to be there first. */
const LATER: Readonly<Record<FarmPaintLayer, number>> = { ground: 0, sea: 100, wall: 1e4, wood: 1e4 };
/** Tiles beyond its forest in which a tree can be seen, as Studio reckons for the island. */
const CROWN = { side: 9, north: 17, south: 8 } as const;
/** A square nobody has asked for lately has left the view; it waits until it is asked for again. */
const LEFT_MS = 4_000;

export class FarmPictures implements MadePictures {
  readonly #images = new Map<string, ImageBitmap>();
  /** The closed roofs of forests among them, by the same names. */
  readonly #roofs = new Map<string, TerrainPictureImage>();
  readonly #wants = new Map<string, Want>();
  #land: Land | null = null;
  #maps = noMaps();
  readonly #hands: Hand[] = [];
  #middle: { readonly x: number; readonly y: number } | null = null;
  #idle: ReturnType<typeof setTimeout> | undefined;
  #broken = false;
  #serial = 0;
  constructor(private readonly start: () => FarmPaintWorker, private readonly most = 1, private readonly now: () => number = () => performance.now()) {}

  /** Names the pictures of a new land. What the last land of the same farm has in common with it is kept, so building a stair changes only what is near it. */
  of(land: Land): FarmMadePictures {
    if (this.#broken) return {};
    const changed = this.#land === null ? null : changedTiles(this.#land, land), before = this.#maps, maps = noMaps(), shows = squaresOf(land);
    this.#wants.clear(); this.#middle = null;
    for (const hand of this.#hands) hand.busy = null;
    for (const layer of LAYERS) for (let squareY = 0; squareY * SQUARE < land.height; squareY += 1) for (let squareX = 0; squareX * SQUARE < land.width; squareX += 1) {
      if (!shows(layer, squareX, squareY)) continue;
      const place = `${squareX},${squareY}`, old = before[layer].get(place), painted = old !== undefined && old.images.every(({ hash }) => this.#images.has(hash)), same = changed !== null && !reaches(changed[layer], layer, squareX, squareY);
      // Nothing to paint there before, and nothing has changed.
      if (same && old === undefined) continue;
      if (same && painted) { maps[layer].set(place, old); continue; }
      // Walls change in place when the new picture is here. Ground is baked, so it has to wait for its picture.
      const keep = layer === 'wall' && changed !== null && painted, name = `${MADE_PICTURE}${this.#serial += 1}`;
      this.#wants.set(name, { name, layer, squareX, squareY, asked: 0, state: keep ? 'asked' : 'open', eager: keep });
      maps[layer].set(place, keep ? old : record(layer, squareX, squareY, name));
    }
    this.#maps = maps; this.#land = land;
    const used = new Set(LAYERS.flatMap(layer => [...maps[layer].values()].flatMap(({ images }) => images.map(({ hash }) => hash))));
    for (const [name, image] of this.#images) if (!used.has(name)) { this.#images.delete(name); this.#roofs.delete(name); image.close(); }
    this.#try(() => { for (const { worker } of this.#hands) worker.postMessage({ kind: 'land', land: plain(land) }); });
    this.#next();
    return { groundPictures: maps.ground, wallPictures: maps.wall, ...(maps.sea.size === 0 ? {} : { seaPictures: maps.sea }), ...(maps.wood.size === 0 ? {} : { woodPictures: maps.wood }) };
  }

  image(name: string): CanvasImageSource | 'pending' | null {
    const here = this.#images.get(name);
    if (here !== undefined) return here;
    const want = this.#wants.get(name);
    if (want === undefined || want.state === 'failed') return null;
    want.asked = this.now();
    if (want.state === 'open') { want.state = 'asked'; this.#next(); }
    return 'pending';
  }

  /** Whether everything painted that a view shows is here, or will not come. Asks for the rest, what is nearest to the middle first. */
  ready({ minX, minY, maxX, maxY }: FarmView): boolean {
    const land = this.#land;
    if (land === null || this.#broken) return true;
    this.#middle = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    const seen = new Set<TerrainPicture>(), look = (layer: FarmPaintLayer, x: number, y: number): void => { const picture = this.#maps[layer].get(`${Math.floor(x / SQUARE)},${Math.floor(y / SQUARE)}`); if (picture !== undefined) seen.add(picture); };
    for (let x = Math.max(0, minX); x <= Math.min(maxX, land.width - 1); x += 1) for (let y = Math.max(0, minY); y <= Math.min(maxY + HIGHEST, land.height - 1); y += 1) {
      if (y <= maxY) { look('wall', x, y); look('wood', x, y); }
      const row = y - land.elevations[y * land.width + x]!;
      if (row >= minY && row <= maxY) { look('ground', x, y); if (seaPicturesOn()) look('sea', x, y); }
    }
    const now = this.now();
    let here = true;
    for (const { images } of seen) {
      const want = this.#wants.get(images[0]!.hash);
      if (want === undefined || want.state === 'failed') continue;
      here = false; want.asked = now;
      if (want.state === 'open') want.state = 'asked';
    }
    // All are asked for before the first is chosen.
    this.#next();
    return here || this.#broken;
  }

  /** What is to be painted next: walls that changed, then ground before the walls that take their colours from it, and the nearest first. */
  #choose(): Want | null {
    const now = this.now(), middle = this.#middle;
    let best: Want | null = null, least = Infinity;
    for (const want of this.#wants.values()) {
      if (want.state !== 'asked') continue;
      if (!want.eager && now - want.asked > LEFT_MS) { want.state = 'open'; continue; }
      const far = middle === null ? 0 : Math.hypot((want.squareX + .5) * SQUARE - middle.x, (want.squareY + .5) * SQUARE - middle.y), cost = want.eager ? -1 : far + LATER[want.layer];
      if (cost < least) { best = want; least = cost; }
    }
    return best;
  }
  #next(): void {
    this.#try(() => {
      while (!this.#broken) {
        const free = this.#hands.find(({ busy }) => busy === null), want = free !== undefined || this.#hands.length < this.most ? this.#choose() : null;
        if (want === null) break;
        const hand = free ?? this.#hire();
        want.state = 'painting';
        hand.busy = { job: this.#serial += 1, want };
        hand.worker.postMessage({ kind: 'paint', job: hand.busy.job, layer: want.layer, squareX: want.squareX, squareY: want.squareY });
      }
    });
    clearTimeout(this.#idle);
    if (this.#hands.length > 0 && this.#hands.every(({ busy }) => busy === null)) this.#idle = setTimeout(() => { this.#dismiss(); }, IDLE_MS);
  }
  #hire(): Hand {
    const hand: Hand = { worker: this.start(), busy: null };
    this.#hands.push(hand);
    hand.worker.onmessage = ({ data }) => this.#painted(hand, data);
    hand.worker.onerror = ({ message }) => this.#fail(message);
    hand.worker.postMessage({ kind: 'land', land: plain(this.#land!) });
    return hand;
  }
  #dismiss(): void { for (const { worker } of this.#hands.splice(0)) worker.terminate(); }
  #try(work: () => void): void { try { work(); } catch (error) { this.#fail(error instanceof Error ? error.message : String(error)); } }
  #painted(hand: Hand, { job, picture, roofs = [], error }: FarmPaintAnswer): void {
    // The answer for a land that is no longer there.
    if (hand.busy?.job !== job) { for (const sheet of [...picture?.sheets ?? [], ...roofs]) if ('image' in sheet) sheet.image.close(); this.#next(); return; }
    const { name, layer, squareX, squareY } = hand.busy.want, place = `${squareX},${squareY}`, old = this.#maps[layer].get(place);
    hand.busy = null; this.#wants.delete(name);
    if (error !== undefined) console.warn('farm_paint_failed', layer, squareX, squareY, error);
    for (const { roof, ...sheet } of roofs) if (this.#roofs.has(roofName(roof))) sheet.image.close(); else this.#take(roofName(roof), sheet, this.#roofs);
    if (picture === null) this.#maps[layer].delete(place);
    else {
      const { sheets, ...rest } = picture, images = sheets.map((sheet, at) => 'roof' in sheet ? this.#roofs.get(roofName(sheet.roof))! : this.#take(at === 0 ? name : `${name}/${at}`, sheet));
      this.#maps[layer].set(place, { ...record(layer, squareX, squareY, name), ...rest, images });
    }
    // Roofs stay: other squares are cut from them too.
    for (const { hash } of old?.images ?? []) if (hash !== name && !this.#roofs.has(hash)) { this.#images.get(hash)?.close(); this.#images.delete(hash); }
    groundPictureArrived();
    this.#next();
  }
  #take(hash: string, { image, ...sheet }: FarmMadeSheet, into?: Map<string, TerrainPictureImage>): TerrainPictureImage {
    const named: TerrainPictureImage = { hash, byteLength: 0, ...sheet };
    this.#images.set(hash, image); into?.set(hash, named);
    return named;
  }
  /** Without a worker the farm shows tiles; the game goes on. */
  #fail(message = ''): void {
    console.warn('farm_paint_worker_failed', message);
    this.#broken = true;
    this.#dismiss(); clearTimeout(this.#idle);
    for (const want of this.#wants.values()) want.state = 'failed';
    groundPictureArrived();
  }
}

/** The entry fade stays this long at most for the pictures. After that the farm shows tiles until they are here. */
export const FARM_PICTURE_WAIT_MS = 4_000;
/** Whether a player who has just come to a farm still waits for the pictures of the first view. What is painted later, on the way or after building, holds nothing up. */
export class FarmArrival {
  #spaceId: number | null = null;
  #since: number | null = null;
  /** `ready` is null while the land itself is on its way, which is another wait. */
  waits(spaceId: number | null, ready: (() => boolean) | null, now: number): boolean {
    if (spaceId !== this.#spaceId) { this.#spaceId = spaceId; this.#since = spaceId === null ? null : -1; }
    if (this.#since === null || ready === null) return false;
    if (this.#since < 0) this.#since = now;
    if (now - this.#since < FARM_PICTURE_WAIT_MS && !ready()) return true;
    this.#since = null;
    return false;
  }
}

const record = (layer: FarmPaintLayer, squareX: number, squareY: number, name: string): TerrainPicture =>
  ({ squareX, squareY, painter: layer, version: 1, key: name, density: 32, images: [{ hash: name, byteLength: 0, width: 0, height: 0 }], pieces: [] });
/** Only what the painter reads crosses to the worker. */
const plain = ({ width, height, biomes, elevations, cliffFamilies, cliffFamilyIds, terrainTransitions, cellParts, dirtTerraces, landSquares, stillWater }: Land): FarmPaintLand =>
  ({ width, height, biomes, elevations, dirtTerraces, landSquares, stillWater, ...(cliffFamilies === undefined ? {} : { cliffFamilies }), ...(cliffFamilyIds === undefined ? {} : { cliffFamilyIds }), ...(terrainTransitions === undefined ? {} : { terrainTransitions }), ...(cellParts === undefined ? {} : { cellParts }) });
const noMaps = (): Record<FarmPaintLayer, Map<string, TerrainPicture>> => ({ ground: new Map(), sea: new Map(), wall: new Map(), wood: new Map() });
const roofName = (kind: string): string => `${MADE_PICTURE}roof:${kind}`;
/** Water that the painter of the sea paints: the sea itself, lakes and rivers. */
const WET: ReadonlySet<number> = new Set((['water', 'freshwater', 'oasis_water', 'waterfall'] as const).map(biome => SURVIVAL_BIOMES.indexOf(biome)));
/** Squares that may hold something of a layer. Every square may have ground and walls; sea and forest are asked for only where there are some. */
function squaresOf({ width, height, biomes, elevations, cellParts }: Land): (layer: FarmPaintLayer, squareX: number, squareY: number) => boolean {
  const found = { sea: new Set<string>(), wood: new Set<string>() };
  const mark = (into: Set<string>, left: number, top: number, right: number, bottom: number): void => { for (let y = Math.floor(top / SQUARE); y <= Math.floor(bottom / SQUARE); y += 1) for (let x = Math.floor(left / SQUARE); x <= Math.floor(right / SQUARE); x += 1) into.add(`${x},${y}`); };
  if (seaPicturesOn()) for (let at = 0; at < width * height; at += 1) if (WET.has(biomes[at]!)) { const x = at % width, y = Math.floor(at / width); mark(found.sea, x - 1, y - 1, x + 1, y + 1); }
  for (const [at, parts] of cellParts ?? []) if (parts.some(({ slot, family }) => slot === 'forest' && family !== 'under')) { const x = at % width, y = Math.floor(at / width) - Math.max(0, elevations[at]!); mark(found.wood, x - CROWN.side, y - CROWN.north, x + CROWN.side, y + CROWN.south); }
  return (layer, squareX, squareY) => layer === 'ground' || layer === 'wall' || found[layer].has(`${squareX},${squareY}`);
}

type Tiles = readonly (readonly [number, number])[];
/** Tiles on which two lands of one farm differ; null when they are not of one farm. Stairs count for walls only. */
function changedTiles(before: Land, after: Land): Readonly<Record<FarmPaintLayer, Tiles>> | null {
  // How the land looks comes as one piece, which stays the same piece while only stairs change.
  if (before.cellParts !== after.cellParts || before.spaceId !== after.spaceId || before.width !== after.width || before.height !== after.height) return null;
  const ground: [number, number][] = [], family = ({ cliffFamilies, cliffFamilyIds }: Land, at: number): string | undefined => cliffFamilyIds?.[(cliffFamilies?.[at] ?? 0) - 1];
  for (let at = 0; at < after.width * after.height; at += 1) {
    if (before.biomes[at] !== after.biomes[at] || before.elevations[at] !== after.elevations[at] || (after.elevations[at]! > 0 && family(before, at) !== family(after, at))) ground.push([at % after.width, Math.floor(at / after.width)]);
  }
  const named = (land: Land): ReadonlyMap<string, TerrainTransition> => new Map((land.terrainTransitions ?? []).map(stair => [[stair.contourLevel, stair.kind, stair.look, stair.long, stair.made, stair.direction, stair.lowerTileX, stair.lowerTileY].join(), stair]));
  const old = named(before), now = named(after);
  const stairs = [...[...old].filter(([name]) => !now.has(name)), ...[...now].filter(([name]) => !old.has(name))].map(([, { lowerTileX, lowerTileY }]) => [lowerTileX, lowerTileY] as const);
  return { ground, sea: ground, wood: ground, wall: [...ground, ...stairs] };
}
function reaches(changed: Tiles, layer: FarmPaintLayer, squareX: number, squareY: number): boolean {
  const { side, south } = LOOKS[layer], left = squareX * SQUARE, top = squareY * SQUARE;
  return changed.some(([x, y]) => x >= left - side && x < left + SQUARE + side && y >= top - side && y < top + SQUARE + south);
}
