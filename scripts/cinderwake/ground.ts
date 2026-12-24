/** Cinderwake as a grid: the height and the ground of every tile, and the pictures that are laid on it. Read from a map, never changed. */
import { compileMapDocument, compiledMapElevationAt, madeWayOf, resolvedMapBiomeAt, terrainDocumentForMapV3, HEARTH_ISLANDS, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { isCinderwakeLavaStamp } from '../../packages/engine/src/cinderwake-terrain.js';

export const ISLAND = HEARTH_ISLANDS.cinderwake;
export const GEOLOGY = 'tile_cf_cinder_geology', CLIFF = 'tile_cf_cinder_escarpment', PAVING = 'tile_cf_masonry_overlay', SPAN = 'tile_cf_quay_span', RAIL = 'tile_cf_quay_rail', LAVAFALL = 'prop_cf_cinder_flow_lavafall', REEF_FOAM = 'prop_cf_cinder_flow_skerry';
export type Tile = readonly [number, number];
export type Kind = 'sea' | 'ash' | 'lava' | 'sand' | 'other';
export interface Laid { readonly objectId: string; readonly asset: string; readonly frame: number; readonly visual: string; readonly object: boolean }
/** Dressed stone or the basalt quay of the harbour: the edge of the land is part of it, so no natural coast belongs there. */
export const isQuay = (asset: string): boolean => asset.startsWith('tile_cf_quay') || asset.startsWith('prop_cinder_harbour_');
export const key = (x: number, y: number): string => `${x},${y}`;
export const tileOf = (at: string): Tile => at.split(',').map(Number) as unknown as Tile;
export const inIsland = (x: number, y: number): boolean => x >= ISLAND.minX && x <= ISLAND.maxX && y >= ISLAND.minY && y <= ISLAND.maxY;
/** Clockwise from the north; the straight ones have an even place. */
export const AROUND = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;
export const SIDES = AROUND.filter((_, i) => i % 2 === 0);

const between = (n: number, low: number, high: number) => n >= low && n <= high;
/** Ash that glows in its cracks. */
export const isHotAsh = ({ asset, frame }: Pick<Laid, 'asset' | 'frame'>): boolean => asset === GEOLOGY && (between(frame, 59, 66) || between(frame, 325, 380));
export const isPlainAsh = ({ asset, frame }: Pick<Laid, 'asset' | 'frame'>): boolean => asset === GEOLOGY && (between(frame, 51, 58) || between(frame, 269, 324));
export const isLava = ({ asset, frame }: Pick<Laid, 'asset' | 'frame'>): boolean => isCinderwakeLavaStamp(asset, frame);
/** The wall that the old coast is made of: 32 is its crown, 33 its shaft and 34 its foot. */
export const isOldWall = ({ asset, frame }: Pick<Laid, 'asset' | 'frame'>): boolean => asset === GEOLOGY && between(frame, 32, 34);

export interface CinderGround {
  readonly level: (x: number, y: number) => number;
  readonly kind: (x: number, y: number) => Kind;
  readonly laid: (x: number, y: number) => readonly Laid[];
  /** A way of basalt and ash runs over it: from bank to bank of a river it is a bridge. */
  readonly way: (x: number, y: number) => boolean;
  readonly stairs: readonly { readonly x: number; readonly y: number; readonly level: number }[];
  readonly falls: readonly { readonly id: string; readonly x: number; readonly y: number; readonly width: number; readonly sea: boolean; readonly name: string }[];
}
/** The river that belongs under each picture of a lava fall, in tiles. The eastern sea fall was drawn for a river that no longer exists. */
export const FALL_WIDTH: Readonly<Record<string, number>> = { base: 7, wide: 9, ocean: 7, ocean_east: 5 };

export function readCinderGround(map: MapDocumentV3): CinderGround {
  const compiled = compileMapDocument(terrainDocumentForMapV3(map)), prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), cells = new Map<string, Laid[]>(), falls: CinderGround['falls'][number][] = [];
  const stamp = (placement: MapDocumentV3['prefabs'][number]['placements'][number]) => ({ asset: placement.assetName, frame: placement.visual.frameIndex, visual: placement.visual.name });
  for (const { id, prefabId, tileX, tileY, layer, enabled } of map.objects) {
    const prefab = prefabs.get(prefabId); if (!enabled || prefab === undefined) continue;
    for (const placement of prefab.placements) {
      const x = tileX + placement.tileX - prefab.pivot.tileX, y = tileY + placement.tileY - prefab.pivot.tileY; if (!inIsland(x, y)) continue;
      const list = cells.get(key(x, y)) ?? []; list.push({ objectId: id, object: layer !== 'ground', ...stamp(placement) }); cells.set(key(x, y), list);
      if (placement.assetName === LAVAFALL) falls.push({ id, x, y, name: placement.visual.name, width: FALL_WIDTH[placement.visual.name] ?? 7, sea: placement.visual.name.startsWith('ocean') });
    }
  }
  const kinds = new Map<string, Kind>();
  const kind = (x: number, y: number): Kind => {
    const at = key(x, y), known = kinds.get(at); if (known !== undefined) return known;
    const biome = resolvedMapBiomeAt(map, x, y), found: Kind = biome === 'water' ? 'sea' : biome === 'volcanic_ash' ? 'ash' : biome === 'lava' ? 'lava' : biome === 'black_beach' ? 'sand' : 'other';
    kinds.set(at, found); return found;
  };
  return { kind, level: (x, y) => compiledMapElevationAt(compiled, x, y), laid: (x, y) => cells.get(key(x, y)) ?? [], way: (x, y) => madeWayOf(map.cells[key(x, y)]?.parts) !== null, falls,
    stairs: map.transitions.filter(({ lowerTileX, lowerTileY }) => inIsland(lowerTileX, lowerTileY)).map(({ lowerTileX, lowerTileY, contourLevel }) => ({ x: lowerTileX, y: lowerTileY, level: contourLevel })) };
}

/** Where the road of a kerb lies: a kerb without its road is a loose strip on the ash. */
const ROAD_SIDE: Readonly<Record<number, Tile>> = { 1: [0, 1], 2: [-1, 0], 3: [0, -1], 4: [1, 0], 5: [1, 0], 6: [-1, 0] };
export const isLooseKerb = ({ asset, frame }: Pick<Laid, 'asset' | 'frame'>, x: number, y: number, road: (x: number, y: number) => boolean): boolean => { const side = asset === PAVING ? ROAD_SIDE[frame] : undefined; return side !== undefined && !road(x + side[0], y + side[1]); };

/** The small rocks off the coast. Their front rim is all the wall they have. */
export function reefTiles(land: (x: number, y: number) => boolean): Set<string> {
  const reefs = new Set<string>(), seen = new Set<string>();
  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) {
    if (!land(x, y) || seen.has(key(x, y))) continue;
    const whole = [key(x, y)]; seen.add(whole[0]!);
    for (const at of whole) { const [px, py] = tileOf(at); for (const [dx, dy] of AROUND) { const next = key(px + dx, py + dy); if (land(px + dx, py + dy) && !seen.has(next)) { seen.add(next); whole.push(next); } } }
    if (whole.length < 40) for (const at of whole) reefs.add(at);
  }
  return reefs;
}
