/**
 * What stands at the crossings between the lands: the arch at the toll road, the fallen stair, the lift, the bridges. The draft makes the ground of a crossing
 * (steps, or boards over water); this file lays the pieces of `@orchard/sim/north-set` on it and takes the boards away where a bridge of its own goes.
 * Everything stands beside the way or over it: a crossing is as open as before.
 */
import { bridgePieces } from '@orchard/sim/bridge-set';
import { rapidsPieceAt, ropeBridgePieces, type NorthPiece } from '@orchard/sim/north-set';
import type { MapDocumentV3 } from '@orchard/sim';

type Cell = MapDocumentV3['cells'][string];
export type BridgePiece = ReturnType<typeof bridgePieces>[number];
export interface CrossingWork { readonly pieces: readonly NorthPiece[]; readonly bridges: readonly BridgePiece[]; readonly cells: Readonly<Record<string, Cell>>; /** Pieces that found no free ground. */ readonly left: readonly string[] }
/** The tiles of a crossing in the land: its first and last column and row. */
interface Spot { readonly west: number; readonly east: number; readonly north: number; readonly south: number }

const still = (name: string, tileX: number, tileY: number, frameIndex = 0, solid = true): NorthPiece => ({ asset: `prop_north_${name}`, visual: { kind: 'variant', name: 'base', frameIndex }, tileX, tileY, layer: 'objects', solid });
const moving = (name: string, tileX: number, tileY: number, solid = true, group = 'base'): NorthPiece => ({ asset: `prop_north_${name}`, visual: { kind: 'animation', name: group }, tileX, tileY, layer: 'objects', solid });
/** The ground under a bridge: water one walks over. */
const underWay = (elevation: number): Cell => ({ elevation, surface: 'stone', biome: 'paving', parts: [{ slot: 'water', exact: { frame: 4 } }] }) as Cell;

export function workAtCrossings(document: MapDocumentV3, box: { readonly left: number; readonly top: number }, crossings: Readonly<Record<string, readonly number[]>>): CrossingWork {
  const pieces: NorthPiece[] = [], bridges: BridgePiece[] = [], cells: Record<string, Cell> = {}, left: string[] = [];
  const cell = (x: number, y: number): Cell | undefined => cells[`${x - box.left},${y - box.top}`] ?? document.cells[`${x - box.left},${y - box.top}`], set = (x: number, y: number, value: Cell): void => { cells[`${x - box.left},${y - box.top}`] = value; };
  const way = (x: number, y: number): boolean => cell(x, y)?.parts?.some(({ slot }) => slot.startsWith('path:')) === true, wet = (x: number, y: number): boolean => cell(x, y)?.surface === 'water';
  const steps = new Set(document.transitions.flatMap(({ lowerTileX, lowerTileY, upperTileX, upperTileY }) => [`${lowerTileX},${lowerTileY}`, `${upperTileX},${upperTileY}`]));
  /** Beside the way: only on open ground, or it is left out and named. */
  const beside = (piece: NorthPiece): void => {
    const { tileX: x, tileY: y, asset } = piece, here = cell(x, y);
    if (here === undefined || here.surface === 'water' || way(x, y) || steps.has(`${x - box.left},${y - box.top}`) || here.collision === 'force_block' || here.parts?.some(({ slot }) => slot === 'forest') === true) left.push(`${asset} at ${x},${y}`); else pieces.push(piece);
  };
  /** The boards of the draft become the water they lie on. */
  const lift = (at: Spot, water: Cell): void => { for (let y = at.north; y <= at.south; y += 1) for (let x = at.west; x <= at.east; x += 1) if (cell(x, y)?.parts?.some(({ slot }) => slot === 'path:boards') === true) set(x, y, water); };
  const waterNear = ({ west, east, north, south }: Spot): Cell => { for (let far = 1; far < 6; far += 1) for (let x = west - far; x <= east + far; x += 1) for (const y of [north - far, south + far]) if (wet(x, y) && cell(x, y)!.biome !== 'waterfall') return cell(x, y)!; for (let far = 1; far < 6; far += 1) for (let y = north; y <= south; y += 1) for (const x of [west - far, east + far]) if (wet(x, y)) return cell(x, y)!; throw new Error('a bridge without water beside it'); };

  const LAID: Readonly<Record<string, (at: Spot) => void>> = {
    // An old toll road goes under its arch just below the ramp.
    c01: ({ west, south }) => { pieces.push(still('toll_arch', west, south + 3)); beside(still('warning', west + 3, south + 6)); beside(moving('cairn_rag', west - 3, south - 4)); beside(still('fallen', west + 4, south + 3, 2)); },
    // Broken steps lie on both sides of the climb; somebody has begun to mend it.
    c02: ({ west, east, north, south }) => {
      beside(still('stair_fall', west - 4, south + 2)); beside(still('fallen', east + 4, south + 2, 2)); beside(still('fallen', west - 3, south + 5, 3)); beside(still('mason_yard', east + 5, south + 5)); beside(still('warning', east + 3, south + 6));
      beside(moving('hoist', east + 3, north - 2)); beside(still('fallen', west - 3, north - 1, 1)); beside(moving('cairn_rag', east + 3, north - 6)); beside(still('lying_stone', west - 5, north - 4));
    },
    // Logs wait below, the hoist stands on the edge.
    c05: ({ west, east, north, south }) => { beside(moving('hoist', west - 4, north)); beside(still('trunk', west - 9, south + 5, 1)); beside(still('trunk', west - 13, south + 1, 0)); beside(still('stump_giant', west - 5, south + 6, 0)); beside(still('way_post', east + 2, south + 1)); beside(still('warning', west - 3, south + 5)); },
    // The mill weir: a stone bridge, white water below it.
    c06: (at) => {
      // Boards of the draft may reach a tile past the way; there the walls stand.
      const water = waterNear(at), high = water.elevation ?? 0; lift({ ...at, north: at.north - 1, south: at.south + 1 }, water); let west = at.west, east = at.east;
      // From the first to the last column where the wall in the north stands in the water.
      while (!wet(west, at.north - 1) && west < east) west += 1; while (!wet(east, at.north - 1) && east > west) east -= 1;
      const bank = { ...document.cells[`${at.west - 2 - box.left},${at.north - box.top}`]! };
      for (let y = at.north; y <= at.south; y += 1) { for (let x = at.west; x < west; x += 1) set(x, y, bank); for (let x = east + 1; x <= at.east; x += 1) set(x, y, bank); }
      for (let y = at.north; y <= at.south; y += 1) for (let x = west; x <= east; x += 1) if (wet(x, y)) set(x, y, underWay(high));
      bridges.push(...bridgePieces({ kind: 'stone', place: 'fell', deck: 'fell', along: false, tileX: west, tileY: at.north, span: east - west + 1, width: at.south - at.north + 1, lanterns: true }));
      const white = (x: number, y: number): boolean => y > at.south + 1 && y < at.south + 6 && wet(x, y) && (cell(x, y)!.elevation ?? 0) === high;
      for (let y = at.south + 2; y < at.south + 6; y += 1) for (let x = at.west - 6; x < at.east + 16; x += 1) { const piece = rapidsPieceAt(white, 'south', x, y); if (piece !== null) pieces.push(piece); }
      [[3, 3], [7, 4], [10, 3]].forEach(([dx, dy], n) => { if (white(at.west + dx!, at.south + dy!)) pieces.push(moving('rapids_rock', at.west + dx!, at.south + dy!, false, `k${n}`)); });
    },
    // The cave under the roots stands beside the sunken way through the hill.
    c07: ({ west, north }) => { beside(still('root_cave', west - 14, north - 2)); beside(still('way_post', west - 4, north - 7)); beside(still('trunk', west - 15, north + 3, 2)); beside(still('boulder_wood_mid', west - 10, north + 4, 1)); beside(still('stump_giant', west - 2, north - 6, 1)); },
    // The wind comes through between two rows of old stones.
    c08: ({ west, east, north, south }) => {
      const stones: readonly (readonly [number, number])[] = [[west - 15, north - 3], [west - 15, south + 2], [west - 11, north - 4], [west - 11, south + 2], [west - 7, north - 4], [west - 7, south + 2], [west - 3, north - 4], [west - 2, south + 1], [east + 3, south + 3], [east + 3, north - 1], [east + 7, south + 6], [east + 11, south], [east + 14, south + 6]];
      stones.forEach(([x, y], n) => beside(still(n % 4 === 2 ? 'standing_glow' : 'standing_stone', x, y, n * 2 % 5))); beside(still('lying_stone', east + 7, south)); beside(moving('wind_bag', east + 4, north - 5)); beside(moving('wind_bag', west - 4, south + 4));
      pieces.push(moving('gust', west - 1, south + 1, false, 'k0'), moving('gust', west - 5, north - 1, false, 'k1'), moving('gust', east + 5, south + 3, false, 'k1'));
    },
    // The way over the gorge: a rope bridge, two tiles wide, on the western boards.
    c10: (at) => {
      const water = waterNear(at), high = water.elevation ?? 0; let first = at.north, last = at.south; while (!wet(at.west - 1, first) && !wet(at.east + 1, first) && first < last) first += 1;
      lift(at, water); while (cell(at.west, last)?.surface !== 'water' && last > first) last -= 1;
      const bank = { ...document.cells[`${at.west - box.left},${at.north - 2 - box.top}`]! }, grass: Cell = { ...bank, parts: bank.parts!.filter(({ slot }) => !slot.startsWith('path:')), surface: 'grass' } as Cell;
      for (let y = at.north; y < first; y += 1) for (let x = at.west; x <= at.east; x += 1) if (wet(x, y)) set(x, y, bank);
      for (let y = first; y <= last; y += 1) for (let x = at.west; x <= at.west + 1; x += 1) set(x, y, underWay(high));
      for (const y of [first - 1, last + 1]) for (const x of [at.west - 1, at.west + 2]) if (wet(x, y)) set(x, y, { ...grass, elevation: high });
      pieces.push(...ropeBridgePieces({ along: true, tileX: at.west, tileY: first, span: last - first + 1 })); beside(still('way_post', at.west + 4, first - 3)); beside(still('warning', at.west - 3, first - 4)); beside(moving('cairn_rag', at.west - 3, last + 5));
    },
  };
  for (const [id, tiles] of Object.entries(crossings)) {
    const lay = LAID[id]; if (lay === undefined) { left.push(`crossing ${id} has no pieces yet`); continue; }
    const xs = tiles.map((i) => i % document.width + box.left), ys = tiles.map((i) => Math.floor(i / document.width) + box.top); lay({ west: Math.min(...xs), east: Math.max(...xs), north: Math.min(...ys), south: Math.max(...ys) });
  }
  return { pieces, bridges, cells, left };
}
