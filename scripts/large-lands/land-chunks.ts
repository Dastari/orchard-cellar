/**
 * The chunk publication of a land (wiki: Architecture/Large Lands) from its map file, for `publishLandChunks`. Nothing here speaks to a world.
 * It is the materializer of the island without everything that belongs to the generated island: a land has no trees and stones of a generator, no old
 * obstacles and no map row. What it is made from is the map file itself, whose hash the publication carries.
 */
import {
  authoredMapObstacles, cellFlagsWhere, compileMapDocument, compiledMapTerrainPlaneCollisionBytes, mapTraversalChannels, resolvedMapBiomeAt, runtimeTilesetResolver,
  runtimeTraversalPolicy, serializeMapDocumentV3, survivalBiomeAllowsHorseJump, terrainDocumentForMapV3, CombatRegionPolicy, MAP_FEATURE_KINDS, MAP_SURFACE_KINDS, SURVIVAL_BIOMES, TERRAIN_SURFACE_FAMILY_IDS, TILE_SIZE_FIXED,
  type CollisionMap, type ContentRegistry, type MapDocumentV3,
} from '@orchard/sim';
import { canonicalChunkJson, worldChunkHash, WORLD_CHUNK_AUTHORITY_SCHEMA, WORLD_CHUNK_MEDIA, WORLD_CHUNK_MEDIUM_SCHEMA, type ChunkArray, type ChunkJson, type WorldChunkAuthorityResource, type WorldChunkRecord } from '@orchard/sim/world-chunk';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import { terrainArrayForMapDocument } from '@orchard/engine/editor-terrain';
import { createClientCollisionMap } from '@orchard/engine/collision';
import { mapRecordsExtent } from '@orchard/engine/map-records-extent';
import type { TerrainArray } from '@orchard/engine/terrain';
import { materializeWorldChunks, worldChunkTerrainChannels, type MaterializationOptions, type MaterializedWorldChunks, type WorldChunkSnapshot } from '../../packages/studio/src/world-chunks/materialize.js';
import { withMapPictures, type MapPictureFit } from '../../packages/studio/src/world-chunks/map-pictures.js';
import { CHUNK_RESOURCE_GENERATOR } from '../../packages/world/src/content/chunk-authority-runtime.js';

const json = (value: unknown): ChunkJson => JSON.parse(JSON.stringify(value)) as ChunkJson;
const digest = (values: readonly unknown[]): ChunkJson => ({ count: values.length, hash: worldChunkHash(new TextEncoder().encode(canonicalChunkJson(values))) });

/** Moves a map drawn in a box of its own to its place in the land. Several zones go into one land this way. */
export function placedInLand(parts: readonly { readonly document: MapDocumentV3; readonly left: number; readonly top: number }[], land: { readonly id: string; readonly title: string; readonly width: number; readonly height: number }): MapDocumentV3 {
  const [first] = parts, cells: Record<string, MapDocumentV3['cells'][string]> = {}, transitions: MapDocumentV3['transitions'][number][] = [], objects: MapDocumentV3['objects'][number][] = [], prefabs = new Map<string, MapDocumentV3['prefabs'][number]>();
  if (first === undefined) throw new Error('a land needs at least one part');
  parts.forEach(({ document, left, top }, part) => {
    for (const [key, cell] of Object.entries(document.cells)) { const [x, y] = key.split(',').map(Number) as [number, number]; cells[`${x + left},${y + top}`] = cell; }
    for (const step of document.transitions) transitions.push({ ...step, lowerTileX: step.lowerTileX + left, upperTileX: step.upperTileX + left, lowerTileY: step.lowerTileY + top, upperTileY: step.upperTileY + top });
    // The drafts of two zones know nothing of each other, so their things may have the same names.
    for (const object of document.objects) objects.push({ ...object, id: parts.length === 1 ? object.id : `p${part}-${object.id}`, tileX: object.tileX + left, tileY: object.tileY + top });
    for (const prefab of document.prefabs) { const own = prefabs.get(prefab.id); if (own !== undefined && own.revision !== prefab.revision) throw new Error(`two parts mean two things by ${prefab.id}`); prefabs.set(prefab.id, prefab); }
    if (document.landmarks.length + (document.scenery?.length ?? 0) > 0) throw new Error('landmarks and scenery of a part are not moved');
  });
  return { ...first.document, ...land, cells, transitions, objects, prefabs: [...prefabs.values()] };
}

export function landTerrain(document: MapDocumentV3, spaceId: number, registry: ContentRegistry): { readonly terrain: TerrainArray; readonly compiled: ReturnType<typeof compileMapDocument> } {
  const flat = terrainDocumentForMapV3(document), compiled = compileMapDocument(flat, runtimeTilesetResolver(registry.tilesets));
  return { compiled, terrain: { ...terrainArrayForMapDocument(flat, compiled, document), spaceId, version: document.revision,
    ...(runtimeTraversalPolicy(registry) === null ? {} : { traversalChannels: mapTraversalChannels(document, compiled) }) } };
}

/** What stands on a land and grows or is worked again: trees, stones, ores. Ids are the land's own (`landResourceId`). */
export interface LandThing { readonly id: number; readonly kind: string; readonly tileX: number; readonly tileY: number; readonly nodeClass?: string; readonly richness?: number }

const meta = (collision: CollisionMap): ChunkJson => json({
  ...(collision.traversalChannels === undefined ? {} : { hasTraversalChannels: true }), ...(collision.terrainMinimumElevation === undefined ? {} : { terrainMinimumElevation: collision.terrainMinimumElevation }),
  ...(collision.fixedTerrainPlane === undefined ? {} : { fixedTerrainPlane: collision.fixedTerrainPlane }), ...(collision.terrainTransitions === undefined ? {} : { terrainTransitions: [] }) });

export function landPublication(input: { readonly document: MapDocumentV3; readonly spaceId: number; readonly registry: ContentRegistry; readonly things?: readonly LandThing[]; readonly pictures?: readonly TerrainPicture[]; readonly options?: MaterializationOptions }):
MaterializedWorldChunks & { readonly fit: MapPictureFit; readonly terrain: TerrainArray } {
  const { document, spaceId, registry, things = [] } = input, { terrain, compiled } = landTerrain(document, spaceId, registry), { width, height } = compiled, length = width * height;
  const records: WorldChunkRecord[] = [], add = (kind: string, ordinal: number, tileX: number, tileY: number, value: unknown) => {
    records.push({ kind, ordinal, tileX: Math.max(0, Math.min(width - 1, Math.floor(tileX))), tileY: Math.max(0, Math.min(height - 1, Math.floor(tileY))), value: json(value) }); };
  const channels: Record<string, ChunkArray> = { ...worldChunkTerrainChannels(terrain, document, compiled) };
  terrain.terrainOverrides?.forEach((value, index) => { if (value !== null) add('terrainOverride', index, index % width, Math.floor(index / width), value); });
  terrain.terrainTransitions?.forEach((value, index) => add('transition', index, value.lowerTileX, value.lowerTileY, value));
  document.stairRuns?.forEach((value, index) => add('stairRun', index, value.x, value.y, value));
  for (const kind of ['objects', 'landmarks', 'scenery', 'anchors'] as const) document[kind]?.forEach((value, index) => add(kind, index, value.tileX, value.tileY, value));

  // What the client walks and sails by.
  const collisions: Record<string, ChunkJson> = {}, client = (medium: 'ground' | 'water'): CollisionMap => {
    const base = createClientCollisionMap(terrain, [], [], medium, [], new Set(), undefined, registry), obstacles = authoredMapObstacles(document, medium, registry).map(({ obstacle }) => obstacle);
    return { width, height, blocked: base.blocked, ...(base.elevations === undefined ? {} : { elevations: base.elevations }), ...(base.terrainPlaneBlocked === undefined ? {} : { terrainPlaneBlocked: base.terrainPlaneBlocked }),
      ...(base.terrainMinimumElevation === undefined ? {} : { terrainMinimumElevation: base.terrainMinimumElevation }), ...(base.horseJumpableTerrain === undefined ? {} : { horseJumpableTerrain: base.horseJumpableTerrain }),
      ...(base.terrainTransitions === undefined ? {} : { terrainTransitions: base.terrainTransitions }), obstacles: [...(base.obstacles ?? []), ...obstacles] };
  };
  // What the world walks and sails by.
  let minimumElevation = 0; for (const elevation of compiled.elevations) minimumElevation = Math.min(minimumElevation, elevation);
  const horse = cellFlagsWhere(length, (index) => survivalBiomeAllowsHorseJump(resolvedMapBiomeAt(document, index % width, Math.floor(index / width))));
  const traversal = terrain.traversalChannels === undefined ? {} : { traversalChannels: terrain.traversalChannels };
  const world: Record<'ground' | 'water', CollisionMap> = {
    ground: { ...traversal, width, height, blocked: compiled.blocked, elevations: compiled.elevations, terrainMinimumElevation: minimumElevation, terrainTransitions: compiled.transitions, terrainPlaneBlocked: compiledMapTerrainPlaneCollisionBytes(compiled),
      horseJumpableTerrain: horse, obstacles: authoredMapObstacles(document, 'ground', registry).map(({ obstacle }) => obstacle) },
    water: { ...traversal, width, height, blocked: cellFlagsWhere(length, (index) => compiled.surfaces[index] !== 'water'), horseJumpableTerrain: new Uint8Array(length), obstacles: authoredMapObstacles(document, 'water', registry).map(({ obstacle }) => obstacle) },
  };
  const clients = { clientGround: client('ground'), clientWater: client('water') };
  for (const [name, collision] of Object.entries(clients)) {
    channels[`${name}.blocked`] = Uint8Array.from(collision.blocked, Number);
    if (collision.elevations) channels[`${name}.elevations`] = Int16Array.from(collision.elevations);
    if (collision.terrainPlaneBlocked) channels[`${name}.terrainPlaneBlocked`] = Uint8Array.from(collision.terrainPlaneBlocked);
    if (collision.horseJumpableTerrain) channels[`${name}.horseJumpableTerrain`] = Uint8Array.from(collision.horseJumpableTerrain, Number);
    collision.obstacles?.forEach((value, index) => add(`${name}.obstacle`, index, value.left / TILE_SIZE_FIXED, value.top / TILE_SIZE_FIXED, value));
    collision.terrainTransitions?.forEach((value, index) => add(`${name}.transition`, index, value.lowerTileX, value.lowerTileY, value));
    collisions[name] = meta(collision);
  }
  channels['authority.ground.blocked'] = Uint8Array.from(world.ground.blocked, Number); channels['authority.ground.elevations'] = Int16Array.from(world.ground.elevations!);
  channels['authority.ground.terrainPlaneBlocked'] = Uint8Array.from(world.ground.terrainPlaneBlocked!); channels['authority.ground.horseJumpableTerrain'] = Uint8Array.from(horse, Number);
  channels['authority.water.blocked'] = Uint8Array.from(world.water.blocked, Number);
  const regions = document.combatRegions ?? [], policy = new CombatRegionPolicy(regions), numbers = new Map(regions.map(({ id }, index) => [id, index + 1])), combat = new Uint8Array(length);
  if (regions.some((region) => region.spaceId !== spaceId)) throw new Error('a combat region of another space');
  if (regions.length > 0) for (let index = 0; index < length; index += 1) { const region = policy.regionAt({ spaceId, tileX: index % width, tileY: Math.floor(index / width) }); if (region !== null) combat[index] = numbers.get(region.id)!; }
  channels['authority.combatRegion'] = combat;
  for (const medium of ['ground', 'water'] as const) authoredMapObstacles(document, medium, registry).forEach(({ sourceId, obstacle: { left, top, right, bottom } }, ordinal) =>
    add(`authority.${medium}.obstacle`, ordinal, left / TILE_SIZE_FIXED, top / TILE_SIZE_FIXED, { group: 'authored', ordinal, left, top, right, bottom, sourceId }));
  world.ground.terrainTransitions?.forEach((value, index) => add('authority.ground.transition', index, value.lowerTileX, value.lowerTileY, value));
  const resources: WorldChunkAuthorityResource[] = things.map(({ id, kind, tileX, tileY, nodeClass, richness }) => ({ id, kind, generatedTile: { tileX, tileY }, effectiveTile: { tileX, tileY }, suppressed: false,
    ...(nodeClass === undefined ? {} : { nodeClass }), ...(richness === undefined ? {} : { richness }) }));
  resources.forEach((value, index) => add('authority.resource', index, value.effectiveTile.tileX, value.effectiveTile.tileY, value));

  const terrainMeta: Record<string, unknown> = {};
  for (const field of ['seed', 'version', 'generator', 'defaultCliffFamily', 'defaultSurfaceFamily', 'cliffFamilyIds', 'projectionStyle', 'baseDatum', 'fixedTerrainPlane', 'raisedTerrainCollisionClassified'] as const) if (terrain[field] !== undefined) terrainMeta[field] = terrain[field];
  Object.assign(terrainMeta, { hasTraversalChannels: terrain.traversalChannels !== undefined, hasCellParts: terrain.cellParts !== undefined, hasTransitions: terrain.terrainTransitions !== undefined, hasOverrides: terrain.terrainOverrides !== undefined });
  const metadata: Record<string, ChunkJson> = {
    mediumSchema: WORLD_CHUNK_MEDIUM_SCHEMA, mediumPalette: json(WORLD_CHUNK_MEDIA), terrain: json(terrainMeta), collisions,
    authority: json({ schema: WORLD_CHUNK_AUTHORITY_SCHEMA, combatRegions: regions, generatedSuppressions: [], resources: digest(resources), resourcePlacements: digest([]), resourceGenerator: CHUNK_RESOURCE_GENERATOR,
      collisions: { ground: meta(world.ground), water: meta(world.water) } }),
    channels: json(Object.fromEntries(Object.entries(channels).map(([name, value]) => [name, { type: value instanceof Int16Array ? 'i16' : 'u8', planes: value.length / length }]))),
    surfacePalette: json(MAP_SURFACE_KINDS), featurePalette: json(MAP_FEATURE_KINDS), biomePalette: json(SURVIVAL_BIOMES), surfaceFamilyPalette: json(TERRAIN_SURFACE_FAMILY_IDS),
    document: json({ id: document.id, provenance: document.provenance, layers: document.layers, prefabs: document.prefabs, extent: mapRecordsExtent(document), generatedSuppressions: [], entityStates: document.entityStates, combatRegions: document.combatRegions, regions: document.regions, decks: document.decks }),
  };
  const row = { mapId: `land-${spaceId}`, revision: document.revision, documentJson: '', contentHash: worldChunkHash(new TextEncoder().encode(serializeMapDocumentV3(document))) };
  const bare = { terrain, document, channels, records, metadata, collisions: { ...clients, serverGround: world.ground, serverWater: world.water },
    authority: { composed: world, suppressedObstacleKeys: { ground: [], water: [] }, combatPolicy: policy, combatRegions: regions, generatedSuppressions: [], walkable: [], resources, resourcePlacements: [] } } satisfies WorldChunkSnapshot;
  const { snapshot, fit } = withMapPictures(bare, input.pictures ?? []);
  return { ...materializeWorldChunks(snapshot, row, registry, input.options), fit, terrain };
}
