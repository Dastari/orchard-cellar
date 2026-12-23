import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { activeSurvivalLandmarks, bootstrapContentRegistry, createEmptyMapDocument, generateSurvivalLandmarkDecorations, mapDocumentSemanticHash, migrateMapDocumentV2, normalizeMapDocumentV3, objectBounds, resolvedMapBiomeAt, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type MapDocumentV3, type MapPrefabDocumentV2 } from '../packages/sim/src/index.js';
import { chunkMapRecordsReach } from '../packages/engine/src/chunk-map-records.js';
import { planLiveMapResourceMoves } from '../packages/world/src/live-map-resource-placement.js';
import { key } from './main-island/ground.js';
import { buildPlace, type PlaceChange, type PlaceFacts } from './main-island/places.js';
import { solidTiles } from './map-change-room.js';
import { rowsUnderMapChange, type Row, type RowTables } from './map-change-rows.js';

const folder = new URL('./main-island/places/', import.meta.url), PLACES = readdirSync(folder).filter(file => file.endsWith('.json')).map(file => JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as PlaceFacts);
/** Grass with the camps of today on it, and one wild tree that an earlier map has already moved. */
function today(): MapDocumentV3 {
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'live-island', title: 'Places', width: 620, height: 620 }));
  const landmarks = generateSurvivalLandmarkDecorations(activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID)).map(({ id, kind, tileX, tileY, groupId, layer }) => ({ id: `landmark-${id}`, sourceDecorationId: id, groupId, groupLabel: groupId, kind, tileX, tileY, elevation: 0, layer: layer ?? ('objects' as const), variant: 0, animationOffset: 0, quarterTurns: 0 as const, flipX: false, enabled: true }));
  return normalizeMapDocumentV3({ ...empty, landmarks, generatedSuppressions: ['resource-9'], resourcePlacements: [{ id: '1', originTileX: 300, originTileY: 300, tileX: 334, tileY: 361 }] });
}

describe.each(PLACES)('$label', facts => {
  const before = today(), [minX, minY, maxX, maxY] = facts.window, middle = [Math.floor((minX + maxX) / 2), Math.floor((minY + maxY) / 2)] as const;
  // A wood as dense as the real one, some loose stones, and in the middle of it a player's chest.
  const kinds = ['tree_oak', 'tree_acacia', 'tree_birch'], world_resource: Row[] = [{ id: 1, kind: 'tree_oak', tileX: 334, tileY: 361, growthStage: 3, health: 2 }];
  for (let y = minY; y <= maxY; y += 4) for (let x = minX + (y >> 2) % 3; x <= maxX; x += 6) world_resource.push({ id: 100 + world_resource.length, kind: kinds[world_resource.length % 3]!, tileX: x, tileY: y, growthStage: world_resource.length % 4, health: 1 + world_resource.length % 2 });
  world_resource.push({ id: 50, kind: 'loose_stone', tileX: middle[0] + 1, tileY: maxY }, { id: 51, kind: 'ore_copper', tileX: minX, tileY: maxY }, { id: 52, kind: 'tree_oak', tileX: maxX + 3, tileY: minY });
  const tables: RowTables = { world_resource, world_chest: [{ id: 9, tileX: 347, tileY: 355 }] }, art = [...new Set(facts.things.map(thing => thing.art))].map((name, index) => ({ assetId: index + 1, name }));
  let change: PlaceChange; beforeAll(() => { change = buildPlace(before, facts, tables, art, 'art'); }, 120_000);

  it('leaves no fault in the ground, and the ground rules allow the way there and back', () => {
    expect(surveyMapDocument(change.document, { minX: minX - 12, minY: minY - 12, maxX: maxX + 12, maxY: maxY + 12 }).map(({ kind, detail, tiles }) => `${kind} ${detail} ${tiles.join(' ')}`)).toEqual([]);
    expect([terrainPlacementRefusal(before, change.document), terrainPlacementRefusal(change.document, before)]).toEqual([null, null]);
  }, 60_000);

  it('moves every tree out of the clearing and hides loose stones, and an undo brings each one back as it was', () => {
    const rows = new Map(world_resource.map(row => [BigInt(Number(row.id)), { id: BigInt(Number(row.id)), tileX: Number(row.tileX), tileY: Number(row.tileY), spaceId: 0, kind: String(row.kind) }])), start = JSON.stringify([...rows.values()].map(row => [Number(row.id), row.tileX, row.tileY]));
    const publish = (from: MapDocumentV3, to: MapDocumentV3) => { for (const { id, tileX, tileY } of planLiveMapResourceMoves(from, to, find => rows.get(find) ?? null, row => (row as unknown as Row).kind!.toString().startsWith('tree_'))) rows.set(id, { ...rows.get(id)!, tileX, tileY }); };
    publish(before, change.document); expect(change.moved.length).toBeGreaterThan(20);
    const solid = solidTiles(change.document), wood = new Set(facts.wood.flatMap(([y, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => key(from + i, y)))), drawn = new Set(facts.trees.map(([, , x, y]) => key(x, y))), places = [...rows.values()].map(row => key(row.tileX, row.tileY));
    expect(new Set(places).size).toBe(places.length);
    for (const row of rows.values()) if (row.kind.startsWith('tree_') && row.tileX >= minX && row.tileX <= maxX && row.tileY >= minY && row.tileY <= maxY) { expect(wood.has(key(row.tileX, row.tileY)) || drawn.has(key(row.tileX, row.tileY)), key(row.tileX, row.tileY)).toBe(true); expect(solid(row.tileX, row.tileY)).toBe(false); }
    expect(change.document.generatedSuppressions).toEqual(['resource-50', 'resource-9']); expect(rows.get(52n)).toMatchObject({ tileX: maxX + 3, tileY: minY });
    expect(change.document.resourcePlacements?.find(({ id }) => id === '1')).toMatchObject({ originTileX: 300, originTileY: 300 });
    publish(change.document, before); expect(JSON.stringify([...rows.values()].map(row => [Number(row.id), row.tileX, row.tileY]))).toBe(start);
  }, 60_000);

  it('buries nothing of a player and can be built once only', () => {
    const { rows } = rowsUnderMapChange(before, change.document, { world_chest: tables.world_chest! }, { minX: 224, minY: 224, maxX: 607, maxY: 607 }, [386, 400]); expect(rows.map(({ fate }) => fate)).toEqual(['stays']);
    expect(() => buildPlace(change.document, facts, tables, art, 'art')).toThrow('already built');
    expect(mapDocumentSemanticHash(change.document)).not.toBe(mapDocumentSemanticHash(before));
  }, 60_000);

  it('stands every thing on ground that carries it, and says where people are stopped', () => {
    for (const { art: name, at: [x, y], ground = false, open = false } of facts.things) {
      expect(ground || open || objectBounds(name) !== null, name).toBe(true);
      expect(['water', 'freshwater', 'waterfall'], `${name} at ${x},${y}`).not.toContain(resolvedMapBiomeAt(change.document, x, y));
    }
    const enabled = new Map(change.document.landmarks.map(landmark => [landmark.sourceDecorationId, landmark]));
    for (const id of facts.landmarksGone) expect(enabled.get(id)?.enabled).toBe(false);
    for (const [id, tileX, tileY] of facts.landmarksMoved) expect(enabled.get(id)).toMatchObject({ enabled: true, tileX, tileY });
  });
});

// One light that hangs higher or shines further than the window margin allows stops every later map of the world, not only this one.
it('has no light that reaches past the edge of the ground a player has loaded', () => {
  const tower = { pivot: { tileX: 0, tileY: 0 }, placements: [{ tileX: 6, tileY: 0 }] } as unknown as MapPrefabDocumentV2, { prefabTiles, fits } = chunkMapRecordsReach([tower], bootstrapContentRegistry(), 4);
  expect(prefabTiles).toBe(13); expect(fits).toBe(true);
});
