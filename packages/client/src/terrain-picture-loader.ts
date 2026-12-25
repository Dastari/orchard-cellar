import { groundPictureArrived, setGroundPictures, setSeaPictures, type GroundPictureStore, type PictureSquare } from '@orchard/engine/ground-pictures';
import { chunkBlobPath } from '@orchard/sim/chunk-runtime';
import { TERRAIN_PICTURE_MAX_BYTES, TERRAIN_PICTURE_SQUARE, terrainPictureHash } from '@orchard/sim/terrain-pictures';
import { fetchChunkBlob } from './chunk-shadow-loader.js';

/**
 * Pictures of painted ground (wiki: Roadmap/Cliffs), loaded when the ground cache asks for them: first from `/world/`, where they lie beside the map
 * chunks, and from the world while the origin does not have them yet. Until a picture is here its square shows tiles. What lies nearest to the player
 * comes first: after a jump across the map well over a hundred pictures are asked for at once, most of them outside the screen.
 */
const PARALLEL = 6;
/** Baked ground does not need its picture any more; these are kept for a square that is baked again. */
const KEEP = 64, KEEP_MS = 10_000;
/** Waits after a failed try. After the last one the square keeps its tiles, and the picture is asked for again a little later. */
const RETRY_MS = [1_000, 4_000] as const, GIVE_UP_MS = 60_000;

/** Names of pictures that this game paints itself begin with this; no hash does. */
export const MADE_PICTURE = 'made:';
export interface MadePictures { image(name: string): CanvasImageSource | 'pending' | null }

/** A place on the main map, in tiles. */
export interface PlayerTile { readonly tileX: number; readonly tileY: number }

interface Entry { state: 'pending' | 'here' | 'failed'; image: CanvasImageSource | null; asked: number; until: number }
export interface TerrainPictureSource {
  /** The bytes of a picture; rejects when there are none. */
  readonly load: (hash: string) => Promise<Uint8Array>;
  readonly decode: (bytes: Uint8Array) => Promise<CanvasImageSource>;
  readonly now?: () => number;
  readonly wait?: (ms: number) => Promise<void>;
  readonly made?: MadePictures;
  /** Where the player is; null while that is not on the map of the pictures. */
  readonly near?: () => PlayerTile | null;
}

export class TerrainPictureLoader implements GroundPictureStore {
  readonly #entries = new Map<string, Entry>();
  readonly #queue: { readonly hash: string; readonly square: PictureSquare | undefined }[] = [];
  readonly #now: () => number;
  readonly #wait: (ms: number) => Promise<void>;
  #running = 0;
  constructor(private readonly source: TerrainPictureSource) {
    this.#now = source.now ?? (() => performance.now());
    this.#wait = source.wait ?? (ms => new Promise(done => { setTimeout(done, ms); }));
  }
  get size(): number { return this.#entries.size; }

  image(hash: string, square?: PictureSquare): CanvasImageSource | 'pending' | null {
    if (hash.startsWith(MADE_PICTURE)) return this.source.made?.image(hash) ?? null;
    const now = this.#now(), known = this.#entries.get(hash);
    if (known !== undefined && !(known.state === 'failed' && now >= known.until)) {
      known.asked = now;
      // The order of the map is the order of use.
      this.#entries.delete(hash); this.#entries.set(hash, known);
      return known.state === 'pending' ? 'pending' : known.image;
    }
    this.#entries.set(hash, { state: 'pending', image: null, asked: now, until: 0 });
    this.#queue.push({ hash, square });
    this.#pump();
    return 'pending';
  }

  /** The one to load next. Among equals, and without a player, the one that was asked for first. */
  #nearest(): number {
    const player = this.source.near?.() ?? null;
    if (player === null) return 0;
    let best = 0, least = Infinity;
    for (const [at, { square }] of this.#queue.entries()) {
      const far = square === undefined ? 0 : Math.hypot(...[[square.squareX, player.tileX], [square.squareY, player.tileY]].map(([from, tile]) => {
        const first = from! * TERRAIN_PICTURE_SQUARE; return Math.max(first - tile!, 0, tile! - first - TERRAIN_PICTURE_SQUARE);
      }));
      if (far < least) { best = at; least = far; }
    }
    return best;
  }
  #pump(): void {
    while (this.#running < PARALLEL && this.#queue.length > 0) {
      const { hash } = this.#queue.splice(this.#nearest(), 1)[0]!;
      this.#running += 1;
      void this.#fetch(hash).then(image => { this.#settle(hash, image); });
    }
  }
  async #fetch(hash: string): Promise<CanvasImageSource | null> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const bytes = await this.source.load(hash);
        if (terrainPictureHash(bytes) !== hash) throw new Error('terrain_picture_hash');
        return await this.source.decode(bytes);
      } catch {
        if (attempt >= RETRY_MS.length) return null;
        await this.#wait(RETRY_MS[attempt]!);
      }
    }
  }
  #settle(hash: string, image: CanvasImageSource | null): void {
    this.#running -= 1;
    const now = this.#now(), entry = this.#entries.get(hash);
    if (entry !== undefined) { entry.state = image === null ? 'failed' : 'here'; entry.image = image; entry.until = now + GIVE_UP_MS; entry.asked = now; }
    for (const [name, { state, asked }] of this.#entries) {
      if (this.#entries.size <= KEEP) break;
      if (state !== 'pending' && now - asked > KEEP_MS) this.#entries.delete(name);
    }
    groundPictureArrived();
    this.#pump();
  }
}

/** From the origin, and only where it answers "not there" from the world itself. */
export function terrainPictureBytes(fromWorld: (hash: string) => Promise<Uint8Array>, fetchBlob = fetchChunkBlob): (hash: string) => Promise<Uint8Array> {
  return async hash => {
    try { return await fetchBlob(chunkBlobPath(0, hash), TERRAIN_PICTURE_MAX_BYTES); }
    catch (error) {
      if (!(error instanceof Error) || error.message !== 'chunk_fetch_404') throw error;
      return Uint8Array.from(await fromWorld(hash));
    }
  };
}

export const GROUND_PICTURES_KEY = 'orchard.ground-pictures';
/** The one switch back to today's ground: `VITE_GROUND_PICTURES=off` for a build, or `off` under the key for one browser. */
export const groundPicturesWanted = (build: string | undefined, storage: Pick<Storage, 'getItem'>): boolean => build !== 'off' && storage.getItem(GROUND_PICTURES_KEY) !== 'off';

export const SEA_PICTURES_KEY = 'orchard.sea-pictures';
/** The switch back to the old water alone: `VITE_SEA_PICTURES=off` for a build, or `off` under the key for one browser. */
export const seaPicturesWanted = (build: string | undefined, storage: Pick<Storage, 'getItem'>): boolean => build !== 'off' && storage.getItem(SEA_PICTURES_KEY) !== 'off';
export function startSeaPictures(wanted: boolean): void { setSeaPictures(wanted); }

export function startGroundPictures(wanted: boolean, fromWorld: (hash: string) => Promise<Uint8Array>, made?: MadePictures, near?: () => PlayerTile | null): void {
  setGroundPictures(wanted ? new TerrainPictureLoader({
    load: terrainPictureBytes(fromWorld),
    // Colours exactly as painted, whatever the screen's profile.
    decode: bytes => createImageBitmap(new Blob([bytes.slice()], { type: 'image/png' }), { colorSpaceConversion: 'none' }),
    ...(made === undefined ? {} : { made }), ...(near === undefined ? {} : { near }),
  }) : null);
}
