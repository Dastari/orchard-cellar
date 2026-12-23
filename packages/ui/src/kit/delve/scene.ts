import { delveSheetLayers, type DelveSheet } from './pictures.js';
import { INK } from './brush.js';
import type { DelveAct } from './pieces.js';
import type { DelveForm, DelveUi } from './ui.js';

export type DelvePlace = `hall-${DelveAct}` | `stall-${DelveAct}` | 'shaft-night' | 'shaft-dawn' | 'shaft-grey';
/** The window each picture was composed for; the pictures are larger, so that most windows are filled. */
const COMPOSED = { desk: [1280, 720], upright: [390, 844], flat: [844, 390] } as const;
const PAINTED = { desk: [1920, 1200], upright: [430, 932], flat: [932, 430] } as const;
/** A little stretching is not seen; more than this takes the great picture instead. */
const STRETCH = 1.2;

export function placeForm({ width, height, form }: { readonly width: number; readonly height: number; readonly form: DelveForm }): DelveForm {
  const [w, h] = PAINTED[form];
  return form === 'desk' || Math.max(width / w, height / h) <= STRETCH ? form : 'desk';
}
export const placeSheet = (place: DelvePlace, view: { readonly width: number; readonly height: number; readonly form: DelveForm }): DelveSheet => `${place}-${placeForm(view)}`;
/** Where a point of the composed window lies now. */
export interface Placed { readonly zoom: number; x(u: number): number; y(v: number): number }

/** Fills the window with a place. `up`: a low window sees the picture this much further down. */
export function backdrop(c: DelveUi, place: DelvePlace, up = 0): Placed {
  const form = placeForm(c), sheet = `${place}-${form}` as DelveSheet, [pw, ph] = PAINTED[form], [cw, ch] = COMPOSED[form], { width: W, height: H } = c;
  const zoom = Math.max(1, W / pw, (H + up) / ph), left = form === 'flat' && !place.startsWith('hall'), top = form !== 'desk';
  const x = left ? 0 : Math.round((W - pw * zoom) / 2), y = top ? 0 : Math.round(up > 0 ? -(ph - ch) / 2 * zoom - up : (H - ph * zoom) / 2);
  c.fill(0, 0, W, H, INK);
  c.painting(sheet, 'back', x, y, zoom);
  if (form === 'upright' && place.startsWith('stall')) c.painting(sheet, 'counter', x, y + delveSheetLayers(sheet)['back']![3] * zoom, zoom);
  const spareX = left ? 0 : (pw - cw) / 2, spareY = top ? 0 : (ph - ch) / 2;
  return { zoom, x: u => x + (u + spareX) * zoom, y: v => y + (v + spareY) * zoom };
}
/** The middle of every room in the drawing of the shaft, in its own units. */
export const ROOMS: readonly (readonly [number, number])[] = Array.from({ length: 12 }, (_, n) => {
  const [x, y] = ([[-52, 15], [50, 31], [-50, 49], [0, 79]] as const)[n % 4]!;
  return [x, 26 + Math.floor(n / 4) * 98 + y] as const;
});
const VIEWS = { desk: { zoom: 1.7, left: 229 - 640 / 1.7, top: 162 - 360 / 1.7 }, upright: { zoom: 1, left: 24 - 195, top: 158 - 210 }, flat: { zoom: .93, left: 304 - 422 / .93, top: 158 - 195 / .93 } } as const;
/** A point of the shaft, given in its own units, in the window. */
export function inShaft(form: DelveForm, placed: Placed, x: number, y: number): readonly [number, number] {
  const view = VIEWS[form];
  return [placed.x((x - view.left) * view.zoom), placed.y((y - view.top) * view.zoom)];
}
/** Lights the rooms of the grey shaft that were won, and the one the run ended in. */
export function litRooms(c: DelveUi, placed: Placed, won: number, here: number): void {
  const form = placeForm(c), sheet = `shaft-grey-${form}` as DelveSheet, layers = delveSheetLayers(sheet), [pw, ph] = PAINTED[form], [cw, ch] = COMPOSED[form];
  const left = placed.x(form === 'flat' ? 0 : -(pw - cw) / 2), top = placed.y(form === 'desk' ? -(ph - ch) / 2 : 0), before = c.context.globalCompositeOperation;
  for (const kind of ['glow', 'room'] as const) {
    // the light of two rooms meets in the rock: the brighter one stays
    if (kind === 'glow') c.context.globalCompositeOperation = 'lighten';
    for (let room = 1; room <= 12; room += 1) {
      const name = room === here ? `here${room}${kind}` : room <= won ? `won${room}${kind}` : null, layer = name === null ? undefined : layers[name];
      if (name !== null && layer !== undefined) c.painting(sheet, name, left + layer[4]! * placed.zoom, top + layer[5]! * placed.zoom, placed.zoom);
    }
    c.context.globalCompositeOperation = before;
  }
}
