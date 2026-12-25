/** The brush for houses: one stroke paints tiles of a house, takes them away, or hangs a part on a wall or a roof. It only
 * knows maps, neither a screen nor a tool, so Studio and the game use the same one.
 *
 * `begin`, `drag` and `end` follow the pointer; `ghost` gives the houses as they would be; `end` gives every change of the
 * stroke in one piece, or says in plain words why there is none. */
import type { HousePlan } from './house-plans.js';
import { housePartPrefab, housePartPrefabId, houseTilePrefab, houseTilePrefabId, type HousePicture } from './house-prefabs.js';
import {
  HOUSE_PARTS, HOUSE_RISE, HOUSE_STOREY, houseSlates, type HouseEdge, type HouseLook, type HousePart, type HousePartName, type HousePartPlace, type HousePitch, type HouseSlates, type HouseTile,
} from './house-set.js';
import type { MapDocumentV3, MapObjectInstance } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import { housePartProperties, mapHouses, type MapHouses } from './map-houses.js';
import { mapObjectIsGroundDecal, mapObjectOccupiedCells } from './map-object-occupancy.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';

export interface HouseChoice { readonly look: HouseLook; readonly storeys: number; readonly pitch: HousePitch; readonly edge: HouseEdge }
/** What the brush does: tiles of a house, one part, or a whole house. `state` holds what was chosen for the part, such as its
 * kind or its light. A whole house stands with the middle of its front row at the pointer; taken away, all of it goes. */
export type HouseTool = { readonly kind: 'house'; readonly choice: HouseChoice; /** A field from corner to corner, or every tile the pointer meets. */ readonly shape?: 'field' | 'free' }
  | { readonly kind: 'part'; readonly name: HousePartName; readonly state?: Readonly<Record<string, string | number>> }
  | { readonly kind: 'plan'; readonly plan: HousePlan };
/** The pointer: the tile, and for parts the exact place on the map as it is drawn, in map pixels. */
export interface HousePointer extends MapPoint { readonly x?: number; readonly y?: number }
export interface HouseBrushWorld {
  readonly document: MapDocumentV3;
  readonly pictures: HousePicture;
  readonly elevationAt: (tile: MapPoint) => number;
  /** How far the ground of a tile is drawn above its place, in pixels. */
  readonly projectionAt?: (tile: MapPoint) => number;
  /** The start of the names of new objects. No other stroke may have the same. */
  readonly stamp: string;
  /** The tiles an object takes, where a tool knows better than its prefab. */
  readonly cellsOf?: (document: MapDocumentV3, object: MapObjectInstance) => readonly { readonly tileX: number; readonly tileY: number; readonly elevation: number }[];
}
/** All that one stroke changes. */
export interface HouseChange {
  readonly prefabs: readonly MapPrefabDocumentV2[]; readonly added: readonly MapObjectInstance[]; readonly changed: readonly MapObjectInstance[]; readonly removed: readonly string[];
  /** Tiles left out, because something stands there or the ground is higher or lower. */ readonly skipped: readonly MapPoint[];
}
export type HouseStroke = { readonly ok: true; readonly change: HouseChange } | { readonly ok: false; readonly why: string };
export interface HouseGhost {
  /** The map with the stroke in it. Its houses are drawn as they would be. */ readonly document: MapDocumentV3;
  /** The objects that the stroke adds or changes. */ readonly touched: readonly string[];
  /** Why the stroke would do nothing, in plain words. */ readonly why: string | null;
}

/** The map with a stroke in it. */
export function withHouseChange(document: MapDocumentV3, { prefabs, added, changed, removed }: HouseChange): MapDocumentV3 {
  const gone = new Set(removed), others = new Map(changed.map(object => [object.id, object]));
  return { ...document, prefabs: [...document.prefabs, ...prefabs], objects: [...document.objects.filter(({ id }) => !gone.has(id)).map(object => others.get(object.id) ?? object), ...added] };
}

const NOTHING: HouseChange = { prefabs: [], added: [], changed: [], removed: [], skipped: [] };
const key = ({ tileX, tileY }: MapPoint): string => `${tileX},${tileY}`;
const upright = { layer: 'objects', quarterTurns: 0, flipX: false, enabled: true } as const;
const refuse = (why: string): HouseStroke => ({ ok: false, why });

export class HouseBrush {
  /** Takes away instead of putting there. */
  erase = false;
  #tiles = new Map<string, MapPoint>(); #from: MapPoint | null = null; #at: HousePointer | null = null; #last: HouseStroke | null = null;
  #taken: ReadonlySet<string> | null = null;
  constructor(readonly world: HouseBrushWorld, public tool: HouseTool) {}

  begin(at: HousePointer): void { this.#tiles = new Map([[key(at), at]]); this.#from = this.#at = at; this.#last = null; }
  drag(at: HousePointer): void {
    if (this.#from === null || this.#at === null) { this.begin(at); return; }
    const { tool } = this;
    if (tool.kind === 'house' && tool.shape !== 'free') {
      const [west, east] = [this.#from.tileX, at.tileX].sort((a, b) => a - b) as [number, number], [north, south] = [this.#from.tileY, at.tileY].sort((a, b) => a - b) as [number, number];
      this.#tiles = new Map(); for (let tileY = north; tileY <= south; tileY += 1) for (let tileX = west; tileX <= east; tileX += 1) this.#tiles.set(`${tileX},${tileY}`, { tileX, tileY });
    } else for (const tile of between(this.#at, at)) this.#tiles.set(key(tile), tile);
    this.#at = at; this.#last = null;
  }
  /** Everything the stroke changes, in one piece. The brush is free again afterwards. */
  end(): HouseStroke { const stroke = this.#stroke(); this.#from = this.#at = null; this.#tiles.clear(); this.#last = null; return stroke; }
  cancel(): void { this.#from = this.#at = null; this.#tiles.clear(); this.#last = null; }
  /** The houses as they would be, or null while no stroke is going on. */
  ghost(): HouseGhost | null {
    if (this.#from === null) return null;
    const { document } = this.world, stroke = this.#stroke();
    return stroke.ok ? { document: withHouseChange(document, stroke.change), touched: [...stroke.change.added, ...stroke.change.changed].map(({ id }) => id), why: null } : { document, touched: [], why: stroke.why };
  }

  #stroke(): HouseStroke {
    if (this.#at === null) return refuse('Nothing was drawn.');
    const { tool } = this, at = this.#at;
    return this.#last ??= tool.kind === 'house' ? (this.erase ? this.#takeTiles(this.#tiles) : this.#paintTiles(tool.choice))
      : tool.kind === 'plan' ? (this.erase ? this.#takeTiles(this.#house(at)) : this.#build(tool.plan, at)) : this.erase ? this.#takePart(at) : this.#hang(tool, at);
  }
  #prefab(prefab: MapPrefabDocumentV2): { readonly fresh: readonly MapPrefabDocumentV2[]; readonly revision: number } {
    const known = this.world.document.prefabs.find(({ id }) => id === prefab.id); return known === undefined ? { fresh: [prefab], revision: prefab.revision } : { fresh: [], revision: known.revision };
  }
  /** Tiles where something else stands. Flat pictures on the ground do not count. */
  #others(): ReadonlySet<string> {
    if (this.#taken !== null) return this.#taken;
    const { document, cellsOf = mapObjectOccupiedCells } = this.world, houses = mapHouses(document), taken = new Set<string>();
    for (const object of document.objects) if (object.enabled && object.layer === upright.layer && !houses.tiles.has(object.id) && !houses.parts.has(object.id) && !mapObjectIsGroundDecal(document, object)) {
      for (const cell of cellsOf(document, object)) taken.add(`${key(cell)},${cell.elevation}`);
    }
    for (const mark of document.landmarks) if (mark.enabled && mark.layer === upright.layer) taken.add(`${key(mark)},${mark.elevation}`);
    return this.#taken = taken;
  }
  /** Parts that lose their wall go with it, so that none stays in the map unseen. */
  #finish(change: HouseChange): HouseStroke {
    const old = mapHouses(this.world.document), next = mapHouses(withHouseChange(this.world.document, change)), before = new Set(old.left), now = new Set(next.left), was = byPlace(old.tiles.values()), is = byPlace(next.tiles.values());
    const lost = [...next.parts.values()].filter(part => (now.has(part.id) ? !before.has(part.id) : holds(was, part) && !holds(is, part))).map(({ id }) => id);
    return { ok: true, change: { ...change, removed: [...change.removed, ...lost] } };
  }

  #paintTiles(choice: HouseChoice): HouseStroke {
    const { document, pictures, elevationAt, stamp } = this.world, { fresh, revision } = this.#prefab(houseTilePrefab(choice.look, pictures)), prefabId = houseTilePrefabId(choice.look), houses = mapHouses(document), others = this.#others();
    const elevation = elevationAt(this.#from!), old = new Map(document.objects.filter(({ id }) => houses.tiles.has(id)).map(object => [key(object), object]));
    const added: MapObjectInstance[] = [], changed: MapObjectInstance[] = [], skipped: MapPoint[] = [], state = { storeys: choice.storeys, pitch: choice.pitch, edge: choice.edge };
    let same = 0;
    for (const [at, { tileX, tileY }] of this.#tiles) {
      const outside = tileX < 0 || tileY < 0 || tileX >= document.width || tileY >= document.height;
      // A house stands on level ground.
      if (outside || elevationAt({ tileX, tileY }) !== elevation || others.has(`${at},${elevation}`)) { skipped.push({ tileX, tileY }); continue; }
      const known = old.get(at), object: MapObjectInstance = { ...(known ?? { ...upright, id: `house-${stamp}-${tileX}-${tileY}` }), prefabId, prefabRevision: revision, tileX, tileY, elevation, state };
      if (known === undefined) added.push(object); else if (JSON.stringify(known) === JSON.stringify(object)) same += 1; else changed.push(object);
    }
    if (added.length + changed.length === 0) return refuse(same > 0 ? 'The house is like this already.' : 'There is no free, level ground here.');
    return this.#finish({ ...NOTHING, prefabs: fresh, added, changed, skipped });
  }
  /** All tiles that hang together with the one at the pointer. */
  #house(at: MapPoint): ReadonlyMap<string, MapPoint> {
    const tiles = byPlace(mapHouses(this.world.document).tiles.values()), found = new Map<string, MapPoint>(), queue = [at];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) if (!found.has(key(next)) && tiles.has(key(next))) { found.set(key(next), next); const { tileX, tileY } = next; queue.push({ tileX: tileX - 1, tileY }, { tileX: tileX + 1, tileY }, { tileX, tileY: tileY - 1 }, { tileX, tileY: tileY + 1 }); }
    return found;
  }
  #build(plan: HousePlan, at: MapPoint): HouseStroke {
    const { document, pictures, elevationAt, stamp } = this.world, west = at.tileX - Math.floor(plan.rows[0]!.length / 2), north = at.tileY - plan.rows.length + 1, elevation = elevationAt(at), others = this.#others(), houses = byPlace(mapHouses(document).tiles.values());
    const prefabs = new Map<string, MapPrefabDocumentV2>(), revisions = new Map<string, number>(), added: MapObjectInstance[] = [];
    const add = (id: string, prefab: MapPrefabDocumentV2, tileX: number, tileY: number, state: NonNullable<MapObjectInstance['state']>) => {
      if (!revisions.has(prefab.id)) { const { fresh, revision } = this.#prefab(prefab); revisions.set(prefab.id, revision); for (const one of fresh) prefabs.set(one.id, one); }
      added.push({ ...upright, id: `house-${stamp}-${id}`, prefabId: prefab.id, prefabRevision: revisions.get(prefab.id)!, tileX: west + tileX, tileY: north + tileY, elevation, state });
    };
    for (const [row, signs] of plan.rows.entries()) for (const [column, sign] of [...signs].entries()) {
      const kind = plan.tiles[sign]; if (kind === undefined) continue;
      const tile = { tileX: west + column, tileY: north + row }, free = tile.tileX >= 0 && tile.tileY >= 0 && tile.tileX < document.width && tile.tileY < document.height && elevationAt(tile) === elevation && !others.has(`${key(tile)},${elevation}`) && !houses.has(key(tile));
      if (!free) return refuse('There is not enough free, level ground for this house.');
      add(`${column}-${row}`, houseTilePrefab(kind.look, pictures), column, row, { storeys: kind.storeys, pitch: kind.pitch, edge: kind.edge });
    }
    for (const [n, [name, column, row, state = {}]] of plan.parts.entries()) add(`part-${n}`, housePartPrefab(name, pictures), column, row, { ...state });
    return { ok: true, change: { ...NOTHING, prefabs: [...prefabs.values()], added } };
  }
  #takeTiles(tiles: ReadonlyMap<string, MapPoint>): HouseStroke {
    const { document } = this.world, houses = mapHouses(document), removed = document.objects.filter(object => houses.tiles.has(object.id) && tiles.has(key(object))).map(({ id }) => id);
    return removed.length === 0 ? refuse('No house stands here.') : this.#finish({ ...NOTHING, removed });
  }
  #hang({ name, state: chosen = {} }: HouseTool & { readonly kind: 'part' }, at: HousePointer): HouseStroke {
    const { document, pictures, elevationAt, stamp } = this.world, { on }: HousePart = HOUSE_PARTS[name], spot = houseSpot(document, name, ...pixels(at), this.world.projectionAt);
    if (spot === null) return refuse(on === 'roof' ? 'This belongs on a roof.' : on === 'gable' ? 'This belongs on a gable.' : 'This belongs on the front wall of a house.');
    const { fresh, revision } = this.#prefab(housePartPrefab(name, pictures)), { tile, storey, raise, shift } = spot, id = `house-${stamp}`;
    // Under the eaves a window is the short one, unless a kind is chosen.
    const short = name === 'window' && storey === tile.storeys && tile.edge !== 'tower' ? { kind: 'short' } : {}, properties = housePartProperties(name);
    const state = Object.fromEntries(Object.entries({ ...short, storey, raise, shift, ...chosen }).filter(([property]) => Object.hasOwn(properties, property)));
    const change: HouseChange = { ...NOTHING, prefabs: fresh, added: [{ ...upright, id, prefabId: housePartPrefabId(name), prefabRevision: revision, tileX: tile.tileX, tileY: tile.tileY, elevation: elevationAt(tile), state }] };
    const houses = mapHouses(withHouseChange(document, change)); if (houses.left.includes(id)) return refuse('There is no room for it here.');
    return meetsAnother(houses, id) ? refuse('Something hangs here already.') : { ok: true, change };
  }
  #takePart(at: HousePointer): HouseStroke {
    const id = housePartUnder(this.world.document, ...pixels(at), this.world.projectionAt); return id === null ? refuse('No part of a house is here.') : { ok: true, change: { ...NOTHING, removed: [id] } };
  }
}
const byPlace = (tiles: Iterable<HouseTile>): ReadonlyMap<string, HouseTile> => new Map([...tiles].map(tile => [key(tile), tile]));
/** Whether the house still has the place of a part: a tile of it, and at that tile its front where the part needs one. */
function holds(tiles: ReadonlyMap<string, HouseTile>, { name, tileX, tileY }: HousePartPlace): boolean {
  const own = tiles.get(key({ tileX, tileY })), before = tiles.get(key({ tileX, tileY: tileY + 1 })); return own !== undefined && (HOUSE_PARTS[name].on === 'roof' || before === undefined || !sameHouse(own, before));
}
/** Parts of one group never lie over each other; ivy may well climb past a window. */
const GROUPS: Readonly<Partial<Record<HousePartName, string>>> = { window: 'opening', slim: 'opening', wide: 'opening', slit: 'opening', tall: 'opening', door: 'opening', attic: 'gable', sign: 'gable' };
const partSize = (name: HousePartName, frame: number): { readonly half: number; readonly high: number } => { const { half = 8, high }: HousePart = HOUSE_PARTS[name]; return { half, high: high?.[frame] ?? 28 }; };
function meetsAnother({ pieces, parts }: MapHouses, id: string): boolean {
  const boxes = pieces.flatMap(piece => {
    const name = piece.part === undefined ? undefined : parts.get(piece.part)?.name; if (name === undefined) return [];
    const { half, high } = partSize(name, piece.frame), middle = piece.tileX * 16 + 8 + (piece.shift ?? 0), foot = (piece.tileY + 1) * 16 - piece.up; return [{ id: piece.part!, group: GROUPS[name] ?? name, row: piece.tileY, left: middle - half, right: middle + half, top: foot - high, foot }];
  });
  const own = boxes.find(box => box.id === id); return own !== undefined && boxes.some(box => box.id !== id && box.group === own.group && box.row === own.row && box.left < own.right && own.left < box.right && box.top < own.foot && own.top < box.foot);
}
const pixels = ({ tileX, tileY, x = tileX * 16 + 8, y = tileY * 16 + 8 }: HousePointer): [number, number] => [x, y];
function* between(from: MapPoint, to: MapPoint): Generator<MapPoint> {
  const steps = Math.max(Math.abs(to.tileX - from.tileX), Math.abs(to.tileY - from.tileY), 1);
  for (let step = 0; step <= steps; step += 1) yield { tileX: Math.round(from.tileX + (to.tileX - from.tileX) * step / steps), tileY: Math.round(from.tileY + (to.tileY - from.tileY) * step / steps) };
}

/** A place on a house that a part can take. */
export interface HouseSpot { readonly tile: HouseTile; readonly storey: number; readonly raise: number; readonly shift: number }
/** How far the foot of a chimney lies under the ridge, so that its shafts look over it. */
const CHIMNEY_UNDER: Readonly<Record<HouseSlates, number>> = { pale: 36, old: 72, fortress: 36, palace: 36, fortress_snow: 36, palace_snow: 36 };
const GABLE_RAISE: Readonly<Partial<Record<HousePartName, { readonly pale: number; readonly old: number }>>> = { attic: { pale: -4, old: 2 }, sign: { pale: -2, old: -5 } };

/** The spot for this part under a point of the map as it is drawn, in pixels, or null where it cannot hang. */
export function houseSpot(document: MapDocumentV3, name: HousePartName, x: number, y: number, projectionAt: (tile: MapPoint) => number = () => 0): HouseSpot | null {
  const { on, half }: HousePart = HOUSE_PARTS[name], tileX = Math.floor(x / 16), columns = new Map<number, HouseTile>();
  for (const tile of mapHouses(document).tiles.values()) if (tile.tileX === tileX) columns.set(tile.tileY, tile);
  // Pointers come to rest on quarters of a tile, so that windows of one row stand at even distances.
  const shift = Math.max(-8, Math.min(8, Math.round((x - tileX * 16 - 8) / 4) * 4));
  let best: { readonly tile: HouseTile; readonly up: number } | null = null;
  for (const tile of columns.values()) {
    const foot = (tile.tileY + 1) * 16 - projectionAt(tile), up = foot - y; if (up < 0) continue;
    const front = !columns.has(tile.tileY + 1), slates = houseSlates(tile.look), depth = depthOf(columns, tile.tileY), rise = HOUSE_RISE[slates][tile.pitch];
    const wall = front && up < tile.storeys * HOUSE_STOREY, gable = front && (tile.edge === 'gable' || tile.edge === 'wing') && up < tile.storeys * HOUSE_STOREY + rise * 3;
    const roof = up >= tile.storeys * HOUSE_STOREY && up < tile.storeys * HOUSE_STOREY + rise * depth / 2 + 16;
    if (!(on === 'roof' ? roof : on === 'gable' ? gable : wall)) continue;
    if (best === null || tile.tileY > best.tile.tileY) best = { tile, up };
  }
  if (best === null) return null;
  const slates = houseSlates(best.tile.look);
  if (on === 'gable') return { tile: best.tile, storey: 1, raise: GABLE_RAISE[name]?.[slates === 'pale' ? 'pale' : 'old'] ?? 0, shift };
  if (on === 'wall' || on === 'front') return { tile: best.tile, storey: half === undefined ? 1 : Math.floor(best.up / HOUSE_STOREY) + 1, raise: 0, shift };
  const rows = [...columns.values()].filter(tile => sameHouse(tile, best!.tile)).sort((a, b) => a.tileY - b.tileY), ridge = HOUSE_RISE[slates][best.tile.pitch] * depthOf(columns, best.tile.tileY) / 2;
  // A dormer sits in the slope over the eaves, a chimney behind the ridge, a spike on the point of a tower.
  if (name === 'dormer') return { tile: rows.at(-1)!, storey: 1, raise: 0, shift };
  if (name === 'chimney') return { tile: rows[0]!, storey: 1, raise: Math.round(ridge) - CHIMNEY_UNDER[slates], shift };
  return { tile: rows[rows.length >> 1]!, storey: 1, raise: Math.round(ridge) - 2, shift };
}
const sameHouse = (a: HouseTile, b: HouseTile): boolean => a.look === b.look && a.storeys === b.storeys && a.pitch === b.pitch;
function depthOf(columns: ReadonlyMap<number, HouseTile>, tileY: number): number {
  let from = tileY, to = tileY; const own = columns.get(tileY)!, same = (row: number) => { const tile = columns.get(row); return tile !== undefined && sameHouse(tile, own); };
  while (same(from - 1)) from -= 1; while (same(to + 1)) to += 1; return to - from + 1;
}

/** The part drawn under a point, the one in front first. Sizes are those of the usual window; one need not hit it exactly. */
export function housePartUnder(document: MapDocumentV3, x: number, y: number, projectionAt: (tile: MapPoint) => number = () => 0): string | null {
  const { pieces, parts } = mapHouses(document);
  const found = pieces.findLast(piece => { if (piece.part === undefined) return false; const { half, high } = partSize(parts.get(piece.part)!.name, piece.frame), foot = (piece.tileY + 1) * 16 - projectionAt(piece) - piece.up; return Math.abs(x - piece.tileX * 16 - 8 - (piece.shift ?? 0)) <= half && y <= foot && y > foot - high; });
  return found?.part ?? null;
}
