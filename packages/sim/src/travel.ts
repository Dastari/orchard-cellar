import { collisionAt, deckAt, footTile, stepped, type Standing } from './deck.js';
import type { ContentRegistry } from './content/registry.js';
import { movementPositionAllowed, PLAYER_HITBOX_FOOT_OFFSET, positionCollides, positionCollidesObstacle, positionCollidesOnlyHorseJumpableTerrain, positionCollidesTerrain, terrainPlaneAtPosition } from './movement.js';
import { TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type Vec2Fixed } from './state.js';

/**
 * Travel magic: the rules of a journey, the same for the server that decides and the client that explains.
 * Design: wiki `Roadmap/Spellbook`, chapter Travel; decision `Magic-D3`.
 */
const SECOND = 20, MINUTE = 60 * SECOND;
export const TRAVEL = {
  /** Holding your hand on a sleeping stone. */ wakeTicks: 3 * SECOND,
  /** From stone to stone, for everyone. */ stoneTicks: 3 * SECOND,
  /** Between two journeys by lodestone, Recall or portal. */ journeyRest: 2 * MINUTE,
  /** After dealing or taking damage. */ fightRest: 10 * SECOND,
  /** How long a cast may wait for the far land to load at the traveller's side before it goes on without. */ farPatience: 4 * SECOND,
  hearth: { level: 6, mana: 25, ticks: 8 * SECOND, rest: 20 * MINUTE },
  mark: { level: 12, mana: 40, ticks: 3 * SECOND, rest: 10 * SECOND },
  recall: { level: 12, mana: 60, essence: 1, ticks: 6 * SECOND },
  blink: { level: 14, mana: 15, tiles: 3, farTiles: 4, rest: 8 * SECOND },
  portal: { level: 30, mana: 80, essence: 8, ticks: 3 * SECOND, openTicks: 30 * SECOND, passengers: 8, reachTiles: 3, rest: 15 * MINUTE, stones: 3, clearTiles: 3 },
  /** Journeys in a full memory stone, and what fills it again. */ stoneCharges: 10, refillEssence: 5,
  /** The nearest free ground may lie this far from the place meant. */ landingTiles: 6,
  /** Full stacks of heavy goods that one traveller can carry through. */ bulkStacks: 2,
  /** How near one must stand to a stone. */ reachTiles: 3,
  /** How near to a door, and how long it takes to go in. */ doorTiles: 2.5, doorTicks: 14,
} as const;

// ---- lodestones ----------------------------------------------------------------------------------------------------------
export type LodestoneLook = 'grass' | 'sand' | 'fern' | 'falls' | 'ash';
export interface Lodestone {
  readonly id: string; readonly name: string; readonly tileX: number; readonly tileY: number;
  /** The island it stands on; journeys within one cost least. */ readonly land: string;
  readonly look: LodestoneLook;
  /** A quest that must be done before anyone may arrive here, or ''. */ readonly gate: string;
}
export interface LodestoneNetwork { readonly spaceId: number; readonly homeLand: string; readonly stones: readonly Lodestone[]; readonly byId: ReadonlyMap<string, Lodestone> }
const NETWORKS = new WeakMap<object, LodestoneNetwork | null>();
/** The stones stand in the one active space that names them. */
export function lodestoneNetwork(registry: Pick<ContentRegistry, 'spaces'>): LodestoneNetwork | null {
  const cached = NETWORKS.get(registry); if (cached !== undefined) return cached;
  const owners = [...registry.spaces.values()].filter(space => space.retired !== true && space.lodestones !== undefined), owner = owners.length === 1 ? owners[0]! : undefined;
  const stones = owner?.lodestones?.map(([id, name, tileX, tileY, land, look, gate]): Lodestone => Object.freeze({ id, name, tileX, tileY, land, look: look as LodestoneLook, gate })) ?? [];
  const network = owner === undefined || stones.length === 0 ? null : Object.freeze({ spaceId: owner.spaceId, homeLand: stones[0]!.land, stones: Object.freeze(stones), byId: new Map(stones.map(stone => [stone.id, stone])) });
  NETWORKS.set(registry, network); return network;
}
/** The stone itself, not the small ones round its foot: two tiles wide, as the picture stands. */
export function lodestoneObstacles(network: LodestoneNetwork): readonly CollisionObstacle[] {
  return network.stones.map(({ tileX, tileY }) => ({ left: Math.round((tileX - .75) * TILE_SIZE_FIXED), right: Math.round((tileX + 1.75) * TILE_SIZE_FIXED), top: Math.round((tileY + .1) * TILE_SIZE_FIXED), bottom: Math.round((tileY + .95) * TILE_SIZE_FIXED) }));
}
/** The middle of its foot. */
export const lodestoneFoot = (stone: Pick<Lodestone, 'tileX' | 'tileY'>): Vec2Fixed => ({ x: (stone.tileX + .5) * TILE_SIZE_FIXED, y: (stone.tileY + .9) * TILE_SIZE_FIXED });
/** Essence for the way from one land to another: 1 within a land, 2 to or from home, 3 between the outer lands. */
export function journeyEssence(network: Pick<LodestoneNetwork, 'homeLand'>, from: string, to: string): number {
  return from === to ? 1 : from === network.homeLand || to === network.homeLand ? 2 : 3;
}
export const withinTiles = (from: Vec2Fixed, to: Vec2Fixed, tiles: number): boolean => (from.x - to.x) ** 2 + (from.y - to.y) ** 2 <= (tiles * TILE_SIZE_FIXED) ** 2;

// ---- what may come along -------------------------------------------------------------------------------------------------
export interface Freight { readonly itemKind: string; readonly quantity: number }
interface FreightContent { hasTag(itemKind: string, tag: string): boolean; maxStackFor(itemKind: string): number | null }
const BULK = ['material.ore', 'material.bar', 'material.wood', 'material.stone', 'material.fuel', 'material.earth', 'material.masonry'];
/** Boxes, boats and machines are carried by carts and ships, never by magic. A backpack is worn. */
const CARGO = ['container.barrel', 'container.chest', 'container.fermentation', 'container.press', 'container.furnace', 'item.vehicle', 'item.machine'];
export const isBulk = (content: Pick<FreightContent, 'hasTag'>, itemKind: string): boolean => BULK.some(tag => content.hasTag(itemKind, tag));
export type FreightRefusal = { readonly reason: 'cargo'; readonly itemKind: string } | { readonly reason: 'bulk'; readonly itemKind: string; readonly leave: number };
/** What must be left behind before this load can go, or null. Two full stacks of heavy goods in all, however they are split. */
export function refuseFreight(load: Iterable<Freight>, content: FreightContent): FreightRefusal | null {
  const heavy = new Map<string, number>(); let stacks = 0;
  for (const { itemKind, quantity } of load) {
    if (quantity <= 0) continue;
    if (CARGO.some(tag => content.hasTag(itemKind, tag))) return { reason: 'cargo', itemKind };
    if (!isBulk(content, itemKind)) continue;
    const part = quantity / Math.max(1, content.maxStackFor(itemKind) ?? 1); stacks += part; heavy.set(itemKind, (heavy.get(itemKind) ?? 0) + part);
  }
  if (stacks <= TRAVEL.bulkStacks + 1e-9) return null;
  const [itemKind, most] = [...heavy].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]!, stack = Math.max(1, content.maxStackFor(itemKind) ?? 1);
  return { reason: 'bulk', itemKind, leave: Math.ceil(Math.min(most, stacks - TRAVEL.bulkStacks) * stack - 1e-6) };
}
/** Arcane first; the rarer Ember only makes up the rest. Null when there is not enough. */
/** One undead in eight leaves a little Arcane Essence behind. */
export const UNDEAD_ESSENCE_BASIS_POINTS = 1250;
export const ESSENCES = ['arcane_essence', 'ember_essence'] as const;
export function essencePayment(price: number, held: Readonly<Record<string, number>>): readonly Freight[] | null {
  const pay: Freight[] = []; let left = price;
  for (const itemKind of ESSENCES) { const quantity = Math.min(left, Math.max(0, held[itemKind] ?? 0)); if (quantity > 0) { pay.push({ itemKind, quantity }); left -= quantity; } }
  return left > 0 ? null : pay;
}

// ---- solid ground ----------------------------------------------------------------------------------------------------------
/** Where an anchor stands when its soles are in the middle of that tile. */
export const tileAnchor = (tileX: number, tileY: number): Vec2Fixed => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + 1) * TILE_SIZE_FIXED });
export const anchorTile = ({ x, y }: Vec2Fixed): { tileX: number; tileY: number } => ({ tileX: Math.floor(x / TILE_SIZE_FIXED), tileY: Math.floor((y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED) });
type Allowed = (tileX: number, tileY: number) => boolean;
/** Steps of a quarter tile, exactly as a walker would take them. */
function walks(from: Standing, to: Vec2Fixed, map: CollisionMap): boolean {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) / (TILE_SIZE_FIXED / 4))); let at = from;
  for (let i = 1; i <= steps; i += 1) { const next: Standing = { x: Math.round(from.x + (to.x - from.x) * i / steps), y: Math.round(from.y + (to.y - from.y) * i / steps) }; if (!movementPositionAllowed(at, next, map)) return false; at = stepped(at, next, map); if (positionCollides(at, map)) return false; }
  return true;
}
/** Free ground from which one can walk on: at least this many tiles hang together. Nobody lands inside a fence or a crevice. */
const ROOM = 12;
function roomy(start: { tileX: number; tileY: number }, map: CollisionMap): boolean {
  const seen = new Set([`${start.tileX},${start.tileY}`]), queue = [start];
  for (const { tileX, tileY } of queue) { if (seen.size >= ROOM) return true;
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) { const x = tileX + dx, y = tileY + dy, key = `${x},${y}`; if (seen.has(key) || !walks(tileAnchor(tileX, tileY), tileAnchor(x, y), map)) continue; seen.add(key); queue.push({ tileX: x, tileY: y }); } }
  return seen.size >= ROOM;
}
/**
 * The nearest tile to the place meant on which somebody can stand and from which they can leave. `turn` lets several
 * people who arrive at once spread out. Null: there is no safe ground, so the journey does not happen and costs nothing.
 */
export function travelLanding(place: { tileX: number; tileY: number }, map: CollisionMap, { allowed = () => true, elevation, turn = 0, tiles = TRAVEL.landingTiles }: { allowed?: Allowed; elevation?: number; turn?: number; tiles?: number } = {}): { tileX: number; tileY: number } | null {
  const free: { tileX: number; tileY: number; far: number }[] = [];
  for (let dy = -tiles; dy <= tiles; dy += 1) for (let dx = -tiles; dx <= tiles; dx += 1) {
    const far = dx * dx + dy * dy, tileX = place.tileX + dx, tileY = place.tileY + dy, point = tileAnchor(tileX, tileY); if (far > tiles * tiles || !allowed(tileX, tileY) || positionCollides(point, map)) continue;
    if (elevation !== undefined && terrainPlaneAtPosition(point, map) !== elevation) continue;
    // South of the place first: there a figure stands before it, not behind.
    free.push({ tileX, tileY, far: far + (dy < 0 ? .5 : 0) + Math.abs(dx) * .01 + (dx < 0 ? .001 : 0) });
  }
  free.sort((a, b) => a.far - b.far); const good: { tileX: number; tileY: number }[] = [];
  for (const spot of free) { if (!roomy(spot, map)) continue; good.push({ tileX: spot.tileX, tileY: spot.tileY }); if (good.length > turn) return good[turn]!; }
  return good[good.length - 1] ?? null;
}
/** Where people come out who travel to this stone: on the ground before it. */
export const lodestoneArrival = (stone: Pick<Lodestone, 'tileX' | 'tileY'>): { tileX: number; tileY: number } => ({ tileX: stone.tileX, tileY: stone.tileY + 2 });

const sameBox = (a: CollisionObstacle, b: CollisionObstacle): boolean => a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
/** Looks for a way on foot to the first of these places that has one, and gives up after so many tiles. One search serves them all. */
const WAY_TILES = 500, WAY_FAR = 24;
function firstWalkable(from: Vec2Fixed, places: readonly Vec2Fixed[], map: CollisionMap): Vec2Fixed | null {
  if (places.length === 0) return null;
  const start = anchorTile(from), end = anchorTile(places[0]!), key = (x: number, y: number): string => `${x},${y}`, near = (x: number, y: number): number => Math.abs(x - end.tileX) + Math.abs(y - end.tileY);
  const around = ({ x, y }: Vec2Fixed, reach: number, boxes: readonly CollisionObstacle[]): CollisionObstacle[] => boxes.filter(box => box.right >= x - reach && box.left <= x + reach && box.bottom >= y - reach && box.top <= y + reach);
  const close = around(from, (WAY_FAR + 3) * TILE_SIZE_FIXED, map.obstacles ?? []), wanted = new Map<string, number[]>(); let best = places.length;
  places.forEach((place, i) => { const { tileX, tileY } = anchorTile(place), name = key(tileX, tileY); wanted.set(name, [...wanted.get(name) ?? [], i]); });
  const seen = new Set([key(start.tileX, start.tileY)]), open: { x: number; y: number; at: Vec2Fixed; steps: number; cost: number }[] = [{ x: start.tileX, y: start.tileY, at: from, steps: 0, cost: near(start.tileX, start.tileY) }];
  for (let looked = 0; open.length > 0 && looked < WAY_TILES && best > 0; looked += 1) {
    let next = 0; for (let i = 1; i < open.length; i += 1) if (open[i]!.cost < open[next]!.cost) next = i;
    const here = open.splice(next, 1)[0]!; best = Math.min(best, ...wanted.get(key(here.x, here.y)) ?? []);
    // Only what stands beside this tile can be in the way of a step from it.
    const local: CollisionMap = { ...map, obstacles: around(here.at, 3 * TILE_SIZE_FIXED, close) };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = here.x + dx, y = here.y + dy, name = key(x, y); if (seen.has(name) || Math.max(Math.abs(x - start.tileX), Math.abs(y - start.tileY)) > WAY_FAR) continue;
      const at = tileAnchor(x, y);
      if (walks(here.at, at, local)) { seen.add(name); open.push({ x, y, at, steps: here.steps + 1, cost: here.steps + 1 + near(x, y) }); }
      // The middle of its tile may be taken, and the place itself free.
      else for (const i of wanted.get(name) ?? []) if (i < best && walks(here.at, places[i]!, local)) best = i;
    }
  }
  return places[best] ?? null;
}
/**
 * The end of a Blink: as far towards `aim` as the way is open, up to `tiles`, or null when not even one step is.
 * Walls, fences, gates and edges of the land stop it. A brook or something out of `natural` (trees, stumps, rocks) does
 * not, as long as there is level ground behind it to which one could also have walked.
 */
export function blinkTarget(from: Standing, aim: Vec2Fixed, ground: CollisionMap, tiles: number = TRAVEL.blink.tiles, natural: readonly CollisionObstacle[] = []): Standing | null {
  const dx = aim.x - from.x, dy = aim.y - from.y, length = Math.hypot(dx, dy); if (length < TILE_SIZE_FIXED / 4) return null;
  // From a deck one stays on it, and its rails stop one.
  const map = collisionAt(from, ground);
  const reach = Math.min(length, tiles * TILE_SIZE_FIXED), steps = Math.ceil(reach / (TILE_SIZE_FIXED / 8)), plane = terrainPlaneAtPosition(from, map), far = reach + 2 * TILE_SIZE_FIXED;
  const near = (map.obstacles ?? []).filter(box => box.right >= from.x - far && box.left <= from.x + far && box.bottom >= from.y - far && box.top <= from.y + far);
  const local: CollisionMap = { ...map, obstacles: near }, bare: CollisionMap = { ...map, obstacles: near.filter(box => !natural.some(other => sameBox(box, other))) };
  let at = from, stood = true, over = false; const ends: { readonly point: Vec2Fixed; readonly over: boolean }[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const next = { x: Math.round(from.x + dx / length * reach * i / steps), y: Math.round(from.y + dy / length * reach * i / steps) }, stands = !positionCollides(next, local);
    if (map.clearance && !map.clearance(next)) break;
    if (stands && stood) { if (!movementPositionAllowed(at, next, local)) break; }
    else {
      over = true; if (terrainPlaneAtPosition(next, map) !== plane) break;
      if (!stands && (positionCollidesObstacle(next, bare) || positionCollidesTerrain(next, bare) && !positionCollidesOnlyHorseJumpableTerrain(next, bare))) break;
    }
    at = next; stood = stands; if (stands && reach * i / steps >= TILE_SIZE_FIXED * .75) ends.push({ point: next, over });
  }
  // The furthest place counts. Those before the first obstacle need no proof.
  const straight = ends.filter(end => !end.over).at(-1)?.point ?? null;
  const end = firstWalkable(from, ends.filter(end => end.over).reverse().map(end => end.point), map) ?? straight;
  return end !== null && map.onDeck === true && deckAt(map, ...footTile(end)) !== undefined ? { ...end, deck: true } : end;
}

/** Why a door of light may not stand on that tile, or null. `near`: doors, beds, counters and stones, in tiles. */
export type PortalRefusal = 'too_far' | 'blocked' | 'too_near';
export function refusePortalPlace(caster: Standing, tile: { tileX: number; tileY: number }, map: CollisionMap, near: Iterable<{ tileX: number; tileY: number }>): PortalRefusal | null {
  const foot = tileAnchor(tile.tileX, tile.tileY); if (!withinTiles(caster, foot, TRAVEL.portal.reachTiles + .5)) return 'too_far';
  // The tile itself and the one before it must be free, and the caster must be able to walk there.
  if (positionCollides(foot, map) || positionCollides(tileAnchor(tile.tileX, tile.tileY + 1), map) || terrainPlaneAtPosition(foot, map) !== terrainPlaneAtPosition(caster, map) || !walks(caster, tileAnchor(tile.tileX, tile.tileY + 1), map)) return 'blocked';
  for (const other of near) if (Math.max(Math.abs(other.tileX - tile.tileX), Math.abs(other.tileY - tile.tileY)) < TRAVEL.portal.clearTiles) return 'too_near';
  return null;
}
const SIGHT: Readonly<Record<string, readonly [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** Where the door opens: two or three steps off, rather before the caster than behind, and rather not between the caster
 * and the one who looks on, because a door is taller than a person. */
export function portalPlace(caster: Standing, facing: string, map: CollisionMap, near: readonly { tileX: number; tileY: number }[]): { tileX: number; tileY: number } | PortalRefusal {
  const at = anchorTile(caster), [lookX, lookY] = SIGHT[facing] ?? [0, 1], tiles: { tileX: number; tileY: number; cost: number }[] = [];
  for (let x = -3; x <= 3; x += 1) for (let y = -3; y <= 3; y += 1) {
    const far = Math.hypot(x, y); if (far < 1.9 || far > TRAVEL.portal.reachTiles) continue;
    tiles.push({ tileX: at.tileX + x, tileY: at.tileY + y, cost: Math.abs(far - 2) + (1 - (x * lookX + y * lookY) / far) + (y > 0 && Math.abs(x) < 2 ? 1.2 : 0) });
  }
  let worst: PortalRefusal = 'blocked'; for (const tile of tiles.sort((a, b) => a.cost - b.cost || a.tileX - b.tileX || a.tileY - b.tileY)) { const refusal = refusePortalPlace(caster, tile, map, near); if (refusal === null) return { tileX: tile.tileX, tileY: tile.tileY }; if (refusal === 'too_near') worst = refusal; }
  return worst;
}
/** Beside the stone it leads to: not before its face, where people stand, and not in another door. */
const FAR_ENDS = [[4, 1], [-4, 1], [-3, 1], [4, 0], [-3, 0], [4, 4], [-4, 4], [0, 5], [6, 2], [-6, 2]] as const;
export function portalFarPlace(stone: Pick<Lodestone, 'tileX' | 'tileY'>, map: CollisionMap, doors: readonly { tileX: number; tileY: number }[], allowed: (tileX: number, tileY: number) => boolean = () => true): { tileX: number; tileY: number } | null {
  const free = (tileX: number, tileY: number): boolean => !positionCollides(tileAnchor(tileX, tileY), map);
  let best: { tileX: number; tileY: number } | null = null, shared: { tileX: number; tileY: number } | null = null, most = -1;
  for (const [x, y] of FAR_ENDS) {
    const tileX = stone.tileX + x, tileY = stone.tileY + y; if (!allowed(tileX, tileY) || !free(tileX, tileY) || !free(tileX, tileY + 1)) continue;
    if (doors.some(door => Math.max(Math.abs(door.tileX - tileX), Math.abs(door.tileY - tileY)) < TRAVEL.portal.clearTiles)) { shared ??= { tileX, tileY }; continue; }
    // A tree before the door hides it and whoever comes out: the one with the most open ground before it wins.
    let open = 0; for (let side = -1; side <= 1; side += 1) for (let down = 1; down <= 3; down += 1) if (free(tileX + side, tileY + down)) open += 1;
    if (open > most) { most = open; best = { tileX, tileY }; }
  }
  return best ?? shared ?? travelLanding(lodestoneArrival(stone), map, { allowed });
}
