/**
 * The painted look of a map while somebody works on it (wiki: Roadmap/Studio Redesign, The land brush): ground, cliffs and sea as the game shows them. It keeps
 * the pictures of the squares in view, has the missing ones painted by a few threads, and puts away those that a change made old, so that the tiles below show
 * what is being done. The middle of the view comes first. Knows nothing of Studio: whoever shows a map hands in its terrain and draws from `lists`.
 */
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import { mapToPaint, tilesToPaint, type MapToPaint, type SquareLayer, type SquareSpot, type TilesToPaint } from './square-painter.js';
import type { WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

export type PainterOrder =
  | { readonly kind: 'map'; readonly map: MapToPaint }
  | { readonly kind: 'tiles'; readonly change: TilesToPaint }
  | { readonly kind: 'names'; readonly round: number; readonly spots: readonly SquareSpot[] }
  | { readonly kind: 'paint'; readonly round: number; readonly spot: SquareSpot };
export type PainterReply =
  | { readonly kind: 'ready' }
  | { readonly kind: 'names'; readonly round: number; readonly names: readonly (string | null)[] }
  | { readonly kind: 'paint'; readonly round: number; readonly spot: SquareSpot; readonly painting: { readonly key: string; readonly picture: TerrainPicture; readonly images: readonly CanvasImageSource[] } | null }
  | { readonly kind: 'failed'; readonly order: PainterOrder['kind']; readonly message: string }
  /** The thread itself is gone, for example because its code could not be loaded. It answers nothing any more. */
  | { readonly kind: 'lost'; readonly message: string };
/** A thread that paints, or something that stands in for one in a test. It answers each order once, in turn, until it is lost. */
export interface PainterThread { send(order: PainterOrder): void; listen(answer: (reply: PainterReply) => void): void; stop(): void }

export interface PaintedMapHost {
  /** Hands the images of a picture to whoever draws it. */
  readonly bring: (picture: TerrainPicture, images: readonly CanvasImageSource[]) => void;
  /** The picture of this square came, or went. */
  readonly changed: (spot: SquareSpot) => void;
}
/** Finished pictures by their names. Two views of nearly the same map share one, so that only what differs is painted twice. */
export type PictureShelf = Map<string, Kept>;
export interface TileBox { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
interface TilePlace { readonly tileX: number; readonly tileY: number }

const SQUARE = 16, LAYERS: readonly SquareLayer[] = ['ground', 'wall', 'sea'];
/** Pictures kept beyond those in view, so that looking back or undoing shows them at once. Each takes up to a megabyte. */
const KEEP = 240;
/** Tiles round the view whose squares are painted as well, once those in view are done. */
const ROUND = 8;
/** A picture looks a few tiles past its square, and a cliff is drawn further north than it lies. */
const NEAR = 3, HIGHEST = 15;
export interface Kept { readonly picture: TerrainPicture; readonly images: readonly CanvasImageSource[] }
const nameOf = ({ layer, squareX, squareY }: SquareSpot): string => `${layer} ${squareX},${squareY}`;
const placeOf = ({ squareX, squareY }: SquareSpot): string => `${squareX},${squareY}`;

export class PaintedMap {
  readonly #shown: Readonly<Record<SquareLayer, Map<string, TerrainPicture>>> = { ground: new Map(), wall: new Map(), sea: new Map() };
  /** What the squares are called on the map as it is now. Null where a square has no picture. */
  #names = new Map<string, string | null>();
  /** The same for the maps that were here before, for as long as somebody holds them. */
  readonly #known = new WeakMap<object, Map<string, string | null>>();
  readonly #asked = new Set<string>();
  readonly #busy: (SquareSpot | null)[];
  readonly #lost = new Set<number>();
  #wanted: readonly SquareSpot[] = [];
  #box: TileBox | null = null;
  /** Goes up with every change of the map: answers about an older one are dropped. */
  #round = 0;
  #shows: (spot: SquareSpot) => boolean = () => true;
  #sent = false;
  #stopped = false;

  /** The last thread there is takes the sea, whose first square takes seconds; the first one gives the names. */
  constructor(private readonly threads: readonly PainterThread[], private readonly host: PaintedMapHost, readonly shelf: PictureShelf = new Map()) {
    this.#busy = threads.map(() => null);
    threads.forEach((thread, at) => { thread.listen(reply => { if (!this.#stopped) this.#take(at, reply); }); });
  }

  /** Live lists for the terrain that is drawn: they change as pictures come and go. */
  get lists(): Pick<Required<import('@orchard/engine/terrain-array').TerrainArray>, 'groundPictures' | 'wallPictures' | 'seaPictures'> { return { groundPictures: this.#shown.ground, wallPictures: this.#shown.wall, seaPictures: this.#shown.sea }; }
  /** Squares in view whose picture is still to come. */
  get missing(): number { return this.#lost.size === this.threads.length ? 0 : this.#wanted.filter(spot => { const name = this.#names.get(nameOf(spot)); return name === undefined || (name !== null && this.#shown[spot.layer].get(placeOf(spot))?.key !== name); }).length; }

  /** Another map, or one that changed as a whole. */
  start(terrain: WallTerrain, state?: object): void { const map = mapToPaint(terrain); this.#sent = true; for (const thread of this.threads) thread.send({ kind: 'map', map }); this.#anew(state); }
  /** These tiles are different now. Pictures that are still right stay, and come back if they were put away. `state` stands for the map as it is now, as in
   * `start`: a map that was here before, as after undo, is known at once. */
  change(terrain: WallTerrain, points: readonly TilePlace[], state?: object): void {
    if (!this.#sent) { this.start(terrain, state); return; }
    if (points.length === 0) { if (state !== undefined) this.#known.set(state, this.#names); return; }
    const left = terrain.originX ?? 0, top = terrain.originY ?? 0, change = tilesToPaint(terrain, points.map(({ tileX, tileY }) => (tileY - top) * terrain.width + tileX - left));
    for (const thread of this.threads) thread.send({ kind: 'tiles', change });
    this.#anew(state);
  }
  /** Puts the pictures away that show these tiles, while they are being painted. `heightOf` as it was or as it is now: call it for both when it changes. */
  uncover(points: readonly TilePlace[], heightOf: (tileX: number, tileY: number) => number): void {
    const gone = new Map<string, SquareSpot>(), put = (layer: SquareLayer, left: number, top: number, right: number, bottom: number): void => {
      for (let squareY = Math.floor(top / SQUARE); squareY <= Math.floor(bottom / SQUARE); squareY += 1) for (let squareX = Math.floor(left / SQUARE); squareX <= Math.floor(right / SQUARE); squareX += 1) { const spot = { layer, squareX, squareY }; gone.set(nameOf(spot), spot); }
    };
    for (const { tileX: x, tileY: y } of points) {
      const row = y - Math.max(0, Math.min(HIGHEST, heightOf(x, y)));
      put('ground', x - NEAR, y - NEAR, x + NEAR, y + NEAR); put('sea', x - NEAR, y - NEAR, x + NEAR, y + NEAR); put('wall', x - NEAR, row - NEAR, x + NEAR, y + NEAR);
    }
    for (const spot of gone.values()) this.#hide(spot);
  }
  /** The change was given up: what was put away comes back. */
  cover(): void { this.#settle(); this.#order(); }
  /** What is in view, in tiles of the screen's grid. Cheap when it has not moved to other squares. */
  look(box: TileBox): void {
    const old = this.#box; this.#box = box;
    if (old !== null && this.#wanted.length > 0 && (['left', 'top', 'right', 'bottom'] as const).every(side => Math.floor(old[side] / SQUARE) === Math.floor(box[side] / SQUARE))) return;
    this.#plan();
  }
  /** Which squares are shown as pictures. The others keep their tiles. Hand in the same rule as long as nothing changed. */
  show(rule: (spot: SquareSpot) => boolean): void { if (rule === this.#shows) return; this.#shows = rule; this.#plan(); }
  stop(): void { this.#stopped = true; for (const thread of this.threads) thread.stop(); }

  #anew(state?: object): void {
    this.#round += 1; this.#names = (state === undefined ? undefined : this.#known.get(state)) ?? new Map(); if (state !== undefined) this.#known.set(state, this.#names);
    this.#asked.clear(); this.#plan();
  }

  #plan(): void {
    const box = this.#box; if (box === null || !this.#sent || this.#lost.size === this.threads.length) return;
    const x = (box.left + box.right) / 2 / SQUARE - .5, y = (box.top + box.bottom) / 2 / SQUARE - .5, seen: { readonly spot: SquareSpot; readonly rank: number }[] = [];
    // The ground of high land lies further south than it is drawn.
    for (let squareY = Math.floor((box.top - ROUND) / SQUARE); squareY <= Math.floor((box.bottom + ROUND + HIGHEST) / SQUARE); squareY += 1) for (let squareX = Math.floor((box.left - ROUND) / SQUARE); squareX <= Math.floor((box.right + ROUND) / SQUARE); squareX += 1) {
      const inside = squareX >= Math.floor(box.left / SQUARE) && squareX <= Math.floor(box.right / SQUARE) && squareY >= Math.floor(box.top / SQUARE) && squareY <= Math.floor(box.bottom / SQUARE), far = Math.hypot(squareX - x, squareY - y);
      for (const layer of LAYERS) if (this.#shows({ layer, squareX, squareY })) seen.push({ spot: { layer, squareX, squareY }, rank: far + (inside ? 0 : 1000) + (layer === 'ground' ? 0 : .5) });
    }
    this.#wanted = seen.sort((a, b) => a.rank - b.rank).map(({ spot }) => spot);
    const near = new Set(this.#wanted.map(nameOf));
    for (const layer of LAYERS) for (const picture of [...this.#shown[layer].values()]) { const spot = { layer, squareX: picture.squareX, squareY: picture.squareY }; if (!near.has(nameOf(spot))) this.#hide(spot); }
    const [first, sea] = this.#ends(), unnamed = this.#wanted.filter(spot => { const name = nameOf(spot); return !this.#names.has(name) && !this.#asked.has(name); });
    for (const [at, spots] of [[first, unnamed.filter(({ layer }) => layer !== 'sea')], [sea, unnamed.filter(({ layer }) => layer === 'sea')]] as const) {
      if (spots.length === 0) continue;
      for (const spot of spots) this.#asked.add(nameOf(spot));
      this.#lists[at] = [...this.#lists[at] ?? [], spots];
      this.threads[at]!.send({ kind: 'names', round: this.#round, spots });
    }
    this.#settle(); this.#order();
  }
  /** The questions for names that each thread has not answered yet, oldest first. */
  readonly #lists: SquareSpot[][][] = [];

  #take(at: number, reply: PainterReply): void {
    if (reply.kind === 'ready' || this.#lost.has(at)) return;
    if (reply.kind === 'lost') {
      // The others take over what it had to do. When none is left the map goes on showing its tiles.
      console.warn('A painting thread was lost', reply.message);
      for (const spot of this.#lists[at]?.flat() ?? []) this.#asked.delete(nameOf(spot));
      this.#lost.add(at); this.#lists[at] = []; this.#busy[at] = null; this.#plan(); return;
    }
    if (reply.kind === 'failed') {
      // Such a square keeps its tiles until the map changes: asking again would end the same way.
      console.warn('A part of the map could not be painted', reply.message);
      const spots = reply.order === 'names' ? this.#lists[at]?.shift() ?? [] : reply.order === 'paint' && this.#busy[at] ? [this.#busy[at]] : [];
      for (const spot of spots) this.#names.set(nameOf(spot), null);
      if (reply.order === 'paint') this.#busy[at] = null;
    } else if (reply.kind === 'names') {
      const spots = this.#lists[at]!.shift()!;
      if (reply.round === this.#round) { spots.forEach((spot, i) => { this.#names.set(nameOf(spot), reply.names[i] ?? null); }); this.#settle(); }
    } else {
      this.#busy[at] = null;
      const { spot, painting } = reply;
      if (painting !== null) { this.host.bring(painting.picture, painting.images); this.#keep(painting.key, painting); }
      // The name stood for nothing, on this map. A picture of an older map is kept all the same: undo may ask for it.
      else if (reply.round === this.#round) this.#names.set(nameOf(spot), null);
      this.#settle();
    }
    this.#order();
  }

  /** Shows every picture that is there and right, and puts away what turned out wrong. */
  #settle(): void {
    for (const spot of this.#wanted) {
      const key = this.#names.get(nameOf(spot)); if (key === undefined) continue;
      const shown = this.#shown[spot.layer].get(placeOf(spot));
      if (key === null) { if (shown !== undefined) this.#hide(spot); continue; }
      if (shown?.key === key) continue;
      const kept = this.shelf.get(key); if (kept === undefined) continue;
      this.#keep(key, kept);
      // The open sea has few pictures and many squares.
      const { squareX, squareY } = spot, here = kept.picture.squareX === squareX && kept.picture.squareY === squareY, picture = here ? kept.picture : { ...kept.picture, squareX, squareY };
      if (!here) this.host.bring(picture, kept.images);
      this.#shown[spot.layer].set(placeOf(spot), picture); this.host.changed(spot);
    }
  }
  /** The thread that gives names and the one that paints the sea. */
  #ends(): readonly [number, number] { const here = this.threads.map((_, at) => at).filter(at => !this.#lost.has(at)); return [here[0]!, here.at(-1)!]; }
  #order(): void {
    if (this.#lost.size === this.threads.length) return;
    const [, sea] = this.#ends(), taken = new Set(this.#busy.flatMap(spot => (spot === null ? [] : [nameOf(spot)])));
    this.threads.forEach((thread, at) => {
      if (this.#busy[at] !== null || this.#lost.has(at)) return;
      const mine = this.#wanted.filter(spot => { const key = this.#names.get(nameOf(spot)); return key !== undefined && key !== null && !this.shelf.has(key) && !taken.has(nameOf(spot)) && (at === sea || spot.layer !== 'sea'); });
      const spot = mine[0]; if (spot === undefined) return;
      this.#busy[at] = spot; taken.add(nameOf(spot)); thread.send({ kind: 'paint', round: this.#round, spot });
    });
  }
  #hide(spot: SquareSpot): void { if (this.#shown[spot.layer].delete(placeOf(spot))) this.host.changed(spot); }
  /** The order on the shelf is the order of use. */
  #keep(key: string, { picture, images }: Kept): void {
    this.shelf.delete(key); this.shelf.set(key, { picture, images });
    if (this.shelf.size <= KEEP) return;
    const shown = new Set(LAYERS.flatMap(layer => [...this.#shown[layer].values()].map(({ key }) => key)));
    for (const key of this.shelf.keys()) { if (this.shelf.size <= KEEP) break; if (!shown.has(key)) this.shelf.delete(key); }
  }
}

/** Threads for one map: few enough that the map itself stays quick. Null where there are none. */
export function painterThreads(count = Math.max(1, Math.min(4, Math.floor((globalThis.navigator?.hardwareConcurrency ?? 4) / 2)))): readonly PainterThread[] | null {
  if (typeof Worker === 'undefined') return null;
  return Array.from({ length: count }, (_, at): PainterThread => {
    const worker = new Worker(new URL('./square-painter.worker.ts', import.meta.url), { type: 'module', name: `square-painter-${at}` });
    return { send: order => { worker.postMessage(order); }, listen: answer => { worker.onmessage = (event: MessageEvent<PainterReply>) => { answer(event.data); }; worker.onerror = event => { answer({ kind: 'lost', message: event.message || 'its code could not be loaded' }); }; }, stop: () => { worker.terminate(); } };
  });
}
