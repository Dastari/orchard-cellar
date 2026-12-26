/**
 * The hall of the Ashguard in Quench on Cinderwake (wiki: Roadmap/Guilds/Ashguard): the hall with its tower, the paved yard before it with
 * the notice board, braziers and things to practise on, and the training ring behind it, on the plain between the harbour and the upper gate.
 * The safe ground of the landing goes on over the town and ends at the torches of the upper gate; on the bridge behind them nobody is safe.
 * Pure: reads and writes nothing.
 */
import {
  generateSurvivalProceduralDecorations, MADE_WAY_LAND, madeWayOf, normalizeMapDocumentV3, oreFreeTiles, SURVIVAL_WORLD_SEED, upsertCellPart,
  type CombatRegion, type ContentRegistry, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2,
} from '../../packages/sim/src/index.js';
import { rowPlaces } from '../map-change-room.js';
import type { RowTables } from '../map-change-rows.js';
import { key, readCinderGround, type Tile } from './ground.js';
import type { ArtEntry } from './mend.js';

export const ASHGUARD_MARK = 'cinder-ashguard-';
export const ASHGUARD_HALL: Tile = [671, 170];
/** The door is the open tile before the step; leaving the hall puts you on the next one. */
export const ASHGUARD_DOOR: Tile = [671, 171];
export const ASHGUARD_DOORSTEP: Tile = [671, 172];
/** The middle of the training ring. Its pieces are one row of tiles each: 1 is the front with the gate, 9 the back. */
export const ASHGUARD_RING: Tile = [670, 159];
const RING_ROWS = 9;

export const ASHGUARD_THINGS: readonly { readonly art: string; readonly at: Tile; readonly flat?: true }[] = [
  { art: 'building_ashguard_hall', at: ASHGUARD_HALL },
  { art: 'prop_ashguard_notices', at: [664, 173] }, { art: 'prop_ashguard_brazier', at: [669, 172] }, { art: 'prop_ashguard_brazier', at: [673, 172] },
  { art: 'prop_ashguard_straw_man_1', at: [677, 168] }, { art: 'prop_ashguard_straw_man_2', at: [678, 169] }, { art: 'prop_ashguard_spears', at: [677, 171] },
  { art: 'prop_ashguard_grindstone', at: [678, 172] }, { art: 'prop_ashguard_cart', at: [676, 174] }, { art: 'prop_ashguard_crates_2', at: [678, 174] },
  { art: 'prop_ashguard_yard_bench', at: [662, 175] }, { art: 'prop_ashguard_name_stone', at: [680, 173] }, { art: 'prop_ashguard_lantern', at: [660, 172] }, { art: 'prop_ashguard_lantern', at: [678, 176] },
  { art: 'prop_ashguard_ring_floor', at: [ASHGUARD_RING[0], ASHGUARD_RING[1] + 4], flat: true },
  ...Array.from({ length: RING_ROWS }, (_, row) => ({ art: `prop_ashguard_ring_${row + 1}`, at: [ASHGUARD_RING[0], ASHGUARD_RING[1] + 4 - row] as const })),
];
export const ASHGUARD_PIECES: readonly string[] = [...new Set(ASHGUARD_THINGS.map(({ art }) => art))];

/** From the landing, whose last row is 191 + 1, up to the torches of the upper gate at 680. The bridge begins at 681. */
export const ASHGUARD_SAFE_GROUND: CombatRegion = { id: 'cinderwake-town', spaceId: 0, policy: 'sanctuary', minX: 646, minY: 153, maxX: 680, maxY: 191, parentId: 'cinderwake' };

export const ASHGUARD_GOALS: readonly { readonly at: Tile; readonly what: string }[] = [
  { at: ASHGUARD_DOOR, what: 'the door of the hall' }, { at: ASHGUARD_DOORSTEP, what: 'the yard before the door' }, { at: [664, 174], what: 'the notice board' },
  { at: [675, 172], what: 'the stall in the tower' }, { at: [670, 160], what: 'the middle of the training ring' }, { at: [677, 170], what: 'the straw men' },
  { at: [660, 166], what: 'the lane behind the hall' }, { at: [668, 178], what: 'the road from the harbour' }, { at: [684, 176], what: 'the bridge behind the upper gate' },
];

const ellipse = (x: number, y: number, middleX: number, middleY: number, wide: number, deep: number): boolean => ((x + 0.5 - middleX) / wide) ** 2 + ((y + 0.5 - middleY) / deep) ** 2 < 1;
const inside = (x: number, y: number, left: number, top: number, right: number, bottom: number): boolean => x >= left && x <= right && y >= top && y <= bottom;
/** Paved ground. It ends where the ash begins to glow. */
export const isAshguardYard = (x: number, y: number): boolean => x <= 678 && ellipse(x, y, 669.4, 173.6, 10.6, 3.3);
/** The trodden lane from the yard round the wing of the hall to the gate of the ring. */
export const isAshguardLane = (x: number, y: number): boolean => inside(x, y, 660, 165, 672, 166) || inside(x, y, 660, 167, 661, 171) || inside(x, y, 670, 163, 671, 164);
const isRing = (x: number, y: number): boolean => ellipse(x, y, 670.5, 159.7, 8.4, 5.6);
export const inAshguardGround = (x: number, y: number): boolean => isAshguardYard(x, y) || isAshguardLane(x, y) || isRing(x, y) || inside(x, y, 664, 165, 677, 172) || inside(x, y, 676, 167, 679, 174);

const GROWS = /blossom|shrub|sedge|crown|crystal|^prop_hide_/u;
const SETTLED: ReadonlySet<string> = new Set(['world_placeable', 'world_chest', 'world_crop', 'world_hive', 'farm_parcel', 'homestead']);

function prefabOf(art: ArtEntry, flat: boolean, assetRegistryRevision: string): MapPrefabDocumentV2 {
  return {
    schemaVersion: 2, kind: 'map_prefab', id: `cinderwake-${art.name.replace(/^(?:building|prop)_/u, '').replaceAll('_', '-')}`, title: art.name,
    width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision,
    tags: ['authored.scenery'], collection: { id: 'cinderwake-ashguard', label: 'Cinderwake Ashguard hall', color: '#b04c34' }, behaviors: [{ kind: 'static' }], cells: [],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: MOVES.has(art.name) ? 'animation' : 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: flat ? 'ground' : 'object', quarterTurns: 0, flipX: false }],
  };
}
/** Fires with more than one drawing. */
const MOVES: ReadonlySet<string> = new Set(['building_ashguard_hall', 'prop_ashguard_brazier']);

export interface BuiltAshguard { readonly document: MapDocumentV3; readonly cells: number; readonly things: number; readonly dropped: readonly string[] }

export function buildAshguard(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltAshguard {
  if (map.objects.some(({ id }) => id.startsWith(ASHGUARD_MARK))) throw new Error('the Ashguard hall is already built');
  const settled = rowPlaces(tables).filter(({ table, row, tileX, tileY }) => SETTLED.has(table) && Number(row.spaceId ?? 0) === 0 && inAshguardGround(tileX, tileY));
  if (settled.length > 0) throw new Error(`somebody has settled on the ground of the Ashguard hall: ${settled.slice(0, 6).map(({ table, tileX, tileY }) => `${table} at ${tileX},${tileY}`).join(', ')}`);

  const ground = readCinderGround(map), level = ground.level(...ASHGUARD_DOOR), cells = { ...map.cells };
  let laid = 0;
  for (let y = 150; y <= 180; y += 1) for (let x = 655; x <= 684; x += 1) {
    if (!inAshguardGround(x, y)) continue;
    const at = key(x, y);
    if (ground.kind(x, y) !== 'ash' || ground.level(x, y) !== level || cells[at] === undefined) throw new Error(`the ground of the Ashguard hall is not level ash at ${at}`);
    const way = isAshguardYard(x, y) ? 'court' : isAshguardLane(x, y) ? 'ashway' : null;
    // The road to the upper gate runs on through the yard as it is.
    if (way === null || madeWayOf(cells[at]!.parts) !== null) continue;
    cells[at] = { ...cells[at]!, parts: upsertCellPart(cells[at]!.parts, { slot: `path:${way}`, family: MADE_WAY_LAND }) }; laid += 1;
  }

  const shown = new Map(map.prefabs.map(prefab => [prefab.id, prefab.placements.map(({ assetName }) => assetName)])), dropped: string[] = [];
  const kept = map.objects.filter(({ id, prefabId, tileX, tileY, layer, enabled }) => {
    if (!enabled || layer === 'ground' || !inAshguardGround(tileX, tileY)) return true;
    const names = shown.get(prefabId) ?? [];
    if (names.length === 0 || !names.every(name => GROWS.test(name))) throw new Error(`${id} stands on the ground of the Ashguard hall`);
    dropped.push(id); return false;
  });
  const hidden = new Set(map.generatedSuppressions), seed = map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED;
  for (const row of tables.world_resource ?? []) if (Number(row.spaceId ?? 0) === 0 && inAshguardGround(Number(row.tileX), Number(row.tileY))) hidden.add(`resource-${String(row.id)}`);
  for (const { id, tileX, tileY } of generateSurvivalProceduralDecorations(seed, registry)) if (inAshguardGround(tileX, tileY)) hidden.add(`decoration-${id}`);
  for (const name of oreFreeTiles(inAshguardGround, seed, registry)) hidden.add(name);

  const prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab]));
  const objects = ASHGUARD_THINGS.map(({ art, at: [tileX, tileY], flat = false }): MapObjectInstance => {
    const made = prefabOf(artOf(art), flat, assetRegistryRevision), prefab = prefabs.get(made.id) ?? made; prefabs.set(prefab.id, prefab);
    return { id: `${ASHGUARD_MARK}${art.replace(/^(?:building|prop)_ashguard_/u, '').replaceAll('_', '-')}-${tileX}-${tileY}`, prefabId: prefab.id, prefabRevision: prefab.revision, tileX, tileY,
      elevation: ground.level(tileX, tileY), layer: flat ? 'ground' : 'objects', quarterTurns: 0, flipX: false, enabled: true };
  });
  if (!(map.combatRegions ?? []).some(({ id }) => id === ASHGUARD_SAFE_GROUND.parentId)) throw new Error('Cinderwake has no region of its own');
  return {
    document: normalizeMapDocumentV3({ ...map, cells, prefabs: [...prefabs.values()], objects: [...kept, ...objects], generatedSuppressions: [...hidden].sort(),
      combatRegions: [...map.combatRegions ?? [], ASHGUARD_SAFE_GROUND] }),
    cells: laid, things: objects.length, dropped,
  };
}
