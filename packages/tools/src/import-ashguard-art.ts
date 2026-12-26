/**
 * Imports the hall of the Ashguard in Quench, its yard, its ring and its rooms from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-ashguard-art.ts /path/to/art/hd [name...]
 *
 * The drawings are those of `families/guilds/fighters.mjs` and `inside.mjs` and of `families/biomes/volcanic`. The two programs keep some pieces to
 * themselves, so they are read through a copy in a temporary folder that hands them out; the art folder is never changed.
 * The ring is one model. It is cut into its floor and one piece for each row of tiles, so that whoever stands in it or behind it is drawn in the right place.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cutDrawnPieces, type Picture, type Piece, type PieceSpec } from './assets/drawn-pieces.js';

type Feet = readonly [left: number, top: number, right: number, bottom: number];
type Draw = (...words: unknown[]) => Piece;
interface RingModel { readonly im: Picture; readonly floor: Picture; readonly bands: ReadonlyMap<number, Picture>; readonly shadow: Uint8Array; readonly feet: readonly Feet[] }

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-ashguard-art.ts <art/hd folder> [name...]');
const art = resolve(folder), shims = await mkdtemp(join(tmpdir(), 'orchard-ashguard-'));
const load = async <T>(file: string): Promise<T> => await import(pathToFileURL(join(art, file)).href) as T;
/** The program with `change` made to its text and with `names` handed out. */
async function opened<T>(file: string, names: string, change: (text: string) => string = text => text): Promise<T> {
  const from = join(art, file), text = change((await readFile(from, 'utf8')).replace(/if \(import\.meta\.main\)[\s\S]*$/u, ''))
    .replace(/(from\s+|import\s+)'(\.[^']+)'/gu, (_, word: string, path: string) => `${word}'${pathToFileURL(resolve(dirname(from), path)).href}'`);
  const copy = join(shims, `${file.replaceAll('/', '-')}`); await writeFile(copy, `${text}\n${names}\n`);
  return await import(pathToFileURL(copy).href) as T;
}
/** The flames of the drawing stand still. One round of `turn` lets them sway and leap; its first drawing is nearly the approved one. */
const alive = (text: string): string => {
  const next = `let TURN = 0; ${text}`.replace('T = H * (.45 + hash(i, seed) * .55)', 'T = H * (.45 + hash(i, seed) * .55) * (1 + .13 * Math.sin(TURN + i * 2.1))')
    .replace('Math.sin(t * 4 + i) * t * 1.6', 'Math.sin(t * 4 + i - TURN) * t * 1.6').replace('Math.sin(7 * t + i)', 'Math.sin(7 * t + i - TURN)');
  if (next.split('TURN').length !== 4) throw new Error('the flames of fighters.mjs are drawn another way now');
  return next;
};

let G!: { hall: Draw; notices: Draw; dummy: Draw; brazier: Draw; burn: (turn: number) => void };
let R!: Record<'board' | 'arm' | 'trophy' | 'first' | 'paying', Draw>;
try {
  G = await opened('families/guilds/fighters.mjs', 'export const burn = turn => { TURN = turn * 2 * Math.PI; };', alive);
  R = await opened('families/guilds/inside.mjs', 'export { arm, trophy, first, paying };');
} finally { await rm(shims, { recursive: true, force: true }); }
const F = await load<Record<string, Draw>>('families/biomes/volcanic/furniture.mjs'), I = await load<Record<string, Draw>>('families/biomes/volcanic/indoors.mjs');
const Y = await load<Record<string, Draw>>('families/biomes/volcanic/yard.mjs'), H = await load<Record<string, Draw>>('families/biomes/volcanic/houses.mjs');
const { wallThing } = await load<Record<string, Draw>>('families/biomes/volcanic/more.mjs'), { model } = await load<{ model: (lit: number) => RingModel }>('families/biomes/volcanic/arena.mjs');
const { RUST, YOLK, HARBOUR, CANVAS } = await load<Record<string, unknown>>('families/biomes/volcanic/colours.mjs');

const props = (draw: PieceSpec['draw'], more: Partial<PieceSpec> = {}): PieceSpec => ({ category: 'props', draw, ...more });
const burning = (draw: (lit: number) => Piece): PieceSpec['draw'] => (lit, turn) => { G.burn(turn); return draw(lit); };
const flames = { count: 6, fps: 7 } as const;
const PIECES: Record<string, PieceSpec> = {
  building_ashguard_hall: { category: 'buildings', lit: true, embers: true, flames, draw: burning(lit => G.hall(lit)) },
  prop_ashguard_notices: props(lit => G.notices(lit), { lit: true }),
  prop_ashguard_brazier: props(burning(lit => G.brazier(lit)), { lit: true, embers: true, flames }),
  prop_ashguard_straw_man_1: props(() => G.dummy(0)), prop_ashguard_straw_man_2: props(() => G.dummy(1)),
  prop_ashguard_spears: props(() => H['ironRack']!()), prop_ashguard_grindstone: props(() => I['grindstone']!()), prop_ashguard_cart: props(() => Y['cart']!(8)),
  prop_ashguard_crates_2: props(() => Y['crates']!(2)), prop_ashguard_crates_3: props(() => Y['crates']!(3)), prop_ashguard_yard_bench: props(() => Y['bench']!()),
  prop_ashguard_name_stone: props(() => Y['account']!()), prop_ashguard_lantern: props(lit => Y['lantern']!(lit), { lit: true }),

  prop_ashguard_board: props(() => R.board(), { hangs: true }), prop_ashguard_board_lamp: props(() => R.arm(1), { hangs: true, alwaysLit: true }),
  prop_ashguard_framed_paper: props(() => R.first(), { hangs: true }),
  prop_ashguard_trophy_hood: props(() => R.trophy(0), { hangs: true, alwaysLit: true }), prop_ashguard_trophy_jaw: props(() => R.trophy(1), { hangs: true, alwaysLit: true }),
  prop_ashguard_desk: props(() => F['desk']!()), prop_ashguard_pay_table: props(() => R.paying()), prop_ashguard_arms_rack: props(() => I['armsRack']!()),
  prop_ashguard_armour_stand: props(() => I['armourStand']!()), prop_ashguard_small_stone: props(() => F['account']!()), prop_ashguard_ember_pit: props(() => F['pit']!(), { alwaysLit: true }),
  prop_ashguard_long_table: props(() => F['longTable']!()), prop_ashguard_stool_red: props(() => F['stool']!(RUST)), prop_ashguard_stool_yellow: props(() => F['stool']!(YOLK)),
  prop_ashguard_bench: props(() => F['bench']!(26)), prop_ashguard_floor_lamp: props(lit => F['lampFloor']!(lit), { alwaysLit: true }),
  prop_ashguard_bed_1: props(() => F['bed']!(18, RUST, YOLK)), prop_ashguard_bed_2: props(() => F['bed']!(18, HARBOUR, CANVAS)),
  prop_ashguard_bed_3: props(() => F['bed']!(18, CANVAS, RUST)), prop_ashguard_bed_4: props(() => F['bed']!(18, YOLK, RUST)),
  prop_ashguard_wall_tools: props(() => wallThing!(2), { hangs: true }), prop_ashguard_wall_key: props(() => wallThing!(3), { hangs: true }), prop_ashguard_wall_shield: props(() => I['shield']!(1, 24), { hangs: true }),
  prop_ashguard_trunk: props(() => F['trunk']!()), prop_ashguard_boot_bench: props(() => I['bootBench']!()), prop_ashguard_light_stone: props(() => I['lightStone']!(), { alwaysLit: true }),
  prop_ashguard_shelves: props(() => F['shelves']!(2)), prop_ashguard_wall_gear: props(() => I['gearWall']!(), { hangs: true }), prop_ashguard_counter: props(lit => I['gearCounter']!(lit), { alwaysLit: true }),
};

/** The ring: its picture is 236 x 212, the middle of its floor lies at 118, 140. A band of the model is 8 pixels deep on the ground; two make a row of tiles. */
const MIDDLE = [118, 140] as const, ROW = 16, day = model(0), night = model(1);
/** The last columns at the back have no foot of their own; they belong to the row before them. */
const LAST = 4, rowOf = (band: number) => Math.min(LAST, Math.floor(band / 2)), rows = [...new Set([...day.bands.keys()].map(rowOf))].sort((a, b) => a - b);
function ringRow(lit: number, row: number): Piece {
  const { im: { width, height }, bands, feet } = lit > 0 ? night : day, data = new Uint8ClampedArray(width * height * 4);
  for (const [band, { data: from }] of bands) if (rowOf(band) === row) for (let at = 0; at < data.length; at += 4) if (from[at + 3]! > 0) data.set(from.subarray(at, at + 4), at);
  const line = -row * ROW, snap = (y: number) => Math.round(y / 8) * 8;
  const mine = feet.flatMap(([left, top, right, bottom]): Feet[] => { const up = Math.max(snap(top), line - ROW), down = Math.min(snap(bottom), line); return down - up >= 8 ? [[left, up - line, right, down - line]] : []; });
  return { im: { width, height, data }, cx: -MIDDLE[0], foot: MIDDLE[1] + line, feet: mine };
}
const same = (a: Picture, b: Picture): boolean => a.data.every((value, at) => value === b.data[at]);
for (const row of rows) PIECES[`prop_ashguard_ring_${row - rows[0]! + 1}`] = props(lit => ringRow(lit, row), same(ringRow(0, row).im, ringRow(1, row).im) ? {} : { lit: true, embers: true });
/** On raised ground nothing flat may hang below its own row, so the floor is fixed at its lowest one. */
const under = (() => { const { floor: { width, height, data }, shadow } = day; let last = 0; for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (data[(y * width + x) * 4 + 3]! > 0 || shadow[y * width + x] === 1) last = y; return Math.ceil((last / 2 - MIDDLE[1]) / ROW) * ROW; })();
PIECES['prop_ashguard_ring_floor'] = props(() => ({ im: day.floor, shadow: day.shadow, cx: -MIDDLE[0], foot: MIDDLE[1] + under, feet: [] }), { flat: true });

await cutDrawnPieces({ pieces: PIECES, only, folder: 'ashguard', tag: 'ashguard' });
console.log(JSON.stringify({ ringRows: rows.map(row => ({ piece: row - rows[0]! + 1, tilesSouthOfMiddle: -row })), floorTilesSouth: under / ROW }));
