/**
 * The wild of a drafted land: which trees, rocks, plants and large single pieces of the high lands (`@orchard/sim/north-wild`) stand where. They are objects of the
 * map. Ways, steps, water, hubs and crossings stay free; what grows does so in groves with open ground between them, never evenly and never in rows.
 * The same draft always gives the same things, and by place, not by a running dice: a change in one corner leaves the rest as it was.
 */
import { WILD_MIX, WILD_PIECES, wildChoice, wildPieces, type WildLand } from '@orchard/sim/north-wild';
import { JOINED_ROW_LOOKS, ROW_LOOKS, rowPieceAt, type NorthPiece, type RowLook } from '@orchard/sim/north-set';
import type { MapDocumentV3 } from '@orchard/sim';
import { floorAt } from './floors.js';
import { distanceTo, noiseField } from './plan.js';

/** How a land is planted: the chance of a thing on a tile, within a grove and in the open. */
interface Planting { readonly trees: readonly [grove: number, open: number]; readonly plants: readonly [patch: number, open: number]; readonly rocks: readonly [field: number, open: number]; /** One large piece in so many tiles each way. */ readonly large: number; /** Tiles between two trees. */ readonly apart: number }
const PLANTING: Readonly<Record<WildLand, Planting>> = {
  shore: { trees: [.03, .003], plants: [.5, .004], rocks: [.03, .003], large: 46, apart: 3 },
  wood: { trees: [.42, .07], plants: [.55, .07], rocks: [.06, .01], large: 38, apart: 2.1 },
  moor: { trees: [.03, .004], plants: [.62, .08], rocks: [.07, .012], large: 34, apart: 4 },
  swamp: { trees: [.08, .012], plants: [.4, .05], rocks: [.04, .005], large: 44, apart: 3 },
  desert: { trees: [.016, .002], plants: [.14, .016], rocks: [.06, .006], large: 40, apart: 4 },
  jungle: { trees: [.15, .02], plants: [.5, .07], rocks: [.04, .005], large: 42, apart: 2.6 },
  mushroom: { trees: [.12, .016], plants: [.4, .05], rocks: [.05, .007], large: 40, apart: 3 },
  fire: { trees: [.04, .005], plants: [.07, .008], rocks: [.1, .018], large: 34, apart: 3.5 },
  snow: { trees: [.13, .015], plants: [.16, .02], rocks: [.05, .008], large: 40, apart: 2.8 },
  pale: { trees: [.12, .015], plants: [.2, .025], rocks: [.05, .006], large: 42, apart: 3 },
  dead: { trees: [.05, .006], plants: [.07, .01], rocks: [.08, .012], large: 36, apart: 3.5 },
};
/** For wood and moor: how much of a grove or a patch stands on a ground, and what grows there besides: leaves lie under old trees, and a clearing is one because nothing tall stands in it. */
const ON_FLOOR: Readonly<Partial<Record<string, { readonly trees: number; readonly plants: number; readonly mix?: readonly (readonly [string, number])[] }>>> = {
  leaffloor: { trees: 1, plants: 1.35, mix: [['prop_north_fern', 9], ['prop_north_toadstool', 3], ['prop_north_bramble', 2]] },
  bogmoss: { trees: .4, plants: 1, mix: [['prop_north_fern', 7], ['prop_north_rush', 3], ['prop_north_toadstool', 3]] },
  forest: { trees: .4, plants: .75 },
  sunny: { trees: 0, plants: .6, mix: [['prop_north_foxglove', 5], ['prop_north_fern', 2], ['prop_north_bracken', 2]] },
  // Of the moor: cotton and rushes keep to the wet hollows.
  heath: { trees: 1, plants: 1, mix: [['prop_north_heather', 10], ['prop_north_bracken', 3], ['prop_north_gorse', 2]] }, dry: { trees: 1, plants: .85, mix: [['prop_north_heather', 6], ['prop_north_bracken', 4], ['prop_north_gorse', 3]] },
  peat: { trees: 0, plants: .8, mix: [['prop_north_cotton', 6], ['prop_north_rush', 4]] },
};
/** What grows on the shore land by how far the sea is: driftwood and kale on the beach, long grass on its edge, a meadow behind it, reeds at the rivers. */
type Mix = readonly (readonly [string, number])[];
const n = (name: string): string => `prop_north_${name}`;
const SHORE = {
  beach: [[n('kale'), 5], [n('drift'), 4], [n('thrift'), 2], [n('dune'), 3]], edge: [[n('dune'), 7], [n('thrift'), 4], [n('kale'), 1], [n('gorse'), 2]],
  meadow: [[n('poppy'), 5], [n('sedge'), 4], [n('thrift'), 4], [n('foxglove'), 3], [n('fern'), 2], [n('gorse'), 2], [n('bramble'), 1]], bank: [[n('rush'), 6], [n('sedge'), 4]], field: [[n('poppy'), 7], [n('sedge'), 3], [n('thrift'), 2]],
} satisfies Readonly<Record<string, Mix>>;
/** Lands whose plants stand in drifts, one kind together with calm ground between, and how wide a drift is. */
const DRIFTS: Readonly<Partial<Record<WildLand, number>>> = { shore: 13, moor: 17 };
/** The chance of a fallen trunk or a giant stump on a tile. */
const LYING: Readonly<Partial<Record<string, number>>> = { leaffloor: .02, bogmoss: .024, forest: .008 };
/** The share of the trees whose crowns may lean over a way: in the wood one walks in their shade. */
const SHADE: Readonly<Partial<Record<WildLand, number>>> = { wood: .45 };
/** A place that stays free of everything that stops people, and of trees that hide it. */
export interface WildKeep { readonly tileX: number; readonly tileY: number; readonly radius: number }
export interface WildThing { readonly piece: NorthPiece; readonly elevation: number }

const ROWS: ReadonlySet<string> = new Set([...ROW_LOOKS, ...JOINED_ROW_LOOKS]);
/** What closes the bends that are neither rock nor wood (`PIECES` of draft.ts): their tiles are closed already, and a piece on each of them shows why. */
export function rowsInBends({ cells }: MapDocumentV3): readonly WildThing[] {
  return Object.entries(cells).flatMap(([key, { collisionReason: look, elevation = 0 }]) => {
    if (look === undefined || !ROWS.has(look)) return [];
    const [x, y] = key.split(',').map(Number) as [number, number], piece = rowPieceAt(look as RowLook, (tileX, tileY) => cells[`${tileX},${tileY}`]?.collisionReason === look, x, y);
    return piece === null ? [] : [{ piece, elevation }];
  });
}

/** `landOf` says to which land a tile belongs, or null where another lane places the things. Tiles are those of the document. */
export function wildOnLand(document: MapDocumentV3, landOf: (tileX: number, tileY: number) => WildLand | null, keep: readonly WildKeep[], shown: readonly { readonly tileX: number; readonly tileY: number }[] = [], seed = 1225): readonly WildThing[] {
  const { width, height, cells } = document, size = width * height, noise = noiseField(seed + 77), LAND = 1, WAY = 2, WATER = 3, WOOD = 4;
  const kind = new Uint8Array(size), level = new Int16Array(size), floors = new Map<number, string>();
  for (const [key, cell] of Object.entries(cells)) {
    const [x, y] = key.split(',').map(Number) as [number, number], i = y * width + x, has = (slot: string): boolean => cell.parts?.some((part) => part.slot.startsWith(slot)) === true;
    const floor = floorAt(cell); if (floor !== null) floors.set(i, floor);
    level[i] = cell.elevation ?? 0; kind[i] = has('path:') || cell.biome === 'paving' ? WAY : cell.surface === 'water' ? WATER : has('forest') || cell.collision === 'force_block' ? WOOD : LAND;
  }
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of document.transitions) { kind[lowerTileY * width + lowerTileX] = WAY; kind[upperTileY * width + upperTileX] = WAY; }
  const box = { width, height }, fromWay = distanceTo((i) => kind[i] === WAY, box), fromWater = distanceTo((i) => kind[i] === WATER || kind[i] === 0, box), fromSea = distanceTo((i) => kind[i] === 0, box), fromRiver = distanceTo((i) => kind[i] === WATER, box);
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

  /** A crown covers what lies north of its foot: up to seven tiles high and five wide. What people come to see, and nearly all of a way, stays free of it. */
  const behind = new Set(shown.flatMap(({ tileX, tileY }) => Array.from({ length: 11 * 8 }, (_, n) => (tileY + 1 + Math.floor(n / 11)) * width + tileX - 5 + n % 11)));
  const covers = (x: number, y: number): boolean => { if (behind.has(y * width + x)) return true; for (let up = 2; up <= 7; up += 1) for (let dx = -2; dx <= 2; dx += 1) if (kind[(y - up) * width + x + dx] === WAY) return dice(x, y, 2) > (SHADE[landOf(x, y)!] ?? .1); return false; };

  const found: { asset: string; tileX: number; tileY: number; reach: number }[] = [], near = new Map<number, number[]>(), square = (x: number, y: number): number => Math.floor(y / 8) * 4096 + Math.floor(x / 8);
  /** Nothing else stands within its reach. */
  const alone = (x: number, y: number, reach: number): boolean => { for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) for (const n of near.get(square(x + i * 8, y + j * 8)) ?? []) { const other = found[n]!; if (Math.hypot(other.tileX - x, other.tileY - y) < (reach < 1.7 ? Math.min(1.7, Math.max(reach, other.reach)) : Math.max(reach, other.reach))) return false; } return true; };
  const put = (asset: string, tileX: number, tileY: number, reach: number): void => { const at = square(tileX, tileY); near.set(at, [...near.get(at) ?? [], found.length]); found.push({ asset, tileX, tileY, reach }); };

  // Large pieces first: one in each square of the land at the most open spot of a few, and not the same as its neighbours have.
  const single: { asset: string; tileX: number; tileY: number }[] = [];
  for (let sy = 0; sy < height; sy += 1) for (let sx = 0; sx < width; sx += 1) {
    const land = landOf(sx, sy), planting = land === null ? undefined : PLANTING[land]; if (land === null || planting === undefined || sx % planting.large !== 0 || sy % planting.large !== 0) continue;
    for (let turn = 0; turn < 14; turn += 1) {
      const x = sx + Math.floor(dice(sx, sy, 20 + turn) * planting.large), y = sy + Math.floor(dice(sx, sy, 50 + turn) * planting.large);
      if (landOf(x, y) !== land || !free(x, y, 3) || fromWay[y * width + x]! < 5.5 || kept(x, y, 5) || hides(x, y, 7) || behind.has(y * width + x)) continue;
      const large = WILD_MIX[land].large, far = (asset: string): number => Math.min(999, ...single.filter((one) => one.asset === asset).map((one) => Math.hypot(one.tileX - x, one.tileY - y))), asset = [...large].sort((a, b) => far(b) - far(a) || dice(x, y, a.length) - dice(x, y, b.length))[0]!;
      if (far(asset) < planting.large * 1.4) break;
      single.push({ asset, tileX: x, tileY: y }); put(asset, x, y, 5); break;
    }
  }

  // Then what fell: a log or a giant stump needs more room than the trees leave, and lies where people pass more often than deep in the wood.
  for (let y = 4; y < height - 4; y += 1) for (let x = 4; x < width - 4; x += 1) {
    const i = y * width + x, floor = floors.get(i) ?? '', lying = LYING[floor]; if (lying === undefined || kind[i] !== LAND || landOf(x, y) !== 'wood') continue;
    const road = fromWay[i]!; if (road < 3.6 || dice(x, y, 61) >= lying * (road < 9 ? 2.2 : 1) || kept(x, y, 1) || !free(x, y, 2, 1) || !alone(x, y, 6)) continue; put(dice(x, y, 62) < .68 ? 'prop_north_trunk' : 'prop_north_stump_giant', x, y, 2.6);
  }

  // Trees first, then rocks, then what grows low between them: a fern never takes the place of a tree.
  for (const turn of ['trees', 'rocks', 'plants'] as const) for (let y = 2; y < height - 2; y += 1) for (let x = 2; x < width - 2; x += 1) {
    const i = y * width + x; if (kind[i] !== LAND) continue;
    const land = landOf(x, y), planting = land === null ? undefined : PLANTING[land]; if (land === null || planting === undefined) continue;
    const ground = floors.get(i) ?? '', floor = land === 'wood' || land === 'moor' ? ON_FLOOR[ground] : undefined, grove = land === 'wood' && floor !== undefined, beach = land === 'shore' && cells[`${x},${y}`]!.biome === 'beach';
    const list: Mix = turn !== 'plants' ? WILD_MIX[land][turn] : floor?.mix !== undefined ? land === 'moor' && fromRiver[i]! < 3.5 ? ON_FLOOR['peat']!.mix! : floor.mix : land !== 'shore' ? WILD_MIX[land].plants : beach ? SHORE.beach : fromRiver[i]! < 4.5 ? SHORE.bank : fromSea[i]! < 16 ? SHORE.edge : ground === 'dry' ? SHORE.field : SHORE.meadow;
    const wide = DRIFTS[land], thick = turn === 'trees' ? grove ? 1 : noise(x, y, 26) * .6 + noise(x + 400, y, 9) * .4 - .08 : turn === 'rocks' ? rim[i]! < 3.5 ? 1 : noise(x, y + 400, 19) * .7 + noise(x + 300, y + 300, 6) * .3 - .4 : noise(x + 800, y, 13) * .6 + noise(x, y + 800, 5) * .4 + (grove ? .1 : wide === undefined ? -.02 : land === 'moor' ? -.03 : beach ? .14 : ground === 'dry' ? .02 : -.1) + (land === 'shore' && fromRiver[i]! < 3.5 ? .16 : 0);
    // Thin at the edge of a grove or patch, thick in the middle of it.
    const [most, least] = planting[turn], middle = Math.max(0, Math.min(1, thick / .22)), share = land === 'shore' ? turn === 'trees' && (beach || ground === 'lawn' || ground === 'dry') ? 0 : turn === 'plants' && ground === 'lawn' ? .15 : turn === 'plants' && beach ? .5 : 1 : turn === 'rocks' ? 1 : floor?.[turn] ?? 1; if (dice(x, y, turn.length) >= (least + (most - least) * middle) * share) continue;
    // In a drift four of five are of one kind, and its edge is not a straight line.
    const drift = turn === 'plants' && wide !== undefined && dice(x, y, 71) < .8, at = drift ? { tileX: Math.floor((x + noise(x, y, 7) * 5) / wide), tileY: Math.floor((y + noise(x + 200, y, 7) * 4) / (wide * .75)) } : { tileX: x, tileY: y }, asset = wildChoice(list, at, turn.length); if (asset === null) continue;
    if (turn === 'trees') {
      if (fromWay[i]! < 2.4 || fromWater[i]! < 1.6 || kept(x, y) || !free(x, y, 1) || !alone(x, y, planting.apart) || covers(x, y)) continue; put(asset, x, y, planting.apart);
    } else if (turn === 'rocks') {
      if (fromWay[i]! < 2.6 || kept(x, y) || !free(x, y, 2, 1) || !alone(x, y, 2)) continue; put(asset, x, y, 2); // A rock is up to three tiles wide: on a ledge of four it would shut the way.
    } else {
      const { solid } = WILD_PIECES[asset]!, wide = asset === 'prop_north_trunk' ? 3 : asset === 'prop_north_stump_giant' ? 2 : 1, reach = wide > 1 ? 3 : solid ? 1.8 : 1;
      if (fromWay[i]! < (wide > 1 ? wide + (land === 'wood' ? .4 : 1.4) : solid ? 2.4 : 1.3) || kept(x, y, solid ? 0 : -1.4) || !free(x, y, wide, 1) || !alone(x, y, reach)) continue; put(asset, x, y, reach);
    }
  }
  const at = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }): number => level[tileY * width + tileX]!;
  const many = found.filter(({ asset }) => asset in WILD_PIECES), few = found.filter(({ asset }) => !(asset in WILD_PIECES));
  return [...wildPieces(many), ...few.map(({ asset, tileX, tileY }): NorthPiece => ({ asset, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX, tileY, layer: 'objects', solid: true }))].map((piece) => ({ piece, elevation: at(piece) }));
}
