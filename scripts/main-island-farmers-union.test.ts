import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry,
  createLiveIslandMapDocument, createMapDocumentDelta, isClockLampAsset,
  mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal,
  TOPSIDE_SPACE_ID,
} from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import {
  buildFarmersUnion, FARMERS_UNION_DOOR, FARMERS_UNION_DOORSTEP, FARMERS_UNION_FRAME,
  FARMERS_UNION_GARDEN_GATE, FARMERS_UNION_GATEWAY, FARMERS_UNION_GOALS,
  FARMERS_UNION_PIECES, FARMERS_UNION_WEIGHBRIDGE, inUnionBuiltSite,
  trialGardenFenceCells,
} from './main-island/farmers-union.js';
import type { ArtEntry } from './main-island/change.js';

const registry = bootstrapContentRegistry();
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as {
  revision: string; assets: ArtEntry[];
};

describe('the Farmers\' Union map step', () => {
  it('places the hall, weighbridge and trial garden at the planned tiles with clean undo', () => {
    const base = parse(JSON.stringify(createLiveIslandMapDocument()));
    const built = buildFarmersUnion(base, {
      world_resource: [
        { id: 101, kind: 'tree_oak', tileX: 374, tileY: 411, spaceId: 0, growthStage: 3 },
        { id: 102, kind: 'tree_birch', tileX: 379, tileY: 411, spaceId: 0, growthStage: 3 },
        { id: 103, kind: 'loose_stone', tileX: 365, tileY: 409, spaceId: 0 },
        { id: 104, kind: 'tree_spruce', tileX: 370, tileY: 415, spaceId: 0, growthStage: 3 },
      ],
      world_placeable: [
        // Live roadside workbench outside the built site must remain untouched.
        { id: 9001, kind: 'workbench', tileX: 391, tileY: 412, spaceId: 0 },
      ],
    }, registry, art.assets, art.revision);

    const target = parse(JSON.stringify(built.document));
    expect(terrainPlacementRefusal(base, target)).toBeNull();
    expect(terrainPlacementRefusal(target, base)).toBeNull();
    const surveyBox = { minX: FARMERS_UNION_FRAME.minX - 6, minY: FARMERS_UNION_FRAME.minY - 6, maxX: FARMERS_UNION_FRAME.maxX + 6, maxY: FARMERS_UNION_FRAME.maxY + 6 };
    expect(surveyMapDocument(target, surveyBox)).toEqual(surveyMapDocument(base, surveyBox));
    expect(built.moved.length).toBe(3);
    expect(target.generatedSuppressions).toContain('resource-103');
    // Ore can be in the yard and between the beds of today's island; not any more. In the meadow it still can.
    expect(target.generatedSuppressions.filter(id => id.startsWith('ore-at-'))).toEqual(['ore-at-370-419', 'ore-at-376-413']);

    // Hall stands at the gateway (374,409), weighbridge at (382,413), eight beds in the trial garden.
    expect(target.objects.some(o => o.id === `farmers-union-hall-${FARMERS_UNION_GATEWAY[0]}-${FARMERS_UNION_GATEWAY[1]}`)).toBe(true);
    expect(target.objects.some(o => o.id === `farmers-union-weighbridge-${FARMERS_UNION_WEIGHBRIDGE[0]}-${FARMERS_UNION_WEIGHBRIDGE[1]}` && o.layer === 'ground')).toBe(true);
    expect(target.objects.filter(o => o.id.startsWith('farmers-union-bed-'))).toHaveLength(8);
    expect(target.objects.filter(o => o.id.startsWith('farmers-union-picket-'))).toHaveLength(trialGardenFenceCells().length);
    expect(built.roadTiles).toBeGreaterThan(80);
    // Stone yard uses irregular worn field stone (`village_worn`) on meadow, garden walk uses `village_yard` over `lawn`.
    expect(target.cells['374,412']?.parts).toEqual(expect.arrayContaining([{ slot: 'surface', family: 'village_worn' }, { slot: 'ground', family: 'shade' }]));
    expect(target.cells['370,418']?.parts).toEqual(expect.arrayContaining([{ slot: 'surface', family: 'village_yard' }, { slot: 'ground', family: 'lawn' }]));
    expect(target.cells['374,404']?.parts).toEqual(expect.arrayContaining([{ slot: 'ground', family: 'shade' }]));

    // The south road fades out in the meadow: its last tiles are trodden grass, no longer earth.
    expect([target.cells['387,416']?.surface, target.cells['393,423']?.surface]).toEqual(['dirt', base.cells['393,423']?.surface]);
    expect(target.cells['393,423']?.parts).toEqual(expect.arrayContaining([{ slot: 'path:trodden', family: 'any' }]));

    // Gate tiles stay open (no picket fence on 373,415 or 374,415).
    for (const [gx, gy] of FARMERS_UNION_GARDEN_GATE) {
      expect(target.objects.some(o => o.id === `farmers-union-picket-${gx}-${gy}`)).toBe(false);
    }

    // Round-trip delta produces the identical map hash.
    const delta = createMapDocumentDelta(base, target);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(base, delta)))).toBe(mapDocumentSemanticHash(target));
  });

  it('lets visitors walk from the Middle Stone to the doorstep, weighbridge, garden beds, and behind the hall', () => {
    const base = parse(JSON.stringify(createLiveIslandMapDocument()));
    const built = buildFarmersUnion(base, {}, registry, art.assets, art.revision);
    const target = parse(JSON.stringify(built.document));
    const { walk } = createIslandWalker(target);
    const start: readonly [number, number] = [386, 400];
    const seen = new Set<string>([start.join(',')]);
    const queue: (readonly [number, number])[] = [start];
    for (const [x, y] of queue) {
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = x + dx, ny = y + dy, id = `${nx},${ny}`;
        if (seen.has(id) || nx < FARMERS_UNION_FRAME.minX - 4 || nx > FARMERS_UNION_FRAME.maxX + 4 || ny < FARMERS_UNION_FRAME.minY - 4 || ny > FARMERS_UNION_FRAME.maxY + 4) continue;
        if (!walk(x, y, dx, dy) || !walk(nx, ny, -dx, -dy)) continue;
        seen.add(id);
        queue.push([nx, ny]);
      }
    }
    expect(FARMERS_UNION_GOALS.filter(tile => !seen.has(tile.join(',')))).toEqual([]);
    expect(seen.has(FARMERS_UNION_DOORSTEP.join(','))).toBe(true);
    expect(seen.has(FARMERS_UNION_GATEWAY.join(','))).toBe(false);
  });

  it('takes the bushes and tall grass off its yard and its road, and leaves the others', () => {
    const base = parse(JSON.stringify(createLiveIslandMapDocument()));
    const { placements: [shown], ...like } = buildFarmersUnion(base, {}, registry, art.assets, art.revision).document.prefabs.find(({ id }) => id === 'isle-prop-isle-crate')!;
    const prefab = { ...like, id: 'main-island-hide-test', title: 'prop_hide_grass_green_back', cells: [], placements: [{ ...shown!, assetName: 'prop_hide_grass_green_back' }] };
    const plant = (id: string, tileX: number, tileY: number) => ({ id, prefabId: prefab.id, prefabRevision: prefab.revision, tileX, tileY, elevation: 0, layer: 'objects' as const, quarterTurns: 0 as const, flipX: false, enabled: true });
    const grown = { ...base, prefabs: [...base.prefabs, prefab], objects: [...base.objects, plant('in-the-yard', 372, 412), plant('on-the-road', 387, 407), plant('in-the-meadow', 361, 418)] };
    const left = new Set(buildFarmersUnion(grown, {}, registry, art.assets, art.revision).document.objects.map(({ id }) => id));
    expect(['in-the-yard', 'on-the-road', 'in-the-meadow'].map(id => left.has(id))).toEqual([false, false, true]);
  });

  it('uses pieces known to content and lights the hall and steelyard at night', () => {
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset));
    expect(FARMERS_UNION_PIECES.filter(name => !known.has(name as never) && !/^prop_cf_willow_boundary_picket_/u.test(name))).toEqual([]);
    expect(['building_farmers_union_hall', 'prop_farmers_union_steelyard'].map(isClockLampAsset)).toEqual([true, true]);
  });

  it('has its door on the open tile in the gateway, as a release demands, and returns visitors to the doorstep', () => {
    const hall = registry.spaces.get('space:farmers_union_hall');
    expect(hall?.name).toBe("The Farmers' Union");
    // 65500 to 65505 were the rooms of the country house, before it became one house.
    expect(hall?.spaceId).toBe(65506);
    expect([...registry.spaces.values()].filter(({ spaceId }) => spaceId === hall?.spaceId)).toHaveLength(1);
    const enter = hall?.portals?.find(portal => portal.portalKind === 'farmers_union_enter');
    const exit = hall?.portals?.find(portal => portal.portalKind === 'farmers_union_exit');
    expect([enter?.fromTileX, enter?.fromTileY]).toEqual(FARMERS_UNION_DOOR);
    expect([exit?.toTileX, exit?.toTileY]).toEqual(FARMERS_UNION_DOORSTEP);
  });

  it('refuses if a player has settled inside the built site, if a fruit tree would be lost, or if built twice', () => {
    const base = parse(JSON.stringify(createLiveIslandMapDocument()));
    expect(inUnionBuiltSite(391, 412)).toBe(false);
    expect(() => buildFarmersUnion(base, {
      world_chest: [{ id: 1, spaceId: 0, tileX: 374, tileY: 411 }],
    }, registry, art.assets, art.revision)).toThrow('somebody has settled');
    expect(() => buildFarmersUnion(base, {
      world_resource: [{ id: 500, kind: 'tree_apple', tileX: 374, tileY: 411, spaceId: 0, growthStage: 3 }],
    }, registry, art.assets, art.revision)).toThrow('fruit trees need another place first');
    const built = buildFarmersUnion(base, {}, registry, art.assets, art.revision);
    expect(() => buildFarmersUnion(built.document, {}, registry, art.assets, art.revision)).toThrow('already built');
  });
});
