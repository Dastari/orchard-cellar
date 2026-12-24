/**
 * The grounds of the country house on the main island (x 413-493, y 430-498):
 * a tall dark stone wall following the land, an open iron gate with its gatehouse at 479,498,
 * a winding cobble drive through dark pine woods up to the forecourt and the front door at 452,453,
 * with stables, chapel, kitchen garden and pond inside.
 *
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/country-house.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 *
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it.
 * The ground below the pines is closed as the painter paints the trunks; what the painter said is kept
 * in <directory>/forest-edges.json, so a second run is quick.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  activeSurvivalLandmarks, bootstrapContentRows, buildContentRegistry,
  generateSurvivalProceduralDecorations,
  legacySurfaceOreSlot, normalizeMapDocumentV3, objectBounds, oreFreeTiles, TILE_SIZE_FIXED,
  parseMapDocumentV3, SURVIVAL_WORLD_SEED, TOPSIDE_SPACE_ID, wildKindOf,
  type CellPart, type ContentDefinitionRow, type ContentRegistry,
  type MapDocumentV3, type MapDocumentV3CellOverride, type MapObjectInstance,
  type MapPrefabDocumentV2, type MapResourcePlacement, type ObjectPropertyState,
} from '../../packages/sim/src/index.js';
import { housePartPrefab, houseTilePrefab } from '../../packages/sim/src/house-prefabs.js';
import type { HouseEdge, HouseLook, HousePartName, HousePitch } from '../../packages/sim/src/house-set.js';
import { mapHouses } from '../../packages/sim/src/map-houses.js';
import { WOOD_REASON } from '../../packages/studio/src/world-chunks/wood-ground.js';
import { woodPainter, woodSquares } from '@orchard/engine/map-painting/wood-pictures';
import { groundToClose, readEdges, withCells, woodKinds, woodSets, writeEdges } from '../ground-pictures/forest.js';
import { terrainOf } from '../ground-pictures/paint.js';
import { isWildAnimal, rowPlaces } from '../map-change-room.js';
import type { Row, RowTables } from '../map-change-rows.js';
import { makeMapChange } from '../map-change-make.js';
import { isWildTree, type ArtEntry } from './change.js';
import { GroundPlan, key, MAIN_PLACE } from './ground.js';

type Tile = readonly [x: number, y: number];

export const COUNTRY_HOUSE_FRAME = { minX: 410, minY: 427, maxX: 496, maxY: 506 } as const;
export const COUNTRY_HOUSE_GATE: Tile = [479, 498];
export const COUNTRY_HOUSE_DOOR: Tile = [452, 453];
export const COUNTRY_HOUSE_DOORSTEP: Tile = [452, 454];

/** Outer dark stone wall vertices, clockwise from west of the gatehouse to east of the gate.
 * Every slant is an exact 45-degree diagonal so eight-way stone walls join cleanly without gaps. */
export const WALL_VERTICES: readonly Tile[] = [
  [471, 495], [471, 483], [462, 474], [437, 474], [424, 461], [417, 461],
  [413, 457], [413, 442], [421, 434], [437, 434], [441, 430], [464, 430],
  [467, 433], [485, 433], [493, 441], [493, 462], [489, 466], [489, 494],
  [485, 498], [483, 498],
];

/** Closed polygon for inside/outside tests (bridges the gate opening along y = 498). */
const ENCLOSURE: readonly Tile[] = [...WALL_VERTICES, [471, 498]];

/** Places every visitor must be able to walk to from the island arrival stone and back. */
export const COUNTRY_HOUSE_GOALS: readonly Tile[] = [
  [479, 502], // road approaching the gate
  COUNTRY_HOUSE_GATE,
  [479, 495], // just inside the gate
  [480, 482], // mid-drive
  [466, 465], // upper drive bend
  COUNTRY_HOUSE_DOORSTEP,
  COUNTRY_HOUSE_DOOR,
  [444, 456], // west forecourt
  [460, 456], // east forecourt
  [471, 454], // stables yard
  [482, 449], // chapel yard
  [430, 450], // kitchen garden entry
  [430, 444], // inside kitchen garden
  [425, 453], // by the pond
  [446, 489], // tent hill outside remains reachable
];

const MARK = 'country-house-';
/** Bushes and tall grass that people can stand in (scripts/main-island/hides.ts). */
const HIDE = /^prop_hide_/u;
const COBBLE: CellPart = { slot: 'surface', family: 'village_worn' };
const TRODDEN: CellPart = { slot: 'path:trodden', family: 'any' };

/** Smooth polyline interpolation matching the winding drive and garden walks. */
function sampleCurve(points: readonly (readonly [number, number])[], steps = 12): readonly (readonly [number, number])[] {
  const out: (readonly [number, number])[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!, p1 = points[i]!, p2 = points[i + 1]!, p3 = points[Math.min(points.length - 1, i + 2)]!;
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const c = (a: number, b: number, d: number, e: number) => 0.5 * (2 * b + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t2 + (-a + 3 * b - 3 * d + e) * t3);
      out.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points.at(-1)!);
  return out;
}

const DRIVE = sampleCurve([
  [476.5, 505], [478.6, 502], [479, 498], [479, 494], [480.2, 486],
  [480.4, 478], [476.6, 471], [469.4, 466.4], [461, 464.6], [454.6, 462], [452, 457],
]);
const WALKS = [
  sampleCurve([[461, 456], [466, 456.5], [471, 456], [476, 454.5], [481, 451.5], [482.5, 448.5]]),
  sampleCurve([[442, 455], [435, 453], [430.5, 450.5], [430.5, 444]]),
  sampleCurve([[443, 457], [434, 457.5], [426, 455]]),
];

const ellipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean =>
  ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 < 1;
const box = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  x >= x0 && y >= y0 && x <= x1 && y <= y1;

export function insideGrounds(x: number, y: number): boolean {
  let c = false;
  const px = x + 0.5, py = y + 0.5;
  for (let i = 0, j = ENCLOSURE.length - 1; i < ENCLOSURE.length; j = i++) {
    const [xi, yi] = ENCLOSURE[i]!, [xj, yj] = ENCLOSURE[j]!;
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function segmentDistance(px: number, py: number, [ax, ay]: Tile, [bx, by]: Tile): number {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

export function distanceToWall(x: number, y: number): number {
  let min = 99;
  for (let i = 0; i < WALL_VERTICES.length - 1; i += 1) {
    min = Math.min(min, segmentDistance(x + 0.5, y + 0.5, WALL_VERTICES[i]!, WALL_VERTICES[i + 1]!));
  }
  return min;
}

const distanceToPoints = (pts: readonly (readonly [number, number])[], x: number, y: number): number => {
  let min = 99;
  for (const [a, b] of pts) {
    const d = Math.hypot(x + 0.5 - a, y + 0.5 - b);
    if (d < min) min = d;
  }
  return min;
};

const toDrive = (x: number, y: number): number => distanceToPoints(DRIVE, x, y);
const toWalk = (x: number, y: number): number => Math.min(...WALKS.map(w => distanceToPoints(w, x, y)));

/** Rounded pond in the west of the grounds, kept clear of the wall so nothing stands in water and no bank pinches. */
export const isPond = (x: number, y: number): boolean =>
  box(x, y, 418, 450, 422, 454) || box(x, y, 417, 451, 423, 453);
const isForecourt = (x: number, y: number): boolean => ellipse(x, y, 452, 456.5, 9.2, 3.4);
export const isCobble = (x: number, y: number): boolean =>
  isForecourt(x, y)
  || (y <= 498 && toDrive(x, y) < 2.05)
  || (box(x, y, 461, 454, 474, 456) && insideGrounds(x, y));
const isGateRoad = (x: number, y: number): boolean => y >= 499 && y <= 505 && toDrive(x, y) < 2.05;
const isGardenTrack = (x: number, y: number): boolean => insideGrounds(x, y) && !isCobble(x, y) && !isPond(x, y) && toWalk(x, y) < 1.0;

/** Open ground inside the wall: house, forecourt, park, garden, pond, stables, chapel, drive, walks, perimeter ride. */
function isOpenInside(x: number, y: number): boolean {
  return ellipse(x, y, 451, 459, 14.5, 9.2)
    || box(x, y, 437, 444, 465, 454)
    || box(x, y, 424, 439, 437, 455)
    || ellipse(x, y, 420, 452.5, 6.2, 5.2)
    || (ellipse(x, y, 482.5, 450, 6.2, 8.2) && y > 442)
    || box(x, y, 463, 448, 476, 460)
    || box(x, y, 471, 493, 486, 499)
    || toDrive(x, y) < 3.4
    || toWalk(x, y) < 1.8;
}

/** Narrow margin kept clear along the inside of the wall so the wall shows cleanly and a path runs beside it. */
function nearWallInside(x: number, y: number): boolean {
  // North face of the wall needs a wider margin so tall pines behind the house do not clip the parapet.
  for (let i = 8; i <= 14; i += 1) {
    if (segmentDistance(x + 0.5, y + 0.5, WALL_VERTICES[i]!, WALL_VERTICES[i + 1]!) < 3.5) return true;
  }
  return distanceToWall(x, y) < 2.0;
}

export function isEstateWood(x: number, y: number): boolean {
  if (!insideGrounds(x, y)) return false;
  if (isOpenInside(x, y) || nearWallInside(x, y)) return false;
  for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (isPond(x + dx, y + dy)) return false;
  for (const [, [tx, ty]] of SPECIMEN_TREES) if (Math.abs(x - tx) <= 1 && Math.abs(y - ty) <= 1) return false;
  return true;
}

/** Animals that keep together around their home. */
const HERDS: ReadonlySet<string> = new Set(['pig', 'cow', 'sheep', 'capybara', 'camel', 'horse', 'chicken', 'rooster']);
export interface EstateClearings { /** Tiles around the homes of animals, without trees. */ readonly open: ReadonlySet<string>; /** Trails that lead out from there below the crowns. */ readonly under: ReadonlySet<string> }
/** No wood may close over a living thing: a home of animals in it keeps a clearing, and a trail leads out of it, and out from under whoever stands deep between the trees. */
export function estateClearings(tables: RowTables): EstateClearings {
  const open = new Set<string>(), under = new Set<string>(), wood = (x: number, y: number) => isEstateWood(x, y) && !open.has(key(x, y)) && !under.has(key(x, y));
  const shut = new Set([...outerWallSpecs(), ...kitchenGardenWallSpecs()].map(({ tile }) => key(...tile))); for (const { tileX, tileY } of estateBuildings().tiles) shut.add(key(tileX, tileY));
  const trail = (start: Tile, least = 0): void => {
    const from = new Map<string, Tile | null>([[key(...start), null]]), queue: Tile[] = [start];
    for (const [x, y] of queue) {
      if (!isEstateWood(x, y)) { const way: Tile[] = []; for (let at: Tile | null = [x, y]; at !== null; at = from.get(key(...at)) ?? null) if (wood(...at)) way.push(at); if (way.length > least) for (const at of way) under.add(key(...at)); return; }
      for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const next: Tile = [x + a, y + b]; if (!from.has(key(...next)) && insideGrounds(...next) && !shut.has(key(...next)) && !isPond(...next)) { from.set(key(...next), [x, y]); queue.push(next); } }
    }
  };
  const animals = (tables.world_npc ?? []).filter(row => (isWildAnimal(row) || HERDS.has(String(row.kind))) && Number(row.spaceId ?? 0) === TOPSIDE_SPACE_ID), tile = (row: Row, x: string, y: string): Tile => [Math.floor(Number(row[x]) / TILE_SIZE_FIXED), Math.floor(Number(row[y]) / TILE_SIZE_FIXED)];
  for (const row of animals) {
    const home = tile(row, 'homeX', 'homeY'), room = HERDS.has(String(row.kind)) ? 3 : 1; if (!isEstateWood(...home)) continue;
    for (let b = -room; b <= room; b += 1) for (let a = -room; a <= room; a += 1) if (Math.hypot(a, b) <= room + .3 && isEstateWood(home[0] + a, home[1] + b)) open.add(key(home[0] + a, home[1] + b));
    trail(home);
  }
  // A wild animal beside an open tile goes there by itself. A horse or a camel does not.
  for (const row of animals) { const at = tile(row, 'x', 'y'); if (wood(...at)) trail(at, isWildAnimal(row) ? 1 : 0); }
  return { open, under };
}

/** Tiles along the outer wall polygon (including piers, buttresses and ivy). */
interface WallSpec { readonly tile: Tile; readonly asset: string }
export function outerWallSpecs(): readonly WallSpec[] {
  const placed = new Map<string, WallSpec>();
  const corners = new Set(WALL_VERTICES.map(([x, y]) => key(x, y)));
  const add = (x: number, y: number, asset: string) => {
    const k = key(x, y);
    if (!placed.has(k) || asset === 'prop_old_stone_wall_pier') placed.set(k, { tile: [x, y], asset });
  };
  for (let i = 0; i < WALL_VERTICES.length - 1; i += 1) {
    const [ax, ay] = WALL_VERTICES[i]!, [bx, by] = WALL_VERTICES[i + 1]!;
    const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    const sx = Math.sign(bx - ax), sy = Math.sign(by - ay);
    const straight = sx === 0 || sy === 0;
    for (let s = 0; s <= steps; s += 1) {
      const x = ax + sx * s, y = ay + sy * s;
      const isCorner = corners.has(key(x, y));
      let asset = 'prop_old_stone_wall';
      if (isCorner) asset = (x === 485 && y === 498) ? 'prop_old_stone_wall_pier_lamp' : 'prop_old_stone_wall_pier';
      else if (straight && s > 1 && s < steps - 1 && s % 4 === 0) asset = 'prop_old_stone_wall_buttress';
      else if ((x * 7 + y * 13) % 11 === 0 && !isCorner) asset = 'prop_old_stone_wall_ivy';
      add(x, y, asset);
    }
  }
  // Connect the west wall down behind the gatehouse so no gap opens beside it.
  add(471, 496, 'prop_old_stone_wall');
  return [...placed.values()];
}

/** Low stone wall enclosing the kitchen garden (425..436, 440..449) with a two-tile south entry. */
function kitchenGardenWallSpecs(): readonly WallSpec[] {
  const specs: WallSpec[] = [];
  const x0 = 425, x1 = 436, y0 = 440, y1 = 449;
  const cornerOrGate = (x: number, y: number) =>
    (x === x0 && y === y0) || (x === x1 && y === y0) || (x === x0 && y === y1) || (x === x1 && y === y1)
    || (y === y1 && (x === 429 || x === 432));
  for (let x = x0; x <= x1; x += 1) {
    specs.push({ tile: [x, y0], asset: cornerOrGate(x, y0) ? 'prop_old_stone_low_wall_pier' : 'prop_old_stone_low_wall' });
    if (x !== 430 && x !== 431) {
      specs.push({ tile: [x, y1], asset: cornerOrGate(x, y1) ? 'prop_old_stone_low_wall_pier' : 'prop_old_stone_low_wall' });
    }
  }
  for (let y = y0 + 1; y < y1; y += 1) {
    specs.push({ tile: [x0, y], asset: 'prop_old_stone_low_wall' });
    specs.push({ tile: [x1, y], asset: 'prop_old_stone_low_wall' });
  }
  return specs;
}

/** Single-tile prefab for an eight-way connected stone wall. */
const wallPrefab = (art: ArtEntry, assetRegistryRevision: string): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id: `isle-${art.name.replaceAll('_', '-')}`, title: art.name,
  width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision,
  tags: ['authored.scenery'], collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' },
  behaviors: [{ kind: 'static' }],
  cells: [{ id: 'solid-0-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 65535 }],
  placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
});

/** A full-grown plant of the kitchen garden. People can step over it. */
const plantPrefab = (art: ArtEntry, assetRegistryRevision: string): MapPrefabDocumentV2 => {
  const made = wallPrefab(art, assetRegistryRevision);
  return { ...made, id: `${made.id}-grown`, cells: [], placements: made.placements.map(shown => ({ ...shown, visual: { kind: 'variant', name: 'base', frameIndex: 3 } })) };
};
/** A fern: it stops nobody. */
const fernPrefab = (art: ArtEntry, assetRegistryRevision: string): MapPrefabDocumentV2 => {
  const made = wallPrefab(art, assetRegistryRevision);
  return { ...made, cells: [], placements: made.placements.map(shown => ({ ...shown, visual: { kind: 'state', name: 'base', frameIndex: 0 } })) };
};
const FERN = /_fern(?:_big)?$/u;

/** Scenery prefab whose blocked tiles match its feet in object-bounds.json. */
function sceneryPrefab(art: ArtEntry, assetRegistryRevision: string): MapPrefabDocumentV2 {
  const feet = objectBounds(art.name)?.feet ?? [];
  if (feet.length === 0) throw new Error(`${art.name} has no feet in object-bounds.json`);
  const left = Math.min(0, ...feet.map(([l]) => Math.floor((l + 8) / 16)));
  const right = Math.max(0, ...feet.map(([, , r]) => Math.floor((r + 7) / 16)));
  const up = Math.max(0, ...feet.map(([, t]) => Math.ceil(-t / 16) - 1));
  const pivot = { tileX: -left, tileY: up };
  const touched = new Set(feet.flatMap(([l, t, r, b]) => {
    const list: string[] = [];
    for (let y = Math.floor((t + 16) / 16); y <= Math.min(0, Math.floor((b + 15) / 16)); y += 1) {
      for (let x = Math.floor((l + 8) / 16); x <= Math.floor((r + 7) / 16); x += 1) list.push(key(x + pivot.tileX, y + pivot.tileY));
    }
    return list;
  }));
  return {
    schemaVersion: 2, kind: 'map_prefab', id: `isle-${art.name.replaceAll('_', '-')}`, title: art.name,
    width: right - left + 1, height: up + 1, tileSize: 16, pivot, revision: 1, assetRegistryRevision,
    tags: ['authored.scenery'], collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' },
    behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, ...pivot, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
    cells: [...touched].map(tile => {
      const [tileX, tileY] = tile.split(',').map(Number) as [number, number];
      return { id: `solid-${tileX}-${tileY}`, tileX, tileY, elevation: 0, collisionMask: 65535 };
    }),
  };
}

interface HouseTileSpec { readonly tileX: number; readonly tileY: number; readonly look: HouseLook; readonly storeys: number; readonly pitch: HousePitch; readonly edge: HouseEdge }
interface HousePartSpec { readonly name: HousePartName; readonly tileX: number; readonly tileY: number; readonly state: ObjectPropertyState }

/** Builds the tile and part instances for the main country house (door at 452,453), stables and chapel. */
function estateBuildings(): { readonly tiles: readonly HouseTileSpec[]; readonly parts: readonly HousePartSpec[] } {
  const tiles = new Map<string, HouseTileSpec>();
  const parts: HousePartSpec[] = [];
  const block = (x0: number, y0: number, w: number, h: number, look: HouseLook, storeys: number, pitch: HousePitch, edge: HouseEdge | ((dx: number, dy: number) => HouseEdge)) => {
    for (let dy = 0; dy < h; dy += 1) for (let dx = 0; dx < w; dx += 1) {
      const tileX = x0 + dx, tileY = y0 + dy;
      tiles.set(key(tileX, tileY), { tileX, tileY, look, storeys, pitch, edge: typeof edge === 'function' ? edge(dx, dy) : edge });
    }
  };
  const part = (name: HousePartName, fx: number, tileY: number, up: number, opts: { readonly kind?: string; readonly light?: 'dark' | 'lit' | 'faint' | 'bright'; readonly fromEaves?: number } = {}) => {
    const tileX = Math.round(fx), shift = Math.round((fx - tileX) * 16);
    const state: Record<string, string | number | boolean> = {};
    if (opts.kind !== undefined) state['kind'] = opts.kind;
    if (opts.light !== undefined) state['light'] = opts.light;
    if (opts.fromEaves !== undefined) {
      state['raise'] = up - opts.fromEaves * 32;
    } else {
      const storey = Math.max(1, Math.min(4, Math.floor(up / 32) + 1));
      state['storey'] = storey;
      state['raise'] = up - (storey - 1) * 32;
    }
    if (shift !== 0) state['shift'] = shift;
    parts.push({ name, tileX, tileY, state });
  };

  // --- Main country house: 25 tiles wide (x 438..462, y 449..453), front door at (452, 452) opening onto (452, 453) ---
  const hx = 438, hy = 449;
  block(hx, hy, 2, 3, 'old', 1, 'normal', dx => (dx === 0 ? 'gable' : 'eaves')); // kitchen wing
  block(hx + 2, hy, 4, 4, 'old', 4, 'normal', 'tower'); // old tower (library)
  block(hx + 6, hy, 7, 3, 'old', 2, 'steep', 'eaves'); // great hall
  block(hx + 16, hy, 9, 3, 'later', 3, 'normal', dx => (dx === 0 || dx === 8 ? 'gable' : 'eaves')); // long wing
  block(hx + 13, hy, 3, 4, 'old', 3, 'low', 'wing'); // porch gable (door at hx+14 = 452, hy+3 = 452)
  block(hx + 22, hy + 3, 3, 2, 'later', 3, 'normal', 'wing'); // garden gable (music room / winter garden)

  // Kitchen wing
  part('window', hx + 0.5, hy + 2, 0, { kind: 'short', light: 'lit' });
  part('chimney', hx + 0.3, hy, 18, { kind: '2 pots', fromEaves: 1 });
  // Tower
  part('window', hx + 3.5, hy + 3, 84, { light: 'lit' });
  part('slit', hx + 2.9, hy + 3, 64);
  part('slit', hx + 4.6, hy + 3, 34);
  part('slit', hx + 2.9, hy + 3, 2);
  part('ivy', hx + 2, hy + 3, 0, { kind: '3 storeys, leaning right' });
  part('ivy', hx + 2.9, hy + 3, 0, { kind: '1 storey, leaning left' });
  part('spike', hx + 3.5, hy + 1, 128 + 78, { fromEaves: 4 });
  // Great hall
  for (const [n, i] of [6.8, 8.3, 9.8, 11.3].entries()) {
    part('tall', hx + i, hy + 2, 0, { light: n === 1 ? 'lit' : n === 2 ? 'faint' : 'dark' });
  }
  for (const i of [6.05, 7.55, 9.05, 10.55, 12.05]) part('buttress', hx + i, hy + 2, 0, { kind: '2 storeys' });
  part('chimney', hx + 9, hy, 78, { kind: '3 pots', fromEaves: 2 });
  // Porch (front door at 452, 452 -> steps on 452, 453)
  part('steps', hx + 14, hy + 3, 0, { kind: 'broad' });
  part('door', hx + 14, hy + 3, 0);
  part('lamp', hx + 13.35, hy + 3, 0);
  part('wide', hx + 14, hy + 3, 44, { light: 'lit' });
  part('sign', hx + 14, hy + 3, 91, { fromEaves: 3 });
  part('buttress', hx + 13, hy + 3, 0, { kind: '2 storeys' });
  part('buttress', hx + 15, hy + 3, 0, { kind: '2 storeys' });
  // Long wing
  for (const [n, i] of [16.5, 17.75, 19, 20.25].entries()) {
    for (const f of [0, 32, 64]) {
      const lit = (f === 0 && n === 3) || (f === 32 && n === 0) ? 'lit' : 'dark';
      part('window', hx + i, hy + 2, f, { kind: f === 64 ? 'short' : 'whole', light: lit });
    }
  }
  part('dormer', hx + 17.3, hy + 2, 96, { kind: 'large', light: 'lit', fromEaves: 3 });
  part('dormer', hx + 19.6, hy + 2, 96, { kind: 'small', fromEaves: 3 });
  part('chimney', hx + 16.8, hy, 82, { kind: '2 pots', fromEaves: 3 });
  part('chimney', hx + 19, hy, 94, { kind: '4 pots', fromEaves: 3 });
  part('chimney', hx + 21.5, hy, 84, { kind: '2 pots', fromEaves: 3 });
  // Garden gable
  for (const i of [22.3, 23.7]) {
    part('window', hx + i, hy + 4, 0);
    part('window', hx + i, hy + 4, 64, { kind: 'short' });
  }
  part('wide', hx + 23, hy + 4, 32, { light: 'lit' });
  part('attic', hx + 23, hy + 4, 98, { fromEaves: 3 });
  part('ivy', hx + 24.35, hy + 4, 0, { kind: '3 storeys, leaning right' });

  // --- Stables (east of forecourt, x 468..474, y 450..452) ---
  block(468, 450, 7, 2, 'old', 1, 'normal', dx => (dx === 0 || dx === 6 ? 'gable' : 'eaves'));
  block(470, 452, 3, 1, 'old', 1, 'low', 'wing');
  part('door', 471, 452, 0);
  part('lamp', 470.3, 452, 0);
  part('window', 468.8, 451, 0, { kind: 'short' });
  part('window', 473.2, 451, 0, { kind: 'short', light: 'lit' });
  part('chimney', 473, 450, 18, { kind: '2 pots', fromEaves: 1 });

  // --- Chapel (north-east yard, x 480..484, y 445..446) ---
  block(480, 445, 5, 2, 'old', 1, 'normal', dx => (dx === 0 || dx === 4 ? 'gable' : 'eaves'));
  part('door', 482, 446, 0);
  part('slit', 480.7, 446, 2);
  part('slit', 483.3, 446, 2);
  part('chimney', 480.3, 445, 20, { kind: '1 pot', fromEaves: 1 });

  return { tiles: [...tiles.values()], parts };
}

/** Specimen single trees kept inside the open park, along the drive verge and by the pond. */
export const SPECIMEN_TREES: readonly (readonly [kind: string, tile: Tile])[] = [
  ['tree_oak', [441, 461]], ['tree_oak', [443, 465]], ['tree_oak', [462, 461]],
  ['tree_oak', [477, 447]], ['tree_birch', [433, 455]], ['tree_oak', [438, 458]],
  ['tree_oak', [417, 448]], ['tree_oak', [476, 492]], ['tree_oak', [483, 489]],
  ['tree_oak', [477, 485]], ['tree_oak', [483, 479]], ['tree_oak', [476, 476]],
];

/** Kitchen garden earth beds (4 tidy beds inside the low stone wall). */
const isGardenBed = (x: number, y: number): boolean =>
  (box(x, y, 427, 441, 429, 442) || box(x, y, 432, 441, 434, 442)
    || box(x, y, 427, 445, 429, 446) || box(x, y, 432, 445, 434, 446));

/** What grows in the beds: one kind in each, a plant on every tile. */
export const gardenPlants = (): readonly { readonly asset: string; readonly at: Tile }[] => {
  const plants: { asset: string; at: Tile }[] = [];
  for (let y = 440; y <= 449; y += 1) for (let x = 425; x <= 436; x += 1) if (isGardenBed(x, y)) {
    plants.push({ asset: y < 444 ? x < 431 ? 'crop_cf_cabbage' : 'crop_cf_leek' : x < 431 ? 'crop_cf_garlic' : 'crop_cf_cabbage', at: [x, y] });
  }
  return plants;
};

/** Low green at the foot of the house, on the verge of the drive and where the wood begins. */
export const UNDERGROWTH: readonly { readonly asset: string; readonly at: Tile }[] = [
  { asset: 'prop_isle_bush_wide', at: [446, 453] },
  { asset: 'prop_isle_bush', at: [444, 453] },
  { asset: 'prop_isle_bush', at: [460, 453] },
  { asset: 'prop_isle_bush_wide', at: [458, 453] },
  { asset: 'prop_isle_bush', at: [467, 453] },
  { asset: 'prop_isle_bush', at: [475, 453] },
  { asset: 'prop_isle_bush_wide', at: [469, 463] },
  { asset: 'prop_isle_bush', at: [446, 462] },
  { asset: 'prop_isle_bush', at: [482, 484] },
  { asset: 'prop_isle_bush_wide', at: [476, 489] },
  { asset: 'prop_star_tower_fern', at: [439, 456] },
  { asset: 'prop_star_tower_fern_big', at: [460, 461] },
  { asset: 'prop_star_tower_fern', at: [448, 462] },
  { asset: 'prop_star_tower_fern', at: [472, 465] },
  { asset: 'prop_star_tower_fern_big', at: [474, 473] },
  { asset: 'prop_star_tower_fern', at: [482, 475] },
  { asset: 'prop_star_tower_fern', at: [464, 448] },
  { asset: 'prop_star_tower_fern_big', at: [428, 453] },
];

/** Exterior scenery pieces placed in the grounds (gatehouse, open gate, piers, lamps, gravestones, garden details). */
const GROUNDS_SCENERY: readonly { readonly asset: string; readonly at: Tile }[] = [
  { asset: 'building_old_stone_gatehouse', at: [473, 498] },
  { asset: 'prop_old_stone_gate_pier', at: [476, 498] },
  { asset: 'prop_old_stone_gate_open', at: COUNTRY_HOUSE_GATE },
  { asset: 'prop_old_stone_gate_pier_bell', at: [482, 498] },
  // Forecourt and drive lamps (lit automatically at night via SCENERY_LAMP_ASSETS)
  { asset: 'prop_willow_street_lamp', at: [444, 458] },
  { asset: 'prop_willow_street_lamp', at: [459, 458] },
  { asset: 'prop_willow_street_lamp', at: [463, 463] },
  { asset: 'prop_willow_street_lamp', at: [477, 475] },
  { asset: 'prop_willow_street_lamp', at: [483, 494] },
  // Chapel yard stones and stone altar
  { asset: 'prop_willow_stones', at: [479, 450] },
  { asset: 'prop_willow_stones', at: [484, 452] },
  { asset: 'prop_tower_grave_altar', at: [486, 450] },
];

export const COUNTRY_HOUSE_ASSETS: readonly string[] = [
  'building_old_stone_gatehouse',
  'prop_old_stone_gate_pier',
  'prop_old_stone_gate_pier_bell',
  'prop_old_stone_gate_open',
  'prop_old_stone_wall',
  'prop_old_stone_wall_buttress',
  'prop_old_stone_wall_ivy',
  'prop_old_stone_wall_pier',
  'prop_old_stone_wall_pier_lamp',
  'prop_old_stone_low_wall',
  'prop_old_stone_low_wall_pier',
  'prop_willow_street_lamp',
  'prop_willow_stones',
  'prop_tower_grave_altar',
  ...new Set([...gardenPlants(), ...UNDERGROWTH].map(({ asset }) => asset)),
];

export interface CountryHouseChange {
  readonly document: MapDocumentV3;
  readonly plan: GroundPlan;
  readonly woodTiles: number;
  readonly wallTiles: number;
  readonly buildingTiles: number;
  readonly felled: readonly Row[];
  readonly moved: readonly MapResourcePlacement[];
  readonly ore: readonly Row[];
  readonly rocks: number;
}

export function buildCountryHouseGrounds(
  map: MapDocumentV3,
  tables: RowTables,
  registry: ContentRegistry,
  art: readonly ArtEntry[],
  assetRegistryRevision: string,
): CountryHouseChange {
  if (map.objects.some(({ id }) => id.startsWith(MARK))) throw new Error('the country house grounds are already there');
  const plan = new GroundPlan(map);
  const inArea = (x: number, y: number) => insideGrounds(x, y) || distanceToWall(x, y) < 1.5;
  const owned = rowPlaces(tables).filter(({ table, tileX, tileY }) =>
    table !== 'world_resource' && table !== 'world_npc' && table !== 'player_position' && table !== 'player_spawn'
    // Its rooms may be there before it: their front door belongs to the house.
    && !(table === 'space_portal' && [COUNTRY_HOUSE_DOOR, COUNTRY_HOUSE_DOORSTEP].some(([x, y]) => x === tileX && y === tileY))
    && inArea(tileX, tileY));
  if (owned.length > 0) {
    throw new Error(`somebody has settled on the country house grounds: ${owned.slice(0, 6).map(({ table, tileX, tileY }) => `${table} at ${tileX},${tileY}`).join('; ')}`);
  }

  const { minX: X0, minY: Y0, maxX: X1, maxY: Y1 } = COUNTRY_HOUSE_FRAME;
  let woodCount = 0;

  // Terrain biomes: pond freshwater, garden beds and south gate approach dirt.
  // Cobble drive and forecourt keep the existing ground biome underneath so setts lay directly
  // over the shaded estate turf without creating thin biome slivers.
  for (let y = Y0; y <= Y1; y += 1) {
    for (let x = X0; x <= X1; x += 1) {
      if (isPond(x, y)) {
        plan.set(x, y, 'freshwater', 0);
      } else if (isGardenBed(x, y) || isGateRoad(x, y)) {
        if (plan.level(x, y) === 0 && plan.ground(x, y) !== 'water') plan.set(x, y, 'dirt_terrace', 0);
      }
    }
  }

  const clearings = estateClearings(tables), isWood = (x: number, y: number): boolean => isEstateWood(x, y) && !clearings.open.has(key(x, y));
  const ground = plan.document();
  const cells: Record<string, MapDocumentV3CellOverride> = { ...ground.cells };
  const addCell = (at: string, more: MapDocumentV3CellOverride) => {
    const { parts = [], ...was } = cells[at] ?? {};
    cells[at] = { ...was, ...more, parts: [...parts, ...more.parts ?? []] };
  };

  for (let y = Y0; y <= Y1; y += 1) {
    for (let x = X0; x <= X1; x += 1) {
      if (isPond(x, y)) continue;
      if (isCobble(x, y)) {
        addCell(key(x, y), { surface: 'stone', parts: [{ slot: 'ground', family: 'shade' }, COBBLE] });
        continue;
      }
      if (!insideGrounds(x, y)) continue;
      const wood = isWood(x, y), below = clearings.under.has(key(x, y));
      const nearWood = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dy]) => isWood(x + dx!, y + dy!));
      const parts: CellPart[] = [];
      if (!isGardenBed(x, y)) parts.push({ slot: 'ground', family: nearWood ? 'forest' : 'shade' });
      if (wood) {
        woodCount += 1;
        parts.push({ slot: 'forest', family: below ? 'under' : 'pine' });
      } else if (isGardenTrack(x, y)) {
        parts.push(TRODDEN);
      }
      addCell(key(x, y), {
        ...(wood && !below ? { collision: 'force_block', collisionReason: WOOD_REASON } : {}),
        ...(parts.length > 0 ? { parts } : {}),
      });
    }
  }

  // Prefabs and object instances
  const known = new Map(map.prefabs.map(p => [p.id, p]));
  const newPrefabs = new Map<string, MapPrefabDocumentV2>();
  const entry = (name: string): ArtEntry => {
    const found = art.find(one => one.name === name);
    if (found === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`);
    return found;
  };
  const registerPrefab = (made: MapPrefabDocumentV2): MapPrefabDocumentV2 => {
    const existing = known.get(made.id);
    if (existing !== undefined) return existing;
    if (!newPrefabs.has(made.id)) newPrefabs.set(made.id, made);
    return newPrefabs.get(made.id)!;
  };
  const housePicture = (assetName: string) => ({ assetId: entry(assetName).assetId, revision: assetRegistryRevision });

  const objects: MapObjectInstance[] = [];
  const pushObject = (id: string, prefab: MapPrefabDocumentV2, [tileX, tileY]: Tile, state?: ObjectPropertyState) => {
    objects.push({
      id, prefabId: prefab.id, prefabRevision: prefab.revision, tileX, tileY,
      elevation: plan.level(tileX, tileY), layer: 'objects', quarterTurns: 0, flipX: false, enabled: true,
      ...(state !== undefined ? { state } : {}),
    });
  };

  // Outer tall dark stone wall and kitchen garden low wall
  // Where animals stand and live. A thin wall lets one out to either side, a buttress does not.
  const lairs = (tables.world_npc ?? []).filter(row => Number(row.spaceId ?? 0) === TOPSIDE_SPACE_ID).flatMap(({ x, y, homeX, homeY }) => [[x, y], [homeX, homeY]]).map(([x, y]) => [Math.floor(Number(x) / TILE_SIZE_FIXED), Math.floor(Number(y) / TILE_SIZE_FIXED)] as const);
  const wallSpecs = [...outerWallSpecs(), ...kitchenGardenWallSpecs()].map(({ tile, asset }) => ({ tile, asset: asset === 'prop_old_stone_wall_buttress' && lairs.some(([x, y]) => x === tile[0] && y === tile[1]) ? 'prop_old_stone_wall' : asset }));
  for (const { tile, asset } of wallSpecs) {
    const prefab = registerPrefab(wallPrefab(entry(asset), assetRegistryRevision));
    pushObject(`${MARK}${asset.replace(/^prop_/u, '').replaceAll('_', '-')}-${tile[0]}-${tile[1]}`, prefab, tile);
  }

  // Gatehouse, open iron gate, gate piers, lamps, chapel stones and garden furniture
  for (const { asset, at } of gardenPlants()) {
    pushObject(`${MARK}${asset.replace(/^crop_cf_/u, 'bed-')}-${at[0]}-${at[1]}`, registerPrefab(plantPrefab(entry(asset), assetRegistryRevision)), at);
  }
  // A bush gives way to an animal that stands or lives there.
  const undergrowth = UNDERGROWTH.filter(({ asset, at }) => FERN.test(asset) || !lairs.some(([x, y]) => Math.abs(x - at[0]) <= 1 && Math.abs(y - at[1]) <= 1));
  for (const { asset, at } of [...GROUNDS_SCENERY, ...undergrowth]) {
    const prefab = registerPrefab((FERN.test(asset) ? fernPrefab : sceneryPrefab)(entry(asset), assetRegistryRevision));
    pushObject(`${MARK}${asset.replace(/^(prop|building)_/u, '').replaceAll('_', '-')}-${at[0]}-${at[1]}`, prefab, at);
  }

  // Main country house, stables and chapel (house-set tiles + parts)
  const { tiles: houseTiles, parts: houseParts } = estateBuildings();
  for (const tile of houseTiles) {
    const prefab = registerPrefab(houseTilePrefab(tile.look, housePicture));
    pushObject(`${MARK}house-${tile.tileX}-${tile.tileY}`, prefab, [tile.tileX, tile.tileY], {
      storeys: tile.storeys, pitch: tile.pitch, edge: tile.edge,
    });
  }
  houseParts.forEach((p, idx) => {
    const prefab = registerPrefab(housePartPrefab(p.name, housePicture));
    pushObject(`${MARK}part-${p.name}-${p.tileX}-${p.tileY}-${idx}`, prefab, [p.tileX, p.tileY], p.state);
  });

  // Clear wild trees and loose rocks/branches inside the estate and in the kept outer strip around the wall.
  // Outside the north-west corner (432..439, 431..433) old pines are left standing closer to the wall.
  const keepOutside = (x: number, y: number): boolean => {
    if (insideGrounds(x, y)) return false;
    if (isGateRoad(x, y) || (y >= 496 && y <= 503 && x >= 471 && x <= 486)) return false;
    const margin = x >= 431 && x <= 440 && y <= 434 ? 1.5 : 3.2;
    return distanceToWall(x, y) > margin;
  };
  const hidden = new Set(map.generatedSuppressions);
  const placements = new Map((map.resourcePlacements ?? []).map(p => [p.id, p]));
  // An earlier step may have moved a tree here, or away from here: it counts where the map puts it.
  const standsAt = (row: Row): Tile => { const to = placements.get(String(row.id)); return to === undefined ? [Number(row.tileX), Number(row.tileY)] : [to.tileX, to.tileY]; };
  const cleared = (x: number, y: number): boolean => box(x, y, X0, Y0, X1, Y1) && !keepOutside(x, y);
  const rows = (tables.world_resource ?? []).filter(row =>
    Number(row.spaceId ?? 0) === TOPSIDE_SPACE_ID
    && cleared(...standsAt(row))
    && !hidden.has(`resource-${String(row.id)}`));
  // No ore on the forecourt, the drive or the lawns, and none comes back there; the world gives it another place.
  for (const name of oreFreeTiles(cleared, map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry)) hidden.add(name);

  const ore = rows.filter(row => legacySurfaceOreSlot({ id: BigInt(String(row.id)), kind: String(row.kind), spaceId: TOPSIDE_SPACE_ID }, registry) !== null);
  const going = rows.filter(row => !ore.includes(row));
  const moved: MapResourcePlacement[] = [];

  for (const [kind, [tileX, tileY]] of SPECIMEN_TREES) {
    const dist = (row: Row) => { const [x, y] = standsAt(row); return Math.hypot(x - tileX, y - tileY); };
    const tree = going
      .filter(row => isWildTree(row) && row.kind === kind)
      .sort((a, b) => Number(b.growthStage ?? 0) - Number(a.growthStage ?? 0) || dist(a) - dist(b) || Number(a.id) - Number(b.id))[0];
    if (tree === undefined) continue;
    const id = String(tree.id);
    const first = placements.get(id);
    const placement: MapResourcePlacement = {
      ...first, id,
      originTileX: first?.originTileX ?? Number(tree.tileX),
      originTileY: first?.originTileY ?? Number(tree.tileY),
      tileX, tileY,
    };
    going.splice(going.indexOf(tree), 1);
    placements.set(id, placement);
    moved.push(placement);
  }

  // Never silently remove fruit trees.
  const fruit = going.filter(({ kind }) => isWildTree({ kind } as Row) && !/^tree_(oak|birch|spruce|pine|acacia|palm)$/u.test(String(kind)));
  if (fruit.length > 0) {
    throw new Error(`fruit trees need another place first: ${fruit.map(({ kind, tileX, tileY }) => `${String(kind)} at ${String(tileX)},${String(tileY)}`).join('; ')}`);
  }
  for (const { id } of going) {
    hidden.add(`resource-${String(id)}`);
    placements.delete(String(id));
  }

  // Suppress procedural wildflowers/grass tufts inside the grounds and under the wall.
  for (const { id, tileX, tileY } of generateSurvivalProceduralDecorations(map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry)) {
    if (box(tileX, tileY, X0, Y0, X1, Y1) && !keepOutside(tileX, tileY)) hidden.add(`decoration-${id}`);
  }

  // Remove decorative wild rocks inside the grounds; never touch other built objects.
  const prefabNames = new Map(map.prefabs.map(({ id, title, placements: shown }) => [id, shown[0]?.assetName ?? title]));
  const rocks = new Set(map.objects
    .filter(({ id, prefabId, tileX, tileY }) => box(tileX, tileY, X0, Y0, X1, Y1) && !keepOutside(tileX, tileY) && (id.startsWith('main-island-rock-') || HIDE.test(prefabNames.get(prefabId) ?? '') || wildKindOf(prefabNames.get(prefabId) ?? '') !== null))
    .map(({ id }) => id));
  const built = map.objects.filter(({ id, tileX, tileY, enabled }) => enabled && box(tileX, tileY, X0, Y0, X1, Y1) && !keepOutside(tileX, tileY) && !rocks.has(id));
  if (built.length > 0) throw new Error(`something stands on the country house grounds: ${built.slice(0, 6).map(({ id }) => id).join(', ')}`);

  const document = normalizeMapDocumentV3({
    ...ground,
    cells,
    prefabs: [...map.prefabs, ...newPrefabs.values()],
    objects: [...map.objects.filter(({ id }) => !rocks.has(id)), ...objects],
    generatedSuppressions: [...hidden].sort(),
    resourcePlacements: [...placements.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
  });

  // Verify every placed house part (window, door, chimney, dormer, lamp, etc.) fits its wall or roof.
  const { left } = mapHouses(document);
  if (left.length > 0) throw new Error(`house parts do not fit their walls or roofs: ${left.slice(0, 8).join(', ')}`);

  return {
    document, plan, woodTiles: woodCount, wallTiles: wallSpecs.length,
    buildingTiles: houseTiles.length, felled: going, moved, ore, rocks: rocks.size,
  };
}

/** Closes the ground below the estate pines to match the painted trunks. `directory` caches forest-edges.json. */
export async function closeCountryHouseWood(
  map: MapDocumentV3,
  contentRows: readonly ContentDefinitionRow[] | null,
  directory: string,
): Promise<MapDocumentV3> {
  const { minX: X0, minY: Y0, maxX: X1, maxY: Y1 } = COUNTRY_HOUSE_FRAME;
  const here = ({ squareX, squareY }: { readonly squareX: number; readonly squareY: number }) =>
    squareX * 16 + 16 > X0 && squareX * 16 <= X1 && squareY * 16 + 16 > Y0 - 16 && squareY * 16 <= Y1;
  const terrain = terrainOf(map, contentRows === null ? null : [...contentRows]);
  const squares = woodSquares(terrain);
  const edges = { ...readEdges(directory) };
  const missing = squares.filter(square => here(square) && edges[square.key] === undefined);
  if (missing.length > 0) {
    const { square: paint } = woodPainter(await woodSets(woodKinds(terrain)));
    for (const square of missing) edges[square.key] = paint(square)?.edges ?? [];
    writeEdges(directory, edges);
  }
  return withCells(map, groundToClose(map.cells, terrain, squares, edges, here));
}

export async function main(words: readonly string[]): Promise<void> {
  const directory = resolve(words[0] ?? '');
  const at = words.indexOf('--rows');
  if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
  const { contentRows, mapRow } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as {
    contentRows: ContentDefinitionRow[] | null;
    mapRow: { documentJson: string };
  };
  const { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const { tables } = JSON.parse(readFileSync(resolve(words[at + 1]!), 'utf8')) as { tables: RowTables };
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as {
    revision: string; assets: ArtEntry[];
  };

  const built = buildCountryHouseGrounds(
    parseMapDocumentV3(mapRow.documentJson, landmarks), tables, registry, art.assets, art.revision,
  );
  const target = await closeCountryHouseWood(parseMapDocumentV3(JSON.stringify(built.document), landmarks), contentRows, directory);
  const { minX: X0, minY: Y0, maxX: X1, maxY: Y1 } = COUNTRY_HOUSE_FRAME;
  const closes: Tile[] = [], { open, under } = estateClearings(tables);
  for (let y = Y0; y <= Y1; y += 1) for (let x = X0; x <= X1; x += 1) {
    if (isPond(x, y) || isEstateWood(x, y) && !open.has(key(x, y)) && !under.has(key(x, y))) closes.push([x, y]);
  }

  makeMapChange(words, {
    island: MAIN_PLACE,
    survey: { minX: X0 - 12, minY: Y0 - 12, maxX: X1 + 12, maxY: Y1 + 12 },
    change: () => target,
    reaches: COUNTRY_HOUSE_GOALS,
    closes: () => closes,
    says: () =>
      `country house grounds: ${built.plan.changed().length} terrain tiles change, ${built.woodTiles} wood tiles, ${built.wallTiles} stone wall tiles, ${built.buildingTiles} building tiles; `
      + `${built.felled.filter(isWildTree).length} wild trees, ${built.felled.length - built.felled.filter(isWildTree).length} stones/branches and ${built.rocks} drawn rocks cleared, ${built.moved.length} trees placed in the park; `
      + `ore relocated by the world: ${built.ore.map(({ kind, tileX, tileY }) => `${String(kind)} at ${String(tileX)},${String(tileY)}`).join('; ') || 'none'}`,
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).then(() => process.exit(0), (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
