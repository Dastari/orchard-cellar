/** The brush for bridges: one stroke over a river, or over a valley, lays a whole bridge from bank to bank, as wide as the road that arrives. It only knows maps,
 * neither a screen nor a tool.
 *
 * The stroke says where and which way; the banks are found by themselves, so it may stop short of them or run past. A press on the water without
 * a stroke takes the shorter way across. What cannot be built is refused in plain words.
 *
 * The way over a bridge is a deck (wiki: Architecture/Decks): the river stays a river, and boats go through below. */
import { deckGround, deckOfTiles } from './deck-brush.js';
import { deckCharAt, type MapDeck } from './map-decks.js';
import { bridgePrefab, bridgePrefabId, isBridgePrefabId } from './bridge-prefabs.js';
import { bridgeDeck, bridgePieces, BRIDGE_HIGH, type BridgeKind, type BridgePlace, type BridgePlan } from './bridge-set.js';
import type { HousePicture } from './house-prefabs.js';
import { mapCellKey, resolvedMapCellAt } from './map-document.js';
import { resolvedMapBiomeAt, terrainDocumentForMapV3, type MapDocumentV3, type MapObjectInstance } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import { mapObjectIsGroundDecal, mapObjectOccupiedCells } from './map-object-occupancy.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';
import { pavingFamilyOf } from './paving-ground.js';
import { wildKindOf } from './wild-growth.js';

export interface BridgeChoice { readonly kind: BridgeKind; readonly place: BridgePlace; readonly lanterns: boolean; /** Tiles from wall to wall, or null for the width of the road. */ readonly width: number | null }
export interface BridgeChange {
  readonly plan: BridgePlan;
  readonly prefabs: readonly MapPrefabDocumentV2[]; readonly added: readonly MapObjectInstance[];
  /** What carries the people. */ readonly deck: MapDeck;
  /** Everything the bridge covers: nothing may grow there. */ readonly closed: readonly MapPoint[];
}
export type BridgeStroke = { readonly ok: true; readonly change: BridgeChange } | { readonly ok: false; readonly why: string; /** What was meant, as far as it is known. */ readonly tiles: readonly MapPoint[] };

/** The longest bridge, and how much farther than the middle of the way a bank may lie at its edge. */
export const BRIDGE_MOST = 39, BRIDGE_WIDEST = 6;
const CROOKED = 4, ROAD_NEAR = 3;
const upright = { quarterTurns: 0, flipX: false, enabled: true } as const;

interface Ground { readonly inside: boolean; readonly water: boolean; readonly river: boolean; readonly elevation: number; readonly road: string | null }

/** The bridge for a stroke, or why there is none. `stamp` begins the names of its objects: no other bridge may have the same. */
export function bridgeStroke(document: MapDocumentV3, from: MapPoint, to: MapPoint, choice: BridgeChoice, pictures: HousePicture, stamp: string): BridgeStroke {
  const plan = bridgePlanFor(document, from, to, choice); return typeof plan === 'string' ? { ok: false, why: plan, tiles: [from, to] } : layBridge(document, plan, pictures, stamp);
}

/** Where a stroke puts a bridge, or in plain words why nowhere. */
export function bridgePlanFor(document: MapDocumentV3, from: MapPoint, to: MapPoint, choice: BridgeChoice): BridgePlan | string {
  const terrain = terrainDocumentForMapV3(document), known = new Map<string, Ground>();
  /** `at` runs along the bridge, `side` across it. */
  const ground = (along: boolean, at: number, side: number): Ground => {
    const tileX = along ? side : at, tileY = along ? at : side, key = mapCellKey(tileX, tileY); let found = known.get(key);
    if (found === undefined) {
      if (tileX < 0 || tileY < 0 || tileX >= document.width || tileY >= document.height) found = { inside: false, water: false, river: false, elevation: 0, road: null };
      else {
        const { surface, elevation, parts } = resolvedMapCellAt(terrain, tileX, tileY), biome = resolvedMapBiomeAt(document, tileX, tileY), water = surface === 'water';
        found = { inside: true, water, river: water && biome === 'freshwater', elevation, road: pavingFamilyOf(parts)?.id ?? null };
      }
      known.set(key, found);
    }
    return found;
  };
  /** The water around one tile of a line, from its first to its last tile. */
  const run = (along: boolean, at: number, side: number): readonly [number, number] | null => {
    if (!ground(along, at, side).water) return null;
    let first = at, last = at; while (last - first < BRIDGE_MOST && ground(along, first - 1, side).water) first -= 1; while (last - first < BRIDGE_MOST && ground(along, last + 1, side).water) last += 1;
    return [first, last];
  };
  const valley = valleyPlan(ground, from, to, choice); if (valley !== null) return valley;
  const wide = Math.abs(to.tileX - from.tileX), high = Math.abs(to.tileY - from.tileY);
  let along = high > wide;
  if (wide === 0 && high === 0) {
    const across = run(false, from.tileX, from.tileY), down = run(true, from.tileY, from.tileX); if (across === null || down === null) return 'Press on the water, or draw from one bank to the other.';
    along = down[1] - down[0] < across[1] - across[0];
  }
  const start = along ? from.tileY : from.tileX, end = along ? to.tileY : to.tileX, own = along ? from.tileX : from.tileY, other = along ? to.tileX : to.tileY;
  // The first water on the way, in the line where the stroke began.
  let water: readonly [number, number] | null = null; for (let at = start, step = Math.sign(end - start) || 1; water === null; at += step) { water = run(along, at, own); if (at === end) break; }
  if (water === null) return 'There is no water between these two places.';

  if (!ground(along, water[0], own).river) return 'A bridge crosses a river. Over the sea, lay planks.';

  let first = Math.min(own, other), width = Math.abs(other - own) + 1;
  if (choice.width !== null || width === 1) {
    const [near, far] = start <= end ? [water[0], water[1]] : [water[1], water[0]], out = start <= end ? 1 : -1;
    const road = roadAt(side => (at => ground(along, at, side)), own, near, -out) ?? roadAt(side => (at => ground(along, at, side)), own, far, out);
    if (choice.width === null) { first = road?.[0] ?? own; width = road?.[1] ?? 2; }
    else { width = choice.width; first = road !== null && road[1] >= width ? Math.min(Math.max(own, road[0]), road[0] + road[1] - width) : road !== null ? road[0] : own; }
  }
  if (width > BRIDGE_WIDEST) return `A bridge is ${BRIDGE_WIDEST} tiles wide at most.`;

  // The walls stand beside the way, and their ends need a bank as well.
  let [west, east] = water;
  for (let side = first - 1; side <= first + width; side += 1) {
    let line: readonly [number, number] | null = null; for (let at = water[0]; at <= water[1] && line === null; at += 1) line = run(along, at, side);
    if (line !== null) { west = Math.min(west, line[0]); east = Math.max(east, line[1]); }
  }
  const span = east - west + 1; if (span > BRIDGE_MOST) return `The water is too wide here: a bridge crosses ${BRIDGE_MOST} tiles at most.`;
  if (water[0] - west > CROOKED || east - water[1] > CROOKED) return 'The banks run too far apart here. Straighten the river, or build a little further on.';
  const height = ground(along, water[0], own).elevation;
  for (let side = first - 1; side <= first + width; side += 1) for (let at = west - 1; at <= east + 1; at += 1) {
    const { inside, water: wet, river, elevation } = ground(along, at, side), bank = at < west || at > east;
    if (!inside) return 'The edge of the map is too near.';
    if (elevation !== height) return 'Both banks must be as high as the water between them.';
    if (bank && wet) return 'There is no bank for one end of the bridge.';
    if (wet && !river) return 'A bridge crosses a river. Over the sea, lay planks.';
  }
  const paving = [ground(along, west - 1, first).road, ground(along, east + 1, first).road].find(road => road !== null) ?? null;
  return { kind: choice.kind, place: choice.place, deck: bridgeDeck(choice.kind, choice.place, paving), along, tileX: along ? first : west, tileY: along ? west : first, span, width, lanterns: choice.lanterns };
}
/** The bridge from hill to hill, in plain words why there is none, or null when the stroke does not leave a hill. */
function valleyPlan(ground: (along: boolean, at: number, side: number) => Ground, from: MapPoint, to: MapPoint, choice: BridgeChoice): BridgePlan | string | null {
  const start = ground(false, from.tileX, from.tileY), end = ground(false, to.tileX, to.tileY), height = Math.min(start.elevation, end.elevation), along = Math.abs(to.tileY - from.tileY) > Math.abs(to.tileX - from.tileX);
  if (!start.inside || !end.inside || start.water || end.water) return null;
  const low = (at: number, side: number): boolean => ground(along, at, side).elevation < height, first_ = along ? Math.min(from.tileY, to.tileY) : Math.min(from.tileX, to.tileX), last_ = along ? Math.max(from.tileY, to.tileY) : Math.max(from.tileX, to.tileX), own = along ? from.tileX : from.tileY;
  let begin = first_; while (begin <= last_ && !low(begin, own)) begin += 1;
  if (begin > last_) return null;
  if (along) return 'A bridge over a valley runs from west to east.';
  const other = to.tileY, road = roadAt(side => (at => ground(false, at, side)), own, begin, -1); let first = Math.min(own, other), width = Math.abs(other - own) + 1;
  if (choice.width !== null || width === 1) {
    width = choice.width ?? road?.[1] ?? 2; first = road === null ? own : road[1] >= width ? Math.min(Math.max(own, road[0]), road[0] + road[1] - width) : road[0];
  }
  if (width > BRIDGE_WIDEST) return `A bridge is ${BRIDGE_WIDEST} tiles wide at most.`;
  let west = begin, east = begin;
  for (let side = first - 1; side <= first + width; side += 1) {
    let left = begin; while (!low(left, side) && left <= last_) left += 1;
    let right = left; while (right - left < BRIDGE_MOST && low(right + 1, side)) right += 1;
    while (begin - left < BRIDGE_MOST && low(left - 1, side)) left -= 1;
    west = Math.min(west, left); east = Math.max(east, right);
  }
  const span = east - west + 1; if (span > BRIDGE_MOST) return `The valley is too wide here: a bridge crosses ${BRIDGE_MOST} tiles at most.`;
  for (let side = first - 1; side <= first + width; side += 1) for (let at = west - 1; at <= east + 1; at += 1) {
    const { inside, elevation } = ground(false, at, side);
    if (!inside) return 'The edge of the map is too near.';
    if (at < west || at > east) { if (elevation !== height) return 'Both hills must be equally high where the bridge ends.'; } else if (elevation !== height && elevation !== height - BRIDGE_HIGH) return `A valley under a bridge is ${BRIDGE_HIGH} steps deep.`;
  }
  return { kind: choice.kind, place: choice.place, deck: bridgeDeck(choice.kind, choice.place, road === null ? null : ground(false, begin - 1, first).road), along: false, tileX: west, tileY: first, span, width, lanterns: choice.lanterns, high: true };
}
/** The road that comes to the water in this line: its first line, and how many. */
function roadAt(lines: (side: number) => (at: number) => Ground, own: number, bank: number, out: number): readonly [number, number] | null {
  for (let step = 1; step <= ROAD_NEAR; step += 1) {
    const at = bank + out * step, road = lines(own)(at).road; if (road === null) continue;
    let first = own, last = own; while (last - first < BRIDGE_WIDEST && lines(first - 1)(at).road === road) first -= 1; while (last - first < BRIDGE_WIDEST && lines(last + 1)(at).road === road) last += 1;
    if (last - first < BRIDGE_WIDEST) return [first, last - first + 1];
  }
  return null;
}

/** One planned bridge as changes of a map, or what stands in its way. */
export function layBridge(document: MapDocumentV3, plan: BridgePlan, pictures: HousePicture, stamp: string): BridgeStroke {
  const { along, span, width } = plan, terrain = terrainDocumentForMapV3(document), closed: MapPoint[] = [];
  const place = (at: number, side: number): MapPoint => along ? { tileX: plan.tileX + side, tileY: plan.tileY + at } : { tileX: plan.tileX + at, tileY: plan.tileY + side };
  for (let side = -1; side <= width; side += 1) for (let at = -1; at <= span; at += 1) {
    closed.push(place(at, side));
  }
  const covered = new Set(closed.map(tile => mapCellKey(tile.tileX, tile.tileY))), names = new Map(document.prefabs.map(({ id, title, placements }) => [id, { title, asset: placements[0]?.assetName ?? '' }]));
  if ((document.decks ?? []).some(deck => closed.some(({ tileX, tileY }) => deckCharAt(deck, tileX, tileY) !== ' '))) return { ok: false, why: 'A deck is here already.', tiles: closed };
  for (const object of document.objects) {
    if (!object.enabled || Math.abs(object.tileX - plan.tileX) > 80 || Math.abs(object.tileY - plan.tileY) > 80) continue;
    if (isBridgePrefabId(object.prefabId)) { if (covered.has(mapCellKey(object.tileX, object.tileY))) return { ok: false, why: 'A bridge stands here already.', tiles: closed }; continue; }
    if (object.layer === 'ground' && mapObjectIsGroundDecal(document, object) || wildKindOf(names.get(object.prefabId)?.asset ?? '') !== null) continue;
    if (mapObjectOccupiedCells(document, object).some(cell => covered.has(mapCellKey(cell.tileX, cell.tileY)))) return { ok: false, why: `Something stands in the way: ${names.get(object.prefabId)?.title ?? object.prefabId}.`, tiles: closed };
  }
  // Banks are as high as the river, and hills as high as the way from one to the other.
  const { tileX: bankX, tileY: bankY } = place(-1, 0), height = resolvedMapCellAt(terrain, bankX, bankY).elevation, fresh = new Map<string, MapPrefabDocumentV2>(), revisions = new Map(document.prefabs.map(({ id, revision }) => [id, revision]));
  const added = bridgePieces(plan).map((piece, index): MapObjectInstance => {
    const prefabId = bridgePrefabId(piece); let prefabRevision = revisions.get(prefabId);
    if (prefabRevision === undefined) { const prefab = bridgePrefab(piece, pictures); fresh.set(prefabId, prefab); revisions.set(prefabId, prefabRevision = prefab.revision); }
    return { ...upright, id: `bridge-${stamp}-${String(index).padStart(3, '0')}`, prefabId, prefabRevision, tileX: piece.tileX, tileY: piece.tileY, elevation: piece.pier === undefined ? height : resolvedMapCellAt(terrain, piece.tileX, piece.tileY).elevation, layer: piece.layer };
  });
  const deck = bridgeDeckOver(document, added, height, `bridge-${stamp}`);
  if (deck === null) return { ok: false, why: 'The banks leave no room for a way over here.', tiles: closed };
  return { ok: true, change: { plan, prefabs: [...fresh.values()], added, deck, closed } };
}

/** The map with a bridge in it. */
export function withBridge(document: MapDocumentV3, { prefabs, added, deck }: BridgeChange): MapDocumentV3 {
  return { ...document, prefabs: [...document.prefabs, ...prefabs], objects: [...document.objects, ...added], decks: [...document.decks ?? [], deck] };
}

type Cell = MapDocumentV3['cells'][string];
/** The way over an older bridge took the place of the river: a paved tile that is still drawn as water. */
const underOldWay = ({ surface, biome, parts }: Cell): boolean => surface === 'stone' && biome === 'paving' && parts?.some(({ slot }) => slot === 'water') === true;
const riverAgain = ({ elevation }: Cell): Cell => ({ surface: 'water', biome: 'freshwater', ...(elevation === undefined ? {} : { elevation }) });

/** The bridge under a tile, as the names of all its pieces, or null. */
export function bridgeUnder(document: MapDocumentV3, { tileX, tileY }: MapPoint): readonly string[] | null {
  const own = document.objects.filter(({ prefabId }) => isBridgePrefabId(prefabId)), found = own.find(object => object.tileX === tileX && object.tileY === tileY); if (found === undefined) return null;
  const stamp = found.id.replace(/-\d+$/u, '-'); return own.filter(({ id }) => id.startsWith(stamp) && /^\d+$/u.test(id.slice(stamp.length))).map(({ id }) => id);
}
/** The map without the bridge under a tile: its pieces go, its deck with them, and the river has its tiles back. */
export function withoutBridge(document: MapDocumentV3, at: MapPoint): MapDocumentV3 | null {
  const names = bridgeUnder(document, at); if (names === null) return null;
  const gone = new Set(names), cells: Record<string, MapDocumentV3['cells'][string]> = { ...document.cells };
  for (const { id, layer, tileX, tileY } of document.objects) if (layer === 'ground' && gone.has(id)) {
    const key = mapCellKey(tileX, tileY), cell = cells[key];
    if (cell !== undefined && underOldWay(cell)) cells[key] = riverAgain(cell);
  }
  const ways = document.objects.filter(({ id, layer }) => layer === 'ground' && gone.has(id)), decks = (document.decks ?? []).filter(deck => !ways.some(({ tileX, tileY }) => deckCharAt(deck, tileX, tileY) !== ' '));
  const next = { ...document, cells, objects: document.objects.filter(({ id }) => !gone.has(id)), decks }; if (decks.length === 0) delete (next as { decks?: unknown }).decks;
  return next;
}
/** The deck of a bridge of the set: its way is the floor and its walls the parapets, wherever water or lower land is below. `name` is no other deck's. */
export function bridgeDeckOver(document: MapDocumentV3, pieces: readonly Pick<MapObjectInstance, 'tileX' | 'tileY' | 'layer' | 'prefabId'>[], height: number, name: string): MapDeck | null {
  const ground = deckGround(document), chars = new Map<string, '.' | '#'>();
  for (const { tileX, tileY, layer, prefabId } of pieces) {
    const below = ground(tileX, tileY), key = mapCellKey(tileX, tileY); if (below === null || (!below.water && below.elevation >= height) || /^bridge-lantern-|-pier-\d+$/u.test(prefabId)) continue;
    if (layer === 'ground' || !chars.has(key)) chars.set(key, layer === 'ground' ? '.' : '#');
  }
  return deckOfTiles(document, chars, height, name);
}
/** An older bridge as a deck: the river runs through below it again, and boats with it. Null when there is none here, or it is one already. */
export function bridgeAsDeck(document: MapDocumentV3, at: MapPoint, name: string): MapDocumentV3 | null {
  const names = new Set(bridgeUnder(document, at) ?? []), pieces = document.objects.filter(({ id }) => names.has(id)), cells: Record<string, MapDocumentV3['cells'][string]> = { ...document.cells };
  const ground = deckGround(document); let height: number | null = null;
  for (const { layer, tileX, tileY } of pieces) {
    const key = mapCellKey(tileX, tileY), cell = cells[key]; if (layer !== 'ground' || cell === undefined || !underOldWay(cell)) continue;
    height = ground(tileX, tileY)!.elevation; cells[key] = riverAgain(cell);
  }
  const next = { ...document, cells }, deck = height === null ? null : bridgeDeckOver(next, pieces, height, name);
  return deck === null ? null : { ...next, decks: [...document.decks ?? [], deck] };
}
