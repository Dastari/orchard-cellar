/**
 * Houses that are painted tile by tile (wiki: Art/Art Bible/Houses From Tiles). A house is a patch of tiles; every tile
 * finds its own pictures from its neighbours:
 *
 * - WALL: a tile whose south neighbour is free shows one picture for each storey of 32 pixels, two steps of the map.
 * - ROOF: it rises with the distance to the edge, so a tile only asks which of its eight neighbours lie lower. That gives
 *   the 47 joins the walls have, and with them hips, valleys and ridges.
 * - GABLE: an edge that does not fall. The roof runs on over it and the wall goes up under it.
 * - WING: a part of its own with a plain gable roof from front to back. Where another roof stands behind it, it runs on
 *   until it meets that slope.
 * - PATCHES of darker and lighter slates and of moss are loose pieces, laid by the place on the map.
 *
 * This file states which pictures exist, in the order in which they lie on their sheets; the drawings are made from the
 * same lists. It imports nothing, so that the programs that draw can read it too.
 */
export const HOUSE_LOOKS = ['pale', 'old', 'later', 'fortress', 'palace', 'fortress_snow', 'palace_snow'] as const;
export const HOUSE_PITCHES = ['low', 'normal', 'steep'] as const;
export const HOUSE_EDGES = ['eaves', 'gable', 'wing', 'tower'] as const;
export type HouseLook = typeof HOUSE_LOOKS[number];
export type HousePitch = typeof HOUSE_PITCHES[number];
/** What happens at the outer edge of a tile: the roof falls to it, a gable stands there, or the tile belongs to a wing or a tower. */
export type HouseEdge = typeof HOUSE_EDGES[number];
export type HouseSlates = Exclude<HouseLook, 'later'>;
export const HOUSE_STOREY = 32;
export const HOUSE_MAX_STOREYS = 4;
/** The later stone of the old house lies under the same slates. */
export const houseSlates = (look: HouseLook): HouseSlates => (look === 'later' ? 'old' : look);
/** How many pixels a roof rises on one tile. */
export const HOUSE_RISE: Readonly<Record<HouseSlates, Readonly<Record<HousePitch, number>>>> = {
  pale: { low: 16, normal: 20, steep: 28 }, old: { low: 28, normal: 40, steep: 52 },
  fortress: { low: 24, normal: 36, steep: 52 }, palace: { low: 24, normal: 36, steep: 52 }, fortress_snow: { low: 24, normal: 36, steep: 52 }, palace_snow: { low: 24, normal: 36, steep: 52 },
};
export interface HouseTile {
  readonly tileX: number; readonly tileY: number;
  readonly look: HouseLook; readonly storeys: number; readonly pitch: HousePitch; readonly edge: HouseEdge;
}

const N = 1, E = 2, S = 4, W = 8, NE = 16, SE = 32, SW = 64, NW = 128;
const mod = (value: number, by: number) => ((value % by) + by) % by;
/** A number from 0 to 1 that is always the same for the same place. */
function chance(x: number, y: number, seed: number): number {
  let hash = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  hash = Math.imul(hash ^ (hash >>> 13), 1103515245);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}
/** A tile as one number. */
const FAR = 2 ** 15, at = (x: number, y: number): number => (y + FAR) * 2 * FAR + x + FAR;
const place = (key: number): readonly [x: number, y: number] => [key % (2 * FAR) - FAR, Math.floor(key / (2 * FAR)) - FAR];

// ------------------------------------------------------------------ the pictures
export interface HouseRoofPicture {
  /** Which neighbours lie lower. */
  readonly mask: number;
  /** The lowest ring, with eaves. */
  readonly low: boolean;
  /** Edges that are gables; N is the back end of a wing. */
  readonly verge: string;
  /** Borders of the tile along which a ridge runs. */
  readonly crest: string;
  /** Place in the net of slates, which starts again after four tiles. */
  readonly x: number; readonly y: number;
  /** For a wing that runs into a roof: its own ring, the rise of the roof behind, and how many tiles up that roof. */
  readonly cut?: readonly [ring: number, rise: number, tiles: number];
}
export interface HouseWallPicture { readonly ends: number; readonly floor: 'low' | 'up'; readonly top: boolean; readonly v: number }
/** One ring of the wall under a gable. No slope: a full piece below the slanted one. */
export interface HouseGablePicture { readonly slope: '' | 'W' | 'E' | 'WE'; readonly ring: number; readonly v: number }
export interface HouseParapetPicture { readonly sides: string; readonly v: number }
/** Shade: wide and soft, only where a roof is long enough. Odd: single slates. */
export const HOUSE_PATCH_KINDS = ['shade', 'dark', 'light', 'moss', 'odd'] as const;
/** p: place in the net. row: the ring it starts in, or the one above. */
export interface HousePatchPicture { readonly kind: typeof HOUSE_PATCH_KINDS[number]; readonly n: number; readonly p: number; readonly row: number }

const roofId = (picture: HouseRoofPicture) => [picture.mask, picture.low ? 'low' : 'in', picture.verge, picture.crest, picture.x, picture.y, ...(picture.cut ?? [])].join(':');
const ROOF_JOINS: readonly number[] = Array.from({ length: 256 }, (_, mask) => mask).filter(mask => ((mask & NE) === 0 || (mask & (N | E)) === 0)
  && ((mask & SE) === 0 || (mask & (S | E)) === 0) && ((mask & SW) === 0 || (mask & (S | W)) === 0) && ((mask & NW) === 0 || (mask & (N | W)) === 0));
const NET = [0, 1, 2, 3] as const;
/** Slopes that look only at us or only sideways follow the net; the slates of all others begin at the edge of the tile. */
const level = (mask: number) => mask === S || mask === (N | S);
const sideways = (mask: number) => mask === W || mask === E || mask === (W | E);
/** The five columns of a wing: its two slopes, the ridge in the middle of a tile, and the ridge on a border. */
const COLUMNS = [[W, ''], [E, ''], [W | E, ''], [W, 'E'], [E, 'W']] as const;
const plain = { verge: '', crest: '', x: 0, y: 0 } as const;
const inNet = (mask: number): readonly { x: number; y: number }[] => (level(mask) ? NET.map(x => ({ x, y: 0 })) : sideways(mask) ? NET.map(y => ({ x: 0, y })) : [{ x: 0, y: 0 }]);
const openRoof = (low: boolean): HouseRoofPicture[] => [
  ...ROOF_JOINS.flatMap(mask => inNet(mask).map(net => ({ ...plain, mask, low, ...net }))),
  ...NET.map(x => ({ ...plain, mask: S, low, crest: 'N', x })),
  ...NET.flatMap(y => [{ ...plain, mask: W, low, crest: 'E', y }, { ...plain, mask: E, low, crest: 'W', y }]),
];
const gables = (low: boolean): HouseRoofPicture[] => [
  ...['W', 'E'].flatMap(verge => [[S, ''], [S, 'N'], [N | S, ''], [N, '']].map(([mask, crest]) => ({ ...plain, mask: mask as number, crest: crest as string, low, verge }))),
  ...['S', 'N', 'SN'].flatMap(verge => COLUMNS.map(([mask, crest]) => ({ ...plain, mask, crest, low, verge }))),
];
/** A wing up to six tiles wide can run into a roof; a wider one goes through to the back. */
export const HOUSE_WING_WIDTH = 6;
function cuts(slates: HouseSlates, pitch: HousePitch, low: boolean): HouseRoofPicture[] {
  const rise = HOUSE_RISE[slates][pitch], pictures: HouseRoofPicture[] = [];
  for (const behind of HOUSE_PITCHES) for (let ring = low ? 0 : 1; ring < (low ? 1 : HOUSE_WING_WIDTH / 2); ring += 1) {
    const back = HOUSE_RISE[slates][behind];
    for (let tiles = 0; back * tiles < rise * (ring + 1); tiles += 1) if (rise * ring < back * (tiles + 1)) {
      pictures.push(...COLUMNS.map(([mask, crest]) => ({ ...plain, mask, crest, low, cut: [ring, back, tiles] as const })));
    }
  }
  return pictures;
}
export const HOUSE_ROOF_SHEETS = ['inner', 'edge', 'cut', 'cut_edge'] as const;
export type HouseRoofSheet = typeof HOUSE_ROOF_SHEETS[number];
export function houseRoofPictures(slates: HouseSlates, pitch: HousePitch, sheet: HouseRoofSheet): readonly HouseRoofPicture[] {
  if (sheet === 'inner') return openRoof(false);
  if (sheet === 'edge') return [...openRoof(true), ...gables(true), ...gables(false)];
  return cuts(slates, pitch, sheet === 'cut_edge');
}
export const HOUSE_WALL_PICTURES: readonly HouseWallPicture[] = [0, 1, 2, 3].flatMap(ends => (['low', 'up'] as const).flatMap(floor => [false, true].flatMap(top => NET.map(v => ({ ends, floor, top, v })))));
const GABLE_RINGS = 4;
export const HOUSE_GABLE_PICTURES: readonly HouseGablePicture[] = (['', 'W', 'E', 'WE'] as const).flatMap(slope => Array.from({ length: GABLE_RINGS }, (_, ring) => [0, 1].map(v => ({ slope, ring, v }))).flat());
export const HOUSE_PARAPET_PICTURES: readonly HouseParapetPicture[] = ['S', 'W', 'E', 'SW', 'SE', 'WE', 'SWE'].flatMap(sides => [0, 1].map(v => ({ sides, v })));
/** Where a patch may lie: tiles to the left and right of its own, and whether it reaches the ring above, no higher than
 * `HOUSE_PATCH_TOP` so that it stays under the ridge of a roof three tiles deep. */
export const HOUSE_PATCHES: Readonly<Record<HousePatchPicture['kind'], readonly { readonly from: number; readonly to: number; readonly rows: 1 | 2 }[]>> = {
  shade: [{ from: -2, to: 2, rows: 2 }, { from: -2, to: 1, rows: 2 }],
  dark: [{ from: -1, to: 1, rows: 2 }, { from: 0, to: 1, rows: 2 }, { from: 0, to: 0, rows: 1 }],
  light: [{ from: -1, to: 1, rows: 2 }, { from: 0, to: 1, rows: 2 }, { from: 0, to: 0, rows: 1 }],
  moss: [{ from: 0, to: 0, rows: 1 }, { from: 0, to: 0, rows: 1 }],
  odd: [{ from: 0, to: 1, rows: 1 }, { from: 0, to: 1, rows: 1 }, { from: 0, to: 0, rows: 1 }, { from: 0, to: 0, rows: 1 }],
};
export const HOUSE_PATCH_TOP = [0.88, 0.42] as const;
/** The patches lie on three sheets by their width in tiles. */
export const HOUSE_PATCH_WIDTHS = [2, 3, 5] as const;
const patchWidth = ({ kind, n }: HousePatchPicture) => { const { from, to } = HOUSE_PATCHES[kind][n]!; return HOUSE_PATCH_WIDTHS.find(width => width > to - from)!; };
const ALL_PATCHES: readonly HousePatchPicture[] = HOUSE_PATCH_KINDS.flatMap(kind => HOUSE_PATCHES[kind].flatMap(({ rows }, n) => NET.flatMap(p => Array.from({ length: rows }, (_, row) => ({ kind, n, p, row })))));
export const housePatchPictures = (width: typeof HOUSE_PATCH_WIDTHS[number]): readonly HousePatchPicture[] => ALL_PATCHES.filter(picture => patchWidth(picture) === width);

/** How the windows of a house shine at night: not at all, as usual, faint, or bright. The pale house knows only the first two. */
export const HOUSE_SHINES = ['base', 'on', 'dim', 'bright'] as const;
export type HouseShine = typeof HOUSE_SHINES[number];
export interface HousePart {
  /** What the pictures of a sheet show, one after the other. */
  readonly variants: readonly string[];
  /** Where it goes: on the wall, before it, in a gable, or on the roof. The last two are measured from the eaves. */
  readonly on: 'wall' | 'front' | 'gable' | 'roof';
  /** A window or a door that has to be seen whole: half its width and its height in pixels. */
  readonly half?: number; readonly high?: readonly number[];
  readonly shines?: 'all' | 'lamp' | 'pale';
  /** Its stone is that of the wall, so the later stone needs pictures of its own. */
  readonly stone?: true;
  /** It lies in the slope of a roof: one sheet for each pitch. */
  readonly pitched?: true;
  /** What it blocks on the ground before the wall, in pixels from the bottom middle of its tile: left, top, right, bottom. */
  readonly feet?: readonly (readonly [number, number, number, number])[];
}
/** What hangs on a house, stands before it or looks out of its roof. */
export const HOUSE_PARTS = {
  window: { variants: ['whole', 'short'], on: 'wall', half: 7.2, high: [26, 23], shines: 'all' },
  slim: { variants: ['whole'], on: 'wall', half: 6.6, high: [23], shines: 'all' },
  wide: { variants: ['whole'], on: 'wall', half: 12, high: [30], shines: 'all' },
  slit: { variants: ['whole'], on: 'wall', half: 4.5, high: [28], shines: 'all' },
  tall: { variants: ['whole'], on: 'wall', half: 8.5, high: [56], shines: 'all' },
  attic: { variants: ['whole'], on: 'gable', shines: 'all' },
  door: { variants: ['whole'], on: 'wall', shines: 'pale' },
  sign: { variants: ['whole'], on: 'gable' },
  lamp: { variants: ['whole'], on: 'front', shines: 'lamp' },
  steps: { variants: ['narrow', 'broad'], on: 'front' },
  balcony: { variants: ['whole'], on: 'front', feet: [[-22, 0, -16, 7], [16, 0, 22, 7]] },
  buttress: { variants: ['1 storey', '2 storeys', '3 storeys'], on: 'wall', stone: true, feet: [[-4, 0, 4, 6]] },
  ivy: { variants: ['1 storey, leaning left', '1 storey, leaning right', '2 storeys, leaning left', '2 storeys, leaning right', '3 storeys, leaning left', '3 storeys, leaning right'], on: 'front' },
  dormer: { variants: ['large', 'small'], on: 'roof', shines: 'all', stone: true, pitched: true },
  chimney: { variants: ['1 pot', '2 pots', '3 pots', '4 pots'], on: 'roof', stone: true },
  spike: { variants: ['whole'], on: 'roof' },
} as const satisfies Readonly<Record<string, HousePart>>;
export type HousePartName = keyof typeof HOUSE_PARTS;
export const HOUSE_PART_NAMES = Object.keys(HOUSE_PARTS) as readonly HousePartName[];
/** A house under snow hangs up the windows and lamps of the same house in summer. */
const UNDER_SNOW: Readonly<Partial<Record<HouseLook, HouseLook>>> = { fortress_snow: 'fortress', palace_snow: 'palace' };
/** The sheet of a part. Only stone tells the later stone from the old one, and a house under snow from the same one without. */
export function housePartSheet(name: HousePartName, look: HouseLook, pitch: HousePitch): string {
  const part: HousePart = HOUSE_PARTS[name];
  return houseSheet(part.stone === true ? look : UNDER_SNOW[look] ?? houseSlates(look), part.pitched === true ? `${name}_${pitch}` : name);
}
export function housePartShines(name: HousePartName, slates: HouseSlates): readonly HouseShine[] {
  const { shines }: HousePart = HOUSE_PARTS[name];
  if (shines === undefined || shines === 'pale' && slates === 'old') return ['base'];
  return shines === 'all' && slates === 'old' ? HOUSE_SHINES : ['base', 'on'];
}

/** The sheets by name. A map loads only the ones its houses use. */
export const houseSheet = (look: HouseLook | HouseSlates, name: string) => `prop_house_${look}_${name}`;
/** Every sheet of the set, and how many pictures each of its frames has. */
export function houseSheets(): ReadonlyMap<string, Readonly<Record<string, number>>> {
  const sheets = new Map<string, Readonly<Record<string, number>>>();
  for (const look of HOUSE_LOOKS) for (const pitch of HOUSE_PITCHES) {
    const slates = houseSlates(look);
    for (const kind of HOUSE_ROOF_SHEETS) sheets.set(houseSheet(slates, `roof_${pitch}_${kind}`), { base: houseRoofPictures(slates, pitch, kind).length });
    for (const width of HOUSE_PATCH_WIDTHS) sheets.set(houseSheet(slates, `slates_${pitch}_${width}`), { base: housePatchPictures(width).length });
    sheets.set(houseSheet(look, 'wall'), { base: HOUSE_WALL_PICTURES.length }); sheets.set(houseSheet(look, 'parapet'), { base: HOUSE_PARAPET_PICTURES.length });
    sheets.set(houseSheet(look, `gable_${pitch}`), { base: HOUSE_GABLE_PICTURES.length });
    for (const name of HOUSE_PART_NAMES) sheets.set(housePartSheet(name, look, pitch), Object.fromEntries(housePartShines(name, slates).map(shine => [shine, HOUSE_PARTS[name].variants.length])));
  }
  return sheets;
}
const indexes = new Map<string, ReadonlyMap<string, number>>();
function frameIn<T>(sheet: string, pictures: () => readonly T[], id: (picture: T) => string, wanted: T): number | null {
  let index = indexes.get(sheet);
  if (index === undefined) { index = new Map(pictures().map((picture, frame) => [id(picture), frame])); indexes.set(sheet, index); }
  return index.get(id(wanted)) ?? null;
}

// ------------------------------------------------------------------ the parts of a house
interface Body {
  n: number;
  readonly look: HouseLook; readonly storeys: number; readonly edge: 'eaves' | 'wing' | 'tower';
  readonly cells: ReadonlyMap<number, HouseTile>;
  pitch: HousePitch;
  /** The roof a wing runs into, how deep that house is there, and whether the wing goes right through it. */
  behind?: Body; depth?: number; through?: boolean;
}
const kindOf = (tile: HouseTile) => (tile.edge === 'gable' ? 'eaves' : tile.edge);
/** Tiles that touch and are alike are one part of a house. */
function bodiesOf(tiles: readonly HouseTile[]): Body[] {
  const map = new Map<number, HouseTile>(), seen = new Set<number>(), bodies: Body[] = [];
  for (const tile of tiles) map.set(at(tile.tileX, tile.tileY), tile);
  const sorted = [...map.values()].sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX);
  for (const first of sorted) {
    if (seen.has(at(first.tileX, first.tileY))) continue;
    const cells = new Map<number, HouseTile>(), open = [first]; seen.add(at(first.tileX, first.tileY));
    for (let tile = open.pop(); tile !== undefined; tile = open.pop()) {
      cells.set(at(tile.tileX, tile.tileY), tile);
      for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const key = at(tile.tileX + x, tile.tileY + y), next = map.get(key);
        if (next === undefined || seen.has(key) || next.look !== first.look || next.storeys !== first.storeys || next.pitch !== first.pitch || kindOf(next) !== kindOf(first)) continue;
        seen.add(key); open.push(next);
      }
    }
    bodies.push({ n: 0, look: first.look, storeys: first.storeys, pitch: first.pitch, edge: kindOf(first), cells });
  }
  // A wing lies over the roof that it runs into.
  bodies.sort((a, b) => Number(a.edge === 'wing') - Number(b.edge === 'wing')).forEach((body, n) => { body.n = n; });
  for (const body of bodies) if (body.edge === 'wing') leanOn(body, bodies);
  return bodies;
}
/** A wing never looks over the roof it runs into: it takes a lower pitch, and if that is still too high it goes through to the back as a roof of its own. */
function leanOn(wing: Body, bodies: readonly Body[]): void {
  const xs = [...wing.cells.values()].map(tile => tile.tileX), left = Math.min(...xs), width = Math.max(...xs) - left + 1, x = left + (width >> 1);
  const top = Math.min(...[...wing.cells.values()].filter(tile => tile.tileX === x).map(tile => tile.tileY));
  const behind = bodies.find(body => body !== wing && body.edge === 'eaves' && houseSlates(body.look) === houseSlates(wing.look) && body.storeys === wing.storeys && body.cells.has(at(x, top - 1)));
  if (behind === undefined) return;
  let depth = 0; while (behind.cells.has(at(x, top - 1 - depth))) depth += 1;
  const rise = HOUSE_RISE[houseSlates(wing.look)], ridge = rise[behind.pitch] * depth / 2;
  const fitting = (['steep', 'normal', 'low'] as const).slice((['steep', 'normal', 'low'] as const).indexOf(wing.pitch)).find(pitch => rise[pitch] * width / 2 <= ridge);
  wing.behind = behind; wing.depth = depth; wing.through = fitting === undefined || width > HOUSE_WING_WIDTH; wing.pitch = fitting ?? 'low';
}

interface Shape { ring(x: number, y: number): number; mask(x: number, y: number): number; side(x: number, y: number): string; crest(x: number, y: number): string; solid(x: number, y: number): boolean }
const REACH = 12;
/** Rings and joins of a part whose roof falls to every edge that is no gable. `taller`: another house at least as high stands there, so the roof runs up to it. */
function hipped(cells: ReadonlyMap<number, HouseTile>, taller: (key: number) => boolean): Shape {
  const sides = new Map<number, string>(), beyond = new Set<number>(), has = (x: number, y: number) => cells.has(at(x, y)), gable = (x: number, y: number) => cells.get(at(x, y))?.edge === 'gable';
  for (const [key, tile] of cells) {
    if (tile.edge !== 'gable') continue;
    const [x, y] = place(key), wide = gable(x + 1, y) || gable(x - 1, y), tall = gable(x, y + 1) || gable(x, y - 1);
    const side = tall && !wide ? !has(x - 1, y) ? 'W' : !has(x + 1, y) ? 'E' : '' : !has(x, y + 1) ? 'S' : '';
    if (side === '') continue;
    sides.set(key, side); const [dx, dy] = side === 'W' ? [-1, 0] : side === 'E' ? [1, 0] : [0, 1];
    for (let n = 1; n < REACH; n += 1) beyond.add(at(x + dx! * n, y + dy! * n));
  }
  const solid = (x: number, y: number) => { const key = at(x, y); return cells.has(key) || beyond.has(key) || taller(key); }, rings = new Map<number, number>();
  const ring = (x: number, y: number): number => {
    if (!solid(x, y)) return -1;
    const known = rings.get(at(x, y)); if (known !== undefined) return known;
    let found = 0;
    search: for (; found < REACH; found += 1) for (let n = -found - 1; n <= found + 1; n += 1) {
      const far = found + 1;
      if (!solid(x + n, y - far) || !solid(x + n, y + far) || !solid(x - far, y + n) || !solid(x + far, y + n)) break search;
    }
    rings.set(at(x, y), found); return found;
  };
  const mask = (x: number, y: number): number => {
    const far = ring(x, y) + 1, along = (test: (n: number) => boolean) => { for (let n = 1 - far; n < far; n += 1) if (!test(n)) return true; return false; };
    const north = along(n => solid(x + n, y - far)), east = along(n => solid(x + far, y + n)), south = along(n => solid(x + n, y + far)), west = along(n => solid(x - far, y + n));
    return (north ? N : 0) | (east ? E : 0) | (south ? S : 0) | (west ? W : 0) | (!north && !east && !solid(x + far, y - far) ? NE : 0) | (!south && !east && !solid(x + far, y + far) ? SE : 0)
      | (!south && !west && !solid(x - far, y + far) ? SW : 0) | (!north && !west && !solid(x - far, y - far) ? NW : 0);
  };
  const crest = (x: number, y: number) => {
    const own = mask(x, y), here = ring(x, y), meets = (dx: number, dy: number, mine: number, theirs: number) => own === mine && ring(x + dx, y + dy) === here && mask(x + dx, y + dy) === theirs;
    return meets(0, -1, S, N) ? 'N' : meets(1, 0, W, E) ? 'E' : meets(-1, 0, E, W) ? 'W' : '';
  };
  return { ring, mask, crest, solid, side: (x, y) => sides.get(at(x, y)) ?? '' };
}
/** A wing: only its columns count, and both ends are gables. */
function winged(body: Body): Shape {
  const xs = [...body.cells.values()].map(tile => tile.tileX), left = Math.min(...xs), right = Math.max(...xs), middle = (left + right) / 2, has = (x: number, y: number) => body.cells.has(at(x, y));
  return {
    ring: x => Math.min(x - left, right - x), mask: x => (x <= middle ? W : 0) | (x >= middle ? E : 0), solid: has,
    side: (x, y) => (has(x, y + 1) ? '' : 'S') + (has(x, y - 1) || body.behind !== undefined ? '' : 'N'), crest: x => (x === middle - 0.5 ? 'E' : x === middle + 0.5 ? 'W' : ''),
  };
}

// ------------------------------------------------------------------ which pictures, and where
/** Order inside one part of a house: wall, what hangs on it, what stands before it, roof, patches, head of a tower, what stands on the roof. */
export const HOUSE_LAYERS = { wall: 0, hung: 1, front: 2, roof: 3, patch: 4, parapet: 5, standing: 6 } as const;
export interface HousePiece {
  readonly sheet: string; readonly frame: number;
  /** The tile whose bottom middle carries the foot of the picture, and how many pixels it is lifted. */
  readonly tileX: number; readonly tileY: number; readonly up: number;
  /** Order on one row: lower houses first, then part by part, then the layers of a part. */
  readonly storeys: number; readonly body: number; readonly layer: number;
  /** Only for a part: which one, how it shines at night, and how far it is moved sideways. */
  readonly part?: string; readonly shine?: HouseShine; readonly shift?: number;
}
/** A part that somebody has put on a house. */
export interface HousePartPlace {
  readonly id: string; readonly name: HousePartName;
  readonly tileX: number; readonly tileY: number;
  readonly variant: number; readonly shine: HouseShine;
  /** Counted from the ground, which is 1; parts of gables and roofs do not read it. */
  readonly storey: number;
  /** Pixels up from the floor of its storey, or from the eaves. */
  readonly raise: number;
  readonly shift: number;
  /** For a part without a house behind it. */
  readonly look: HouseLook;
}
export const compareHousePieces = (a: HousePiece, b: HousePiece) => a.tileY - b.tileY || a.storeys - b.storeys || a.body - b.body || a.layer - b.layer;

/** Every picture of the houses on these tiles, in the order in which they are drawn. A window without room for all of it is left out. */
export function housePieces(tiles: readonly HouseTile[], parts: readonly HousePartPlace[] = []): readonly HousePiece[] {
  const bodies = bodiesOf(tiles), pieces: HousePiece[] = [], owners = new Map<number, Body>(), ground = new Map<number, HouseTile>();
  for (const body of bodies) for (const [key, tile] of body.cells) { owners.set(key, body); ground.set(key, tile); }
  for (const part of parts) {
    const { on, half, high }: HousePart = HOUSE_PARTS[part.name], body = owners.get(at(part.tileX, part.tileY)), look = body?.look ?? part.look, fromEaves = on === 'gable' || on === 'roof';
    const up = (fromEaves ? (body?.storeys ?? 0) : part.storey - 1) * HOUSE_STOREY + part.raise, middle = part.tileX * 16 + 8, wanted = middle + part.shift;
    const x = body === undefined || half === undefined ? wanted : fitOn(ground, wanted, part.tileY, up, half, high![part.variant] ?? 0);
    if (x === null) continue;
    const shines = housePartShines(part.name, houseSlates(look)), shine = shines.includes(part.shine) ? part.shine : shines.at(-1)!;
    const layer = on === 'roof' ? HOUSE_LAYERS.standing : on === 'front' ? HOUSE_LAYERS.front : HOUSE_LAYERS.hung;
    pieces.push({ sheet: housePartSheet(part.name, look, body?.pitch ?? 'normal'), frame: part.variant, tileX: part.tileX, tileY: part.tileY, up, storeys: body?.storeys ?? 0, body: body?.n ?? -1, layer, part: part.id, shine, shift: Math.round(x) - middle });
  }
  for (const body of bodies) {
    const slates = houseSlates(body.look), rise = HOUSE_RISE[slates][body.pitch], eaves = body.storeys * HOUSE_STOREY, tower = body.edge === 'tower';
    const shape = body.edge === 'wing' ? winged(body) : hipped(body.cells, key => { const other = owners.get(key); return other !== undefined && other !== body && other.storeys >= body.storeys && !(other.edge === 'wing' && other.storeys === body.storeys); });
    const add = (sheet: string, frame: number | null, tileX: number, tileY: number, up: number, layer: number) => { if (frame !== null) pieces.push({ sheet, frame, tileX, tileY, up, storeys: body.storeys, body: body.n, layer }); };
    const roof = (x: number, y: number, mask: number, ring: number, verge: string, crest: string, cut?: readonly [number, number, number]) => {
      const low = ring === 0 && !tower, open: HouseRoofPicture = { mask, low, verge: '', crest, x: level(mask) ? mod(x, 4) : 0, y: sideways(mask) ? mod(y, 4) : 0 };
      const wanted: HouseRoofPicture = cut !== undefined ? { mask, low, verge: '', crest, x: 0, y: 0, cut } : verge !== '' ? { mask, low, verge, crest, x: 0, y: 0 } : open;
      // A gable on a corner that has no picture of its own keeps the plain slope.
      for (const picture of [wanted, open]) {
        const kind = picture.cut !== undefined ? low ? 'cut_edge' : 'cut' : low || picture.verge !== '' ? 'edge' : 'inner', sheet = houseSheet(slates, `roof_${body.pitch}_${kind}`);
        const frame = frameIn(sheet, () => houseRoofPictures(slates, body.pitch, kind), roofId, picture);
        if (frame !== null) { add(sheet, frame, x, y, eaves + ring * rise, HOUSE_LAYERS.roof); return; }
      }
    };
    const slopes = new Map<number, { ring: number; mask: number; crest: string }>();
    for (const key of body.cells.keys()) {
      const [x, y] = place(key), here = (dx: number, dy: number) => body.cells.has(at(x + dx, y + dy)), ring = shape.ring(x, y), mask = shape.mask(x, y), side = shape.side(x, y), crest = shape.crest(x, y), v = Math.floor(chance(x, y, 77) * 4);
      if (!here(0, 1)) {
        const ends = (here(-1, 0) && !here(-1, 1) ? 0 : 1) | (here(1, 0) && !here(1, 1) ? 0 : 2), gable = side.includes('S'), sheet = houseSheet(body.look, 'wall');
        for (let floor = 0; floor < body.storeys; floor += 1) add(sheet, frameIn(sheet, () => HOUSE_WALL_PICTURES, wallId, { ends, floor: floor === 0 ? 'low' : 'up', top: floor === body.storeys - 1 && !gable, v }), x, y, floor * HOUSE_STOREY, HOUSE_LAYERS.wall);
        if (gable) {
          const points = houseSheet(body.look, `gable_${body.pitch}`), slope = (mask & W ? mask & E ? 'WE' : 'W' : mask & E ? 'E' : '') as HouseGablePicture['slope'];
          for (let n = 0; n <= ring; n += 1) add(points, frameIn(points, () => HOUSE_GABLE_PICTURES, gableId, { slope: n === ring ? slope : '', ring: n % GABLE_RINGS, v: v & 1 }), x, y, eaves + n * rise, HOUSE_LAYERS.wall);
        }
      }
      roof(x, y, mask, ring, side, crest);
      if (tower && ring === 0) {
        const sides = (shape.solid(x, y + 1) ? '' : 'S') + (shape.solid(x - 1, y) ? '' : 'W') + (shape.solid(x + 1, y) ? '' : 'E'), sheet = houseSheet(body.look, 'parapet');
        if (sides !== '') add(sheet, frameIn(sheet, () => HOUSE_PARAPET_PICTURES, parapetId, { sides, v: v & 1 }), x, y, eaves, HOUSE_LAYERS.parapet);
      }
      if (side === '') slopes.set(key, { ring, mask, crest });
    }
    if (body.behind !== undefined) for (const key of body.cells.keys()) {
      const [x, y] = place(key), ring = shape.ring(x, y), back = HOUSE_RISE[slates][body.behind.pitch];
      if (body.cells.has(at(x, y - 1)) || !body.behind.cells.has(at(x, y - 1))) continue;
      if (body.through === true) for (let n = 0; n < body.depth!; n += 1) roof(x, y - 1 - n, shape.mask(x, y), ring, n === body.depth! - 1 ? 'N' : '', shape.crest(x, y));
      else for (let n = 0; n < body.depth! / 2 && rise * (ring + 1) > back * n; n += 1) roof(x, y - 1 - n, shape.mask(x, y), ring, '', shape.crest(x, y), rise * ring < back * (n + 1) ? [ring, back, n] : undefined);
    }
    if (body.edge !== 'wing') for (const patch of patchesOn(slopes)) {
      const width = patchWidth(patch.picture), sheet = houseSheet(slates, `slates_${body.pitch}_${width}`);
      add(sheet, frameIn(sheet, () => housePatchPictures(width), patchId, patch.picture), patch.x, patch.y, eaves + patch.ring * rise, HOUSE_LAYERS.patch);
    }
  }
  return pieces.sort(compareHousePieces);
}
const wallId = (picture: HouseWallPicture) => `${picture.ends}:${picture.floor}:${picture.top}:${picture.v}`;
const gableId = (picture: HouseGablePicture) => `${picture.slope}:${picture.ring}:${picture.v}`;
const parapetId = (picture: HouseParapetPicture) => `${picture.sides}:${picture.v}`;
const patchId = (picture: HousePatchPicture) => `${picture.kind}:${picture.n}:${picture.p}:${picture.row}`;

/** Which patches lie where. The same place on the map always gives the same ones; a patch without room gives way to a smaller one. */
function patchesOn(slopes: ReadonlyMap<number, { readonly ring: number; readonly mask: number; readonly crest: string }>): readonly { picture: HousePatchPicture; x: number; y: number; ring: number }[] {
  const found: { picture: HousePatchPicture; x: number; y: number; ring: number }[] = [];
  const lay = (x: number, y: number, ring: number, kind: HousePatchPicture['kind'], n: number, used: Set<number>): boolean => {
    const { from, to, rows } = HOUSE_PATCHES[kind][n]!, keys: number[] = [];
    for (let row = 0; row < rows; row += 1) for (let dx = from; dx <= to; dx += 1) {
      const key = at(x + dx, y - row), slope = slopes.get(key);
      if (slope === undefined || used.has(key) || slope.ring !== ring + row || !(slope.mask === S || row === 1 && slope.mask === (N | S)) || row + 1 < rows && slope.crest !== '') return false;
      keys.push(key);
    }
    for (const key of keys) used.add(key);
    for (let row = 0; row < rows; row += 1) found.push({ picture: { kind, n, p: mod(x, 4), row }, x, y: y - row, ring: ring + row });
    return true;
  };
  const places = [...slopes].map(([key, { ring }]) => [...place(key), ring] as const).sort((a, b) => chance(a[0], a[1], 47) - chance(b[0], b[1], 47)), large = new Set<number>(), single = new Set<number>();
  for (const [x, y, ring] of places) if (chance(x, y, 37) < 0.3 && !lay(x, y, ring, 'shade', 0, large)) lay(x, y, ring, 'shade', 1, large);
  for (const [x, y, ring] of places) {
    const roll = chance(x, y, 41), kind = roll < 0.5 ? 'dark' : roll < 0.92 ? 'light' : 'moss', count = HOUSE_PATCHES[kind].length, first = Math.floor(chance(x, y, 43) * count);
    for (let n = 0; n < count; n += 1) if (lay(x, y, ring, kind, (first + n) % count, large)) break;
  }
  for (const [x, y, ring] of places) if (chance(x, y, 53) < 0.9) lay(x, y, ring, 'odd', Math.floor(chance(x, y, 59) * HOUSE_PATCHES.odd.length), single);
  return found;
}

// ------------------------------------------------------------------ parts on the wall
/** Four storeys and the steepest roof before it: nothing further in front can hide a wall. */
const HIDING_ROWS = 15;
/** The stretch of wall around `x` that one can see at a height, in pixels of the map; what stands before it hides the rest.
 * `up` and `high`: the bottom of the part over the ground, and how high it is. */
function wallSpan(map: ReadonlyMap<number, HouseTile>, x: number, tileY: number, up: number, high: number): readonly [from: number, to: number] | null {
  const tileX = Math.floor(x / 16), own = map.get(at(tileX, tileY));
  const same = (other: HouseTile | undefined) => other !== undefined && own !== undefined && other.look === own.look && other.storeys === own.storeys && other.pitch === own.pitch && kindOf(other) === kindOf(own);
  const wall = (column: number) => same(map.get(at(column, tileY))) && !same(map.get(at(column, tileY + 1)));
  if (own === undefined || !wall(tileX) || up + high > own.storeys * HOUSE_STOREY) return null;
  let left = tileX, right = tileX; while (wall(left - 1)) left -= 1; while (wall(right + 1)) right += 1;
  const corner = 4; let from = left * 16 + (same(map.get(at(left - 1, tileY))) ? 0 : corner), to = right * 16 + 16 - (same(map.get(at(right + 1, tileY))) ? 0 : corner);
  for (let column = left - 1; column <= right + 1; column += 1) for (let row = 1; row <= HIDING_ROWS; row += 1) {
    const other = map.get(at(column, tileY + row)); if (other === undefined) continue;
    const top = other.storeys * HOUSE_STOREY - row * 16, roof = HOUSE_RISE[houseSlates(other.look)][other.pitch] * 2;
    if (up > top + roof) continue;
    const eaves = up + high > top - 12 ? 5 : 1, a = column * 16 - eaves, b = column * 16 + 16 + eaves;
    if (b <= x) from = Math.max(from, b); else if (a >= x) to = Math.min(to, a); else return null;
  }
  return from < to ? [from, to] : null;
}
function fitOn(map: ReadonlyMap<number, HouseTile>, x: number, tileY: number, up: number, half: number, high: number): number | null {
  const span = wallSpan(map, x, tileY, up, high);
  return span === null || span[1] - span[0] < half * 2 ? null : Math.min(span[1] - half, Math.max(span[0] + half, x));
}
/** Moves a part of the wall sideways until all of it can be seen, or null when there is no room for it. `half`: half its width. */
export const fitHouseWallPart = (tiles: readonly HouseTile[], x: number, tileY: number, up: number, half: number, high: number): number | null => (
  fitOn(new Map(tiles.map(tile => [at(tile.tileX, tile.tileY), tile])), x, tileY, up, half, high));
