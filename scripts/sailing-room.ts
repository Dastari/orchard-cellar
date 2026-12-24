/**
 * Has a ship room on a map? For every port, berth and sloop it asks whether hulls of several sizes float there, can turn on the spot, and how wide the
 * narrowest place on the best way out to the open sea is. Then it lists the straits that a hull cannot pass or cannot turn in. Changes nothing.
 *
 *   npx tsx scripts/sailing-room.ts water <live-state.json | map.json> <water.bin>     the water as the world sees it; slow, once for each map
 *   npx tsx scripts/sailing-room.ts room <water.bin> [--rows rows.json] [--json report.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import type { CollisionMap } from '../packages/sim/src/state.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from '../packages/sim/src/state.js';
import { HEADING_TURN, SHIP_DATA, buildShip, floatFree, shipClear, type Ship, type ShipPlace } from '../packages/sim/src/sailing.js';

export interface Spot { readonly name: string; readonly tileX: number; readonly tileY: number; /** How far off a ship may lie. */ readonly reach: number }
/** Freight ports and ferries of the island (living/transport.ts and the `ferry` rows of spaces.json), and where the sloop was surveyed. */
export const SPOTS: readonly Spot[] = [
  { name: 'Orchard freight quay (north coast)', tileX: 442, tileY: 291, reach: 4 }, { name: 'Orchard surveyed berth', tileX: 445, tileY: 291, reach: 1 },
  { name: 'Willowharbour freight quay', tileX: 219, tileY: 400, reach: 4 }, { name: 'Cinderwake quay', tileX: 644, tileY: 207, reach: 4 },
  { name: "Fin's dock (ferry, inland lake)", tileX: 408, tileY: 317, reach: 6 }, { name: 'Willowharbour ferry landing', tileX: 209, tileY: 400, reach: 6 },
];
const sloop = SHIP_DATA.orchard_sloop!;
/** The sloop until December 2026; the bigger one since then, at its waterline; and the same with everything that hangs over the water. */
export const HULLS: readonly (readonly [string, Ship])[] = [['58', buildShip({ ...sloop, hull: { length: 58, beam: 22 } })], ['76', buildShip({ ...sloop, hull: { length: 76, beam: 25 } })], ['90', buildShip({ ...sloop, hull: { length: 90, beam: 35 } })]];

/** The free water in squares of four pixels: how far the nearest solid thing is from each of them, in pixels. */
const STEP = 4, PER = 16 / STEP;
export interface Water { readonly across: number; readonly down: number; readonly free: Float32Array }
export function measureWater(map: CollisionMap): Water {
  const across = map.width * PER, down = map.height * PER, solid = new Uint8Array(across * down), unit = STEP * FIXED_UNITS_PER_PIXEL;
  for (let y = 0; y < down; y += 1) for (let x = 0; x < across; x += 1) solid[y * across + x] = map.blocked[Math.floor(y / PER) * map.width + Math.floor(x / PER)] ? 1 : 0;
  for (const box of map.obstacles ?? []) for (let y = Math.max(0, Math.floor(box.top / unit)); y <= Math.min(down - 1, Math.floor(box.bottom / unit)); y += 1)
    for (let x = Math.max(0, Math.floor(box.left / unit)); x <= Math.min(across - 1, Math.floor(box.right / unit)); x += 1) solid[y * across + x] = 1;
  // Exact squared distances, first down the columns and then along the rows (Felzenszwalb).
  const free = new Float32Array(across * down), far = 1e9, size = Math.max(across, down), f = new Float64Array(size), v = new Int32Array(size), z = new Float64Array(size + 1);
  const pass = (n: number, get: (i: number) => number, set: (i: number, value: number) => void) => {
    for (let i = 0; i < n; i += 1) f[i] = get(i);
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q += 1) {
      const cut = (p: number) => ((f[q]! + q * q) - (f[p]! + p * p)) / (2 * q - 2 * p); let s = cut(v[k]!);
      while (s <= z[k]!) { k -= 1; s = cut(v[k]!); }
      k += 1; v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0; for (let q = 0; q < n; q += 1) { while (z[k + 1]! < q) k += 1; set(q, (q - v[k]!) ** 2 + f[v[k]!]!); }
  };
  for (let x = 0; x < across; x += 1) pass(down, y => solid[y * across + x] ? 0 : far, (y, value) => { free[y * across + x] = value; });
  for (let y = 0; y < down; y += 1) pass(across, x => free[y * across + x]!, (x, value) => { free[y * across + x] = value; });
  for (let i = 0; i < free.length; i += 1) free[i] = Math.max(0, Math.sqrt(free[i]!) * STEP - STEP / 2);
  return { across, down, free };
}

/** The best way from every square to the open sea: the width in pixels of its narrowest place, and where that is. */
export interface WaysOut { readonly width: Float32Array; readonly narrow: Int32Array }
/** Wider than this is all the same; and this much makes the open sea at the edge of the map. */
const OPEN = 400, SEA = 96;
export function waysOut({ across, down, free }: Water): WaysOut {
  const width = new Float32Array(across * down), narrow = new Int32Array(across * down).fill(-1), rows: number[][] = [];
  const put = (at: number, room: number, where: number) => { if (room <= width[at]!) return; width[at] = room; narrow[at] = where; (rows[Math.floor(room)] ??= []).push(at); };
  // The open sea: wide water that touches the edge of the map.
  const rim = 2 * PER, start = (x: number, y: number) => { let most = 0; for (let b = 0; b < SEA / STEP; b += 4) for (let a = 0; a < SEA / STEP; a += 4) most = Math.max(most, free[Math.min(down - 1, y + b) * across + Math.min(across - 1, x + a)]!); if (most >= SEA / 2) put(y * across + x, OPEN, y * across + x); };
  for (let x = rim; x < across - rim; x += 1) for (const y of [rim, down - rim]) if (free[y * across + x]! > 0) start(x, y);
  for (let y = rim; y < down - rim; y += 1) for (const x of [rim, across - rim]) if (free[y * across + x]! > 0) start(x, y);
  for (let room = OPEN; room > 0; room -= 1) for (let row = rows[room] ?? [], i = 0; i < row.length; i += 1) {
    const at = row[i]!, own = width[at]!; if (Math.floor(own) !== room) continue;
    const x = at % across, y = (at - x) / across;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= across || ny >= down) continue;
      const next = ny * across + nx, here = 2 * free[next]!;
      if (here <= 0 || width[next]! >= own) continue;
      if (here < own) put(next, Math.max(1, here), next); else put(next, own, narrow[at]!);
      row = rows[room] ?? row;
    }
  }
  return { width, narrow };
}

/** Whether a hull gets from a place to water where it can turn and that leads out: along its keel, turning only where the hull has the room. */
export function getsAway(ship: Ship, from: ShipPlace, map: CollisionMap, { across, free }: Water, out: WaysOut): boolean {
  const cell = 8 * FIXED_UNITS_PER_PIXEL, turns = 16, key = (x: number, y: number, turn: number) => `${Math.round(x / cell)}:${Math.round(y / cell)}:${turn}`;
  const first = Math.round(from.heading * turns / HEADING_TURN) % turns, seen = new Set([key(from.x, from.y, first)]), queue = [{ x: from.x, y: from.y, turn: first }];
  for (const { x, y, turn } of queue) {
    const at = Math.floor(y / (STEP * FIXED_UNITS_PER_PIXEL)) * across + Math.floor(x / (STEP * FIXED_UNITS_PER_PIXEL));
    if (free[at]! >= ship.length / 2 && out.width[at]! >= ship.length) return true;
    if (queue.length > 40_000) return false;
    const angle = turn * 2 * Math.PI / turns, next = [1, -1].map(way => ({ x: x + Math.round(Math.sin(angle) * way * cell), y: y - Math.round(Math.cos(angle) * way * cell), turn }));
    for (const place of [...next, { x, y, turn: (turn + 1) % turns }, { x, y, turn: (turn + turns - 1) % turns }]) {
      const name = key(place.x, place.y, place.turn); if (seen.has(name)) continue; seen.add(name);
      if (shipClear(ship, { ...place, heading: place.turn * HEADING_TURN / turns }, map)) queue.push(place);
    }
  }
  return false;
}

/** The water a full circle takes, in pixels, with the hull. */
export function circleUnderSail(ship: Ship, throttle: number): number {
  const speed = ship.topSpeed * ship.throttle[throttle]! / 1000, turn = ship.turn * speed / (speed + ship.steeringSpeed);
  return Math.ceil(speed / 256 / FIXED_UNITS_PER_PIXEL / (turn * 2 * Math.PI / HEADING_TURN) * 2 + ship.beam);
}

export interface SpotReport { readonly name: string; readonly tileX: number; readonly tileY: number; readonly hull: string; readonly floats: boolean; readonly turns: boolean; readonly away: boolean;
  /** Pixels, and the tile where. */ readonly narrowest: number; readonly narrowAt: readonly [number, number] | null }
export function spotReport(spot: Spot, [hull, ship]: readonly [string, Ship], map: CollisionMap, water: Water, out: WaysOut): SpotReport {
  const { across, free } = water, centre = { x: (spot.tileX + .5) * TILE_SIZE_FIXED, y: (spot.tileY + .5) * TILE_SIZE_FIXED };
  let best = { floats: false, turns: false, away: false, narrowest: 0, narrowAt: null as readonly [number, number] | null };
  const cx = Math.floor((spot.tileX + .5) * PER), cy = Math.floor((spot.tileY + .5) * PER), reach = spot.reach * PER;
  for (let y = -reach; y <= reach; y += 1) for (let x = -reach; x <= reach; x += 1) {
    const at = (cy + y) * across + cx + x; if (x * x + y * y > reach * reach || free[at] === undefined) continue;
    const wide = out.width[at]!; if (wide > best.narrowest) best = { ...best, narrowest: wide, narrowAt: [Math.floor(out.narrow[at]! % across / PER), Math.floor(out.narrow[at]! / across / PER)] };
    if (free[at]! >= ship.length / 2) best = { ...best, turns: true };
  }
  const berth = Array.from({ length: 8 }, (_, turn) => floatFree(ship, { ...centre, heading: turn * HEADING_TURN / 8 }, map, spot.reach)).filter(place => place !== null);
  return { name: spot.name, tileX: spot.tileX, tileY: spot.tileY, hull, ...best, floats: berth.length > 0, away: berth.some(place => getsAway(ship, place, map, water, out)) };
}

/** Narrow water that parts of the sea lie behind: where the best way out is too narrow for a hull `need` pixels broad, by the size of what it closes off. */
export interface Strait { readonly tileX: number; readonly tileY: number; readonly width: number; /** Tiles of water behind it. */ readonly behind: number }
export function straits({ across, free }: Water, out: WaysOut, need: number, least = 12): readonly Strait[] {
  const behind = new Map<number, number>();
  for (let at = 0; at < free.length; at += 1) if (free[at]! * 2 >= need && out.width[at]! < need && out.width[at]! > 0) behind.set(out.narrow[at]!, (behind.get(out.narrow[at]!) ?? 0) + 1 / PER / PER);
  const list: Strait[] = [];
  for (const [at, tiles] of [...behind].sort((a, b) => b[1] - a[1])) {
    const tileX = Math.floor(at % across / PER), tileY = Math.floor(at / across / PER), near = list.findIndex(strait => Math.hypot(strait.tileX - tileX, strait.tileY - tileY) <= 6);
    if (near >= 0) list[near] = { ...list[near]!, behind: list[near]!.behind + tiles }; else list.push({ tileX, tileY, width: out.width[at]!, behind: tiles });
  }
  return list.filter(strait => strait.behind >= least).map(strait => ({ ...strait, behind: Math.round(strait.behind), width: Math.round(strait.width) }));
}

/** Water that never meets the sea, and whether each hull can turn somewhere on it. */
export interface Lake { readonly tileX: number; readonly tileY: number; /** The spots above that lie on it. */ readonly spots: readonly string[]; readonly tiles: number; /** Pixels, the widest circle that fits. */ readonly widest: number }
export function lakes({ across, down, free }: Water, { width }: WaysOut, spots: readonly Spot[] = [], least = 12): readonly Lake[] {
  const seen = new Uint8Array(free.length), list: Lake[] = [];
  for (let from = 0; from < free.length; from += 1) {
    if (seen[from] || free[from] === 0 || width[from]! > 0) continue;
    const water = [from]; let middle = from; seen[from] = 1;
    for (const at of water) {
      const x = at % across, y = (at - x) / across; if (free[at]! > free[middle]!) middle = at;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) { const next = ny * across + nx; if (nx >= 0 && ny >= 0 && nx < across && ny < down && !seen[next] && free[next]! > 0) { seen[next] = 1; water.push(next); } }
    }
    if (water.length < least * PER * PER) continue;
    const on = spots.filter(({ tileX, tileY, reach }) => water.some(at => Math.hypot(at % across / PER - tileX - .5, at / across / PER - tileY - .5) <= reach)).map(({ name }) => name);
    list.push({ spots: on, tileX: Math.floor(middle % across / PER), tileY: Math.floor(middle / across / PER), tiles: Math.round(water.length / PER / PER), widest: Math.round(free[middle]! * 2) });
  }
  return list.sort((a, b) => b.tiles - a.tiles);
}

async function main([mode, from, ...rest]: readonly string[]): Promise<void> {
  if (from === undefined) throw new Error('name a file');
  if (mode === 'water') {
    const [{ bootstrapContentRegistry }, { serverLiveIslandReference }] = await Promise.all([import('../packages/sim/src/index.js'), import('../packages/studio/src/world-chunks/server-reference.js')]);
    const file = JSON.parse(readFileSync(from, 'utf8')) as { mapRow?: { mapId: string; revision: number; contentHash: string; documentJson: string } };
    const row = file.mapRow ?? { mapId: 'live-island', revision: 1, contentHash: 'file', documentJson: JSON.stringify(file) };
    const { width, height, blocked, obstacles } = serverLiveIslandReference(row, bootstrapContentRegistry()).composed.water;
    writeFileSync(rest[0] ?? 'water.bin', serialize({ width, height, blocked: Uint8Array.from(blocked), obstacles, name: `${row.mapId} ${row.revision} ${row.contentHash}` }));
    return;
  }
  const option = (name: string) => { const at = rest.indexOf(`--${name}`); return at < 0 ? undefined : rest[at + 1]; };
  const map = deserialize(readFileSync(from)) as CollisionMap & { name: string }, water = measureWater(map), out = waysOut(water), rows = option('rows');
  const boats = rows === undefined ? [] : ((JSON.parse(readFileSync(rows, 'utf8')) as { tables: { world_npc?: { id: unknown; kind: string; x: unknown; y: unknown; spaceId?: unknown }[] } }).tables.world_npc ?? [])
    .filter(({ kind, spaceId }) => kind === 'orchard_sloop' && Number(spaceId ?? 0) === 0).map(({ id, x, y }) => ({ name: `sloop ${String(id)}`, tileX: Math.floor(Number(x) / TILE_SIZE_FIXED), tileY: Math.floor(Number(y) / TILE_SIZE_FIXED), reach: 1 }));
  console.log(map.name);
  const spots = [...SPOTS, ...boats].flatMap(spot => HULLS.map(hull => spotReport(spot, hull, map, water, out)));
  for (const { name, tileX, tileY, hull, floats, turns, away, narrowest, narrowAt } of spots)
    console.log(`${name} ${tileX},${tileY} hull ${hull}: ${floats ? 'floats' : 'NO ROOM'}, ${turns ? 'can turn' : 'cannot turn'}, ${away ? 'gets out to sea' : 'SHUT IN'}; narrowest ${Math.round(narrowest)} px at ${narrowAt?.join(',') ?? '-'}`);
  const passes = HULLS.flatMap(([hull, ship]) => ([['pass', ship.beam], ['turn on the spot', ship.length], ['turn round under half sail', circleUnderSail(ship, 1)]] as const).map(([what, need]) => ({ hull, what, need, straits: straits(water, out, need) })));
  for (const { hull, what, need, straits: list } of passes) { console.log(`hull ${hull} cannot ${what} (${need} px):`); for (const { tileX, tileY, width, behind } of list) console.log(`  ${tileX},${tileY}: ${width} px wide, ${behind} tiles of water behind it`); }
  const inland = lakes(water, out, SPOTS); console.log('lakes that never meet the sea:'); for (const { tileX, tileY, tiles, widest, spots: on } of inland) console.log(`  ${tileX},${tileY}: ${tiles} tiles, widest circle ${widest} px ${on.join(', ')}`);
  const json = option('json'); if (json !== undefined) writeFileSync(json, JSON.stringify({ map: map.name, spots, passes, lakes: inland }, null, 2));
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
