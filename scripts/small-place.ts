/**
 * What every small place needs that a map step puts on the map: its things with their feet, the ground free of what grows and lies there, and a refusal
 * when somebody has settled on it or something else stands there. Pure: reads and writes nothing.
 */
import {
  generateSurvivalProceduralDecorations, normalizeMapDocumentV3, objectBounds, oreFreeTiles, SURVIVAL_WORLD_SEED, wildKindOf,
  type ContentRegistry, type MapDocumentV3, type MapDocumentV3CellOverride, type MapObjectInstance, type MapPrefabDocumentV2,
} from '../packages/sim/src/index.js';
import { rowPlaces } from './map-change-room.js';
import type { RowTables } from './map-change-rows.js';

export type Tile = readonly [x: number, y: number];
export interface ArtEntry { readonly assetId: number; readonly name: string }
export interface PlacedThing {
  readonly art: string; readonly at: Tile;
  /** Lies on the ground: people walk over it, except where it has feet in object-bounds.json. */ readonly flat?: true;
  /** Has more than one drawing of the same state. */ readonly moves?: true;
  readonly flipX?: true;
  /** People walk through it, as under a gate: its feet in object-bounds.json alone block, and no whole tile. Also for what hangs on a wall and has none. */ readonly through?: true;
}
export interface SmallPlace {
  /** Begins the names of its things. */ readonly mark: string;
  /** What messages call it. */ readonly name: string;
  readonly collection: MapPrefabDocumentV2['collection'];
  readonly things: readonly PlacedThing[];
  /** Ground nobody may have settled on, and where nothing else may stand. */ readonly site: (x: number, y: number) => boolean;
  /** Ground without loose stones, branches, wild trees, ore and small growth. The site belongs to it. */ readonly clear: (x: number, y: number) => boolean;
}
const SETTLED: ReadonlySet<string> = new Set(['world_placeable', 'world_chest', 'world_crop', 'world_hive', 'farm_parcel', 'homestead']);
/** Drawn plants people can stand in, small growth and loose rocks. They go; whatever else stands there is a mistake of the plan. */
const GROWS = /^prop_hide_|blossom|shrub|sedge|crystal|fern|mushroom|flower|tuft|reed|pebble|_rock/u;
const FRUIT = /^tree_(?:apple|pear|peach|cherry)$/u;
const key = (x: number, y: number): string => `${x},${y}`;

/** A thing whose blocked tiles are those its feet touch. No foot may lie below the row of its tile. */
export function thingPrefab({ art, flat = false, moves = false, through = false }: Pick<PlacedThing, 'art' | 'flat' | 'moves' | 'through'>, assetId: number, place: Pick<SmallPlace, 'mark' | 'collection'>, assetRegistryRevision: string): MapPrefabDocumentV2 {
  const feet = objectBounds(art)?.feet ?? [];
  if (!flat && !through && feet.length === 0) throw new Error(`${art} has no feet in object-bounds.json`);
  const left = Math.min(0, ...feet.map(([from]) => Math.floor((from + 8) / 16))), right = Math.max(0, ...feet.map(([, , to]) => Math.floor((to + 7) / 16))), up = Math.max(0, ...feet.map(([, top]) => Math.ceil(-top / 16) - 1));
  const pivot = { tileX: -left, tileY: up }, touched = new Set(through ? [] : feet.flatMap(([l, t, r, b]) => {
    const list: string[] = [];
    for (let y = Math.floor((t + 16) / 16); y <= Math.min(0, Math.floor((b + 15) / 16)); y += 1) for (let x = Math.floor((l + 8) / 16); x <= Math.floor((r + 7) / 16); x += 1) list.push(key(x + pivot.tileX, y + pivot.tileY));
    return list;
  }));
  return {
    schemaVersion: 2, kind: 'map_prefab', id: `${place.mark}${art.replace(/^(?:building|prop)_/u, '').replaceAll('_', '-')}`, title: art, width: right - left + 1, height: up + 1, tileSize: 16, pivot, revision: 1, assetRegistryRevision,
    tags: ['authored.scenery'], ...(place.collection === undefined ? {} : { collection: place.collection }), behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId, assetName: art, visual: { kind: moves ? 'animation' : 'state', name: 'base', frameIndex: 0 }, ...pivot, elevation: 0, layer: flat ? 'ground' : 'object', quarterTurns: 0, flipX: false }],
    cells: [...touched].map(tile => { const [tileX, tileY] = tile.split(',').map(Number) as [number, number]; return { id: `solid-${tileX}-${tileY}`, tileX, tileY, elevation: 0, collisionMask: 65535 }; }),
  };
}

export interface BuiltPlace { readonly document: MapDocumentV3; /** Drawn plants and rocks that went. */ readonly grown: readonly string[]; /** Wild trees, stones and branches of the world that went. */ readonly gone: readonly string[] }
/** The map with the place on it. `cells`: its ground as the caller has laid it. */
export function buildSmallPlace(map: MapDocumentV3, cells: Readonly<Record<string, MapDocumentV3CellOverride>>, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string, place: SmallPlace): BuiltPlace {
  const { mark, name, site, things } = place, clear = (x: number, y: number) => site(x, y) || place.clear(x, y);
  if (map.objects.some(({ id }) => id.startsWith(mark))) throw new Error(`${name} is already built`);
  const settled = rowPlaces(tables).filter(({ table, row, tileX, tileY }) => SETTLED.has(table) && Number(row.spaceId ?? 0) === 0 && site(tileX, tileY));
  if (settled.length > 0) throw new Error(`somebody has settled on the ground of ${name}: ${settled.slice(0, 6).map(({ table, tileX, tileY }) => `${table} at ${tileX},${tileY}`).join(', ')}`);

  const shown = new Map(map.prefabs.map(({ id, title, placements }) => [id, placements[0]?.assetName ?? title])), grown: string[] = [];
  const kept = map.objects.filter(({ id, prefabId, tileX, tileY, enabled, layer }) => {
    if (!enabled || !clear(tileX, tileY)) return true;
    const art = shown.get(prefabId) ?? '', small = GROWS.test(art) || wildKindOf(art) !== null || /-rock-\d/u.test(id);
    if (!small) { if (layer === 'ground' || !site(tileX, tileY)) return true; throw new Error(`${id} stands on the ground of ${name}`); }
    grown.push(id); return false;
  });

  const hidden = new Set(map.generatedSuppressions), seed = map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, placed = new Map((map.resourcePlacements ?? []).map(entry => [entry.id, entry])), gone: string[] = [];
  for (const row of tables.world_resource ?? []) {
    const id = String(row.id), to = placed.get(id), x = to?.tileX ?? Number(row.tileX), y = to?.tileY ?? Number(row.tileY), kind = String(to?.kind ?? row.kind);
    if (Number(row.spaceId ?? 0) !== 0 || hidden.has(`resource-${id}`) || !clear(x, y)) continue;
    if (FRUIT.test(kind)) throw new Error(`${kind} at ${x},${y} needs another place first`);
    hidden.add(`resource-${id}`); placed.delete(id); gone.push(`${kind} at ${x},${y}`);
  }
  for (const { id, tileX, tileY } of generateSurvivalProceduralDecorations(seed, registry)) if (clear(tileX, tileY)) hidden.add(`decoration-${id}`);
  // The world gives ore another place.
  for (const tile of oreFreeTiles(clear, seed, registry)) hidden.add(tile);

  const prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab]));
  const objects = things.map((thing): MapObjectInstance => {
    const { art, at: [tileX, tileY], flat = false, flipX = false } = thing, made = thingPrefab(thing, artOf(art).assetId, place, assetRegistryRevision), prefab = prefabs.get(made.id) ?? made; prefabs.set(prefab.id, prefab);
    return { id: `${mark}${art.replace(/^(?:building|prop)_/u, '').replaceAll('_', '-')}-${tileX}-${tileY}`, prefabId: prefab.id, prefabRevision: prefab.revision, tileX, tileY, elevation: cells[key(tileX, tileY)]?.elevation ?? 0, layer: flat ? 'ground' : 'objects', quarterTurns: 0, flipX, enabled: true };
  });
  return { grown, gone, document: normalizeMapDocumentV3({ ...map, cells, prefabs: [...prefabs.values()], objects: [...kept, ...objects], generatedSuppressions: [...hidden].sort(), resourcePlacements: [...placed.values()].sort((a, b) => (a.id < b.id ? -1 : 1)) }) };
}
