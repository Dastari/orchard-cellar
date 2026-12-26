import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, deckLayer, mapArrivals, MAP_CHANGE_TABLES, plantedFruitTreeId, readMapChangeRefusal, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type MapChangeTable } from '@orchard/sim';
import { harmOfNewIsland, requireNobodyHarmed, sameGround, thingsOnTheIsland } from './map-change-check.js';

const registry = bootstrapContentRegistry(), SIZE = 832, T = TILE_SIZE_FIXED;
const [START] = mapArrivals(registry, 0), AT = [START![0] + 12, START![1]] as const;
type Island = Parameters<typeof sameGround>[0];
/** An island of nothing but grass, except the tiles named. */
function island(solid: readonly (readonly [number, number])[] = [], { biome = [], wet = [], walls = [] }: { biome?: readonly (readonly [number, number])[]; wet?: readonly (readonly [number, number])[]; walls?: readonly CollisionObstacle[] } = {}): Island {
  const bytes = (fill: number, tiles: readonly (readonly [number, number])[], value: number) => { const all = new Uint8Array(SIZE * SIZE).fill(fill); for (const [x, y] of tiles) all[y * SIZE + x] = value; return all; };
  const ground: CollisionMap = { width: SIZE, height: SIZE, blocked: bytes(0, [...solid, ...wet], 1), elevations: new Int16Array(SIZE * SIZE), terrainTransitions: [], obstacles: walls };
  const paved = new Set(biome.map(String));
  return { ground, water: { width: SIZE, height: SIZE, blocked: bytes(1, wet, 0) }, baseObstacles: { ground: [], water: [] }, suppressedDecorationObstacleKeys: { ground: new Set(), water: new Set() },
    staticView: { id: 'live-island', objects: [], landmarks: [], prefabs: [], resourcePlacements: [], combatRegions: [], generatedSuppressions: [], regions: [], biomeAt: (x, y) => paved.has(`${x},${y}`) ? 'paving' : 'plains' } };
}
const GRASS = island();
type Db = Parameters<typeof thingsOnTheIsland>[0];
const NOBODY = { iter: () => [], by_chunk: { filter: () => [] }, chestId: { find: () => null }, npcId: { find: () => null } };
const world = (rows: Partial<Record<MapChangeTable, readonly object[]>>): Db => new Proxy({}, { get: (_, table: string) => {
  const list = rows[table as MapChangeTable]; return list === undefined ? NOBODY : { ...NOBODY, iter: () => list, by_chunk: { filter: () => list } };
} }) as Db;
const [x, y] = AT, whole = { id: 1n, spaceId: 0, tileX: x, tileY: y, kind: 'chest', definitionId: '', cropKind: 'turnip' }, fine = { id: 987_654_321n, spaceId: 0, x: x * T + 9, y: y * T + 9, kind: 'person', displayName: 'Ada', itemKind: 'apple', quantity: 3 };
/** One row of every table, all on the same tile. */
const ROWS: Record<MapChangeTable, object> = {
  world_placeable: whole, world_chest: whole, world_crop: whole, world_soil: whole, crop_patch: whole, world_hive: whole, world_campfire_state: whole, world_surface: whole, player_spawn: whole,
  world_resource: { ...whole, id: plantedFruitTreeId(0, x, y) }, farm_parcel: { id: 1n, originX: x, originY: y }, world_item: fine, world_tree: fine, world_combat_target: fine, world_npc: fine, player_position: fine,
  memory_mark: { number: 7, spaceId: 0, tileX: x, tileY: y }, rogue_run_member: { returnSpaceId: 0, returnX: fine.x, returnY: fine.y }, homestead: { spaceId: 5, overworldTileX: x, overworldTileY: y },
  space_portal: { id: 3, fromSpace: 0, fromTileX: x, fromTileY: y, toSpace: 5, toTileX: 1, toTileY: 1 },
};
const harm = (after: Island, rows: Partial<Record<MapChangeTable, readonly object[]>>, before = GRASS) => harmOfNewIsland(before, after, () => thingsOnTheIsland(world(rows), registry), registry);

describe('the world before it takes a map', () => {
  it('refuses to put anything from any table under water, also from those that nobody may read', () => {
    const lake = island([], { wet: [AT] }), found = harm(lake, Object.fromEntries(Object.entries(ROWS).map(([table, row]) => [table, [row]])));
    expect(new Set(found.map(({ table }) => table))).toEqual(new Set(Object.keys(MAP_CHANGE_TABLES)));
    for (const { fate, tileX, tileY } of found) expect([fate, tileX, tileY]).toEqual(['blocked', x, y]);
  });

  it('takes a map that leaves everything where it was', () => {
    const rows = Object.fromEntries(Object.entries(ROWS).map(([table, row]) => [table, [row]]));
    expect(harm(island([[x + 5, y + 5]]), rows)).toEqual([]);
    expect(sameGround(GRASS, island())).toBe(true);
    // The same ground: not one table is read.
    expect(harmOfNewIsland(GRASS, island(), () => { throw new Error('read'); }, registry)).toEqual([]);
    expect(sameGround(GRASS, island([], { walls: [{ left: 1, right: 2, top: 1, bottom: 2 }] }))).toBe(false);
  });

  it('takes no bridge away below somebody, though not one cell of the ground changes', () => {
    const river = island([], { wet: [-3, -2, -1, 0, 1, 2, 3].map(row => [x, y + row] as const) }), decks = deckLayer([{ id: 'bridge', tileX: x, tileY: y, height: 0, rows: ['.'],
      ends: [{ tileX: x, tileY: y, side: 'w', way: 'level' }, { tileX: x, tileY: y, side: 'e', way: 'level' }] }])!, bridged: Island = { ...river, ground: { ...river.ground, decks } };
    expect(harm(river, { player_position: [fine] }, bridged)).toMatchObject([{ table: 'player_position', fate: 'blocked' }]);
    expect(harm(bridged, { player_position: [fine] }, river)).toEqual([]); expect(sameGround(bridged, river)).toBe(false);
  });

  it('leaves the trees of the wild and the animals to themselves, and no field under a path', () => {
    const lake = island([], { wet: [AT] });
    expect(harm(lake, { world_resource: [whole], world_npc: [{ ...fine, kind: 'duck' }, { ...fine, kind: 'bee' }, { ...fine, kind: [...registry.creatures.values()][0]!.species }] })).toEqual([]);
    expect(harm(island([], { biome: [AT] }), { world_soil: [whole], world_chest: [whole] }).map(({ label, because }) => `${label}: ${because}`)).toEqual(['tilled soil: plains is now paving']);
  });

  it('sees that a whole corner of the island has lost its way, however far from the change', () => {
    // A river from coast to coast; the chest stands far behind it.
    const river = Array.from({ length: SIZE }, (_, column): readonly [number, number] => [column, 500]);
    const arrivals = mapArrivals(registry, 0), far = { ...whole, tileX: 30, tileY: 820 };
    const behind = arrivals.filter(([, row]) => row > 500);
    const before = island(behind.flatMap(([cx, cy]) => [-4, -3, -2, -1, 0, 1, 2, 3, 4].flatMap(d => [[cx + d, cy - 4], [cx + d, cy + 4], [cx - 4, cy + d], [cx + 4, cy + d]] as const)));
    const after = island(river.concat(behind.flatMap(([cx, cy]) => [-4, -3, -2, -1, 0, 1, 2, 3, 4].flatMap(d => [[cx + d, cy - 4], [cx + d, cy + 4], [cx - 4, cy + d], [cx + 4, cy + d]] as const))));
    expect(harm(after, { world_chest: [far] }, before).map(({ fate }) => fate)).toEqual(['cut-off']);
  });

  it('keeps the places open where people arrive', () => {
    expect(harm(island([START!]), {}).map(({ label }) => label)).toEqual(['place where people arrive']);
  });

  it('says what is in the way and where, and nothing about whose it is', () => {
    const lake = island([], { wet: [AT] }), owned = { ...whole, owner: { toHexString: () => 'c200abc' }, placedBy: { toHexString: () => 'c200abc' } };
    const refused = (() => { try { requireNobodyHarmed(GRASS, lake, world({ world_placeable: [owned] }), registry, message => new Error(message)); } catch (error) { return (error as Error).message; } return ''; })();
    expect(readMapChangeRefusal(refused)).toEqual({ total: 1, rows: [{ label: 'placed object', what: expect.stringMatching(/chest/iu) as string, tileX: x, tileY: y, fate: 'blocked', because: 'water, a cliff or a wall' }] });
    expect(refused).not.toContain('c200abc');
  });
});

describe('the tables of the world', () => {
  /** Places that are gone in a moment, or that are never on the island. */
  const ELSEWHERE = new Set(['player_jump_state', 'player_combat_state', 'fishing_cast', 'world_speech', 'world_projectile', 'enemy_attack', 'outdoor_enemy_profile', 'magic_cast', 'travel_cast', 'travel_passage', 'travel_portal', 'player_scene', 'scene_trial',
    'spyglass_look', // any step lowers it, and the player who looks is in player_position
    'player_seat', // the player who sits there is in player_position
    'ship_helm', // the ship lies where its boat in world_npc is
    'sea_drift', // gone within a quarter of an hour, and nobody's
    'homestead_layout', // stands where its homestead stands, and that row is checked
    'farm_plot', // the same, with all its tiles
    'farm_stair', // in tiles of the farm's own space, not of the island
    'farm_entry', // where somebody went in; the way out looks for free ground by itself
    'treasure_spot', // a map that is read again after a while gives a new cross, and only its owner digs there
    'climbing_rope', // harms nobody without its wall, and comes back to the bag when its owner hangs the next one
    'private_place_door',
    'thrown_lure', // a pebble that lies for a minute; nobody stands on it and nothing hangs on it
    'rogue_room_exit', 'cellar_excavation', 'cellar_dig_progress']);
  it('has no table with a place that the check does not know', () => {
    const found = new Set<string>();
    for (const file of ['index.ts', 'travel.ts', 'spyglass.ts', 'overworld-magic.ts', 'spell-state.ts', 'character-spells.ts', 'quest-scene.ts', 'climbing-rope.ts', 'rooms-seen.ts', 'private-places.ts', 'sea-drift.ts']) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      for (const { 1: name, 2: columns } of source.matchAll(/\btable\(\s*\{[\s\S]*?\bname: '([a-z_0-9]+)'[\s\S]*?\n?\s*\},\s*\{([\s\S]*?)\n?\s*\},?\s*\)/gu))
        if (/\b(?:x|[a-zA-Z]+X): t\./u.test(columns!.replace(/chunkX: t\./gu, ''))) found.add(name!);
    }
    expect(found.size).toBeGreaterThan(25);
    expect([...found].filter(name => !(name in MAP_CHANGE_TABLES) && !ELSEWHERE.has(name))).toEqual([]);
    for (const name of Object.keys(MAP_CHANGE_TABLES)) expect(found).toContain(name);
  });
});

it('checks only the selected land, including both portal ends and private return locations', () => {
  const db = world({
    player_position: [fine, { ...fine, spaceId: 1 }], world_chest: [whole],
    homestead: [ROWS.homestead], farm_parcel: [ROWS.farm_parcel],
    space_portal: [{ ...ROWS.space_portal, toSpace: 1, toTileX: x, toTileY: y }],
    rogue_run_member: [ROWS.rogue_run_member, { ...ROWS.rogue_run_member, returnSpaceId: 1 }],
  });
  const harmed = harmOfNewIsland(GRASS, island([AT]), () => thingsOnTheIsland(db, registry, 1), registry, undefined, 1);
  expect(harmed.map(row => row.table).sort()).toEqual(['player_position', 'rogue_run_member', 'space_portal']);
});
