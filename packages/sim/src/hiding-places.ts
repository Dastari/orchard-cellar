/** Plants somebody can stand in: a bush, or tall grass for those who go low. They never block the way. Each is two
 * drawings, a half behind the person and a half in front, and the feet alone decide whether somebody is inside. */
import boundsJson from '../../assets/content/object-bounds.json' with { type: 'json' };
import { mapObjectPrefab } from './map-object-records.js';
import type { MapDocumentV3 } from './map-document-v3.js';
import type { FootBox } from './object-bounds.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';
import { SURVIVAL_CHUNK_TILES } from './survival-dimensions.js';

export type HidingPlant = 'bush' | 'tall_grass';
export interface StandIn {
  readonly plant: HidingPlant;
  /** Where the foot line of somebody inside lies, in pixels from the anchor of the front half. */
  readonly area: FootBox;
}
/** By the drawing of the front half. */
export const STAND_IN = (boundsJson as unknown as { readonly standIn: Readonly<Record<string, StandIn>> }).standIn;
export const standIn = (assetName: string): StandIn | null => (Object.hasOwn(STAND_IN, assetName) ? STAND_IN[assetName]! : null);

export interface HidingPlace {
  readonly plant: HidingPlant;
  readonly left: number; readonly top: number; readonly right: number; readonly bottom: number;
}
/** The document fields the plants are read from: a whole document, or the world's static view. */
export type HidingPlaceSource = Pick<MapDocumentV3, 'objects' | 'prefabs'>;
const CHUNK_FIXED = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;
const chunkKey = (chunkX: number, chunkY: number): number => chunkY * 4_096 + chunkX;
const cache = new WeakMap<HidingPlaceSource, ReadonlyMap<number, readonly HidingPlace[]>>();

/** Every plant of a map, sorted into all chunks its area touches. Worked out once for each map. */
function hidingPlaces(source: HidingPlaceSource): ReadonlyMap<number, readonly HidingPlace[]> {
  const cached = cache.get(source);
  if (cached !== undefined) return cached;
  const places = new Map<number, HidingPlace[]>();
  for (const object of source.objects) {
    if (!object.enabled) continue;
    const prefab = mapObjectPrefab(source, object);
    if (prefab === null) continue;
    for (const placement of prefab.placements) {
      const found = standIn(placement.assetName);
      // Plants grow upright: a turned one is only a picture.
      if (found === null || object.quarterTurns !== 0) continue;
      const scale = object.scale ?? 1, turn = object.flipX ? -1 : 1;
      const x = ((object.tileX + (placement.tileX - prefab.pivot.tileX) * turn * scale) * 16 + 8) * FIXED_UNITS_PER_PIXEL;
      const y = (object.tileY + (placement.tileY - prefab.pivot.tileY) * scale + 1) * TILE_SIZE_FIXED;
      const [left, top, right, bottom] = found.area.map(edge => edge * scale * FIXED_UNITS_PER_PIXEL) as [number, number, number, number];
      const place: HidingPlace = { plant: found.plant, left: x + (turn < 0 ? -right : left), top: y + top, right: x + (turn < 0 ? -left : right), bottom: y + bottom };
      for (let chunkY = Math.floor(place.top / CHUNK_FIXED); chunkY <= Math.floor(place.bottom / CHUNK_FIXED); chunkY += 1) {
        for (let chunkX = Math.floor(place.left / CHUNK_FIXED); chunkX <= Math.floor(place.right / CHUNK_FIXED); chunkX += 1) {
          const key = chunkKey(chunkX, chunkY), bucket = places.get(key);
          if (bucket === undefined) places.set(key, [place]); else bucket.push(place);
        }
      }
    }
  }
  cache.set(source, places);
  return places;
}

/** The plant somebody stands in, by their foot line. A bush counts before the grass that grows round it. */
export function plantAt(source: HidingPlaceSource, foot: Vec2Fixed): HidingPlant | null {
  let grass = false;
  for (const place of hidingPlaces(source).get(chunkKey(Math.floor(foot.x / CHUNK_FIXED), Math.floor(foot.y / CHUNK_FIXED))) ?? []) {
    if (foot.x < place.left || foot.x >= place.right || foot.y < place.top || foot.y >= place.bottom) continue;
    if (place.plant === 'bush') return 'bush';
    grass = true;
  }
  return grass ? 'tall_grass' : null;
}
