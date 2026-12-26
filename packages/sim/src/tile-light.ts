/** How bright it is where somebody stands, from 0 (a night without moon or lamp) to 1 (noon, or right under a lamp).
 *
 * This is what a watcher goes by, not a picture. The screen draws softer light from the same sun, moon and lamps, so
 * the two may differ a little at the edge of a lamp. Flicker and glowing lava are left out. */
import { celestialLightingAtTick } from './celestial-lighting.js';
import { boundMapAppearance } from './content/map-appearance.js';
import { resolveObjectDefinitionAppearance } from './content/object-archetype.js';
import type { ObjectContentDefinition } from './content/object-definition.js';
import type { ContentRegistry } from './content/registry.js';
import type { StateValues } from './content/stateful-components.js';
import type { MapDocumentV3 } from './map-document-v3.js';
import { mapObjectPrefab } from './map-object-records.js';
import type { RgbColor } from './spaces.js';
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';
import { isClockLampAsset, STREETLAMP_ASSET } from './streetlamp.js';
import { SURVIVAL_CHUNK_TILES } from './survival-dimensions.js';

/** Radiance of a colour as the eye weighs it, 0 to 255. */
export const radiance = ({ r, g, b }: RgbColor): number => r * .2126 + g * .7152 + b * .0722;
const DARKEST = radiance({ r: 20, g: 20, b: 32 });
/** The curve puts a full moon near .2 and a low sun near .5, as in the plan. */
export const brightnessOf = (value: number): number =>
  Math.max(0, Math.min(1, (value - DARKEST) / (255 - DARKEST))) ** 1.5;

/** Open sky at this time of day. Clouds are left out: rain already counts as cover of its own. */
export const skyRadiance = (calendarTick: bigint): number => radiance(celestialLightingAtTick(calendarTick).combined);

export interface TileLamp extends Vec2Fixed {
  readonly reach: number;
  readonly radiance: number;
  /** Burns by the clock, like a street lamp that nobody touches. */
  readonly byClock: boolean;
}
/** A light that somebody carries about. It lights the level its carrier walks on. */
export interface CarriedLamp extends TileLamp { readonly deck?: boolean }
export const carriedLamp = (at: Vec2Fixed & { readonly deck?: boolean }, light: LightLike): CarriedLamp => ({ ...lampAt(at.x, at.y, light, false), ...(at.deck === true && { deck: true }) });
interface LightLike { readonly color: readonly [number, number, number]; readonly radiusTiles: number; readonly intensityPerMille?: number }
const lampAt = (x: number, y: number, light: LightLike, byClock: boolean): TileLamp => ({
  x: Math.round(x), y: Math.round(y), reach: light.radiusTiles * TILE_SIZE_FIXED, byClock,
  radiance: radiance({ r: light.color[0], g: light.color[1], b: light.color[2] }) * (light.intensityPerMille ?? 1_000) / 1_000,
});

/** The light of something players can place and switch, or null when it gives none now. */
export function placedLamp(
  definition: ObjectContentDefinition | undefined,
  row: { readonly tileX: number; readonly tileY: number; readonly lit: boolean; readonly stateJson: string },
): TileLamp | null {
  if (definition === undefined || definition.retired === true || definition.components.light === undefined
    && !(definition.components.overrides ?? []).some(({ light }) => light !== undefined)) return null;
  const { light } = resolveObjectDefinitionAppearance(definition, { ...parsedState(row.stateJson), lit: row.lit });
  return light === null ? null : lampAt((row.tileX + .5) * TILE_SIZE_FIXED, (row.tileY + 1) * TILE_SIZE_FIXED, light, false);
}
function parsedState(json: string): StateValues {
  if (json === '' || json === '{}') return {};
  try {
    const state: unknown = JSON.parse(json);
    return state !== null && typeof state === 'object' && !Array.isArray(state) ? state as StateValues : {};
  } catch { return {}; }
}

/** The document fields the lamps are read from: a whole document, or the world's static view. */
export type MapLampSource = Pick<MapDocumentV3, 'objects' | 'prefabs'>;
const chunkKey = (chunkX: number, chunkY: number): number => chunkY * 4_096 + chunkX;
const CHUNK_FIXED = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;
export type MapLamps = ReadonlyMap<number, readonly TileLamp[]>;
const mapLampCache = new WeakMap<MapLampSource, { readonly registry: ContentRegistry; readonly lamps: MapLamps }>();

/** Every light that is only drawn on the map, sorted into chunks. Worked out once for each map and content. The town
 * lamps players can switch are left out: they are rows of their own. */
export function mapLamps(source: MapLampSource, registry: ContentRegistry): MapLamps {
  const cached = mapLampCache.get(source);
  if (cached?.registry === registry) return cached.lamps;
  const lamps = new Map<number, TileLamp[]>();
  for (const object of source.objects) {
    if (!object.enabled) continue;
    const prefab = mapObjectPrefab(source, object);
    if (prefab === null) continue;
    for (const placement of prefab.placements) {
      if (placement.assetName === STREETLAMP_ASSET) continue;
      const light = boundMapAppearance(registry, placement.assetName, placement.visual.name, object.state)?.appearance.light;
      if (light === undefined || light === null) continue;
      const dx = (placement.tileX - prefab.pivot.tileX) * (object.flipX ? -1 : 1), dy = placement.tileY - prefab.pivot.tileY;
      const [x, y] = object.quarterTurns === 0 ? [dx, dy] : object.quarterTurns === 1 ? [-dy, dx]
        : object.quarterTurns === 2 ? [-dx, -dy] : [dy, -dx];
      const scale = object.scale ?? 1;
      const lamp = lampAt((object.tileX + x * scale + .5) * TILE_SIZE_FIXED, (object.tileY + y * scale + 1) * TILE_SIZE_FIXED,
        light, isClockLampAsset(placement.assetName));
      const key = chunkKey(Math.floor(lamp.x / CHUNK_FIXED), Math.floor(lamp.y / CHUNK_FIXED));
      const bucket = lamps.get(key);
      if (bucket === undefined) lamps.set(key, [lamp]); else bucket.push(lamp);
    }
  }
  mapLampCache.set(source, { registry, lamps });
  return lamps;
}
/** The map lamps of a chunk and its eight neighbours. No lamp in the game reaches further than a chunk. */
export function mapLampsNear(lamps: MapLamps, chunkX: number, chunkY: number): readonly TileLamp[] {
  const near: TileLamp[] = [];
  for (let y = chunkY - 1; y <= chunkY + 1; y += 1) for (let x = chunkX - 1; x <= chunkX + 1; x += 1) {
    const bucket = lamps.get(chunkKey(x, y));
    if (bucket !== undefined) near.push(...bucket);
  }
  return near;
}

/** The brightness of one spot: the sky or the room, or the lamp that does most there. Walls are the dear question, so
 * each lamp is first asked whether it would make the spot any brighter. */
export function tileLight(
  spot: Vec2Fixed, ambientRadiance: number, lamps: readonly TileLamp[], lampsLit: boolean, walled: (lamp: Vec2Fixed) => boolean,
): number {
  let most = ambientRadiance;
  for (const lamp of lamps) {
    if (lamp.byClock && !lampsLit) continue;
    const dx = Math.abs(lamp.x - spot.x), dy = Math.abs(lamp.y - spot.y);
    const far = Math.max(dx, dy) + Math.min(dx, dy) / 2;
    if (far >= lamp.reach) continue;
    const here = lamp.radiance * (1 - far / lamp.reach);
    if (here > most && !walled(lamp)) most = here;
  }
  return brightnessOf(most);
}
