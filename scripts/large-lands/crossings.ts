/**
 * What stands at the crossings between the lands: the arch at the toll road, the fallen stair, the lift, the bridges. The draft makes the ground of a crossing
 * (steps, or boards over water); this file lays the pieces of `@orchard/sim/north-set` on it and takes the boards away where a bridge of its own goes.
 * Everything stands beside the way or over it: a crossing is as open as before.
 */
import { bridgePieces, bridgeSpans } from '@orchard/sim/bridge-set';
import { brokenArchPieces, causewayPieceAt, landingPieceAt, rapidsPieceAt, ropeBridgePieces, stalkBridgePieces, steppingStonePieces, wetStepPieces, type NorthPiece } from '@orchard/sim/north-set';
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
  const lies = ({ west, east, north, south }: Spot, asset: (x: number, y: number) => NorthPiece | null): void => { for (let y = north; y <= south; y += 1) for (let x = west; x <= east; x += 1) { const piece = asset(x, y); if (piece !== null) pieces.push(piece); } };
  /**
   * Takes the boards away between two straight shores: over the water between the shores comes water under a way (`rows` of it) and open water beside, and what
   * reached over the land becomes the way of that shore. Gives the first tile over the water and how many there are.
   */
  const clear = (at: Spot, along: boolean, rows: readonly number[]): { readonly first: number; readonly span: number; readonly high: number } => {
    const water = waterNear(at), high = water.elevation ?? 0, [from, to, low, top] = along ? [at.north - 1, at.south + 1, at.west - 1, at.east + 1] : [at.west - 1, at.east + 1, at.north - 1, at.south + 1];
    const get = (step: number, side: number): Cell | undefined => along ? cell(side, step) : cell(step, side), open = (step: number): boolean => [low - 1, top + 1].every((side) => get(step, side)?.surface === 'water');
    const over: number[] = []; for (let step = from; step <= to; step += 1) if (open(step)) over.push(step);
    const first = over[0], last = over.at(-1); if (first === undefined || last === undefined || last - first + 1 !== over.length) throw new Error('a crossing without two straight shores');
    const shore = (step: number): Cell => { for (let far = step < first ? from - 1 : to + 1, n = 0; n < 6; n += 1, far += step < first ? -1 : 1) { const here = get(far, rows[0]!); if (here?.parts?.some(({ slot }) => slot.startsWith('path:') && slot !== 'path:boards') === true) return { ...here, elevation: high }; } throw new Error('no way leads to a crossing'); };
    for (let step = from; step <= to; step += 1) for (let side = low; side <= top; side += 1) {
      const here = get(step, side), boards = here?.parts?.some(({ slot }) => slot === 'path:boards') === true, wide = rows.includes(side);
      if (step >= first && step <= last ? !boards && !wide : !boards) continue;
      set(along ? side : step, along ? step : side, step < first || step > last ? shore(step) : wide ? underWay(high) : water);
    }
    return { first, span: last - first + 1, high };
  };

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
      // Behind the bridge the way runs in a gully between river and cliff: a post and two cairns with a rag stand where it goes up.
      const foot = document.transitions.map((one) => ({ x: one.lowerTileX + box.left, y: one.lowerTileY + box.top })).filter(({ x, y }) => x > at.east && x < at.east + 26 && Math.abs(y - at.north) < 9), low = Math.max(...foot.map(({ y }) => y)), row = foot.filter(({ y }) => y === low).map(({ x }) => x);
      if (row.length > 0) { beside(moving('cairn_rag', Math.min(...row) - 3, low + 1)); beside(moving('cairn_rag', Math.max(...row) + 2, low + 1)); beside(still('way_post', at.east + 4, at.south + 2)); }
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
    // Two rows of stepping stones side by side, so that people pass each other.
    c03: (at) => { const { first, span } = clear(at, true, [at.west, at.west + 1]); for (const x of [at.west, at.west + 1]) pieces.push(...steppingStonePieces({ along: true, tileX: x, tileY: first, span })); beside(still('way_post', at.west - 5, first - 5)); beside(still('warning', at.east + 2, first + span + 2)); },
    // A rope bridge from the salt to the sand.
    c04: (at) => { const { first, span } = clear(at, false, [at.south - 1, at.south]); pieces.push(...ropeBridgePieces({ along: false, tileX: first, tileY: at.south - 1, span })); beside(still('way_post', first - 4, at.north - 2)); beside(still('warning', first + span + 3, at.south + 3)); beside(moving('cairn_rag', first + span + 4, at.north - 3)); },
    // The lowest steps stand under water.
    c09: ({ west, east, south }) => { const wide = [west - 1, west, east, east + 1].filter((x) => way(x, south + 2)); let long = 0; while (long < 4 && wide.every((x) => way(x, south + 1 + long))) long += 1; pieces.push(...wetStepPieces({ tileX: wide[0]!, tileY: south + 1, wide: wide.length, long })); beside(still('way_post', east + 4, south + 3)); beside(still('fallen', west - 4, south + 3, 1)); },
    // A causeway of warm stone.
    c11: (at) => { const rows = [at.west, at.west + 1, at.west + 2], { first, span } = clear(at, true, rows), on = (x: number, y: number): boolean => rows.includes(x) && y >= first && y < first + span; lies({ west: at.west, east: at.west + 2, north: first, south: first + span - 1 }, (x, y) => causewayPieceAt('hot', on, (a, b) => !on(a, b) && wet(a, b), x, y)); beside(moving('vent', at.west - 3, first + span + 6)); beside(still('warning', at.west + 4, first - 3)); beside(moving('vent', at.west - 2, first - 6)); },
    // The stalk of a fallen giant lies from bank to bank.
    c12: (at) => { const y = at.north + 1, { first, span } = clear(at, false, [y]); pieces.push(...stalkBridgePieces({ tileX: first, tileY: y, span })); beside(still('way_post', first - 4, at.north - 1)); },
    // The hot chimney stands beside the way up.
    c13: ({ west, east, north, south }) => { beside(moving('hot_flue', east + 5, north, true, 'on')); beside(moving('vent', east + 9, north - 2)); beside(moving('vent', west - 4, north - 5)); beside(still('warning', east + 4, south + 3)); },
    // A plain foot way crosses the gorge; two forks wait at its ends.
    c14: (at) => { for (const [x, y] of [[at.west - 2, at.north - 2], [at.east + 2, at.north - 2], [at.west - 2, at.south + 3], [at.east + 3, at.south + 3]] as const) beside(still('fork', x, y)); },
    // Fallen blocks and flags on both sides of the long steps.
    c15: ({ west, east, north, south }) => { beside(still('stair_fall_snow', west - 4, south + 3)); beside(still('fallen_snow', east + 4, south + 2, 2)); beside(still('flag_pole_snow', west - 2, north - 3)); beside(still('flag_pole_snow', east + 3, north - 3)); beside(moving('cairn_rag_snow', east + 4, south + 7)); beside(still('warning_snow', west - 3, south + 7)); beside(moving('organ_ice', west - 6, north - 5)); },
    // Snow on one side, steam on the other.
    c16: ({ west, east, north, south }) => { beside(still('tor_snow', west - 5, north - 5)); beside(still('way_post_snow', east + 3, north - 4)); for (const [x, y] of [[west - 4, south + 3], [east + 5, south + 2], [east + 4, south + 6], [west - 6, south + 6]] as const) beside(moving('vent', x, y)); beside(still('warning', west - 3, south + 8)); },
    // Firm ice, three tiles wide, over the thin ice of the sound.
    c17: (at) => { const rows = [at.south - 2, at.south - 1, at.south], { first, span } = clear(at, false, rows), on = (x: number, y: number): boolean => rows.includes(y) && x >= first && x < first + span; lies({ west: first, east: first + span - 1, north: rows[0]!, south: at.south }, (x, y) => landingPieceAt('ice', on, (a, b) => !on(a, b) && wet(a, b), x, y));
      for (const x of [first - 3, first + span + 2]) { beside(still('flag_pole_snow', x, at.north - 1)); beside(still('flag_pole_snow', x, at.south + 2)); } beside(still('warning_snow', first - 6, at.north - 3)); },
    // Two lying giants of stone; the wind sings between them.
    c18: ({ west, east, north, south }) => { beside(still('tor_snow', west - 6, north - 1)); beside(still('cavern_snow', east + 9, south + 5)); beside(moving('organ_ice', east + 8, north - 6)); beside(still('flag_pole_snow', west - 3, south + 4)); beside(still('flag_pole_snow', east + 3, south + 4)); beside(still('torn_tent_snow', west - 6, south + 6)); beside(still('warning_snow', east + 4, south + 7)); },
    // The long bridge; the arch in its middle has fallen, and one climbs over what is left.
    c19: (at) => {
      const y = at.north, { first, span } = clear(at, false, [y, y + 1, y + 2]); let from = 0; const threes: number[] = []; for (const arch of bridgeSpans(span)) { if (arch === 3) threes.push(from); from += arch; }
      if (threes.length === 0) throw new Error('the long bridge has no arch of three'); const gap = threes.sort((a, b) => Math.abs(a + 1.5 - span / 2) - Math.abs(b + 1.5 - span / 2))[0]!;
      bridges.push(...bridgePieces({ kind: 'stone', place: 'fell', deck: 'fell', along: false, tileX: first, tileY: y, span, width: 3, lanterns: true }).filter(({ tileX }) => tileX < first + gap || tileX > first + gap + 2)); pieces.push(...brokenArchPieces({ tileX: first + gap, tileY: y, state: 'broken', width: 3 }));
      beside(still('way_post_snow', first - 5, at.north - 2)); beside(still('mason_yard', first - 9, at.north - 3)); beside(still('fallen', first + span + 4, at.south + 3, 2));
    },
  };
  for (const [id, tiles] of Object.entries(crossings)) {
    const lay = LAID[id]; if (lay === undefined) { left.push(`crossing ${id} has no pieces yet`); continue; }
    const xs = tiles.map((i) => i % document.width + box.left), ys = tiles.map((i) => Math.floor(i / document.width) + box.top); lay({ west: Math.min(...xs), east: Math.max(...xs), north: Math.min(...ys), south: Math.max(...ys) });
  }
  return { pieces, bridges, cells, left };
}
