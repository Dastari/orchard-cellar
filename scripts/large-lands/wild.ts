/**
 * The wild of a drafted land: which trees, rocks, plants and large single pieces of the high lands (`@orchard/sim/north-wild`) stand where. They are objects of the
 * map. Ways, steps, water, hubs and crossings stay free; what grows does so in groves with open ground between them, never evenly and never in rows.
 * The same draft always gives the same things, and by place, not by a running dice: a change in one corner leaves the rest as it was.
 */
import { WILD_MIX, WILD_PIECES, wildChoice, wildPieces, type WildLand } from '@orchard/sim/north-wild';
import type { NorthPiece } from '@orchard/sim/north-set';
import type { MapDocumentV3 } from '@orchard/sim';
import { distanceTo, noiseField } from './plan.js';

/** How a land is planted: the chance of a thing on a tile, within a grove and in the open. */
interface Planting { readonly trees: readonly [grove: number, open: number]; readonly plants: readonly [patch: number, open: number]; readonly rocks: readonly [field: number, open: number]; /** One large piece in so many tiles each way. */ readonly large: number; /** Tiles between two trees. */ readonly apart: number }
const PLANTING: Readonly<Record<WildLand, Planting>> = {
  shore: { trees: [.03, .003], plants: [.07, .008], rocks: [.03, .003], large: 46, apart: 3 },
  wood: { trees: [.17, .02], plants: [.55, .07], rocks: [.06, .01], large: 38, apart: 2.3 },
  moor: { trees: [.03, .004], plants: [.62, .08], rocks: [.07, .012], large: 34, apart: 4 },
  swamp: { trees: [.08, .012], plants: [.4, .05], rocks: [.04, .005], large: 44, apart: 3 },
  desert: { trees: [.016, .002], plants: [.14, .016], rocks: [.06, .006], large: 40, apart: 4 },
  jungle: { trees: [.15, .02], plants: [.5, .07], rocks: [.04, .005], large: 42, apart: 2.6 },
  mushroom: { trees: [.12, .016], plants: [0, 0], rocks: [.05, .007], large: 40, apart: 3 },
  fire: { trees: [.04, .005], plants: [.07, .008], rocks: [.1, .018], large: 34, apart: 3.5 },
  snow: { trees: [.13, .015], plants: [0, 0], rocks: [.05, .008], large: 40, apart: 2.8 },
  pale: { trees: [.12, .015], plants: [.2, .025], rocks: [.05, .006], large: 42, apart: 3 },
  dead: { trees: [.05, .006], plants: [.07, .01], rocks: [.08, .012], large: 36, apart: 3.5 },
};
/** A place that stays free of everything that stops people, and of trees that hide it. */
export interface WildKeep { readonly tileX: number; readonly tileY: number; readonly radius: number }
/** A thing of the wild that has its place already, like the giants that close a bend. */
export interface WildLaid { readonly asset: string; readonly tileX: number; readonly tileY: number }
export interface WildThing { readonly piece: NorthPiece; readonly elevation: number }

/** What lies in the bends that are neither rock nor wood (`PIECES` of draft.ts): their tiles are closed already, and the things show it. Long trunks where a row is long enough, then what fits. */
export function lyingInBends({ cells }: MapDocumentV3): readonly WildLaid[] {
  const SHORT: Readonly<Record<string, readonly string[]>> = {
    log: ['prop_north_boulder_wood_low', 'prop_north_boulder_wood_tall', 'prop_north_stump_giant', 'prop_north_boulder_wood_mid'], root: ['prop_north_stump_giant', 'prop_north_boulder_wood_tall', 'prop_north_boulder_wood_low'],
    thorn: ['prop_north_thorn', 'prop_north_gorse', 'prop_north_boulder_moor_low', 'prop_north_gorse'], heather: ['prop_north_gorse', 'prop_north_boulder_moor_mid', 'prop_north_gorse', 'prop_north_boulder_moor_tall', 'prop_north_boulder_moor_low'] };
  const look = new Map<string, string>(), laid: WildLaid[] = [], done = new Set<string>(); for (const [key, cell] of Object.entries(cells)) if (cell.collisionReason !== undefined && cell.collisionReason in SHORT) look.set(key, cell.collisionReason);
  const at = [...look.keys()].map((key) => key.split(',').map(Number) as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const cover = (x: number, y: number, half: number): void => { for (let dy = -1; dy <= 0; dy += 1) for (let dx = -half; dx <= half; dx += 1) done.add(`${x + dx},${y + dy}`); };
  // From the south row up, so that what lies in front covers what lies behind.
  for (const [x, y] of [...at].reverse()) {
    const own = look.get(`${x},${y}`)!, room = (half: number, from = x): boolean => { for (let dx = -half; dx <= half; dx += 1) if (!look.has(`${from + dx},${y}`) || done.has(`${from + dx},${y}`)) return false; return true; };
    if (done.has(`${x},${y}`)) continue;
    const way = (from: number, to: number): boolean => { for (let dx = from; dx <= to; dx += 1) for (const dy of [-1, 0, 1]) if (cells[`${x + dx},${y + dy}`]?.parts?.some(({ slot }) => slot.startsWith('path:')) === true) return true; return false; };
    // By a way only a thin stem: a wide foot would reach onto it.
    if (way(-3, 2)) { laid.push({ asset: own === 'log' || own === 'root' ? 'prop_north_tree_redwood' : 'prop_north_thorn', tileX: x, tileY: y }); cover(x, y, 0); continue; }
    const turn = laid.length; if (!way(-6, -4) && (own === 'log' || own === 'root') && turn % 5 < 3) {
      // A trunk may reach over the end of its row, but not over an edge or water.
      const level = cells[`${x},${y}`]!.elevation ?? 0, middle = [x - 2, x - 1, x].find((from) => { let own = 0; for (let dx = -2; dx <= 2; dx += 1) { const key = `${from + dx},${y}`, cell = cells[key]; if (done.has(key) || cell === undefined || cell.surface === 'water' || (cell.elevation ?? 0) !== level || (cells[`${from + dx},${y + 1}`]?.elevation ?? 0) !== level) return false; if (look.has(key)) own += 1; } return own >= 3; });
      if (middle !== undefined) { laid.push({ asset: 'prop_north_trunk', tileX: middle, tileY: y }); cover(middle, y, 2); continue; }
    }
    const list = SHORT[own]!, middle = room(1, x - 1) ? x - 1 : x; laid.push({ asset: list[turn % list.length]!, tileX: middle, tileY: y }); cover(middle, y, 1);
  }
  return laid;
}

/** `landOf` says to which land a tile belongs, or null where another lane places the things. Tiles are those of the document. */
export function wildOnLand(document: MapDocumentV3, landOf: (tileX: number, tileY: number) => WildLand | null, keep: readonly WildKeep[], laid: readonly WildLaid[] = [], seed = 1225): readonly WildThing[] {
  const { width, height, cells } = document, size = width * height, noise = noiseField(seed + 77), LAND = 1, WAY = 2, WATER = 3, WOOD = 4;
  const kind = new Uint8Array(size), level = new Int16Array(size);
  for (const [key, cell] of Object.entries(cells)) {
    const [x, y] = key.split(',').map(Number) as [number, number], i = y * width + x, has = (slot: string): boolean => cell.parts?.some((part) => part.slot.startsWith(slot)) === true;
    level[i] = cell.elevation ?? 0; kind[i] = has('path:') || cell.biome === 'paving' ? WAY : cell.surface === 'water' ? WATER : has('forest') || cell.collision === 'force_block' ? WOOD : LAND;
  }
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of document.transitions) { kind[lowerTileY * width + lowerTileX] = WAY; kind[upperTileY * width + upperTileX] = WAY; }
  const box = { width, height }, fromWay = distanceTo((i) => kind[i] === WAY, box), fromWater = distanceTo((i) => kind[i] === WATER || kind[i] === 0, box);
  const rim = distanceTo((i) => { const x = i % width; return [i - 1, i + 1, i - width, i + width].some((next) => next >= 0 && next < size && Math.abs(next % width - x) <= 1 && level[next] !== level[i]); }, box);
  const dice = (x: number, y: number, salt: number): number => { let h = Math.imul(x + salt * 7919, 374761393) ^ Math.imul(y - salt * 104729, 668265263) ^ seed; h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 1103515245); return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32; };
  const kept = (x: number, y: number, more = 0): boolean => keep.some(({ tileX, tileY, radius }) => Math.hypot(x - tileX, y - tileY) < radius + more);
  /** All ground, one height, nothing laid on it, `room` tiles each way. */
  const free = (x: number, y: number, room: number, up = room): boolean => {
    for (let dy = -up; dy <= room; dy += 1) for (let dx = -room; dx <= room; dx += 1) { const i = (y + dy) * width + x + dx; if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height || kind[i] !== LAND || level[i] !== level[y * width + x]) return false; }
    return true;
  };
  /** A tree seven tiles high hides a way that runs just behind it. */
  const hides = (x: number, y: number, tall: number): boolean => { for (let up = 2; up <= tall; up += 1) if (kind[(y - up) * width + x] === WAY) return true; return false; };

  const found: { asset: string; tileX: number; tileY: number; reach: number }[] = [], near = new Map<number, number[]>(), square = (x: number, y: number): number => Math.floor(y / 8) * 4096 + Math.floor(x / 8);
  /** Nothing else stands within its reach. */
  const alone = (x: number, y: number, reach: number): boolean => { for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) for (const n of near.get(square(x + i * 8, y + j * 8)) ?? []) { const other = found[n]!; if (Math.hypot(other.tileX - x, other.tileY - y) < (reach < 1.7 ? Math.min(1.7, Math.max(reach, other.reach)) : Math.max(reach, other.reach))) return false; } return true; };
  const put = (asset: string, tileX: number, tileY: number, reach: number): void => { const at = square(tileX, tileY); near.set(at, [...near.get(at) ?? [], found.length]); found.push({ asset, tileX, tileY, reach }); };

  for (const { asset, tileX, tileY } of laid) put(asset, tileX, tileY, 1);

  // Large pieces first: one in each square of the land at the most open spot of a few, and not the same as its neighbours have.
  const single: { asset: string; tileX: number; tileY: number }[] = [];
  for (let sy = 0; sy < height; sy += 1) for (let sx = 0; sx < width; sx += 1) {
    const land = landOf(sx, sy), planting = land === null ? undefined : PLANTING[land]; if (land === null || planting === undefined || sx % planting.large !== 0 || sy % planting.large !== 0) continue;
    for (let turn = 0; turn < 14; turn += 1) {
      const x = sx + Math.floor(dice(sx, sy, 20 + turn) * planting.large), y = sy + Math.floor(dice(sx, sy, 50 + turn) * planting.large);
      if (landOf(x, y) !== land || !free(x, y, 3) || fromWay[y * width + x]! < 5.5 || kept(x, y, 5) || hides(x, y, 7)) continue;
      const large = WILD_MIX[land].large, far = (asset: string): number => Math.min(999, ...single.filter((one) => one.asset === asset).map((one) => Math.hypot(one.tileX - x, one.tileY - y))), asset = [...large].sort((a, b) => far(b) - far(a) || dice(x, y, a.length) - dice(x, y, b.length))[0]!;
      if (far(asset) < planting.large * 1.4) break;
      single.push({ asset, tileX: x, tileY: y }); put(asset, x, y, 5); break;
    }
  }

  // Trees first, then rocks, then what grows low between them: a fern never takes the place of a tree.
  for (const turn of ['trees', 'rocks', 'plants'] as const) for (let y = 2; y < height - 2; y += 1) for (let x = 2; x < width - 2; x += 1) {
    const i = y * width + x; if (kind[i] !== LAND) continue;
    const land = landOf(x, y), planting = land === null ? undefined : PLANTING[land]; if (land === null || planting === undefined) continue;
    const list = WILD_MIX[land][turn], thick = turn === 'trees' ? noise(x, y, 26) * .6 + noise(x + 400, y, 9) * .4 - .08 : turn === 'rocks' ? rim[i]! < 2.5 ? 1 : noise(x, y + 400, 19) * .7 + noise(x + 300, y + 300, 6) * .3 - .4 : noise(x + 800, y, 13) * .6 + noise(x, y + 800, 5) * .4 - .02;
    // Thin at the edge of a grove or patch, thick in the middle of it.
    const [most, least] = planting[turn], middle = Math.max(0, Math.min(1, thick / .22)); if (dice(x, y, turn.length) >= least + (most - least) * middle) continue;
    const asset = wildChoice(list, { tileX: x, tileY: y }, turn.length); if (asset === null) continue;
    if (turn === 'trees') {
      if (fromWay[i]! < 2.4 || fromWater[i]! < 1.6 || kept(x, y) || !free(x, y, 1) || !alone(x, y, planting.apart) || (hides(x, y, 6) && dice(x, y, 2) > .25)) continue; put(asset, x, y, planting.apart);
    } else if (turn === 'rocks') {
      if (fromWay[i]! < 2.6 || kept(x, y) || !free(x, y, 1) || !alone(x, y, 2)) continue; put(asset, x, y, 2);
    } else {
      const { solid } = WILD_PIECES[asset]!, wide = asset === 'prop_north_trunk' ? 3 : asset === 'prop_north_stump_giant' ? 2 : 1, reach = wide > 1 ? 3 : solid ? 1.8 : 1;
      if (fromWay[i]! < (wide > 1 ? wide + 1.4 : solid ? 2.4 : 1.3) || kept(x, y, solid ? 0 : -1.4) || !free(x, y, wide, 1) || !alone(x, y, reach)) continue; put(asset, x, y, reach);
    }
  }
  const at = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }): number => level[tileY * width + tileX]!;
  const many = found.filter(({ asset }) => asset in WILD_PIECES), few = found.filter(({ asset }) => !(asset in WILD_PIECES));
  return [...wildPieces(many), ...few.map(({ asset, tileX, tileY }): NorthPiece => ({ asset, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX, tileY, layer: 'objects', solid: true }))].map((piece) => ({ piece, elevation: at(piece) }));
}
