/**
 * The new harbour of Cinderwake on the map of the day: the masonry dock and what stood on it go, a quay of basalt columns takes its place on the same tiles. Pure: reads and writes nothing.
 * What blocks stands where a pile, a barrel, a crate, a bench or a torch blocked before, so every way stays as it is. Edges, planks and kerbs are flat and block nothing.
 * The floor ends in whole slabs, so it runs out into the ash and into the road that is there, the old one or a new one.
 */
import { normalizeMapDocumentV3, type MapDocumentV3, type MapObjectInstance } from '../../packages/sim/src/index.js';
import { key } from './ground.js';
import type { ArtEntry } from './mend.js';

export type Tile = readonly [x: number, y: number];
/** `frame` picks one of the pictures of a piece. A `flat` piece lies on the ground, so that everybody is drawn over it. */
export interface Piece { readonly art: string; readonly frame: number; readonly at: Tile; readonly flat: boolean }
type Where = (x: number, y: number) => boolean;
const within = (x0: number, y0: number, x1: number, y1: number): Where => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const tilesOf = (x0: number, y0: number, x1: number, y1: number): Tile[] => Array.from({ length: (x1 - x0 + 1) * (y1 - y0 + 1) }, (_, i) => [x0 + i % (x1 - x0 + 1), y0 + Math.floor(i / (x1 - x0 + 1))] as const);

/** Edges and corners for a quay of any shape. At a corner in the south the wall of the southern edge goes on; the corner itself has the side. Which of its pictures an edge or the floor shows follows from the tile (`tile-frame.ts` of the engine), so neighbours close without a seam. */
export function quayEdges(tiles: readonly Tile[], quay: Where, sea: Where): Piece[] {
  const found: Piece[] = [], lay = (art: string, frame: number, at: Tile) => found.push({ art, frame, at, flat: true });
  for (const [x, y] of tiles) {
    if (!quay(x, y)) continue;
    const n = sea(x, y - 1), e = sea(x + 1, y), s = sea(x, y + 1), w = sea(x - 1, y);
    if (n) lay('edge_north', 0, [x, y]); if (w && !s) lay('edge_west', 0, [x, y]); if (e && !s) lay('edge_east', 0, [x, y]); if (s) lay('edge_south', 0, [x, y]);
    ([[s && w, 0], [s && e, 1], [n && w, 2], [n && e, 3], [!s && !w && sea(x - 1, y + 1), 4], [!s && !e && sea(x + 1, y + 1), 5], [!n && !w && sea(x - 1, y - 1), 6], [!n && !e && sea(x + 1, y - 1), 7]] as const).forEach(([here, frame]) => { if (here) lay('corner', frame, [x, y]); });
  }
  return found;
}
/** Planks on these tiles. How they join follows from the shape, like with a fence. `along`: the way goes north and south. */
export const jetty = (tiles: readonly Tile[], way: 'across' | 'along' = 'across'): Piece[] => tiles.map(at => ({ art: `jetty_${way}`, frame: 0, at, flat: true }));

/** The dock of Cinderwake: the big quay and its narrow end in the south. */
const SITE = [643, 200, 658, 215] as const, onSite: Where = (x, y) => within(643, 200, 658, 211)(x, y) || within(643, 212, 654, 215)(x, y);
/** Corners that broke away. A pile closed each of them before. */
export const BROKEN: readonly Tile[] = [[643, 215], [654, 215], [658, 211]];
const things = (art: string, ...at: readonly (readonly [x: number, y: number, frame?: number])[]): Piece[] => at.map(([x, y, frame = 0]) => ({ art, frame, at: [x, y], flat: false })), flat = (pieces: readonly Piece[]) => pieces.map(piece => ({ ...piece, flat: true }));
export function harbourPieces(sea: Where): Piece[] {
  const broken = new Set(BROKEN.map(at => key(...at))), quay: Where = (x, y) => onSite(x, y) && !broken.has(key(x, y)), water: Where = (x, y) => broken.has(key(x, y)) || sea(x, y);
  return [
    ...tilesOf(...SITE).filter(([x, y]) => quay(x, y)).map((at): Piece => ({ art: quay(at[0], at[1] - 1) ? 'floor_joined' : 'floor', frame: 0, at, flat: true })), ...quayEdges(tilesOf(...SITE), quay, water),
    ...flat(things('kerb_west', [643, 203], [643, 204, 1], [643, 207, 2], [643, 208, 3], [643, 209])), ...flat(things('kerb_east', [658, 208], [658, 209, 1])),
    ...flat(things('sea_stair', [648, 215])),
    ...jetty(tilesOf(642, 211, 644, 212)),
    // Charred timber where the stone has gone, on piles that stand in the water.
    ...jetty(tilesOf(645, 214, 646, 215)), ...jetty(tilesOf(651, 214, 654, 215)), ...jetty(tilesOf(655, 210, 658, 211)), ...things('jetty_pile', [645, 217], [646, 217], [651, 217], [653, 217], [656, 213], [657, 213]),
    ...things('jetty_pile', [642, 213, 1]), ...things('jetty_post', [642, 210]),
    ...things('columns_1', [643, 200]), ...things('columns_2', [658, 200], [658, 206]), ...things('columns_3', [643, 206]), ...things('columns_4', [643, 210]), ...things('columns_5', [649, 212]), ...things('columns_6', [643, 215]), ...things('columns_7', [654, 215], [658, 211]),
    ...things('bollard', [655, 211], [647, 215], [650, 215, 1]), ...things('mooring_line', [654, 212]),
    ...things('lamp', [650, 200], [654, 200, 1], [650, 197], [654, 197, 1], [657, 206, 1], [644, 209], [648, 213]),
    ...things('barrel', [648, 201], [652, 201, 1], [644, 202, 2], [645, 203], [657, 208, 1], [656, 209, 2], [644, 214]), ...things('crate', [645, 202], [646, 202, 1], [644, 203, 2], [656, 208], [657, 209, 1]),
    ...things('sign', [646, 205]), ...things('bench', [655, 204]), ...things('crane', [645, 214]), ...things('coil', [653, 214]),
  ];
}

/** Every piece of the set and what the map editor calls it, one name a picture. All of them go onto the map, used or not: its palette shows what the map knows. Edges, floor and planks have one name for all their pictures: the game takes the one that fits. */
export const HARBOUR_SET: Readonly<Record<string, readonly string[]>> = {
  floor: ['Quay floor, where it begins'], floor_joined: ['Quay floor'],
  edge_south: ['Quay edge, south'], edge_north: ['Quay edge, north'], edge_west: ['Quay edge, west'], edge_east: ['Quay edge, east'],
  corner: [...['south-west', 'south-east', 'north-west', 'north-east'].map(side => `Quay corner, ${side}`), ...['south-west', 'south-east', 'north-west', 'north-east'].map(side => `Quay inner corner, ${side}`)],
  kerb_south: ['Kerb, south', 'Kerb, south 2', 'Kerb, south 3', 'Broken kerb, south'], kerb_west: ['Kerb, west', 'Kerb, west 2', 'Kerb, west 3', 'Broken kerb, west'], kerb_east: ['Kerb, east', 'Kerb, east 2', 'Kerb, east 3', 'Broken kerb, east'],
  wall: ['Quay wall, left end', 'Quay wall', 'Quay wall 2', 'Quay wall 3', 'Quay wall 4', 'Quay wall, right end'], sea_stair: ['Stair into the water'], ladder: ['Quay ladder'],
  jetty_across: ['Jetty'], jetty_along: ['Jetty, boards across the way'], jetty_pile: ['Jetty pile', 'Mooring pile'], jetty_post: ['Jetty post'],
  bollard: ['Mooring stone', 'Mooring stone 2'], mooring_line: ['Mooring stone with a line'], lamp: ['Quay lamp, arm to the right', 'Quay lamp, arm to the left'], crate: ['Charred crate', 'Charred crate 2', 'Charred crate 3'], barrel: ['Charred barrel', 'Charred barrel 2', 'Charred barrel 3'],
  coil: ['Coil of rope'], bench: ['Quay bench'], sign: ['Harbour sign'], crane: ['Quay crane'], columns_1: ['Tall basalt columns'], columns_2: ['Basalt columns'], columns_3: ['Basalt columns and stumps'], columns_4: ['Basalt stump'], columns_5: ['Low basalt stumps'], columns_6: ['Broken corner, columns in the west'], columns_7: ['Broken corner, columns in the east'],
};
/** What lies on the ground. A `flat` piece is one of these. */
const LIES = /^(?:floor|edge|corner|kerb|wall|sea_stair|ladder|jetty_a)/u;
/** Planks join by themselves: one prefab for all their pictures, the way fences and hedges have it. */
const JOINS = /^jetty_a/u;
export const harbourPrefabId = (art: string, frame: number): string => JOINS.test(art) ? `smart-harbour-${art.replaceAll('_', '-')}` : `cinderwake-harbour-${art.replaceAll('_', '-')}-${frame}`;

/** What the old dock is made of. The chest and the boat belong to the world and stay. */
const OLD = /^(?:tile_cf_quay_|prop_cf_(?:quay_(?:pile|freight)|barrel|fishing_dock|camp_bench|hearth_harbour_sign|standing_torch)$)/u;
const oldArea = within(640, 196, 659, 216), MARK = 'cinder-harbour-';
/** Of flat pieces on one row the game draws the later name over the earlier one. */
const ORDER = ['floor', 'edge', 'corner', 'kerb', 'sea_stair', 'jetty_a'], order = (art: string) => { const at = ORDER.findIndex(start => art.startsWith(start)); return at < 0 ? ORDER.length : at; };
export interface BuiltHarbour { readonly document: MapDocumentV3; readonly cells: number; readonly dropped: readonly string[]; readonly things: number }
/** `artOf` finds the picture of a piece. */
export function buildHarbour(map: MapDocumentV3, artOf: (piece: string) => ArtEntry, assetRegistryRevision: string): BuiltHarbour {
  if (map.objects.some(({ id }) => id.startsWith(MARK))) throw new Error('the new harbour is already built');
  const prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), dropped = new Set(map.objects.filter(({ prefabId, tileX, tileY }) => oldArea(tileX, tileY) && prefabs.get(prefabId)!.placements.every(({ assetName }) => OLD.test(assetName))).map(({ id }) => id));
  for (const [name, titles] of Object.entries(HARBOUR_SET)) for (const [frame, title] of titles.entries()) {
    const id = harbourPrefabId(name, frame), art = artOf(`harbour_${name}`), lies = LIES.test(name);
    prefabs.set(id, { schemaVersion: 2, kind: 'map_prefab', id, title, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision, tags: ['authored.scenery', ...JOINS.test(name) ? ['studio.smart-family'] : []],
      collection: { id: 'cinderwake-harbour', label: 'Cinderwake harbour', color: '#4c495e' }, behaviors: [{ kind: 'static' }], cells: [],
      placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'variant', name: 'base', frameIndex: frame }, tileX: 0, tileY: 0, elevation: 0, layer: lies ? 'ground' : 'object', quarterTurns: 0, flipX: false }] });
  }
  const cells = { ...map.cells }; for (const at of BROKEN) { const cell = { ...cells[key(...at)]!, surface: 'water', biome: 'water', elevation: 0 } as MapDocumentV3['cells'][string] & { collision?: unknown; collisionReason?: unknown; parts?: unknown }; delete cell.collision; delete cell.collisionReason; delete cell.parts; cells[key(...at)] = cell; }
  const sea: Where = (x, y) => map.cells[key(x, y)]?.surface === 'water', objects = harbourPieces(sea).map(({ art: name, frame, at: [tileX, tileY], flat: lies }): MapObjectInstance => {
    const id = harbourPrefabId(name, frame);
    return { id: `${MARK}${order(name)}-${name.replaceAll('_', '-')}-${tileX}-${tileY}${name === 'corner' ? `-${frame}` : ''}`, prefabId: id, prefabRevision: 1, tileX, tileY, elevation: 0, layer: lies ? 'ground' : 'objects', quarterTurns: 0, flipX: false, enabled: true };
  });
  // The prefabs of the old dock stay: the four bridges and other quays use some of them, and the undo needs the rest.
  const kept = map.objects.filter(({ id }) => !dropped.has(id));
  return { document: normalizeMapDocumentV3({ ...map, cells, prefabs: [...prefabs.values()], objects: [...kept, ...objects] }), cells: BROKEN.length, dropped: [...dropped], things: objects.length };
}
