import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { activeSurvivalLandmarks, authoredMapObstacles, bootstrapContentRegistry, createEmptyMapDocument, generateSurvivalLandmarkDecorations, mapDocumentSemanticHash, migrateMapDocumentV2, normalizeMapDocumentV3, objectBounds, resolvedMapBiomeAt, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type MapDocumentV3, type MapPrefabDocumentV2 } from '../packages/sim/src/index.js';
import { chunkMapRecordsReach } from '../packages/engine/src/chunk-map-records.js';
import { planLiveMapResourceMoves } from '../packages/world/src/live-map-resource-placement.js';
import { questContentGoals } from '../packages/sim/src/content/quest-definition.js';
import { key } from './main-island/ground.js';
import { buildPlace, closedTiles, wheelMarks, type PlaceChange, type PlaceFacts } from './main-island/places.js';
import { solidTiles } from './map-change-room.js';
import { rowsUnderMapChange, type Row, type RowTables } from './map-change-rows.js';

const folder = new URL('./main-island/places/', import.meta.url), PLACES = readdirSync(folder).filter(file => file.endsWith('.json')).map(file => JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as PlaceFacts);
/** Grass with the camps of today on it, and one wild tree that an earlier map has already moved. */
function today(): MapDocumentV3 {
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'live-island', title: 'Places', width: 620, height: 620 }));
  const cells: Record<string, MapDocumentV3['cells'][string]> = { ...empty.cells };
  // Give Fin's lake freshwater matching the live island shoreline so the pier, quay edges and moored vessels sit over real water.
  const finLake: readonly (readonly [number, number, number])[] = [
    [306, 412, 425], [307, 411, 425], [308, 409, 426], [309, 409, 426], [310, 408, 426], [311, 407, 426],
    [312, 407, 427], [313, 407, 427], [314, 407, 427], [315, 407, 428], [316, 407, 428], [317, 407, 428],
    [318, 407, 427], [319, 407, 427], [320, 408, 427], [321, 408, 426], [322, 409, 426], [323, 409, 425],
    [324, 410, 424], [325, 411, 422], [326, 412, 422], [327, 415, 421], [328, 418, 421], [329, 415, 421],
    [330, 414, 421], [331, 414, 421], [332, 416, 421], [333, 415, 419], [334, 415, 418],
  ];
  for (const [y, left, right] of finLake) {
    for (let x = left; x <= right; x += 1) cells[key(x, y)] = { surface: 'water', biome: 'freshwater', elevation: 0 };
  }
  const landmarks = generateSurvivalLandmarkDecorations(activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID)).map(({ id, kind, tileX, tileY, groupId, layer }) => ({ id: `landmark-${id}`, sourceDecorationId: id, groupId, groupLabel: groupId, kind, tileX, tileY, elevation: 0, layer: layer ?? ('objects' as const), variant: 0, animationOffset: 0, quarterTurns: 0 as const, flipX: false, enabled: true }));
  return normalizeMapDocumentV3({ ...empty, cells, landmarks, generatedSuppressions: ['resource-9'], resourcePlacements: [{ id: '1', originTileX: 300, originTileY: 300, tileX: 334, tileY: 361 }] });
}

describe.each(PLACES)('$label', facts => {
  const before = today(), [minX, minY, maxX, maxY] = facts.window, middle = [Math.floor((minX + maxX) / 2), Math.floor((minY + maxY) / 2)] as const;
  // A wood as dense as the real one, some loose stones, and in the middle of it a player's chest.
  const kinds = ['tree_oak', 'tree_acacia', 'tree_birch'], world_resource: Row[] = [{ id: 1, kind: 'tree_oak', tileX: 334, tileY: 361, growthStage: 3, health: 2 }];
  for (let y = minY; y <= maxY; y += 4) for (let x = minX + (y >> 2) % 3; x <= maxX; x += 6) world_resource.push({ id: 100 + world_resource.length, kind: kinds[world_resource.length % 3]!, tileX: x, tileY: y, growthStage: world_resource.length % 4, health: 1 + world_resource.length % 2 });
  world_resource.push({ id: 50, kind: 'loose_stone', tileX: middle[0] + 1, tileY: maxY }, { id: 51, kind: 'ore_copper', tileX: minX, tileY: maxY }, { id: 52, kind: 'tree_oak', tileX: maxX + 3, tileY: minY });
  const tables: RowTables = { world_resource, world_chest: [{ id: 9, tileX: 347, tileY: 355 }] }, art = [...new Set([...facts.things.map(thing => thing.art), 'tile_village_quay_cap', 'tile_village_quay_front', 'tile_village_ruts'])].map((name, index) => ({ assetId: index + 1, name }));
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

  it('hides a branch that falls under a new thing, also in the wood', () => {
    const wood = new Set(facts.wood.flatMap(([y, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => key(from + i, y)))), solid = solidTiles(change.document);
    const under = facts.things.map(({ at }) => at).find(([x, y]) => wood.has(key(x, y)) && solid(x, y)); if (under === undefined) return;
    expect(buildPlace(before, facts, { ...tables, world_resource: [...world_resource, { id: 60, kind: 'fallen_branch', tileX: under[0], tileY: under[1] }] }, art, 'art').hidden).toContain('resource-60');
  }, 60_000);

  it('leaves a tree alone that an earlier map hid', () => {
    const { id } = change.moved[0]!, again = buildPlace({ ...before, generatedSuppressions: [...before.generatedSuppressions, `resource-${id}`] }, facts, tables, art, 'art');
    expect(again.moved.length).toBeGreaterThan(20); expect(again.moved.map(tree => tree.id)).not.toContain(id);
  });

  it('plants no tree where an archery target stands, whose foot is on the lower edge of its tile', () => {
    const goal = change.moved.find(({ to: [x, y] }) => facts.trees.some(tree => tree[2] === x && tree[3] === y))!.to, target = { id: 7, x: (goal[0] + 0.5) * 256, y: (goal[1] + 1) * 256, spaceId: 0 };
    expect(buildPlace(before, facts, { ...tables, world_combat_target: [target] }, art, 'art').moved.map(({ to }) => key(...to))).not.toContain(key(...goal));
  }, 60_000);

  it('cuts off no free ground: every shelf has its way up, and nothing stands before a stair', () => {
    const box = { minX: minX - 8, minY: minY - 8, maxX: maxX + 8, maxY: maxY + 8 }, solid = solidTiles(change.document), closed = closedTiles(facts), ground: Row[] = [];
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) if (!solid(x, y) && !closed.has(key(x, y))) ground.push({ id: y * 1000 + x, tileX: x, tileY: y });
    expect(rowsUnderMapChange(before, change.document, { world_chest: ground }, box, [minX - 6, maxY + 6]).rows.filter(({ fate }) => fate !== 'stays').map(({ tileX, tileY }) => key(tileX, tileY))).toEqual([]);
  }, 60_000);

  it('builds over no fishing pool of a quest: it lies in open water, with a free tile to fish from', () => {
    for (const quest of bootstrapContentRegistry().quests.values()) for (const { goal } of questContentGoals(quest)) {
      const own = goal.kind === 'statistic' ? goal.ownResource : undefined;
      if (own?.resourceKind !== 'fish_pool' || own.spaceId !== TOPSIDE_SPACE_ID || own.tileX < minX || own.tileX > maxX || own.tileY < minY || own.tileY > maxY) continue;
      const wet = (x: number, y: number) => ['water', 'freshwater'].includes(String(resolvedMapBiomeAt(change.document, x, y)));
      expect(wet(own.tileX, own.tileY), quest.id).toBe(true);
      expect([[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => !wet(own.tileX + dx!, own.tileY + dy!) && !solidTiles(change.document)(own.tileX + dx!, own.tileY + dy!)), quest.id).toBe(true);
    }
  });

  it('lets a brook run on under its planks: water in every row beside them, and no bank across it', () => {
    for (const [y, from, to] of facts.planks) for (let x = from; x <= to; x += 1) {
      expect([y - 1, y, y + 1].map(row => resolvedMapBiomeAt(change.document, x, row)), `${x},${y}`).toEqual(['freshwater', 'paving', 'freshwater']);
      expect(solidTiles(change.document)(x, y)).toBe(false);
      for (const row of [y - 1, y, y + 1]) expect(change.document.cells[key(x, row)]?.parts, `${x},${row}`).toEqual([{ slot: 'water', exact: { frame: x === from ? 3 : x === to ? 5 : 4 } }]);
    }
  });

  it('stands every thing on ground that carries it, and says where people are stopped', () => {
    const waterBiomes = ['water', 'freshwater', 'waterfall'];
    for (const { art: name, at: [x, y], ground = false, open = false, water = false } of facts.things) {
      expect(ground || open || objectBounds(name) !== null, name).toBe(true);
      if (water) expect(waterBiomes, `${name} at ${x},${y}`).toContain(resolvedMapBiomeAt(change.document, x, y));
      else expect(waterBiomes, `${name} at ${x},${y}`).not.toContain(resolvedMapBiomeAt(change.document, x, y));
    }
    for (const [y, from, to] of facts.deck ?? []) for (let x = from; x <= to; x += 1) {
      expect(resolvedMapBiomeAt(change.document, x, y), `deck ${x},${y}`).toBe('paving');
      expect(change.document.cells[key(x, y)]?.parts, `deck ${x},${y}`).toEqual([{ slot: 'surface', family: 'village_deck' }]);
    }
    const waterBlockers = facts.things.filter(({ art: name }) => objectBounds(name)?.water === true);
    if (waterBlockers.length > 0) {
      const waterObstacles = authoredMapObstacles(change.document, 'water');
      expect(waterObstacles.length).toBeGreaterThanOrEqual(waterBlockers.length);
    }
    const enabled = new Map(change.document.landmarks.map(landmark => [landmark.sourceDecorationId, landmark]));
    for (const id of facts.landmarksGone) expect(enabled.get(id)?.enabled).toBe(false);
    for (const [id, tileX, tileY] of facts.landmarksMoved) expect(enabled.get(id)).toMatchObject({ enabled: true, tileX, tileY });
  });

  it('shows the marks of two wheels on bare earth all along its cart ways, joined up tile by tile', () => {
    const marks = change.document.objects.filter(({ id }) => id.startsWith(`isle-${facts.id}-ruts-`)), masks = wheelMarks(facts.tracks ?? []);
    expect(new Map(marks.map(({ tileX, tileY, prefabId, layer }) => [key(tileX, tileY), `${layer} ${prefabId}`]))).toEqual(new Map([...masks].map(([at, mask]) => [at, `ground village-tile-ruts-mask-${mask}`])));
    for (const { tileX, tileY } of marks) expect(change.document.cells[key(tileX, tileY)]?.surface, `${tileX},${tileY}`).toBe('dirt');
    for (const corners of (facts.tracks ?? []).slice(0, 1)) {
      const elsewhere = { ...facts, tracks: [corners.map(([x, y]) => [x - 8, y] as const)] };
      expect(() => buildPlace(before, elsewhere, tables, art, 'art')).toThrow('no bare earth under the wheel marks');
    }
  }, 60_000);

  it('takes the bushes and the tall grass that would stand on its paths, and leaves those further off', () => {
    const [y, from] = facts.paths[Math.floor(facts.paths.length / 2)]!, prefab = { ...change.document.prefabs[0]!, id: 'hide-bush', title: 'prop_hide_bush', placements: change.document.prefabs[0]!.placements.slice(0, 1).map(placement => ({ ...placement, assetName: 'prop_hide_bush' })) };
    const bush = (id: string, tileX: number, tileY: number) => ({ id, prefabId: 'hide-bush', prefabRevision: prefab.revision, tileX, tileY, elevation: 0, layer: 'objects' as const, quarterTurns: 0 as const, flipX: false, enabled: true });
    const grown = { ...before, prefabs: [...before.prefabs, prefab], objects: [...before.objects, bush('bush-on-the-way', from, y), bush('bush-far-off', minX - 9, minY - 9)] };
    expect(buildPlace(grown, facts, tables, art, 'art').document.objects.filter(({ id }) => id.startsWith('bush-')).map(({ id }) => id)).toEqual(['bush-far-off']);
  }, 60_000);
});

it('keeps each wheel of a cart on its side of the way through every bend', () => {
  // East, then south, then west: the outer wheel goes the long way round.
  expect([...wheelMarks([[[0, 0], [2, 0], [2, 2], [0, 2]]])].sort()).toEqual([['0,0', 2], ['0,1', 2], ['0,2', 2], ['0,3', 2], ['1,0', 10], ['1,1', 10], ['1,2', 10], ['1,3', 10], ['2,0', 10], ['2,1', 12], ['2,2', 9], ['2,3', 10], ['3,0', 12], ['3,1', 5], ['3,2', 5], ['3,3', 9]]);
});

// One light that hangs higher or shines further than the window margin allows stops every later map of the world, not only this one.
it('has no light that reaches past the edge of the ground a player has loaded', () => {
  const tower = { pivot: { tileX: 0, tileY: 0 }, placements: [{ tileX: 6, tileY: 0 }] } as unknown as MapPrefabDocumentV2, { prefabTiles, fits } = chunkMapRecordsReach([tower], bootstrapContentRegistry(), 4);
  expect(prefabTiles).toBe(13); expect(fits).toBe(true);
});
