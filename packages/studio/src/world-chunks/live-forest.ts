/**
 * The painted forests of the live map while somebody works on it (wiki: Roadmap/Biomes and Terrain Sets). The trees are painted from sheets that no browser has,
 * so nobody paints them here: the editor loads the pictures that players see. It keeps those near the view. Knows nothing of Studio.
 */
import { TERRAIN_PICTURE_SQUARE as SQUARE, terrainPictureHash, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import type { MapDocumentV3 } from '@orchard/sim';
import type { SquarePlace } from '@orchard/engine/map-painting/ground-pictures';
import type { TileBox } from './painted-map.js';
import { placeName, touches } from './painted-parts.js';

export interface LiveForestHost {
  /** The bytes of a picture by its hash; rejects when they cannot be had. */
  readonly load: (hash: string) => Promise<Uint8Array>;
  readonly decode: (bytes: Uint8Array) => Promise<CanvasImageSource>;
  /** Hands the images of a picture to whoever draws it. */
  readonly bring: (picture: TerrainPicture, images: readonly CanvasImageSource[]) => void;
  readonly changed: () => void;
  readonly now?: () => number;
}
/** Tiles round the view whose trees are loaded as well: crowns hang far north of their feet, and the view moves on. */
const ROUND = 16;
/** Squares kept beyond those near the view. A picture takes up to four megabytes. */
const KEEP = 24, PARALLEL = 4, AGAIN_MS = 10_000;

const squares = new WeakMap<MapDocumentV3, ReadonlySet<string>>();
/** Squares of a map with closed forest in them. */
export function forestSquares(document: MapDocumentV3): ReadonlySet<string> {
  let found = squares.get(document);
  if (found === undefined) {
    const names = new Set<string>();
    for (const key in document.cells) if (document.cells[key]!.parts?.some(({ slot }) => slot === 'forest')) { const at = key.indexOf(','); names.add(`${Math.floor(Number(key.slice(0, at)) / SQUARE)},${Math.floor(Number(key.slice(at + 1)) / SQUARE)}`); }
    squares.set(document, found = names);
  }
  return found;
}

export class LiveForest {
  /** Pictures whose images are here, for the terrain that is drawn. */
  readonly pictures = new Map<string, TerrainPicture>();
  #live: readonly TerrainPicture[] = [];
  #stands: ReadonlySet<string> = new Set();
  #near: readonly TerrainPicture[] = [];
  /** By the picture of the live map. Its images hang on a copy, so that letting go of the copy frees them. */
  #here = new Map<TerrainPicture, TerrainPicture>();
  readonly #busy = new Set<TerrainPicture>();
  readonly #failed = new Map<TerrainPicture, number>();
  #stopped = false;
  readonly #now: () => number;
  constructor(private readonly host: LiveForestHost) { this.#now = host.now ?? (() => performance.now()); }

  /** The forests of the live map. True when they are others than before. */
  set(live: readonly TerrainPicture[]): boolean {
    if (live === this.#live) return false;
    // A new publication names most pictures again: those stay as they are.
    const old = new Map([...this.#here].map(([picture, shown]) => [this.#nameOf(picture), shown])), changed = live.length > 0 || this.#live.length > 0;
    this.#live = live; this.#here = new Map(live.flatMap(picture => { const shown = old.get(this.#nameOf(picture)); return shown === undefined ? [] : [[picture, shown] as const]; }));
    this.#failed.clear(); this.#near = []; this.pictures.clear();
    return changed;
  }
  /** What is in view, and where the map that is drawn still has forest. Trees stand a little past their square, so they go when none is left beside it either. */
  look(box: TileBox, stands: ReadonlySet<string>): void {
    if (this.#live.length === 0 || this.#stopped) return;
    this.#stands = stands; const middle = { x: (box.left + box.right) / 2 / SQUARE - .5, y: (box.top + box.bottom) / 2 / SQUARE - .5 }, far = ({ squareX, squareY }: SquarePlace): number => Math.hypot(squareX - middle.x, squareY - middle.y);
    this.#near = this.#live.filter(({ squareX, squareY }) => (squareX + 1) * SQUARE > box.left - ROUND && squareX * SQUARE <= box.right + ROUND && (squareY + 1) * SQUARE > box.top - ROUND && squareY * SQUARE <= box.bottom + ROUND).sort((a, b) => far(a) - far(b));
    this.#settle(); this.#order();
  }
  stop(): void { this.#stopped = true; this.pictures.clear(); this.#here.clear(); }

  #nameOf(picture: TerrainPicture): string { return `${placeName(picture)} ${picture.key} ${picture.images.map(({ hash }) => hash).join()}`; }
  #settle(): void {
    const near = new Set(this.#near);
    for (const picture of this.#here.keys()) { if (this.#here.size <= KEEP + near.size) break; if (!near.has(picture)) this.#here.delete(picture); }
    this.pictures.clear();
    for (const picture of this.#near) { const shown = this.#here.get(picture); if (shown !== undefined && touches(this.#stands, picture)) this.pictures.set(placeName(picture), shown); }
  }
  #order(): void {
    for (const picture of this.#near) {
      if (this.#busy.size >= PARALLEL) return;
      if (this.#here.has(picture) || this.#busy.has(picture) || !touches(this.#stands, picture) || this.#now() < (this.#failed.get(picture) ?? 0)) continue;
      this.#busy.add(picture);
      void Promise.all(picture.images.map(async ({ hash }) => { const bytes = await this.host.load(hash); if (terrainPictureHash(bytes) !== hash) throw new Error('terrain_picture_hash'); return this.host.decode(bytes); }))
        .then(images => { if (this.#stopped || !this.#live.includes(picture)) return; const shown = { ...picture }; this.host.bring(shown, images); this.#here.set(picture, shown); this.#settle(); }, (error: unknown) => {
          // Asked for again when somebody draws the map after a while.
          console.warn('The trees of a square could not be loaded', placeName(picture), error); this.#failed.set(picture, this.#now() + AGAIN_MS);
        }).finally(() => { this.#busy.delete(picture); if (!this.#stopped) { this.#order(); this.host.changed(); } });
    }
  }
}
