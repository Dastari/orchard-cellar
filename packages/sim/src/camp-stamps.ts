/**
 * Camps for any land and any owner: outposts, supply camps, siege works and what belongs to them. Each is a drawing, one
 * sign a tile, made of the pieces `object:camp_*`. A stamp knows where people stand, where mounts stand, and which of its
 * things a quest can touch; it knows no land, no side and no story. Whoever places one says the colour of its cloth.
 *
 * A quest changes a thing for its player with `shows: { kind: 'object', object, tileX, tileY, look: { object } }`: the looks
 * of one thing stand on the same feet, so nothing shuts or opens a way.
 */
import { joinMask } from './connected-objects.js';
import { joinFeet, objectBounds, type FootBox } from './object-bounds.js';

export const CAMP_COLOURS = ['plain', 'red', 'blue', 'yellow'] as const;
export type CampColour = typeof CAMP_COLOURS[number];
type ObjectId = `object:${string}`;
/** mend: broken, being mended, whole. fill: empty to full. light: cold or burning. */
export type CampTouch = 'mend' | 'fill' | 'light';
export interface CampThing {
  readonly object: ObjectId; readonly asset: string;
  /** Rows that join by themselves have the name of their family. */
  readonly family?: string;
  /** Has cloth in the colour of the owner. */
  readonly coloured?: true;
  readonly touch?: { readonly does: CampTouch; /** From the worst to the best; the last one is how the stamp stands. */ readonly looks: readonly ObjectId[] };
}
const camp = (name: string, more: Omit<CampThing, 'object' | 'asset'> = {}): CampThing => ({ object: `object:camp_${name}`, asset: `prop_camp_${name}`, ...more });
const touch = (does: CampTouch, name: string, ...worse: readonly string[]): CampThing => camp(name, { touch: { does, looks: [...worse.map((look): ObjectId => `object:camp_${name}_${look}`), `object:camp_${name}`] } });
/** What each sign of a drawing stands for. A wide thing is written at the middle of its front. */
export const CAMP_SIGNS: Readonly<Record<string, CampThing>> = {
  '#': camp('palisade', { family: 'camp_palisade' }), x: camp('palisade_broken', { family: 'camp_palisade_broken' }), '=': camp('pen', { family: 'camp_pen' }),
  G: camp('gate_open'), g: camp('gate'), D: camp('pen_gate_open'), d: camp('pen_gate'),
  W: touch('mend', 'wall', 'broken', 'mending'), T: touch('mend', 'tower', 'broken', 'mending'), A: touch('mend', 'thrower', 'broken', 'mending'), m: touch('mend', 'mantlet', 'broken'), X: touch('mend', 'stakes', 'broken'),
  S: touch('fill', 'stores', 'empty', 'half'), P: touch('fill', 'picket_line', 'empty'), O: touch('fill', 'trough', 'empty'), r: touch('fill', 'rack', 'empty'), o: touch('fill', 'stones', 'few'),
  K: camp('kitchen', { touch: { does: 'light', looks: ['object:camp_kitchen'] } }), L: camp('beacon', { touch: { does: 'light', looks: ['object:camp_beacon'] } }),
  C: camp('command_tent', { coloured: true }), B: camp('bunk_tent', { coloured: true }), F: camp('banner', { coloured: true }),
  M: camp('map_table'), k: camp('kitchen_table'), E: camp('earth_baskets'), R: camp('ram'), b: camp('bedroll'),
};
const FREE = '.', TAKEN = '-', OUTSIDE = ' ', MOUNT = 'h';

export interface CampPlaceForSomebody { readonly job: string; readonly facing: 'up' | 'down' | 'left' | 'right' }
interface Drawing { readonly title: string; readonly rows: readonly string[]; readonly people: Readonly<Record<string, CampPlaceForSomebody>> }
const who = (job: string, facing: CampPlaceForSomebody['facing'] = 'down'): CampPlaceForSomebody => ({ job, facing });
/**
 * `.` is free ground, `-` lies under the thing beside it, a space is none of the camp's business. A digit is the place of
 * a person, `h` that of a mount. The front lies in the south.
 */
export const CAMP_STAMPS = {
  outpost: { title: 'Outpost', rows: [
    '..#####-W-#####..',
    '.#.............#.',
    '#...............#',
    '#........-----..#',
    '#..T.....--C--..#',
    '#2......3.1..F..#',
    '#...............#',
    '#..B..B.........#',
    '#..........6....#',
    '#.....5...-K-...#',
    '.#.............#.',
    '..##-G-###-W-##..',
    '....4............',
  ], people: { 1: who('leader'), 2: who('lookout'), 3: who('scout', 'right'), 4: who('guard'), 5: who('off duty', 'right'), 6: who('cook') } },
  supply_camp: { title: 'Supply Camp', rows: [
    '...................',
    '..--S--...--S--....',
    '.......1...........',
    '....o........3..E..',
    '...................',
    '.B.....B...-P-.....',
    '..........hh.hh..F.',
    '......2....4.......',
    '..-K-....k....O....',
    '...................',
  ], people: { 1: who('quartermaster'), 2: who('cook', 'left'), 3: who('porter', 'left'), 4: who('groom', 'up') } },
  siege_works: { title: 'Siege Works', rows: [
    '.X....X....X....X..',
    '...................',
    '..m...m.....m...m..',
    '...3...........4...',
    '...................',
    '...A.....E.....A...',
    '......o.....o......',
    '.....1......2......',
    '...................',
    '...r....-R-...B....',
    '.......5.........F.',
    '...................',
  ], people: { 1: who('engineer', 'left'), 2: who('carpenter', 'right'), 3: who('shield bearer', 'up'), 4: who('shield bearer', 'up'), 5: who('officer', 'up') } },
  field_kitchen: { title: 'Field Kitchen', rows: [
    '...........',
    '..-K-..S...',
    '...........',
    '...1.......',
    '...k..k....',
    '......2....',
    '...........',
  ], people: { 1: who('cook'), 2: who('kitchen hand', 'up') } },
  mount_lines: { title: 'Mount Lines', rows: [
    '.............',
    '...-P-..-P-..',
    '..hh.h..h.hh.',
    '.......1.....',
    '..O.......O..',
    '.....B....2..',
    '.............',
  ], people: { 1: who('groom', 'up'), 2: who('farrier', 'left') } },
  pen: { title: 'Pen', rows: [
    '.=======.',
    '.=.....=.',
    '.=.1...=.',
    '.=...2.=.',
    '.=.....=.',
    '.=-D-===.',
    '.....3...',
  ], people: { 1: who('held', 'right'), 2: who('held', 'left'), 3: who('keeper', 'up') } },
  command_post: { title: 'Command Post', rows: [
    '.............',
    '....-----....',
    '....--C--....',
    '..F.......F..',
    '......1......',
    '......M..3...',
    '..2........B.',
    '....r...L....',
    '.............',
  ], people: { 1: who('leader'), 2: who('scribe', 'right'), 3: who('messenger', 'left') } },
  wall_and_tower: { title: 'Wall and Tower', rows: [
    '.................',
    '.................',
    '...T.........T...',
    '......1...2......',
    '.................',
    '.................',
    '##-W-##-G-##-W-##',
    '.................',
    '.................',
  ], people: { 1: who('lookout'), 2: who('carpenter') } },
  signal_post: { title: 'Signal Post', rows: [
    '.......',
    '..T..L.',
    '.......',
    '.b..1..',
    '.b.....',
    '.......',
  ], people: { 1: who('lookout', 'up') } },
} as const satisfies Record<string, Drawing>;
export type CampStamp = keyof typeof CAMP_STAMPS;
export const CAMP_STAMP_NAMES = Object.keys(CAMP_STAMPS) as readonly CampStamp[];

export interface CampPiece { readonly sign: string; readonly object: ObjectId; readonly asset: string; readonly tileX: number; readonly tileY: number; /** For rows: which neighbours it joins. */ readonly mask?: number }
export interface CampSpot { readonly tileX: number; readonly tileY: number }
export interface CampTouchPoint extends CampSpot { readonly id: string; readonly does: CampTouch; readonly looks: readonly ObjectId[]; /** Where one stands for it. */ readonly stand: CampSpot }
export interface PlacedCamp {
  readonly wide: number; readonly deep: number;
  readonly pieces: readonly CampPiece[];
  readonly people: readonly (CampPlaceForSomebody & CampSpot & { readonly id: string })[];
  readonly mounts: readonly CampSpot[];
  readonly touches: readonly CampTouchPoint[];
}
/** Ground a piece shuts, in pixels of the map. */
export function campFeet({ sign, asset, mask, tileX, tileY }: CampPiece): readonly FootBox[] {
  const { family } = CAMP_SIGNS[sign]!, feet = family === undefined ? objectBounds(asset)?.feet : joinFeet(family, mask ?? 0);
  return (feet ?? []).map(([left, top, right, bottom]) => [tileX * 16 + 8 + left, (tileY + 1) * 16 + top, tileX * 16 + 8 + right, (tileY + 1) * 16 + bottom]);
}
/** Whether somebody can stand in the middle of a tile. Feet are 8 wide and reach from 12 to 6 above the edge of their tile. */
export const campTileFree = (feet: readonly FootBox[], { tileX, tileY }: CampSpot): boolean => {
  const left = tileX * 16 + 4, right = left + 8, top = (tileY + 1) * 16 - 12, bottom = top + 6;
  return feet.every(([l, t, r, b]) => r <= left || l >= right || b <= top || t >= bottom);
};

/** A stamp with its upper left tile at `at`. */
export function placeCamp(name: CampStamp, at: CampSpot = { tileX: 0, tileY: 0 }, colour: CampColour = 'plain'): PlacedCamp {
  const { rows, people }: Drawing = CAMP_STAMPS[name], wide = Math.max(...rows.map(({ length }) => length)), sign = (x: number, y: number) => rows[y]?.[x] ?? OUTSIDE;
  const spots = rows.flatMap((row, y) => [...row].map((mark, x) => ({ mark, x, y, tileX: at.tileX + x, tileY: at.tileY + y })));
  const joins = (one: string, other: string) => one === other || ('#x'.includes(one) && '#x'.includes(other));
  const pieces = spots.flatMap(({ mark, x, y, tileX, tileY }): CampPiece[] => {
    const thing = CAMP_SIGNS[mark]; if (thing === undefined) return [];
    const object = thing.coloured && colour !== 'plain' ? `${thing.object}_${colour}` as ObjectId : thing.object;
    return [{ sign: mark, object, asset: thing.asset, tileX, tileY, ...(thing.family === undefined ? {} : { mask: joinMask(true, x, y, (nextX, nextY) => joins(mark, sign(nextX, nextY))) }) }];
  });
  const feet = pieces.flatMap(campFeet), named = new Map<string, number>();
  const touches = pieces.flatMap((piece): CampTouchPoint[] => {
    const does = CAMP_SIGNS[piece.sign]!.touch; if (does === undefined) return [];
    const kind = piece.object.slice('object:camp_'.length), number = (named.get(kind) ?? 0) + 1; named.set(kind, number);
    // One stands before a thing; where that is taken, beside or behind it.
    const near = [[0, 1], [-1, 1], [1, 1], [0, 2], [-2, 0], [2, 0], [0, -1], [0, -2], [-3, 0], [3, 0]].map(([dx, dy]) => ({ tileX: piece.tileX + dx!, tileY: piece.tileY + dy! }));
    const stand = near.find((spot) => { const mark = sign(spot.tileX - at.tileX, spot.tileY - at.tileY); return (mark === FREE || mark === TAKEN) && campTileFree(feet, spot); });
    if (stand === undefined) throw new Error(`${name}: nobody can reach the ${kind}`);
    return [{ id: `${kind}_${number}`, ...does, tileX: piece.tileX, tileY: piece.tileY, stand }];
  });
  return {
    wide, deep: rows.length, pieces, touches,
    people: spots.flatMap(({ mark, tileX, tileY }) => (people[mark] === undefined ? [] : [{ id: mark, ...people[mark], tileX, tileY }])),
    mounts: spots.flatMap(({ mark, tileX, tileY }) => (mark === MOUNT ? [{ tileX, tileY }] : [])),
  };
}
