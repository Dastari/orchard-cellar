import { DEED_SIZES, DEED_SLIP_LEAST, type DeedShape } from './sheet.js';

/** Everything here counts CSS pixels. */
export interface DeedBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface DeedRoom {
  readonly width: number; readonly height: number; readonly dpr: number;
  /** CSS pixels to a pixel of the sheet the player would like, 1 in the ordinary size of the interface. */
  readonly size: number;
  readonly touch: boolean;
  /** `look`: a place is being looked for, so most of the world stays in sight. `read`: the sheet lies in the middle. */
  readonly mode: 'look' | 'read';
  /** What the sheet must not cover while one looks for a place. */
  readonly keep: readonly DeedBox[];
  /** Small things it may cover where the window is too low for both. */
  readonly cover?: readonly DeedBox[];
}
export interface DeedPlace { readonly shape: DeedShape; /** Of the sheet, in its own pixels. */ readonly width: number; /** Whole screen pixels to a pixel of the sheet. */ readonly density: number; readonly box: DeedBox }

const GAP = 8, SIDE = 20;
/** Below this the letters are too small to read. */
const LEAST = .8;

/** Densities from the best to the worst: near the wished size, and always whole screen pixels. */
function densities({ dpr, size }: DeedRoom): readonly number[] {
  const far = (density: number): number => Math.abs(Math.log(density / dpr / Math.max(1, size)));
  return Array.from({ length: Math.ceil(Math.max(1, size) * dpr) + 1 }, (_, n) => n + 1).sort((a, b) => far(a) - far(b));
}
/** Free rows beside everything that shares these columns: from, to. */
function freeRows(room: Pick<DeedRoom, 'keep' | 'height'>, x: number, width: number): readonly (readonly [number, number])[] {
  const rows: [number, number][] = [];
  let from = GAP;
  for (const box of room.keep.filter(each => each.width > 0 && each.height > 0 && each.x < x + width + GAP && each.x + each.width + GAP > x).sort((a, b) => a.y - b.y)) {
    if (box.y - GAP > from) rows.push([from, box.y - GAP]);
    from = Math.max(from, box.y + box.height + GAP);
  }
  rows.push([from, room.height - GAP]);
  return rows;
}
/** At the left edge, or as near to it as what is there already allows. A slip lies as high as it can. */
function looking(room: DeedRoom, shape: DeedShape, width: number, height: number): DeedBox | null {
  const { cover = [], keep } = room;
  return beside({ ...room, keep: [...keep, ...cover] }, shape, width, height) ?? (cover.length === 0 ? null : beside(room, shape, width, height));
}
function beside(room: DeedRoom, shape: DeedShape, width: number, height: number): DeedBox | null {
  const slip = shape === 'slip', most = slip ? room.width - width - GAP : room.width * .4 - width, first = slip ? Math.max(GAP, (room.width - width) / 2) : SIDE;
  for (const x of [first, GAP, ...room.keep.map(box => box.x + box.width + GAP).sort((a, b) => a - b)]) {
    if (x < GAP || x > most) continue;
    for (const [from, to] of freeRows(room, x, width)) if (to - from >= height) return { x, y: slip ? from : from + (to - from - height) / 2, width, height };
  }
  return null;
}

/** Which sheet the window has room for, how large, and where it lies. */
export function placeDeed(room: DeedRoom): DeedPlace {
  const shapes: readonly DeedShape[] = room.mode === 'read' ? ['tall', 'wide'] : room.touch && Math.min(room.width, room.height) < 600 ? ['slip'] : ['tall', 'slip'];
  let small: DeedPlace | null = null;
  for (const shape of shapes) for (const density of densities(room)) {
    const zoom = density / room.dpr, sheet = shape === 'slip' ? Math.max(DEED_SLIP_LEAST, Math.min(DEED_SIZES.slip.width, Math.floor((room.width - 2 * GAP) / zoom))) : DEED_SIZES[shape].width;
    const width = sheet * zoom, height = DEED_SIZES[shape].height * zoom;
    if (width > room.width || height > room.height) continue;
    const box = room.mode === 'read' ? { x: (room.width - width) / 2, y: (room.height - height) / 2, width, height } : looking(room, shape, width, height);
    if (box === null) continue;
    if (zoom >= LEAST) return { shape, width: sheet, density, box };
    if (small === null || density > small.density) small = { shape, width: sheet, density, box };
  }
  if (small !== null) return small;
  // Nothing fits between the rest of the interface: over it then, at the top.
  const shape: DeedShape = room.mode === 'read' ? 'wide' : 'slip', density = Math.max(1, Math.floor(room.width * room.dpr / DEED_SIZES[shape].width)), zoom = density / room.dpr, { width, height } = DEED_SIZES[shape];
  return { shape, width, density, box: { x: (room.width - width * zoom) / 2, y: GAP, width: width * zoom, height: height * zoom } };
}
