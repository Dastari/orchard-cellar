/**
 * Can every boat get out? Looks at every vessel, mooring and slip of a map and asks whether a hull as long and as broad as the drawing has a way over
 * open water to the sea, or, on a lake that never meets the sea, to the end of its lake. Reads a map file, changes nothing.
 *
 *   npx tsx scripts/boat-ways.ts <candidate-map.json | live-state.json> [<another map> ...] [--rows rows.json]      ends with 1 when something is shut in
 *
 * `--rows` asks the same for the boats of players in the open world.
 *
 * The boats of players move with the small box of their rider and pass nearly everywhere; this check asks for what the eye expects instead. So a hull
 * keeps clear of land, quays, piles and the feet of everything that stands in the water, other vessels included. It may turn only where it has the room.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FIXED_UNITS_PER_PIXEL, parseMapDocumentV3, resolvedMapBiomeAt, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { boatsIn, tileOf } from './map-change-room.js';
import type { RowTables } from './map-change-rows.js';

/** Length and beam in game pixels, and the middle of the hull seen from the anchor (middle of the tile, its bottom edge). All are drawn from the side. */
interface Hull { readonly long: number; readonly broad: number; readonly x: number; readonly y: number }
export const VESSELS: Readonly<Record<string, Hull | 'ashore'>> = {
  prop_village_rowboat_red: { long: 39, broad: 17, x: 0, y: -7 }, prop_village_rowboat_blue: { long: 39, broad: 17, x: 0, y: -7 },
  vehicle_cf_boat: { long: 39, broad: 17, x: 0, y: 0 }, prop_willow_black_boat: { long: 39, broad: 17, x: 0, y: -7 }, scenery_village_smack: { long: 58, broad: 22, x: -5, y: -25 },
  prop_village_boat_ashore: 'ashore', prop_village_boat_upturned: 'ashore', prop_cinder_beach_boat: 'ashore',
};
/** A hull on the slip goes into the water at the nearest place. */
export const SLIPS: Readonly<Record<string, Hull>> = { scenery_village_ship_on_slip: { long: 118, broad: 26, x: -7, y: -25 } };
/** Where somebody ties up: a rowing boat lies beside each of these. */
export const MOORINGS: ReadonlySet<string> = new Set(['prop_willow_dolphin', 'prop_village_bollard', 'prop_cf_fishing_dock']);
export const ROWBOAT: Hull = { long: 39, broad: 17, x: 0, y: -4 };
/** A drawing with such a name that stands in no list above is a fault of its own, so that nobody forgets a new boat. */
const LIKE_A_BOAT = /(?:^|_)(?:boat|rowboat|smack|sloop|ship|dinghy|raft|ferry|punt|barge|tug|skiff|canoe|cutter|galley)(?:_|$)/u;
/** Piles and walls below a quay are drawn on the water tile in front of it, this deep. */
const FRONT = 'tile_village_quay_front', FRONT_DEPTH = 12;
const WATER: ReadonlySet<string> = new Set(['water', 'freshwater', 'oasis_water']);

const TILE = 16, STEP = 4, PER = TILE / STEP, /** Free water on every side of a hull. */ MARGIN = 2, /** Tiles each way that make the open sea. */ OPEN = 5;
/** How far a hull may be drawn from the free water it lies in; how far a rowing boat lies from its post; how far a ship slides from the slip. */
const NUDGE = 12, BERTH = 40, LAUNCH = 160;

export interface BoatFault { readonly what: string; readonly tileX: number; readonly tileY: number; readonly because: string }
export interface BoatReport { readonly afloat: number; readonly ashore: number; readonly moorings: number; readonly slips: number; readonly players: number; readonly faults: readonly BoatFault[] }

/** `STEP` pixel squares that are free of land and things, summed up so that any box is asked in one go. */
class Free {
  private readonly sums: Int32Array;
  readonly width: number; readonly height: number;
  constructor(readonly blocked: Uint8Array, mapWidth: number, mapHeight: number) {
    this.width = mapWidth * PER; this.height = mapHeight * PER; const w = this.width + 1; this.sums = new Int32Array(w * (this.height + 1));
    for (let y = 0; y < this.height; y += 1) { let line = 0; for (let x = 0; x < this.width; x += 1) { line += blocked[y * this.width + x]!; this.sums[(y + 1) * w + x + 1] = this.sums[y * w + x + 1]! + line; } }
  }
  /** Box from its top left square, in squares. */
  box(x: number, y: number, across: number, down: number): boolean {
    if (x < 0 || y < 0 || x + across > this.width || y + down > this.height) return false; const w = this.width + 1, s = this.sums;
    return s[(y + down) * w + x + across]! - s[y * w + x + across]! - s[(y + down) * w + x]! + s[y * w + x]! === 0;
  }
}
const squares = (pixels: number) => Math.ceil((pixels + 2 * MARGIN) / STEP);

export function boatReport(map: MapDocumentV3, tables: RowTables = {}): BoatReport {
  const { width, height } = map, across = width * PER, names = new Map(map.prefabs.map(prefab => [prefab.id, prefab]));
  const biomes = Array.from({ length: width * height }, (_, i) => resolvedMapBiomeAt(map, i % width, Math.floor(i / width))), bare = new Uint8Array(across * height * PER);
  const fill = (grid: Uint8Array, left: number, top: number, right: number, bottom: number, value = 1) => { // Squares whose middle lies in the box, in pixels.
    for (let y = Math.max(0, Math.ceil(top / STEP - .5)); y < Math.min(height * PER, bottom / STEP - .5); y += 1) for (let x = Math.max(0, Math.ceil(left / STEP - .5)); x < Math.min(across, right / STEP - .5); x += 1) grid[y * across + x] = value; };
  biomes.forEach((biome, i) => { if (!WATER.has(biome)) { const x = i % width * TILE, y = Math.floor(i / width) * TILE; fill(bare, x, y, x + TILE, y + TILE); } });

  const blocked = bare.slice(), u = FIXED_UNITS_PER_PIXEL, found: { name: string; tileX: number; tileY: number; id: string }[] = [], ownBoxes = new Map<string, (readonly [number, number, number, number])[]>();
  for (const object of map.objects) {
    if (object.enabled === false) continue; const prefab = names.get(object.prefabId); if (prefab === undefined) continue;
    for (const { assetName: name, tileX, tileY } of prefab.placements) {
      const x = object.tileX + tileX - prefab.pivot.tileX, y = object.tileY + tileY - prefab.pivot.tileY;
      if (name === FRONT) fill(blocked, x * TILE, y * TILE, (x + 1) * TILE, y * TILE + FRONT_DEPTH);
      if (name in VESSELS || name in SLIPS || MOORINGS.has(name) || LIKE_A_BOAT.test(name)) found.push({ name, tileX: x, tileY: y, id: object.id });
    }
  }
  const vessels = new Set(found.filter(({ name }) => name in VESSELS && VESSELS[name] !== 'ashore').map(({ id }) => id));
  const solids = (objects: MapDocumentV3['objects']) => liveMapObjectCollisionObstacles({ ...map, objects }).map(({ left, top, right, bottom }) => [left / u, top / u, (right + 1) / u, (bottom + 1) / u] as const);
  for (const box of solids(map.objects.filter(({ id }) => !vessels.has(id)))) fill(blocked, ...box);
  for (const object of map.objects) if (vessels.has(object.id)) ownBoxes.set(object.id, solids([object]));

  const empty = new Free(bare, width, height), still = new Free(blocked, width, height);
  /** Tiles that belong to the open sea: wide water that is joined, just as wide, to the edge of the map. */
  const openSea = (free: Free) => {
    const n = OPEN * PER, sea = new Uint8Array(width * height), seen = new Uint8Array(width * height), queue: number[] = [];
    const visit = (x: number, y: number) => { const i = y * width + x; if (x < 0 || y < 0 || x + OPEN > width || y + OPEN > height || seen[i] || !free.box(x * PER, y * PER, n, n)) return; seen[i] = 1; queue.push(i); };
    for (let x = 0; x < width; x += 1) { visit(x, 0); visit(x, height - OPEN); } for (let y = 0; y < height; y += 1) { visit(0, y); visit(width - OPEN, y); }
    for (const i of queue) { const x = i % width, y = Math.floor(i / width); for (let b = 0; b < OPEN; b += 1) for (let a = 0; a < OPEN; a += 1) sea[(y + b) * width + x + a] = 1; visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1); }
    return sea;
  };
  const sea = openSea(still);
  /** Every place the hull comes to from where it starts, until it is at sea. A place is the square in the middle of the hull and its heading. */
  const sail = (free: Free, hull: Hull, starts: readonly (readonly [x: number, y: number, upright: 0 | 1])[]): { atSea: boolean; places: number } => {
    const long = squares(hull.long), broad = squares(hull.broad), fits = (x: number, y: number, upright: number) => upright ? free.box(x - (broad >> 1), y - (long >> 1), broad, long) : free.box(x - (long >> 1), y - (broad >> 1), long, broad);
    const turns = (x: number, y: number) => free.box(x - (long >> 1), y - (long >> 1), long, long), seen = new Set<number>(), queue: number[] = [];
    const visit = (x: number, y: number, upright: number) => { const place = (y * across + x) * 2 + upright; if (x < 0 || y < 0 || x >= across || seen.has(place) || !fits(x, y, upright)) return; seen.add(place); queue.push(place); };
    for (const start of starts) visit(...start);
    for (const place of queue) {
      const upright = place % 2, at = (place - upright) / 2, x = at % across, y = (at - x) / across; if (sea[Math.floor(y / PER) * width + Math.floor(x / PER)]) return { atSea: true, places: seen.size };
      visit(x + 1, y, upright); visit(x - 1, y, upright); visit(x, y + 1, upright); visit(x, y - 1, upright); if (turns(x, y)) visit(x, y, 1 - upright);
    }
    return { atSea: false, places: seen.size };
  };
  /** Squares round a point, nearest first. */
  const round = (px: number, py: number, reach: number) => { const cx = Math.round(px / STEP), cy = Math.round(py / STEP), r = Math.floor(reach / STEP), list: [number, number][] = [];
    for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) if (Math.hypot(x, y) <= r) list.push([x, y]); return list.sort((a, b) => Math.hypot(...a) - Math.hypot(...b)).map(([x, y]) => [cx + x, cy + y] as const); };
  const starts = (free: Free, hull: Hull, px: number, py: number, reach: number, headings: readonly (0 | 1)[]) => { const long = squares(hull.long), broad = squares(hull.broad);
    return round(px, py, reach).flatMap(([x, y]) => headings.filter(upright => upright ? free.box(x - (broad >> 1), y - (long >> 1), broad, long) : free.box(x - (long >> 1), y - (broad >> 1), long, broad)).map(upright => [x, y, upright] as const)); };
  /** Null when all is well. */
  const judge = (free: Free, hull: Hull, px: number, py: number, reach: number, headings: readonly (0 | 1)[], every: boolean): string | null => {
    const open = starts(free, hull, px, py, reach, headings); if (open.length === 0) return 'has no water to float on'; const from = every ? open : open.slice(0, 1), way = sail(free, hull, from); if (way.atSea) return null;
    // Salt water has to lead to the sea. On fresh water that never meets it, even with nothing in the way, three quarters of the places where the hull fits are the whole lake.
    const [x, y] = from[0]!, lake = biomes[Math.floor(y / PER) * width + Math.floor(x / PER)] === 'water' ? null : sail(empty, hull, from);
    return lake === null || lake.atSea ? 'is shut in: no way to the open sea as wide as itself' : way.places >= lake.places * .75 ? null : 'is shut in: it cannot get to the end of its lake';
  };

  const faults: BoatFault[] = [], count = { afloat: 0, ashore: 0, moorings: 0, slips: 0, players: 0 };
  for (const { name, tileX, tileY, id } of found) {
    const x = tileX * TILE + TILE / 2, y = (tileY + 1) * TILE, say = (because: string | null) => { if (because !== null) faults.push({ what: name, tileX, tileY, because }); }, vessel = VESSELS[name], slip = SLIPS[name];
    if (vessel === 'ashore') { count.ashore += 1; continue; }
    if (vessel !== undefined) {
      count.afloat += 1; // The other vessels lie still.
      const others = blocked.slice(); for (const [other, boxes] of ownBoxes) if (other !== id) for (const box of boxes) fill(others, ...box);
      say(judge(new Free(others, width, height), vessel, x + vessel.x, y + vessel.y, NUDGE, [0], false));
    } else if (slip !== undefined) { count.slips += 1; const why = judge(still, slip, x + slip.x, y + slip.y, LAUNCH, [0, 1], false); say(why === null ? null : `${why}, once it leaves the slip`); }
    else if (MOORINGS.has(name)) { count.moorings += 1; const why = judge(still, ROWBOAT, x + ROWBOAT.x, y + ROWBOAT.y, BERTH, [0, 1], true); say(why === null ? null : `a rowing boat tied up here ${why}`); }
    else say('is in no list of scripts/boat-ways.ts: say how long and broad it is, or that it lies ashore');
  }
  for (const boat of boatsIn(tables)) { const [tileX, tileY] = tileOf(boat), because = judge(still, ROWBOAT, Number(boat.x) / u, Number(boat.y) / u, TILE, [0, 1], false); count.players += 1; if (because !== null) faults.push({ what: `the ${String(boat.kind)} of a player`, tileX, tileY, because }); }
  return { ...count, faults };
}
export const boatFaultLine = ({ what, tileX, tileY, because }: BoatFault): string => `${what} at ${tileX},${tileY}: ${because}`;

function main(argv: readonly string[]): void {
  const at = argv.indexOf('--rows'), files = argv.filter((_, i) => at < 0 || i !== at && i !== at + 1), tables = at < 0 ? {} : (JSON.parse(readFileSync(argv[at + 1] ?? '', 'utf8')) as { tables: RowTables }).tables;
  if (files.length === 0) throw new Error('name a map file');
  for (const path of files) {
    const file = JSON.parse(readFileSync(path, 'utf8')) as { mapRow?: { documentJson: string } }, report = boatReport(parseMapDocumentV3(file.mapRow?.documentJson ?? JSON.stringify(file)), tables);
    console.log(`${path}: ${report.afloat} vessels afloat, ${report.ashore} ashore, ${report.moorings} moorings, ${report.slips} slips, ${report.players} boats of players; ${report.faults.length} shut in`);
    for (const fault of report.faults) console.log(`  ${boatFaultLine(fault)}`);
    if (report.faults.length > 0) process.exitCode = 1;
  }
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
