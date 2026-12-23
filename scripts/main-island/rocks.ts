/** Rocks with a reason: on headlands and off them in the surf, fallen below cliffs, around ore, in the desert and in the river. Nothing that can be mined moves. */
import { northRampBanks, type MapDocumentV3, type MapObjectInstance } from '../../packages/sim/src/index.js';
import type { RowTables } from '../map-change-rows.js';
import { distances, noise } from './coast.js';
import { type GroundPlan, inMainIsland, key, MAIN_ISLAND } from './ground.js';

/** The pieces drawn for Willowharbour, with the tiles they fill left and right of their own. */
const PIECES = {
  boulders: ['village-nature-rock-a', -1, 1], wall: ['village-nature-rock-c', -2, 1], pair: ['village-nature-rock-b', -1, 0], lump: ['village-nature-rock-d', -1, 0],
  mossyA: ['village-scenery-rock-mossy-a', 0, 0], mossyB: ['village-scenery-rock-mossy-b', 0, 0], mossyC: ['village-scenery-rock-mossy-c', 0, 0],
  reef: ['village-nature-searock-a-idle', -1, 1], reefB: ['village-nature-searock-b-idle', -1, 0], reefLong: ['village-nature-searock-c-idle', -2, 1], reefD: ['village-nature-searock-d-idle', -1, 0], stack: ['village-nature-searock-e-idle', -1, 0], needle: ['village-nature-searock-f-idle', 0, 0],
} as const satisfies Record<string, readonly [string, number, number]>;
type Piece = keyof typeof PIECES;
export const ROCK_PREFABS: readonly string[] = Object.values(PIECES).map(([id]) => id);
const REEFS: readonly (readonly [Piece, ...Piece[]])[] = [['reef', 'reefD'], ['reefD', 'reefD', 'reefB'], ['stack', 'reefD', 'reefB'], ['reefLong', 'reefD'], ['reefB', 'reefD'], ['reefD', 'reefB'], ['needle', 'reefB', 'reefD'], ['reefB', 'reefD', 'reefD', 'reef']];
type Tile = readonly [number, number];

export function placeRocks(plan: GroundPlan, map: MapDocumentV3, tables: RowTables, taken: ReadonlySet<string>, clear: (x: number, y: number) => boolean): MapObjectInstance[] {
  const known = new Set(map.prefabs.map(({ id }) => id)), missing = ROCK_PREFABS.filter(id => !known.has(id));
  if (missing.length > 0) throw new Error(`publish the new Willowharbour first: the map lacks its rocks (${missing.join(', ')})`);
  const revision = new Map(map.prefabs.map(({ id, revision: at }) => [id, at])), full = new Set(taken), objects: MapObjectInstance[] = [], island: Tile[] = [];
  for (let y = MAIN_ISLAND.minY + 6; y <= MAIN_ISLAND.maxY - 6; y += 1) for (let x = MAIN_ISLAND.minX + 6; x <= MAIN_ISLAND.maxX - 6; x += 1) island.push([x, y]);
  const banks = [...northRampBanks(plan.transitions)], byStair = (x: number, y: number) => banks.some(({ left, right, lowerTileY }) => x >= left - 3 && x <= right + 3 && Math.abs(y - lowerTileY) <= 5);
  const isWet = (x: number, y: number) => plan.ground(x, y) === 'sea' || plan.ground(x, y) === 'fresh_water';
  const put = (piece: Piece, x: number, y: number): boolean => {
    const [prefabId, left, right] = PIECES[piece], wet = /searock/u.test(prefabId), tiles = Array.from({ length: right - left + 1 }, (_, i) => [x + left + i, y] as const);
    // A rock never touches another thing side by side, so there is always a way past it. A river draws its banks inside its own tiles, so its rocks keep off them.
    if (tiles.some(([tx, ty]) => !inMainIsland(tx, ty) || full.has(key(tx, ty)) || clear(tx, ty) || byStair(tx, ty) || plan.level(tx, ty) !== plan.level(x, y) || isWet(tx, ty) !== wet
      || (!wet ? [[-1, 0], [1, 0], [0, 1]] : plan.ground(tx, ty) === 'fresh_water' ? [[-1, 0], [1, 0], [0, 1], [0, -1]] : [[0, 1], [0, -1]]).some(([dx, dy]) => isWet(tx + dx!, ty + dy!) !== wet || plan.level(tx + dx!, ty + dy!) !== plan.level(x, y)))) return false;
    for (const [tx, ty] of tiles) full.add(key(tx, ty));
    objects.push({ id: `main-island-rock-${x}-${y}`, prefabId, prefabRevision: revision.get(prefabId)!, tileX: x, tileY: y, elevation: plan.level(x, y), layer: 'objects', quarterTurns: 0, flipX: false, enabled: true });
    return true;
  };
  const pick = <T>(list: readonly T[], x: number, y: number): T => list[Math.floor((noise(x * 7, y * 7, 3, 11) + 1) / 2 * list.length * .999)]!;
  /** The best places first, each a good way from the others. */
  const spread = (places: readonly (readonly [number, number, number])[], apart: number): Tile[] => { const chosen: Tile[] = []; for (const [, x, y] of [...places].sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1])) if (chosen.every(([cx, cy]) => Math.hypot(cx - x, cy - y) >= apart)) chosen.push([x, y]); return chosen; };

  // Headlands: where little land lies around the shore. Boulders on the sand, a reef before it.
  const toSea = distances((x, y) => plan.ground(x, y) === 'sea'), toLand = distances((x, y) => plan.ground(x, y) !== 'sea');
  const share = (x: number, y: number) => { let land = 0, all = 0; for (let dy = -7; dy <= 7; dy += 1) for (let dx = -7; dx <= 7; dx += 1) if (dx * dx + dy * dy <= 49) { all += 1; land += Number(plan.ground(x + dx, y + dy) !== 'sea'); } return land / all; };
  const heads = spread(island.filter(([x, y]) => plan.ground(x, y) === 'beach' && toSea(x, y) === 1).map(([x, y]) => [share(x, y), x, y] as const).filter(([land]) => land < .45), 17);
  for (const [x, y] of heads) {
    const around = island.filter(([tx, ty]) => Math.hypot(tx - x, ty - y) <= 6), shore = around.filter(([tx, ty]) => plan.ground(tx, ty) === 'beach' && toSea(tx, ty) >= 2), surf = around.filter(([tx, ty]) => toLand(tx, ty) >= 2 && toLand(tx, ty) <= 4);
    const near = (list: Tile[], at: Tile) => list.sort((a, b) => Math.hypot(a[0] - at[0], a[1] - at[1]) - Math.hypot(b[0] - at[0], b[1] - at[1]) || a[1] - b[1] || a[0] - b[0]);
    const big = near(shore, [x, y]).find(([tx, ty]) => put(pick(['pair', 'lump', 'boulders'], tx, ty), tx, ty)); if (big !== undefined) near(shore, [big[0] + 3, big[1] + 1]).find(([tx, ty]) => put(pick(['mossyA', 'mossyB', 'mossyC'], tx, ty), tx, ty));
    // Each headland has its own rocks in the surf: mostly low reefs, now and then a tall stack.
    const group = REEFS[Math.floor(hashed(x, y) * REEFS.length * .999)]!, main = near(surf, [x, y]).find(([tx, ty]) => put(group[0], tx, ty));
    if (main !== undefined) group.slice(1).forEach((piece, i) => { const turn = hashed(y + i * 5, x) * 6.3; near(surf, [main[0] + 4 * Math.cos(turn), main[1] + 3 * Math.sin(turn)]).slice(0, 12).find(([tx, ty]) => put(piece, tx, ty)); });
  }
  // Below cliffs: a rock that fell, and its smaller piece.
  for (const [x, y] of spread(island.filter(([x, y]) => plan.level(x, y) < plan.level(x, y - 2) && plan.level(x, y) === plan.level(x, y - 1) && !isWet(x, y)).map(([x, y]) => [hashed(x, y), x, y] as const), 13))
    if (put(pick(['pair', 'lump', 'mossyA'], x, y), x, y)) for (const side of [2, -3]) if (put(pick(['mossyB', 'mossyC'], x + side, y), x + side, y + 1)) break;
  // Ore and big rocks lie in an outcrop: rocks behind them, the front and both sides open.
  for (const row of [...tables.world_resource ?? []].filter(row => /^(ore_|rock_)/u.test(String(row.kind)) && Number(row.spaceId ?? 0) === 0 && inMainIsland(Number(row.tileX), Number(row.tileY))).sort((a, b) => Number(a.id) - Number(b.id))) {
    const x = Number(row.tileX), y = Number(row.tileY), flip = hashed(x, y) > .5 ? 1 : -1;
    put(pick(['mossyA', 'mossyB', 'mossyC'], x, y), x + flip * 2, y - 1); if (hashed(y, x) > .4) put(pick(['pair', 'lump'], x, y), x - flip * 2 + Number(flip < 0), y - 2);
  }
  // The open desert and dry grass, and the bends of the river.
  for (const [x, y] of spread(island.filter(([x, y]) => plan.ground(x, y) === 'desert').map(([x, y]) => [hashed(x, y), x, y] as const), 12)) if (put(pick(['lump', 'pair', 'boulders'], x, y), x, y)) put('mossyC', x + 3, y + 1);
  for (const [x, y] of spread(island.filter(([x, y]) => plan.ground(x, y) === 'fresh_water' && plan.level(x, y) === 0 && !isWet(x - 2, y) && isWet(x + 1, y)).map(([x, y]) => [hashed(x, y), x, y] as const), 24)) put('reefD', x, y);
  return objects;
}
const hashed = (x: number, y: number) => (noise(x * 13 + .5, y * 17 + .5, 1.7, 23) + 1) / 2;
