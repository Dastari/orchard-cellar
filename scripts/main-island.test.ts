import { beforeAll, describe, expect, it } from 'vitest';
import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, type MapBiomeId, type MapDocumentV3, type MapPrefabDocumentV2 } from '../packages/sim/src/index.js';
import { changeMainIsland, type MainIslandChange, solidTiles, wayBack } from './main-island/change.js';
import { MAIN_ISLAND } from './main-island/ground.js';
import { ROCK_PREFABS } from './main-island/rocks.js';
import { boatsUnderMapChange } from './map-change-room.js';
import { rowsUnderMapChange, type Row, type RowTables } from './map-change-rows.js';
import { parseOptions } from './willowharbour-village/publish.js';

const rock = (id: string): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id, title: id, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'art', tags: [], collection: { id: 'village', label: 'Village', color: '#5fa8d3' }, behaviors: [{ kind: 'static' }], cells: [],
  placements: [{ id: 'visual', assetId: 1, assetName: id.replace('village-', '').replaceAll('-', '_'), visual: { kind: 'animation', name: 'idle', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
});
/** Grass with the two rivers where the island has them, one tile too narrow and broken where they turn, as the old generator left them. */
function oldIsland(): MapDocumentV3 {
  const cells: Record<string, { elevation: number; surface: 'water' | 'stone' | 'grass'; biome: MapBiomeId }> = {}, water = (x: number, y: number) => { cells[`${x},${y}`] = { elevation: 0, surface: 'water', biome: 'freshwater' }; };
  for (let y = 325; y <= 508; y += 1) { const x = 418 - (y > 470 ? Math.min(6, y - 470) : 0); water(x, y); water(x - 1, y); }
  for (let x = 421; x <= 510; x += 1) { water(x, 357); water(x, 358); }
  for (let y = 420; y <= 423; y += 1) for (let x = 500; x <= 503; x += 1) water(x, y);
  // A stair on the corner of its cliff.
  for (let y = 490; y <= 498; y += 1) for (let x = 444; x <= (y > 496 ? 451 : 460); x += 1) cells[`${x},${y}`] = { elevation: 1, surface: 'stone', biome: 'highland' };
  // A sea cut out with a ruler, and a square of desert in the grass with a closed ridge nobody can see.
  for (let y = 360; y <= 460; y += 1) for (let x = 250; x <= 310; x += 1) cells[`${x},${y}`] = { elevation: 0, surface: 'water', biome: 'water' };
  for (let y = 380; y <= 415; y += 1) for (let x = 445; x <= 480; x += 1) cells[`${x},${y}`] = { elevation: 0, surface: 'grass', biome: x > 460 && x < 466 && y > 395 && y < 400 ? 'desert_ridge' : 'desert' };
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'mend-test', title: 'Mend test', width: 620, height: 620 }));
  return normalizeMapDocumentV3({ ...empty, cells, prefabs: ROCK_PREFABS.map(rock), transitions: [450, 451].map(x => ({ contourLevel: 1, kind: 'slope', direction: 'up', lowerTileX: x, lowerTileY: 499, upperTileX: x, upperTileY: 498 })) });
}
const ART = { assetId: 7, name: 'prop_cf_cliff_waterfall' };
const tables = {
  world_resource: [{ id: 1, kind: 'tree_oak', tileX: 415, tileY: 474 }, { id: 2, kind: 'tree_birch', tileX: 380, tileY: 380 }, { id: 3, kind: 'fish_pool', tileX: 500, tileY: 421 }, { id: 4, kind: 'tree_oak', tileX: 430, tileY: 349, spaceId: 3 }, { id: 5, kind: 'ore_copper', tileX: 470, tileY: 440 }],
  world_npc: [{ id: 6, kind: 'duck', x: 415 * 256 + 128, y: 473 * 256 + 128, homeX: 415 * 256 + 128, homeY: 473 * 256 + 128 }],
  world_placeable: [{ id: 9, definitionId: 'object:chest', tileX: 419, tileY: 420 }],
};

describe('mending the main island', () => {
  const before = oldIsland(); let change: MainIslandChange;
  beforeAll(() => { change = changeMainIsland(before, tables, { tiles: [[419, 440]], areas: [] }, ART, 'art'); }, 120_000);

  it('leaves no fault on rivers, stairs and the waterfall', () => {
    expect(new Set(change.faultsBefore.map(({ kind }) => kind))).toEqual(new Set(['stair_off_straight_cliff', 'water_closed_by_banks', 'water_pinched', 'ground_border_missing', 'unseen_wall', 'coast_too_regular']));
    expect(change.faultsAfter).toEqual([]);
    expect(surveyMapDocument(change.document, MAIN_ISLAND)).toEqual([]);
    expect(change.document.objects.filter(({ id }) => id.endsWith('fall'))).toMatchObject([{ id: 'main-island-spring-fall', tileX: 430, tileY: 350 }]);
  });

  it('keeps what stands on the island where it is, dry or wet, and the travel stones dry', () => {
    expect(change.plan.ground(500, 421)).toBe('fresh_water'); expect(before.cells['415,473']?.biome).toBe('freshwater'); expect(change.plan.ground(415, 473)).toBe('fresh_water');
    for (const [x, y] of [[419, 420], [419, 440]] as const) expect(change.plan.ground(x, y)).toBe('grass');
    expect(rowsUnderMapChange(before, change.document, tables, { minX: 224, minY: 224, maxX: 607, maxY: 607 }, [380, 400]).rows.filter(({ table, fate }) => fate !== 'stays' && table !== 'world_npc')).toEqual([]);
  }, 60_000);

  it('opens the desert, with dry grass between it and the grass', () => {
    const { plan } = change; let desert = 0;
    for (let y = 370; y <= 425; y += 1) for (let x = 435; x <= 490; x += 1) {
      expect(plan.biome(x, y)).not.toBe('desert_ridge'); if (plan.ground(x, y) !== 'desert') continue;
      desert += 1; for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) expect(['desert', 'dry_grass']).toContain(plan.ground(x + dx, y + dy));
    }
    expect(desert).toBeGreaterThan(600); expect(solidTiles(change.document)(463, 397)).toBe(false);
  });

  it('gives the sea a beach, and rocks a reason: at the shore, by the ore, and never on a thing or a stone', () => {
    const { plan, document } = change, rocks = document.objects.filter(({ id }) => id.startsWith('main-island-rock-'));
    for (let y = 340; y <= 480; y += 1) for (let x = 230; x <= 330; x += 1) if (plan.ground(x, y) === 'sea') for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) expect(['sea', 'beach']).toContain(plan.ground(x + dx, y + dy));
    expect(rocks).toHaveLength(change.rocks); expect(rocks.some(({ prefabId }) => prefabId.includes('searock'))).toBe(true);
    expect(rocks.some(({ tileX, tileY }) => Math.hypot(tileX - 470, tileY - 440) < 5)).toBe(true);
    for (const { tileX, tileY } of rocks) expect([[419, 420], [470, 440], [500, 421], [419, 440]].some(([x, y]) => x === tileX && y === tileY)).toBe(false);
    const bare = { ...before, prefabs: [] };
    expect(() => changeMainIsland(bare, tables, { tiles: [], areas: [] }, ART, 'art')).toThrow('publish the new Willowharbour first');
  }, 60_000);

  it('moves a wild tree out of the new water, through the map, and no other', () => {
    expect(change.moved).toHaveLength(1);
    const [{ from, to }] = change.moved as [MainIslandChange['moved'][number]];
    expect(from).toEqual([415, 474]); expect(solidTiles(change.document)(...to as [number, number])).toBe(false);
    expect(change.document.resourcePlacements).toEqual([{ id: '1', originTileX: 415, originTileY: 474, tileX: to[0], tileY: to[1] }]);
  });

  it('can be undone by a map the world accepts: all as it was but for the stairs', () => {
    expect(terrainPlacementRefusal(change.document, before)).toMatchObject({ code: expect.stringContaining('transition_ramp') as string });
    const back = wayBack(before, tables); expect(terrainPlacementRefusal(change.document, back)).toBeNull();
    expect(new Set(surveyMapDocument(back, MAIN_ISLAND).map(({ kind }) => kind))).toEqual(new Set(surveyMapDocument(before, MAIN_ISLAND).map(({ kind }) => kind).filter(kind => kind !== 'stair_off_straight_cliff')));
    expect(back.objects).toEqual(before.objects);
    const cells = Object.keys(back.cells).filter(at => JSON.stringify(back.cells[at]) !== JSON.stringify(before.cells[at])); expect(cells.length).toBeGreaterThan(0); expect(cells.length).toBeLessThan(20);
  });

  it('is done once, and published by its own name', () => {
    expect(() => changeMainIsland(change.document, tables, { tiles: [], areas: [] }, ART, 'art')).toThrow('already mended');
    const words = ['out', '--host', 'http://127.0.0.1:38461', '--database', 'orchard-test', '--token-file', '/t'];
    expect(parseOptions(words).change).toBe('village'); expect(parseOptions([...words, '--change', 'main-island']).change).toBe('main-island');
    expect(() => parseOptions([...words, '--change', 'moon'])).toThrow('unknown change moon');
  });
});

describe('the room for what never walks away', () => {
  const before = oldIsland(), feet = (x: number, y: number): Row => ({ x: x * 256 + 128, y: y * 256 + 128, spaceId: 0 });
  const boat = (id: number, x: number, y: number): Row => ({ ...feet(x, y), id, kind: 'boat', homeX: x * 256 + 128, homeY: y * 256 + 128, facing: 'right' });
  const make = (rows: RowTables) => changeMainIsland(before, { ...tables, ...rows, world_npc: [...tables.world_npc, ...rows.world_npc ?? []] }, { tiles: [[419, 440]], areas: [] }, ART, 'art');
  // Parked at the ruled shore that the change bends; left on the bank that the wider river takes; and what else stands on that bank.
  const parked = boat(100, 309, 385), stranded = boat(102, 419, 365), away = { world_npc: [parked, stranded, { ...feet(416, 450), kind: 'horse', homeX: 0, homeY: 0 }], player_position: [{ ...feet(416, 400), identity: 'away' }], player_spawn: [{ tileX: 416, tileY: 430 }], memory_mark: [{ tileX: 416, tileY: 440 }] };
  let alone: MainIslandChange, roomy: MainIslandChange; beforeAll(() => { alone = make({}); roomy = make(away); }, 120_000);

  it('would take the water from the parked boat and the ground from the player, did it not know of them', () => {
    expect(before.cells['309,385']?.biome).toBe('water'); expect(alone.plan.ground(309, 385)).not.toBe('sea');
    expect(boatsUnderMapChange(before, alone.document)(away)).toEqual([{ id: '100', tileX: 309, tileY: 385, because: 'it would lie on dry ground' }]);
    expect(before.cells['416,400']).toBeUndefined(); expect(alone.plan.ground(416, 400)).toBe('fresh_water');
  }, 60_000);

  it('keeps the berth of the parked boat and the ground of the player, and no fault comes of it', () => {
    for (let y = 383; y <= 387; y += 1) for (let x = 307; x <= 311; x += 1) expect([x, y, roomy.plan.ground(x, y) === 'sea']).toEqual([x, y, x <= 310]);
    expect(boatsUnderMapChange(before, roomy.document)(away)).toEqual([]);
    expect(rowsUnderMapChange(before, roomy.document, { player_position: away.player_position }, MAIN_ISLAND, [380, 400]).rows.map(({ fate }) => fate)).toEqual(['stays']);
    expect(roomy.faultsAfter).toEqual([]); expect(surveyMapDocument(roomy.document, MAIN_ISLAND)).toEqual([]);
  }, 60_000);

  it('floods no boat that lies on the bank and wakes nobody up in the river: the world would refuse such a map', () => {
    const fates = (change: MainIslandChange, rows: RowTables) => rowsUnderMapChange(before, change.document, rows, MAIN_ISLAND, [380, 400]).rows.map(({ fate }) => fate);
    expect(fates(alone, { ...away, world_npc: away.world_npc.slice(1) })).toEqual(['blocked', 'blocked', 'blocked', 'blocked', 'blocked']);
    expect(fates(roomy, away)).toEqual(['stays', 'stays', 'stays', 'stays', 'stays', 'stays']);
  }, 60_000);

  it('also sees a boat that is closed in, or that nobody can reach any more', () => {
    const cells = Object.entries(before.cells), far = (x: number, y: number) => Math.max(Math.abs(x - 309), Math.abs(y - 385)), land = { elevation: 0, surface: 'grass', biome: 'meadow' } as const;
    const pond = normalizeMapDocumentV3({ ...before, cells: Object.fromEntries(cells.map(([at, cell]) => { const [x, y] = at.split(',').map(Number) as [number, number]; return [at, cell.biome === 'water' && far(x, y) > 1 ? land : cell]; })) });
    const wide = normalizeMapDocumentV3({ ...before, cells: { ...before.cells, ...Object.fromEntries(Array.from({ length: 81 }, (_, i) => [305 + i % 9, 381 + Math.floor(i / 9)] as const).map(([x, y]) => [`${x},${y}`, before.cells['300,400']!])) } });
    expect(boatsUnderMapChange(before, pond)({ world_npc: [parked] })).toMatchObject([{ because: 'its water would be closed off' }]);
    expect(boatsUnderMapChange(before, wide)({ world_npc: [parked] })).toMatchObject([{ because: 'nobody could step ashore or come back to it' }]);
    expect(boatsUnderMapChange(before, pond)({ world_npc: [{ ...parked, spaceId: 3 }, { ...parked, kind: 'cow' }] })).toEqual([]);
  }, 60_000);
});
