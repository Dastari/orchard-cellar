import { camelCase, MAP_CHANGE_TABLES, rowsUnderMapChange, type MapChangeBox, type MapChangeRowReport, type MapChangeRowTables, type MapChangeTable } from '@orchard/engine';
import { TILE_SIZE_FIXED, type MapDocumentV3, type WildRow } from '@orchard/sim';

/** Room around a change: a chest beyond a new river may have lost its way out. */
const ROOM = 16, CELL = 32, CHUNK = 16;
/** What the world does not show to Studio, in words. Chests are read as placed things; the old table of chests is the world's to check. The gate stays shut until somebody has looked at these too. */
const UNSEEN: Partial<Record<MapChangeTable, string>> = { player_spawn: 'wake-up places', crop_patch: 'old crops', world_chest: 'old chests' };

export interface Belongings {
  /** `clear` is the only one that opens the gate. */
  readonly state: 'clear' | 'harm' | 'unseen';
  readonly harmed: readonly MapChangeRowReport[]; readonly looked: number; readonly unseen: readonly string[];
}

/** The parts of the map that differ, each with room around it. Parts that touch are one. */
export function changedBoxes(before: MapDocumentV3, after: MapDocumentV3): MapChangeBox[] {
  const cells = new Map<string, MapChangeBox>();
  const touch = (x: number, y: number) => {
    const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`, known = cells.get(key);
    cells.set(key, known === undefined ? { minX: x, minY: y, maxX: x, maxY: y } : { minX: Math.min(known.minX, x), minY: Math.min(known.minY, y), maxX: Math.max(known.maxX, x), maxY: Math.max(known.maxY, y) });
  };
  const other = (one: MapDocumentV3['cells'], two: MapDocumentV3['cells']) => { for (const key in one) if (one[key] !== two[key] && JSON.stringify(one[key]) !== JSON.stringify(two[key])) { const at = key.indexOf(','); touch(Number(key.slice(0, at)), Number(key.slice(at + 1))); } };
  if (before.cells !== after.cells) { other(after.cells, before.cells); other(before.cells, after.cells); }
  const objects = new Map(before.objects.map(object => [object.id, object]));
  for (const object of after.objects) { const old = objects.get(object.id); objects.delete(object.id); if (old === object || JSON.stringify(old) === JSON.stringify(object)) continue; touch(object.tileX, object.tileY); if (old) touch(old.tileX, old.tileY); }
  for (const { tileX, tileY } of objects.values()) touch(tileX, tileY);
  const stairs = (map: MapDocumentV3) => new Map((map.transitions ?? []).map(value => [JSON.stringify(value), value])), was = stairs(before), is = stairs(after);
  for (const [one, two] of [[was, is], [is, was]] as const) for (const [key, { lowerTileX, lowerTileY }] of one) if (!two.has(key)) touch(lowerTileX, lowerTileY);
  let boxes = [...cells.values()].map(({ minX, minY, maxX, maxY }) => ({ minX: Math.max(0, minX - ROOM), minY: Math.max(0, minY - ROOM), maxX: Math.min(after.width - 1, maxX + ROOM), maxY: Math.min(after.height - 1, maxY + ROOM) }));
  for (let joined = true; joined;) {
    joined = false; const left: MapChangeBox[] = [];
    for (const box of boxes) { const at = left.findIndex(one => one.minX <= box.maxX && box.minX <= one.maxX && one.minY <= box.maxY && box.minY <= one.maxY); if (at < 0) { left.push(box); continue; } const one = left[at]!; left[at] = { minX: Math.min(one.minX, box.minX), minY: Math.min(one.minY, box.minY), maxX: Math.max(one.maxX, box.maxX), maxY: Math.max(one.maxY, box.maxY) }; joined = true; }
    boxes = left;
  }
  return boxes;
}

const edgeOf = ({ minX, minY, maxX, maxY }: MapChangeBox): (readonly [number, number])[] => {
  const tiles: (readonly [number, number])[] = []; for (let x = minX; x <= maxX; x += 1) tiles.push([x, minY], [x, maxY]); for (let y = minY + 1; y < maxY; y += 1) tiles.push([minX, y], [maxX, y]); return tiles;
};

/** May this map go live? By the same rules a release is checked with (`rowsUnderMapChange`): nothing a player owns may end under water,
 * in a wall or without a way to it. A table nobody could read keeps the gate shut, as nobody knows what is in it. */
export async function belongingsUnder(before: MapDocumentV3, after: MapDocumentV3, read: (bounds: { minimumX: number; minimumY: number; maximumX: number; maximumY: number }) => Promise<MapChangeRowTables>): Promise<Belongings> {
  const boxes = changedBoxes(before, after), harmed: MapChangeRowReport[] = []; let looked = 0;
  if (boxes.length === 0) return { state: 'clear', harmed, looked, unseen: [] };
  const over = boxes.reduce((all, box) => ({ minX: Math.min(all.minX, box.minX), minY: Math.min(all.minY, box.minY), maxX: Math.max(all.maxX, box.maxX), maxY: Math.max(all.maxY, box.maxY) }));
  const tables = await read({ minimumX: Math.floor(over.minX / CHUNK), minimumY: Math.floor(over.minY / CHUNK), maximumX: Math.floor(over.maxX / CHUNK), maximumY: Math.floor(over.maxY / CHUNK) });
  const seen = new Set(Object.keys(tables).map(camelCase)), unseen = (Object.keys(MAP_CHANGE_TABLES) as MapChangeTable[]).filter(table => !seen.has(camelCase(table))).map(table => UNSEEN[table] ?? table.replaceAll('_', ' '));
  // Whoever could walk in from outside before must still be able to: the edge of the box stands for the rest of the island.
  for (const box of boxes) { const { rows } = rowsUnderMapChange(before, after, tables, box, edgeOf(box)); looked += rows.length; harmed.push(...rows.filter(({ fate }) => fate !== 'stays')); }
  return { state: harmed.length > 0 ? 'harm' : unseen.length > 0 ? 'unseen' : 'clear', harmed, looked, unseen };
}

/** Things of players that Studio does not follow as they change, by the word for one of them. */
const QUIET = { world_hive: 'hive', world_crop: 'crop', world_soil: 'tilled_field', world_item: 'dropped_thing', world_campfire_state: 'campfire' } as const;
export function quietRows(tables: MapChangeRowTables): WildRow[] {
  return Object.entries(QUIET).flatMap(([table, kind]) => (tables[table] ?? []).flatMap((row, index) => {
    const tile = (whole: string, fine: string) => row[whole] === undefined ? Math.floor(Number(row[fine]) / TILE_SIZE_FIXED) : Number(row[whole]), tileX = tile('tileX', 'x'), tileY = tile('tileY', 'y');
    return Number.isInteger(tileX) && Number.isInteger(tileY) ? [{ id: `${table}:${index}`, kind, tileX, tileY, tree: false }] : [];
  }));
}
