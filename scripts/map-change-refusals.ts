/**
 * What the world itself would say no to when it takes a map (`preparedLiveMapPublication` and `commitLiveMapSnapshot` in packages/world), asked before
 * anything is sent. The world runs these checks inside its own transaction, so without this a dry run is happy with a map that the world then refuses.
 * What a map takes from players is asked elsewhere, by the rule both share (map-change-rows.ts).
 *   npx tsx scripts/map-change-refusals.ts --before live-state.json --delta candidate-delta.json --rows rows.json --out refusals.json
 *
 * Only the world can see: whether the map, the content or the chunks changed in the same second, who may publish, the bytes of the chunks it has
 * stored, and somebody who steps onto the new place of a tree at that very moment.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  activeSurvivalLandmarks, bootstrapContentRegistry, buildContentRegistry, isAuthoredHearthResourceSiteId, isPlantedFruitTreeId, LIVE_ISLAND_MAP_ID, mapDocumentUsesSurvivalIslandBase, mapStreetlampPlans, parseMapDocumentV3, runtimeResourceDefinition, STREETLAMP_DEFINITION,
  SURVIVAL_WORLD_SEED, SURVIVAL_WORLD_SIZE, SURVIVAL_WORLD_VERSION, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3,
} from '../packages/sim/src/index.js';
import { planLiveMapEntityStates, type EditableResourceRow } from '../packages/world/src/live-map-entity-state.js';
import { prepareLiveMapPublication } from '../packages/world/src/live-map-publication.js';
import { planLiveMapResourceMoves, type ResourcePlacementRow } from '../packages/world/src/live-map-resource-placement.js';
import { validateLiveMapShape } from '../packages/world/src/live-map-shape.js';
import { solidTiles, takenTiles } from './map-change-room.js';
import type { RowTables } from './map-change-rows.js';

/** The limits of packages/world/src/index.ts, which no script can import; the test beside this file compares them. */
export const WORLD_LIMITS = { LIVE_MAP_MAX_PREFABS: 2_048, LIVE_MAP_MAX_OBJECTS: 50_000, LIVE_MAP_MAX_OVERRIDES: 250_000, LIVE_MAP_MAX_ANCHORS: 4_096 } as const;
export const WORLD_ANCHOR_KINDS: ReadonlySet<string> = new Set(['poi', 'label']);
export const WORLD_BEHAVIORS: ReadonlySet<string> = new Set(['gate:world.gate', 'farm_zone:world.farm-zone', 'resource:resource.tree', 'resource:resource.crop', 'placeable:world.placeable', 'surface:world.surface']);

/** `code` is what the world answers. `person`: only somebody standing there is in the way, who will walk on. */
export interface WorldRefusal { readonly code: string; readonly why: string; readonly person?: true }
const codeOf = (error: unknown): string => error instanceof Error ? error.message : String(error);
/** What the world answered. A procedure puts words of its own before the code. */
export const refusalWords = (error: unknown): string => codeOf(error).replace(/^The module instance encountered a fatal error: /u, '');
type Row = Readonly<Record<string, unknown>>;
type Tree = ResourcePlacementRow & EditableResourceRow;

function documentRefusals(map: MapDocumentV3): WorldRefusal[] {
  const found: WorldRefusal[] = [], say = (code: string, why: string) => { found.push({ code, why }); };
  if (map.id !== LIVE_ISLAND_MAP_ID) say('chunk_shadow_space_not_supported', `it is the map ${map.id}`);
  if (map.width !== SURVIVAL_WORLD_SIZE || map.height !== SURVIVAL_WORLD_SIZE || !mapDocumentUsesSurvivalIslandBase(map) || map.provenance.generatorSeed !== SURVIVAL_WORLD_SEED || map.provenance.generatorVersion !== SURVIVAL_WORLD_VERSION) say('live_island_base_mismatch', 'it is not the island of this world');
  if (map.combatRegions?.some(({ spaceId }) => spaceId !== TOPSIDE_SPACE_ID)) say('live_map_region_space_mismatch', 'a region lies in another space');
  for (const [what, count, most] of [['prefabs', map.prefabs.length, WORLD_LIMITS.LIVE_MAP_MAX_PREFABS], ['things', map.objects.length + map.landmarks.length, WORLD_LIMITS.LIVE_MAP_MAX_OBJECTS],
    ['tiles', Object.keys(map.cells).length, WORLD_LIMITS.LIVE_MAP_MAX_OVERRIDES], ['anchors', map.anchors.length, WORLD_LIMITS.LIVE_MAP_MAX_ANCHORS]] as const) if (count > most) say('live_map_content_limit', `${count} ${what}, and the world takes ${most}`);
  try { validateLiveMapShape(map); } catch (error) { say('invalid_live_map_document', codeOf(error)); }
  for (const { id, kind } of map.anchors) if (!WORLD_ANCHOR_KINDS.has(kind)) say('live_map_anchor_kind_not_bound', `the anchor ${id} is a ${kind}`);
  for (const { id, behaviors } of map.prefabs) for (const { kind, archetype } of behaviors) if (!(kind === 'static' && archetype === undefined) && !WORLD_BEHAVIORS.has(`${kind}:${archetype ?? ''}`)) say('live_map_behavior_not_allowed', `the prefab ${id} is a ${kind}:${archetype ?? ''}`);
  return found;
}

function treeRefusals(live: MapDocumentV3, next: MapDocumentV3, tables: RowTables, registry: ContentRegistry): WorldRefusal[] {
  const rows = new Map((tables.world_resource ?? []).map(row => [String(row.id), row as Row]));
  const find = (id: bigint): Tree | null => { const row = rows.get(String(id)); return row === undefined ? null : { id, kind: String(row.kind), tileX: Number(row.tileX), tileY: Number(row.tileY), spaceId: Number(row.spaceId ?? 0), health: Number(row.health), depleted: Boolean(row.depleted), growthStage: Number(row.growthStage) }; };
  const definition = (row: { readonly id: bigint }) => { const tree = find(row.id); return tree === null ? null : runtimeResourceDefinition(registry, tree) ?? null; };
  try { planLiveMapEntityStates(live, next, find, definition); } catch (error) { return [{ code: codeOf(error), why: 'the state of a tree or a rock on the map' }]; }
  let moves: ReturnType<typeof planLiveMapResourceMoves>;
  try {
    moves = planLiveMapResourceMoves(live, next, find, row => definition(row)?.visual.kind === 'tree' && !isAuthoredHearthResourceSiteId(registry, row.id),
      (row, kind) => !isPlantedFruitTreeId(row.id) && runtimeResourceDefinition(registry, kind)?.visual.kind === 'tree');
  } catch (error) { return [{ code: codeOf(error), why: 'the place of a tree on the map' }]; }
  const shifted = moves.filter(({ id, tileX, tileY }) => { const tree = find(id)!; return tree.tileX !== tileX || tree.tileY !== tileY; }); if (shifted.length === 0) return [];
  // The world leaves out every tree that moves, and those the new map hides.
  const hidden = next.generatedSuppressions.flatMap(name => name.startsWith('resource-') ? [name.slice('resource-'.length)] : []), without = new Set([...shifted.map(({ id }) => String(id)), ...hidden]);
  const people = tables.player_position ?? [], things = takenTiles({ ...tables, player_position: [], player_spawn: [], memory_mark: [], rogue_run_member: [] }, without), standing = takenTiles({ player_position: people }), solid = solidTiles(next), goals = new Set<string>();
  return shifted.flatMap(({ id, tileX, tileY }): WorldRefusal[] => {
    const at = `${tileX},${tileY}`, code = `map_resource_destination_blocked:${at}`, tree = `${find(id)!.kind} ${id}`, twice = goals.has(at); goals.add(at);
    if (solid(tileX, tileY)) return [{ code, why: `${tree} would go to solid ground` }];
    if (twice) return [{ code, why: `${tree} and another tree would go to the same tile` }];
    if (things.has(at)) return [{ code, why: `${tree} would go where something stands` }];
    return standing.has(at) ? [{ code, why: `somebody stands where ${tree} should go`, person: true }] : [];
  });
}

function lampRefusals(next: MapDocumentV3, tables: RowTables): WorldRefusal[] {
  const things = new Map((tables.world_placeable ?? []).map(row => [String(row.id), String((row as Row).definitionId ?? '')]));
  try { return mapStreetlampPlans(next).flatMap(({ id }) => { const there = things.get(String(id)); return there === undefined || there === STREETLAMP_DEFINITION ? [] : [{ code: 'streetlamp_identity_conflict', why: `${there} has the number of a street lamp` }]; }); }
  catch (error) { return [{ code: codeOf(error), why: 'a street lamp on the map' }]; }
}

/** Everything the world would refuse about this map, with the rows of now. `delta` is what is sent, `validate` the parser of the map. */
export function worldRefusals(live: MapDocumentV3, delta: string, tables: RowTables, registry: ContentRegistry, validate: (json: string) => MapDocumentV3): readonly WorldRefusal[] {
  let next: MapDocumentV3 | null;
  try { next = prepareLiveMapPublication(delta, 1, 'dry-run', () => ({ revision: 1, clientMutationId: '', document: live }), validate); } catch (error) { return [{ code: codeOf(error), why: 'the change itself' }]; }
  if (next === null) return [];
  return [...documentRefusals(next), ...treeRefusals(live, next, tables, registry), ...lampRefusals(next, tables)];
}
/** Is another try worth it? Only when nothing but somebody on their way is behind the answer of the world. */
export const onlySomebodyInTheWay = (refusal: string, found: readonly WorldRefusal[]): boolean => refusal.includes('map_resource_destination_blocked') && found.every(({ person }) => person === true);

function main(argv: readonly string[]): void {
  const file = (name: string) => { const at = argv.indexOf(`--${name}`), value = argv[at + 1]; if (at < 0 || value === undefined) throw new Error(`--${name} is missing`); return value; }, text = (name: string) => readFileSync(file(name), 'utf8');
  const state = JSON.parse(text('before')) as { mapRow: { documentJson: string }; contentRows: ContentDefinitionRow[] | null }, registry = state.contentRows === null ? bootstrapContentRegistry() : buildContentRegistry([...state.contentRows]).registry;
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), parse = (json: string) => parseMapDocumentV3(json, landmarks);
  writeFileSync(file('out'), JSON.stringify(worldRefusals(parse(state.mapRow.documentJson), text('delta'), (JSON.parse(text('rows')) as { tables: RowTables }).tables, registry, parse)));
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
