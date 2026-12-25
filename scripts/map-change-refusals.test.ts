import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activeSurvivalLandmarks, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, mapStreetlampPlans, parseMapDocumentV3, STREETLAMP_ASSET, STREETLAMP_DEFINITION, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { onlySomebodyInTheWay, refusalWords, WORLD_ANCHOR_KINDS, WORLD_BEHAVIORS, WORLD_LIMITS, worldRefusals } from './map-change-refusals.js';
import { solidTiles } from './map-change-room.js';
import type { RowTables } from './map-change-rows.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), parse = (json: string): MapDocumentV3 => parseMapDocumentV3(json, landmarks);
const island = parse(JSON.stringify(createLiveIslandMapDocument())), solid = solidTiles(island);
/** Open ground with open ground around it, and a tile of the sea. */
const [x, y] = ((): readonly [number, number] => { for (let b = 380; b < 460; b += 1) for (let a = 380; a < 480; a += 1) if ([0, 1, 2, 3, 4].every(i => !solid(a + i, b))) return [a, b]; throw new Error('no open ground'); })();
const sea: readonly [number, number] = [2, 2];
interface Tree { readonly id: string; readonly originTileX: number; readonly originTileY: number; readonly tileX: number; readonly tileY: number }
const place = (id: string, from: readonly [number, number], to: readonly [number, number]): Tree => ({ id, originTileX: from[0], originTileY: from[1], tileX: to[0], tileY: to[1] });
const withTrees = (...resourcePlacements: readonly Tree[]): MapDocumentV3 => parse(JSON.stringify({ ...island, ...(resourcePlacements.length > 0 ? { resourcePlacements } : {}) }));
const row = (id: number, tileX: number, tileY: number, more: object = {}) => ({ id, kind: 'tree_spruce', definitionId: 'resource:tree_spruce', tileX, tileY, spaceId: 0, health: 3, depleted: false, growthStage: 3, ...more });
const ask = (live: MapDocumentV3, next: MapDocumentV3, tables: RowTables) => worldRefusals(live, JSON.stringify(createMapDocumentDelta(live, next)), tables, registry, parse);
const codes = (...input: Parameters<typeof ask>) => ask(...input).map(({ code }) => code);

describe('what the world would refuse', () => {
  it('is read from the way in steps, which does not hold up the clock of the world', () => {
    const publish = readFileSync(new URL('./willowharbour-village/publish.ts', import.meta.url), 'utf8');
    expect(publish).toContain('connection.procedures.publishLiveMapInSteps('); expect(publish).not.toContain('publishLiveMapWithChunks(');
    // A procedure puts words before the code, and the script looks for the code alone.
    expect(refusalWords(new Error('The module instance encountered a fatal error: map_resource_destination_blocked:1'))).toBe('map_resource_destination_blocked:1');
    expect(refusalWords('publish_timeout')).toBe('publish_timeout');
  });
  it('lets a tree step to open ground', () => {
    expect(codes(island, withTrees(place('7', [x, y], [x + 2, y])), { world_resource: [row(7, x, y)] })).toEqual([]);
  });

  it('finds a tree that would go back into the water, before the world does', () => {
    const live = withTrees(place('7', sea, [x, y]));
    expect(ask(live, island, { world_resource: [row(7, x, y)] })).toEqual([{ code: `map_resource_destination_blocked:${sea.join()}`, why: 'tree_spruce 7 would go to solid ground' }]);
  });

  it('finds a tree that would go where something stands, or where another one goes', () => {
    const code = `map_resource_destination_blocked:${x + 2},${y}`, next = withTrees(place('7', [x, y], [x + 2, y])), rows = [row(7, x, y)];
    expect(codes(island, next, { world_resource: rows, world_chest: [{ id: 1, tileX: x + 2, tileY: y, spaceId: 0 }] })).toEqual([code]);
    expect(codes(island, next, { world_resource: [...rows, row(8, x + 2, y)] })).toEqual([code]);
    // A tree that the new map hides is not in the way.
    expect(codes(island, { ...next, generatedSuppressions: [...next.generatedSuppressions, 'resource-8'].sort() }, { world_resource: [...rows, row(8, x + 2, y)] })).toEqual([]);
    expect(codes(island, withTrees(place('7', [x, y], [x + 2, y]), place('8', [x + 4, y], [x + 2, y])), { world_resource: [...rows, row(8, x + 4, y)] })).toEqual([code]);
  });

  it('tells somebody on their way from everything that stays', () => {
    const next = withTrees(place('7', [x, y], [x + 2, y])), half = TILE_SIZE_FIXED / 2, person = { x: (x + 2) * TILE_SIZE_FIXED + half, y: y * TILE_SIZE_FIXED + half, spaceId: 0 };
    const found = ask(island, next, { world_resource: [row(7, x, y)], player_position: [person] }), refusal = `map_resource_destination_blocked:${x + 2},${y}`;
    expect(found).toEqual([{ code: refusal, why: 'somebody stands where tree_spruce 7 should go', person: true }]);
    expect(onlySomebodyInTheWay(refusal, found)).toBe(true);
    // They may have walked on since.
    expect(onlySomebodyInTheWay(refusal, [])).toBe(true);
    expect(onlySomebodyInTheWay(refusal, [...found, { code: refusal, why: 'solid ground' }])).toBe(false);
    expect(onlySomebodyInTheWay('map_resource_position_conflict', [])).toBe(false);
  });

  it('asks the plans of the world for every tree the map moves', () => {
    const next = withTrees(place('7', [x, y], [x + 2, y]));
    expect(codes(island, next, { world_resource: [] })).toEqual(['map_resource_not_movable']);
    expect(codes(island, next, { world_resource: [row(7, x + 1, y)] })).toEqual(['map_resource_origin_conflict']);
    expect(codes(next, withTrees(place('7', [x, y], [x + 3, y])), { world_resource: [row(7, x, y)] })).toEqual(['map_resource_position_conflict']);
  });

  it('asks for the anchors, and for the number of a street lamp', () => {
    const anchored = parse(JSON.stringify({ ...island, anchors: [...island.anchors, { id: 'way', kind: 'portal', tileX: x, tileY: y, elevation: 0, label: 'Way' }] }));
    expect(codes(island, anchored, {})).toEqual(['live_map_anchor_kind_not_bound']);
    // A street lamp of the map becomes a row of the world, with a number that belongs to its tile.
    const prefab = { schemaVersion: 2, kind: 'map_prefab', id: 'lamp', title: 'Lamp', width: 1, height: 3, tileSize: 16, pivot: { tileX: 0, tileY: 2 }, revision: 1, assetRegistryRevision: 'test', collection: null, tags: [], behaviors: [{ kind: 'static' }], cells: [],
      placements: [{ id: 'visual', assetId: 1, assetName: STREETLAMP_ASSET, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 2, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }] };
    const lit = parse(JSON.stringify({ ...island, prefabs: [prefab], objects: [{ id: 'town-lamp', prefabId: 'lamp', prefabRevision: 1, tileX: 120, tileY: 400, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }] })), id = String(mapStreetlampPlans(lit)[0]!.id);
    const holds = (definitionId: string): RowTables => ({ world_placeable: [{ id, definitionId, tileX: 120, tileY: 400, spaceId: 0 }] });
    expect(codes(island, lit, holds('object:chest'))).toEqual(['streetlamp_identity_conflict']); expect(codes(island, lit, holds(STREETLAMP_DEFINITION))).toEqual([]);
  });

  it('knows the limits the world has today', () => {
    const world = readFileSync(new URL('../packages/world/src/index.ts', import.meta.url), 'utf8');
    for (const [name, most] of Object.entries(WORLD_LIMITS)) expect(world).toContain(`const ${name} = ${most.toLocaleString('en-US').replaceAll(',', '_')};`);
    const set = (name: string) => [...(new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]\\)`, 'u').exec(world)?.[1] ?? '').matchAll(/'([^']+)'/gu)].map(([, word]) => word);
    expect(set('LIVE_MAP_ANNOTATION_ANCHOR_KINDS')).toEqual([...WORLD_ANCHOR_KINDS]); expect(set('LIVE_MAP_ALLOWED_BEHAVIORS')).toEqual([...WORLD_BEHAVIORS]);
  });
});
