/** Houses on a map. A tile of a house is an ordinary map object whose picture is a wall of the house set, and so is each
 * window, door or chimney; what a house looks like follows from all of them together (house-set.ts). */
import {
  HOUSE_EDGES, HOUSE_LOOKS, HOUSE_MAX_STOREYS, HOUSE_PART_NAMES, HOUSE_PARTS, HOUSE_PITCHES, housePartSheet, housePieces, houseSheet,
  type HouseEdge, type HouseLook, type HousePart, type HousePartName, type HousePartPlace, type HousePiece, type HousePitch, type HouseShine, type HouseTile,
} from './house-set.js';
import type { MapObjectConnectionRecords } from './connected-objects.js';
import type { MapObjectInstance } from './map-document-v3.js';
import { mapObjectPrefab } from './map-object-records.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';
import { objectPropertyValues, type ObjectPresentation, type ObjectPropertyState } from './object-presentation.js';

const WALLS: ReadonlyMap<string, HouseLook> = new Map(HOUSE_LOOKS.map(look => [houseSheet(look, 'wall'), look]));
const PARTS: ReadonlyMap<string, { readonly name: HousePartName; readonly look: HouseLook }> = new Map(HOUSE_PART_NAMES.flatMap(name =>
  // The later stone shares most sheets with the old one, and a house under snow with the same one without; the first in the list wins the name.
  [...HOUSE_LOOKS].reverse().flatMap(look => HOUSE_PITCHES.map(pitch => [housePartSheet(name, look, pitch), { name, look }] as const))));

/** How a window shines at night, in the words an author chooses from. */
export const HOUSE_LIGHTS = ['dark', 'lit', 'faint', 'bright'] as const;
const SHINES: Readonly<Record<typeof HOUSE_LIGHTS[number], HouseShine>> = { dark: 'base', lit: 'on', faint: 'dim', bright: 'bright' };

/** What an author can choose for a tile of a house, and what a new one has. */
export const HOUSE_TILE_PROPERTIES: ObjectPresentation['properties'] = {
  edge: { type: 'enum', default: 'eaves', values: HOUSE_EDGES }, pitch: { type: 'enum', default: 'normal', values: HOUSE_PITCHES }, storeys: { type: 'counter', default: 2, min: 1, max: HOUSE_MAX_STOREYS },
};
export function housePartProperties(name: HousePartName): ObjectPresentation['properties'] {
  const { variants, on, shines }: HousePart = HOUSE_PARTS[name];
  return {
    ...(variants.length > 1 ? { kind: { type: 'enum' as const, default: variants[0]!, values: variants } } : {}),
    ...(shines === undefined || shines === 'lamp' ? {} : { light: { type: 'enum' as const, default: 'dark', values: HOUSE_LIGHTS } }),
    ...(on === 'wall' || on === 'front' ? { storey: { type: 'counter' as const, default: 1, min: 1, max: HOUSE_MAX_STOREYS } } : {}),
    raise: { type: 'counter', default: 0, min: -64, max: 160 }, shift: { type: 'counter', default: 0, min: -8, max: 8 },
  };
}

const choice = <T extends string>(value: unknown, of: readonly T[], otherwise: T): T => of.find(entry => entry === value) ?? otherwise;
const number = (value: unknown, least: number, most: number, otherwise: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(least, Math.min(most, Math.round(value))) : otherwise);
const only = (prefab: MapPrefabDocumentV2) => (prefab.placements.length === 1 ? prefab.placements[0]!.assetName : '');
const stateOf = (prefab: MapPrefabDocumentV2, state: ObjectPropertyState | undefined): ObjectPropertyState => (prefab.presentation === undefined ? state ?? {} : objectPropertyValues(prefab.presentation, state));

/** The tile of a house that this object is, or null. */
export function mapHouseTile(prefab: MapPrefabDocumentV2, object: Pick<MapObjectInstance, 'tileX' | 'tileY' | 'state'>): HouseTile | null {
  const look = WALLS.get(only(prefab)); if (look === undefined) return null;
  const { storeys, pitch, edge } = stateOf(prefab, object.state);
  return { tileX: object.tileX, tileY: object.tileY, look, storeys: number(storeys, 1, HOUSE_MAX_STOREYS, 2), pitch: choice<HousePitch>(pitch, HOUSE_PITCHES, 'normal'), edge: choice<HouseEdge>(edge, HOUSE_EDGES, 'eaves') };
}
/** The part of a house that this object is, or null. */
export function mapHousePart(prefab: MapPrefabDocumentV2, object: Pick<MapObjectInstance, 'id' | 'tileX' | 'tileY' | 'state'>): HousePartPlace | null {
  const found = PARTS.get(only(prefab)); if (found === undefined) return null;
  const { kind, light, storey, raise, shift } = stateOf(prefab, object.state), { variants, shines }: HousePart = HOUSE_PARTS[found.name];
  return {
    id: object.id, name: found.name, look: found.look, tileX: object.tileX, tileY: object.tileY, variant: Math.max(0, variants.indexOf(String(kind))),
    // A lamp burns every night.
    shine: shines === 'lamp' ? 'on' : SHINES[choice(light, HOUSE_LIGHTS, 'dark')], storey: number(storey, 1, HOUSE_MAX_STOREYS, 1), raise: number(raise, -64, 160, 0), shift: number(shift, -8, 8, 0),
  };
}

export interface MapHousePiece extends HousePiece {
  /** The object this picture belongs to: the tile it stands on, or the part itself. */
  readonly objectId: string; readonly objectLayer: MapObjectInstance['layer'];
}
export interface MapHouses {
  /** In the order in which they are drawn. */
  readonly pieces: readonly MapHousePiece[];
  readonly tiles: ReadonlyMap<string, HouseTile>;
  readonly parts: ReadonlyMap<string, HousePartPlace>;
  /** Parts for which the house has no room. */
  readonly left: readonly string[];
}
const NONE: MapHouses = { pieces: [], tiles: new Map(), parts: new Map(), left: [] };
const known = new WeakMap<MapObjectConnectionRecords, MapHouses>();
/** All houses of a map or of a window of it. The records are never changed, so the answer is kept with them. */
export function mapHouses(document: MapObjectConnectionRecords): MapHouses {
  const kept = known.get(document); if (kept !== undefined) return kept;
  const grounds = new Map<string, { readonly objects: Map<string, MapObjectInstance>; readonly tiles: HouseTile[]; readonly parts: HousePartPlace[] }>(), tiles = new Map<string, HouseTile>(), parts = new Map<string, HousePartPlace>();
  // Most maps have no house at all; a look at their prefabs says so.
  if (document.prefabs.some(prefab => WALLS.has(only(prefab)) || PARTS.has(only(prefab)))) for (const object of document.objects) {
    const prefab = object.enabled ? mapObjectPrefab(document, object) : null; if (prefab === null) continue;
    const tile = mapHouseTile(prefab, object), part = tile === null ? mapHousePart(prefab, object) : null; if (tile === null && part === null) continue;
    const key = `${object.layer}:${object.elevation}`, ground = grounds.get(key) ?? { objects: new Map<string, MapObjectInstance>(), tiles: [], parts: [] }; grounds.set(key, ground);
    if (tile !== null) { tiles.set(object.id, tile); ground.tiles.push(tile); ground.objects.set(`${tile.tileX},${tile.tileY}`, object); } else { parts.set(object.id, part!); ground.parts.push(part!); }
  }
  const pieces = [...grounds].flatMap(([key, ground]) => housePieces(ground.tiles, ground.parts).map((piece): MapHousePiece => ({
    ...piece, objectId: piece.part ?? ground.objects.get(`${piece.tileX},${piece.tileY}`)!.id, objectLayer: key.slice(0, key.lastIndexOf(':')) as MapObjectInstance['layer'],
  })));
  const drawn = new Set(pieces.map(piece => piece.objectId)), houses = tiles.size + parts.size === 0 ? NONE : { pieces, tiles, parts, left: [...parts.keys()].filter(id => !drawn.has(id)) };
  known.set(document, houses); return houses;
}

/** What an object of a house blocks, in pixels from the bottom middle of its tile, or null for any other object. A house
 * blocks its whole tiles and nothing above them; columns and buttresses block before the wall. */
export function mapHouseFeet(prefab: MapPrefabDocumentV2, object: MapObjectInstance): readonly (readonly [number, number, number, number])[] | null {
  if (mapHouseTile(prefab, object) !== null) return [[-8, -16, 8, 0]];
  const part = mapHousePart(prefab, object); if (part === null) return null;
  const { feet }: HousePart = HOUSE_PARTS[part.name];
  return part.storey > 1 ? [] : (feet ?? []).map(([left, top, right, bottom]) => [left + part.shift, top, right + part.shift, bottom] as const);
}
