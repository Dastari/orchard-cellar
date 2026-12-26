/**
 * The wardrobe index: `generated/wardrobe.json`, written by the atlas build from `packages/assets/wardrobe`.
 * Every sheet has a native and a 2x picture with the same cells (wiki: Roadmap/Mix and Match Wardrobe).
 */
export type WornSlot = 'head' | 'body' | 'cloak' | 'legs' | 'feet' | 'hands' | 'shield';
/** What a head piece does with the hair under it. */
export type HairMode = 'show' | 'under' | 'fringe' | 'hide';
export type WardrobeDensity = 1 | 2;

export interface WornPiece {
  readonly slot: WornSlot;
  readonly sheet: string;
  /** Four colours, `metal.steel/wood.oak/cloth.red/-`, for main, trim, accent and lining. Absent = fixed colours. */
  readonly way?: string;
  /** The part of a cloak in front of the body. */
  readonly front?: string;
  readonly hair?: HairMode;
  /** Skirts hang over the shoes. */
  readonly overFeet?: boolean;
  /** The feet stay bare, so the trousers end at the ankle. */
  readonly bareToes?: boolean;
  /** Belongs to one of the people of the village. No item shows it, and it has drawings only for what those people do. */
  readonly people?: boolean;
}
export interface HeldDesign { readonly sheet: string; readonly way?: string; /** Key of `carries`. */ readonly carry: string }
/** How things of one kind are carried: the arms while they are used, and where they are the rest of the time. */
export interface CarryClass { readonly ready: 'one' | 'two' | 'bow' | 'light'; readonly rest: 'back' | 'belt' | 'hand' }
/** Things without a design of their own show their picture: `small` in the closed hand, `big` in both arms. */
export type ThingSize = 'small' | 'big';
/** What somebody has in their hands while they work, eat or wash: a hammer, an apple, a cloth. */
export interface TaskThing { readonly sheet: string }
export interface QuiverDesign { readonly sheet: string; readonly way?: string; readonly front: string }
interface SheetRecord { readonly layout: number; readonly map: number; readonly cells: number; readonly size: number }
interface CatalogueFile {
  readonly schemaVersion: 2;
  readonly pieces: Readonly<Record<string, WornPiece>>;
  readonly held: Readonly<Record<string, HeldDesign>>;
  readonly carries: Readonly<Record<string, CarryClass>>;
  /** The hand that has the thing in every frame of a new pose, in the 64x64 cell. */
  readonly hands: Readonly<Record<string, readonly (readonly [number, number])[]>>;
  /** Items that are carried as their picture. The atlas build adds them, and the sheets `thing_small` and `thing_big`, whose groups are the item kinds. */
  readonly things?: Readonly<Record<string, ThingSize>>;
  readonly tasks?: Readonly<Record<string, TaskThing>>;
  readonly quivers: Readonly<Record<string, QuiverDesign>>;
  readonly hair: readonly string[];
  readonly beards: readonly string[];
  readonly starters: Readonly<Record<'shirt' | 'pants' | 'shoes', readonly string[]>>;
  readonly layouts: readonly (readonly string[])[];
  readonly maps: readonly string[];
  readonly sheets: Readonly<Record<string, SheetRecord>>;
}
type RampTable = Readonly<Record<string, readonly string[]>>;
export interface WardrobeColours {
  readonly keys: Readonly<Record<'main' | 'trim' | 'accent' | 'lining' | 'hair', readonly string[]>>;
  readonly ramps: Readonly<Record<string, RampTable>>;
  readonly hair: RampTable;
  readonly skin: { readonly key: readonly string[]; readonly tones: Readonly<Record<string, { readonly eyes: string; readonly ramp: readonly string[] }>> };
  readonly eyes: { readonly key: string; readonly colours: Readonly<Record<string, string>> };
}
export interface WardrobeFile {
  readonly schemaVersion: 1;
  readonly catalogue: CatalogueFile;
  readonly colours: WardrobeColours;
  /** Native and 2x picture of every sheet. */
  readonly files: Readonly<Record<string, readonly [string, string]>>;
}

export interface WardrobeSheet {
  readonly name: string;
  /** Native side of one square cell: 40 for worn things, 64 for held ones, 8 and 16 for small and big things. */
  readonly size: number;
  readonly cells: number;
  /** First frame and frame count of every pose. */
  readonly groups: ReadonlyMap<string, readonly [first: number, count: number]>;
  /** The cell of every frame. */
  readonly map: readonly number[];
}
export interface Wardrobe {
  readonly pieces: Readonly<Record<string, WornPiece>>;
  readonly held: Readonly<Record<string, HeldDesign>>;
  readonly carries: Readonly<Record<string, CarryClass>>;
  /** The hand that has the thing in every frame of a new pose, in the 64x64 cell. */
  readonly hands: Readonly<Record<string, readonly (readonly [number, number])[]>>;
  /** Empty while the pictures are not built, for example in tests. */
  readonly things: Readonly<Record<string, ThingSize>>;
  readonly tasks: Readonly<Record<string, TaskThing>>;
  readonly quivers: Readonly<Record<string, QuiverDesign>>;
  readonly hair: readonly string[];
  readonly beards: readonly string[];
  readonly starters: CatalogueFile['starters'];
  readonly colours: WardrobeColours;
  readonly sheets: ReadonlyMap<string, WardrobeSheet>;
  readonly files: WardrobeFile['files'];
}

/** Cells per row of a sheet picture. The importer writes them this way. */
export const WARDROBE_COLUMNS = 16;
const FILE = /^atlas-[a-f0-9]{64}\.png$/;

/** Reads and checks the index. A sheet that a design names but the index lacks is an error, not a hole in a costume. */
export function parseWardrobe(value: unknown): Wardrobe {
  const file = value as WardrobeFile | null;
  if (typeof file !== 'object' || file === null || file.schemaVersion !== 1 || file.catalogue?.schemaVersion !== 2) throw new Error('Invalid wardrobe index');
  const { catalogue, colours, files } = file;
  const layouts = catalogue.layouts.map(layout => {
    let first = 0; const groups = new Map<string, readonly [number, number]>();
    for (const entry of layout) { const [group, count] = entry.split(':') as [string, string]; groups.set(group, [first, Number(count)]); first += Number(count); }
    return { groups, frames: first };
  });
  const maps = catalogue.maps.map(map => map.split(' ').map(Number)), sheets = new Map<string, WardrobeSheet>();
  for (const [name, record] of Object.entries(catalogue.sheets)) {
    const layout = layouts[record.layout], map = maps[record.map], pictures = files[name];
    if (!layout || !map || map.length !== layout.frames || map.some(cell => !(cell >= 0 && cell < record.cells))) throw new Error(`Invalid wardrobe sheet: ${name}`);
    if (!pictures || pictures.length !== 2 || !pictures.every(picture => FILE.test(picture))) throw new Error(`Wardrobe sheet without pictures: ${name}`);
    sheets.set(name, { name, size: record.size, cells: record.cells, groups: layout.groups, map });
  }
  const { pieces, held, carries, hands, things = {}, tasks = {}, quivers, hair, beards, starters } = catalogue;
  const named = [...Object.values(pieces), ...Object.values(quivers)].flatMap(piece => piece.front === undefined ? [piece.sheet] : [piece.sheet, piece.front])
    .concat(Object.values(held).map(design => design.sheet), ['base', 'hands', 'strap', 'strap_bow'], Object.keys(tasks).length === 0 ? [] : ['base_task', 'hands_task', ...Object.values(tasks).map(({ sheet }) => sheet)], Object.keys(things).length === 0 ? [] : ['thing_small', 'thing_big'],
      hair.flatMap(style => ['', '_under', '_fringe'].map(cut => `hair_${style}${cut}`)), beards.flatMap(beard => ['', '_fringe'].map(cut => `beard_${beard}${cut}`)),
      Object.entries(starters).flatMap(([slot, names]) => names.map(name => `start_${slot}_${name}`)), starters.pants.map(name => `start_pants_${name}_ankle`));
  const absent = named.find(name => !sheets.has(name));
  if (absent !== undefined) throw new Error(`Wardrobe design without a sheet: ${absent}`);
  const stray = Object.keys(held).find(design => carries[held[design]!.carry] === undefined);
  if (stray !== undefined) throw new Error(`Held design without a way to carry it: ${stray}`);
  return { pieces, held, carries, hands, things, tasks, quivers, hair, beards, starters, colours, sheets, files };
}

/** The poses of a blow (wiki: Systems/Weapon Kinds). Their pictures are in sheets of their own, `<sheet>_blow`, which are fetched when somebody carries a weapon. */
export const BLOW_GROUP = /^blow_\w+_(down|right|up)$/;
/** The lever of a pry bar goes like a blow, but few carry one, so its pictures are in `<sheet>_pry`. */
export const PRY_GROUP = /^blow_pry_(down|right|up)$/;
/** The poses of quiet work with small tools, in sheets of their own, `<sheet>_quiet`, which are fetched when somebody does such a thing. */
export const QUIET_GROUP = /^quiet_\w+_(down|right|up)$/;
/** The cell a frame shows, or undefined when the sheet has no such pose. Frame numbers wrap. */
export function sheetCell(sheet: WardrobeSheet, group: string, index: number): number | undefined {
  // What does not change in a blow, a hat above all, is drawn as on somebody who stands.
  const quiet = QUIET_GROUP.exec(group), drawn = quiet ?? BLOW_GROUP.exec(group), still = drawn !== null && !sheet.groups.has(group);
  // Quiet work and levering both leave the shield on the back.
  const pose = sheet.groups.get(still ? (quiet !== null || PRY_GROUP.test(group)) && sheet.name.startsWith('worn_shield_') ? `idle_two_${drawn[1]!}` : `idle_${drawn[1]!}` : group); if (still) index = 0;
  return pose === undefined ? undefined : sheet.map[pose[0] + (index % pose[1] + pose[1]) % pose[1]];
}
