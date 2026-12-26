import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, bootstrapContentRegistry, createLiveIslandMapDocument,
  createMapDocumentDelta, findSurvivalSpawnTile, leadsAway, mapDocumentSemanticHash, parseMapDocumentV3,
  survivalSpawnTiles, terrainPlacementRefusal, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, applyMapDocumentDelta, type MapPrefabDocumentV2,
} from '../packages/sim/src/index.js';
import { mapHouses } from '../packages/sim/src/map-houses.js';
import {
  buildCountryHouseGrounds, estateClearings, COUNTRY_HOUSE_DOOR, COUNTRY_HOUSE_FRAME, COUNTRY_HOUSE_GATE,
  gardenPlants, insideGrounds, isCobble, isEstateWood, isPond, outerWallSpecs, SPECIMEN_TREES, UNDERGROWTH, WALL_VERTICES,
} from './main-island/country-house.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { solidTiles } from './map-change-room.js';
import type { ArtEntry } from './main-island/change.js';

const registry = bootstrapContentRegistry();
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as {
  revision: string; assets: ArtEntry[];
};

describe('country house grounds map step', () => {
  it('traces a non-rectangular eight-way outer wall inside x 413-493, y 430-498 with exact 45-degree slants', () => {
    expect(WALL_VERTICES.length).toBeGreaterThanOrEqual(18);
    for (let i = 0; i < WALL_VERTICES.length - 1; i += 1) {
      const [ax, ay] = WALL_VERTICES[i]!, [bx, by] = WALL_VERTICES[i + 1]!;
      const dx = Math.abs(bx - ax), dy = Math.abs(by - ay);
      expect(dx === 0 || dy === 0 || dx === dy, `segment ${i} (${ax},${ay})->(${bx},${by})`).toBe(true);
    }
    const specs = outerWallSpecs();
    for (const { tile: [x, y] } of specs) {
      expect(x).toBeGreaterThanOrEqual(413);
      expect(x).toBeLessThanOrEqual(493);
      expect(y).toBeGreaterThanOrEqual(430);
      expect(y).toBeLessThanOrEqual(498);
      expect(isPond(x, y)).toBe(false);
    }
    // Tent hill south of the wall stays outside; house door stays inside.
    expect(insideGrounds(446, 489)).toBe(false);
    expect(insideGrounds(COUNTRY_HOUSE_DOOR[0], COUNTRY_HOUSE_DOOR[1])).toBe(true);
    for (const [, [x, y]] of SPECIMEN_TREES) {
      expect(insideGrounds(x, y), `tree ${x},${y}`).toBe(true);
      expect(isEstateWood(x, y), `tree ${x},${y}`).toBe(false);
      expect(isPond(x, y), `tree ${x},${y}`).toBe(false);
    }
  });

  it('builds the grounds cleanly with open gate, fitted house parts, no water collisions, and clean undo', () => {
    const base = parse(JSON.stringify(createLiveIslandMapDocument()));
    const built = buildCountryHouseGrounds(base, {
      world_resource: [
        { id: 101, kind: 'tree_oak', tileX: 450, tileY: 455, spaceId: 0, growthStage: 3 },
        { id: 102, kind: 'tree_birch', tileX: 432, tileY: 452, spaceId: 0, growthStage: 3 },
        { id: 103, kind: 'loose_stone', tileX: 452, tileY: 456, spaceId: 0 },
        { id: 2000000001, kind: 'ore_iron', tileX: 436, tileY: 444, spaceId: 0 },
      ],
    }, registry, art.assets, art.revision);

    const target = parse(JSON.stringify(built.document));
    expect(terrainPlacementRefusal(base, target)).toBeNull();
    expect(terrainPlacementRefusal(target, base)).toBeNull();
    expect(mapHouses(target).left).toEqual([]);
    // Three of the places where new characters begin now lie in the house and its wall. Whoever comes next begins beside them, where a way leads off.
    const solid = solidTiles(target), open = (x: number, y: number): boolean => !solid(x, y), starts = survivalSpawnTiles(), shut = starts.filter(({ tileX, tileY }) => !leadsAway(open, tileX, tileY)).map(({ tileX, tileY }) => `${tileX},${tileY}`);
    expect(shut).toEqual(expect.arrayContaining(['416,440', '440,440', '464,440']));
    const taken = new Set<string>();
    for (let newcomer = 1; newcomer <= 30; newcomer += 1) {
      const { tileX, tileY } = findSurvivalSpawnTile(taken, undefined, undefined, (x, y) => leadsAway(open, x, y))!;
      expect(open(tileX, tileY), `${newcomer}: ${tileX},${tileY}`).toBe(true); expect(shut).not.toContain(`${tileX},${tileY}`); taken.add(`${tileX},${tileY}`);
    }
    expect(taken.size).toBe(30);
    expect(built.moved.length).toBe(2);
    expect(built.ore.map(r => Number(r.id))).toEqual([2000000001]);
    expect(target.generatedSuppressions).toContain('resource-103');
    expect(target.generatedSuppressions).not.toContain('resource-2000000001');

    // Open iron gate at 479,498; front door sits at 452,452 facing 452,453.
    expect(target.objects.some(o => o.id === `country-house-old-stone-gate-open-${COUNTRY_HOUSE_GATE[0]}-${COUNTRY_HOUSE_GATE[1]}`)).toBe(true);
    expect(target.objects.some(o => o.id.startsWith('country-house-part-door-452-452-'))).toBe(true);

    // No object stands on any freshwater tile inside the frame.
    const waterTiles = new Set<string>();
    for (let y = COUNTRY_HOUSE_FRAME.minY; y <= COUNTRY_HOUSE_FRAME.maxY; y += 1) {
      for (let x = COUNTRY_HOUSE_FRAME.minX; x <= COUNTRY_HOUSE_FRAME.maxX; x += 1) {
        if (built.plan.biome(x, y) === 'freshwater') waterTiles.add(`${x},${y}`);
      }
    }
    for (const o of target.objects) {
      if (o.id.startsWith('country-house-')) expect(waterTiles.has(`${o.tileX},${o.tileY}`), o.id).toBe(false);
    }

    // Never touches the mage tower hill (x 453-496, y 375-420).
    for (const o of target.objects) {
      if (o.id.startsWith('country-house-')) expect(o.tileY).toBeGreaterThan(420);
    }

    // Round-trip delta produces the identical map hash.
    const delta = createMapDocumentDelta(base, target);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(base, delta)))).toBe(mapDocumentSemanticHash(target));
  });

  it('keeps trees, ore, bushes and plants to stand in off the forecourt, the drive and the lawns', () => {
    const start = createLiveIslandMapDocument(), hide: MapPrefabDocumentV2 = {
      schemaVersion: 2, kind: 'map_prefab', id: 'hide', title: 'a bush', width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: art.revision, tags: [], collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, behaviors: [{ kind: 'static' }], cells: [],
      placements: [{ id: 'visual', assetId: 1, assetName: 'prop_hide_bush_green_back', visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
    };
    const base = {
      ...start, prefabs: [...start.prefabs, hide],
      objects: [...start.objects, { id: 'hide-452-458', prefabId: 'hide', prefabRevision: 1, tileX: 452, tileY: 458, elevation: 0, layer: 'objects' as const, quarterTurns: 0 as const, flipX: false, enabled: true }],
      // An earlier step sent one tree onto the forecourt and one away from it.
      resourcePlacements: [{ id: '201', originTileX: 400, originTileY: 455, tileX: 451, tileY: 457 }, { id: '202', originTileX: 453, originTileY: 457, tileX: 400, tileY: 456 }],
    };
    const built = buildCountryHouseGrounds(base, {
      world_resource: [{ id: 201, kind: 'tree_spruce', tileX: 400, tileY: 455, spaceId: 0, growthStage: 3 }, { id: 202, kind: 'tree_spruce', tileX: 453, tileY: 457, spaceId: 0, growthStage: 3 }],
    }, registry, art.assets, art.revision), { generatedSuppressions: gone, objects, resourcePlacements } = built.document;
    expect(gone).toContain('resource-201'); expect(gone).not.toContain('resource-202');
    expect(resourcePlacements!.map(({ id }) => id)).toEqual(['202']);
    expect(objects.some(({ id }) => id === 'hide-452-458')).toBe(false);
    expect(gone).toContain('ore-at-453-455');
    for (const { asset, at: [x, y] } of [...UNDERGROWTH, ...SPECIMEN_TREES.map(([asset, at]) => ({ asset, at }))]) {
      expect(insideGrounds(x, y) && !isPond(x, y) && !isEstateWood(x, y), `${asset} ${x},${y}`).toBe(true);
      expect(isCobble(x, y), `${asset} ${x},${y}`).toBe(false);
    }
    expect(gardenPlants()).toHaveLength(24);
  });

  it('is built around its own front door when the rooms are there already, and refuses any other door', () => {
    const base = parse(JSON.stringify(createLiveIslandMapDocument())), door = (tileX: number, tileY: number) => ({ id: 1, fromSpace: 0, fromTileX: tileX, fromTileY: tileY, toSpace: 65500, toTileX: 11, toTileY: 15 });
    const back = { id: 2, fromSpace: 65500, fromTileX: 11, fromTileY: 16, toSpace: 0, toTileX: 452, toTileY: 454 }, build = (space_portal: object[]) => buildCountryHouseGrounds(base, { space_portal } as never, registry, art.assets, art.revision);
    expect(build([door(...COUNTRY_HOUSE_DOOR), back]).buildingTiles).toBeGreaterThan(0);
    expect(() => build([door(460, 460), back])).toThrow('space_portal at 460,460');
  });

  it('shuts no animal into its wood: a clearing around the home of a herd, and a way out below the crowns', () => {
    const middle = (tile: number) => (tile + 0.5) * TILE_SIZE_FIXED, animal = (id: number, kind: string, home: readonly [number, number], at = home) => ({ id, kind, spaceId: 0, x: middle(at[0]), y: middle(at[1]), homeX: middle(home[0]), homeY: middle(home[1]) });
    const world_npc = [animal(1, 'camel', [467, 461]), animal(2, 'pig', [455, 471]), animal(3, 'mouse', [484, 473], [488, 470]), animal(4, 'horse', [446, 489], [430, 463]), animal(5, 'camel', [482, 484]), animal(6, 'snail', [493, 449])];
    for (const { homeX, homeY } of world_npc.slice(0, 3)) expect(isEstateWood(homeX / TILE_SIZE_FIXED - 0.5, homeY / TILE_SIZE_FIXED - 0.5)).toBe(true);
    const base = parse(JSON.stringify(createLiveIslandMapDocument())), { document } = buildCountryHouseGrounds(base, { world_npc }, registry, art.assets, art.revision), { open, under } = estateClearings({ world_npc });
    const { blocked, width } = mapCollision(document), walks = (x: number, y: number) => blocked[y * width + x] !== 1;
    // Everything a visitor can walk to from the front door.
    const seen = new Set([COUNTRY_HOUSE_DOOR.join()]), queue: (readonly [number, number])[] = [COUNTRY_HOUSE_DOOR];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) if (insideGrounds(x + a, y + b) && walks(x + a, y + b) && !seen.has([x + a, y + b].join())) { seen.add([x + a, y + b].join()); queue.push([x + a, y + b]); }
    for (const { kind, x, y, homeX, homeY } of world_npc) for (const at of [[x, y], [homeX, homeY]].map(([a, b]) => [Math.floor(a! / TILE_SIZE_FIXED), Math.floor(b! / TILE_SIZE_FIXED)] as const)) if (insideGrounds(...at)) expect(seen.has(at.join()), `${kind} ${at.join()}`).toBe(kind !== 'snail');
    expect(document.objects.some(({ id }) => id.endsWith('isle-bush-482-484'))).toBe(false); expect(document.objects.some(({ id }) => id.endsWith('isle-bush-446-462'))).toBe(true);
    // The wall is thin where the snail sits: it gets out to either side.
    const solid = solidTiles(document); expect(solid(492, 449) || solid(494, 449)).toBe(false); expect(solid(492, 453) && solid(494, 453)).toBe(true);
    expect(open.size).toBeGreaterThan(20); expect(under.size).toBeGreaterThan(0); expect(estateClearings({})).toEqual({ open: new Set(), under: new Set() });
  });

  it('refuses if a player chest stands inside the grounds or a fruit tree would be cleared', () => {
    const base = parse(JSON.stringify(createLiveIslandMapDocument()));
    expect(() => buildCountryHouseGrounds(base, {
      world_chest: [{ id: 1, tileX: 452, tileY: 456, spaceId: 0 }],
    }, registry, art.assets, art.revision)).toThrow('somebody has settled on the country house grounds');

    expect(() => buildCountryHouseGrounds(base, {
      world_resource: [{ id: 500, kind: 'tree_apple', tileX: 452, tileY: 456, spaceId: 0, growthStage: 3 }],
    }, registry, art.assets, art.revision)).toThrow('fruit trees need another place first');
  });
});
