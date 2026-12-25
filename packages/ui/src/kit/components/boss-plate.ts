import type { UiRect } from '../../geometry.js';
import { measurePixelText } from '../../pixel-ui.js';
import type { UiKitArt } from './art.js';
import { disc, ring } from './unit-frame.js';
import { clipDisc, fill, paintUiUnitBar, paintUiUnitNumber, paintUiUnitWords, uiPixelGrid } from './unit-frame-parts.js';

/**
 * The plate of a great foe, at the head of the window while one fights it. It belongs to the medallions of `unit-frame.ts`:
 * the same thorned rim as a guardian's, but in the middle of its bar, because this fight is everybody's. Notches in the bar
 * say where its phases begin; the stones under them go out as they pass.
 */
export interface UiBossPlateModel {
  readonly name: string;
  /** What the phase is called. */
  readonly phase: string;
  /** The Health at which each phase begins, in permille; the first is 1000. */
  readonly begins: readonly number[];
  readonly index: number;
  readonly now: number;
  readonly full: number;
  /** The share the last blows took, still shown pale. */
  readonly lost?: number;
  /** It stands open and takes more: 1 when it begins, 0 when it is over. */
  readonly open?: number;
  /** It changes and cannot be hit. */
  readonly changing?: boolean;
}
export type UiBossFace = (context: CanvasRenderingContext2D, bounds: UiRect) => void;
export const UI_BOSS_PLATE = { height: 54, small: 40, most: 292, least: 168 } as const;
const INK = '#120810', GOLD = ['#ffe27a', '#c88a1e', '#6a3c12'] as const;

/** Where it lies in a window: in the middle at the top, between what stands left and right of it. */
export function uiBossPlateRect(width: number, left: number, right: number, small: boolean): UiRect {
  const room = Math.max(0, right - left), wide = Math.min(UI_BOSS_PLATE.most, Math.max(Math.min(UI_BOSS_PLATE.least, room), room - 16)), middle = Math.max(left + wide / 2, Math.min(right - wide / 2, width / 2));
  return { x: Math.round(middle - wide / 2), y: 5, width: Math.round(wide), height: small ? UI_BOSS_PLATE.small : UI_BOSS_PLATE.height };
}

export function paintUiBossPlate(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, model: UiBossPlateModel, face: UiBossFace): void {
  uiPixelGrid(context);
  const small = r.height < UI_BOSS_PLATE.height, radius = small ? 15 : 20, cx = r.x + radius + 4, cy = r.y + r.height / 2 - 1, left = cx + radius - 3, bar = { x: left, y: r.y + (small ? 13 : 18), width: r.x + r.width - left, height: small ? 11 : 14 };
  const share = Math.max(0, Math.min(1, model.now / Math.max(1, model.full))), open = Math.max(0, Math.min(1, model.open ?? 0));
  paintUiUnitWords(context, art, model.name, left + 7, r.y + (small ? 3 : 7), bar.width - 10, { font: 'bold', color: GOLD[0] });
  // The rail the bar lies in: a line of gold over it and two thorns at the far end.
  const end = bar.x + bar.width;
  fill(context, bar.x, bar.y - 1.5, bar.width - 2, 1, INK); fill(context, bar.x, bar.y - 1, bar.width - 3, .5, GOLD[1]);
  for (const way of [-1, 1]) for (let step = 0; step < 6; step += .5) { const half = 1.75 - step / 6 * 1.5, y = bar.y + bar.height / 2 + way * (bar.height / 2 - 1 + step * .55); disc(context, end - 3 + step, y, half + .5, INK); disc(context, end - 3 + step, y, Math.max(.5, half - .25), way < 0 ? GOLD[0] : GOLD[1]); }
  paintUiUnitBar(context, bar, share, 'health', { lost: model.lost ?? 0, lit: open > 0 ? 1 : 0, point: small ? 4 : 5 });
  if (model.changing) { context.save(); context.globalAlpha *= .45; fill(context, bar.x + 1, bar.y + 1, Math.max(0, (bar.width - 6) * share), bar.height - 2, '#c9d6ea'); context.restore(); }
  // Notches where the phases begin, and a stone under each that is still to come.
  const inner = bar.width - 2;
  model.begins.forEach((begins, index) => {
    if (index === 0) return;
    const x = Math.round((bar.x + 1 + inner * begins / 1_000) * 2) / 2, passed = index <= model.index;
    fill(context, x - 1, bar.y, 2, bar.height, INK); fill(context, x - .5, bar.y + 1, 1, bar.height - 2, passed ? '#5a3a30' : GOLD[0]);
    const y = bar.y + bar.height + 2.5;
    for (let row = -3; row <= 3; row += .5) { const half = 3 - Math.abs(row); fill(context, x - half - .5, y + row, half * 2 + 1, .5, INK); }
    for (let row = -2; row <= 2; row += .5) { const half = 2 - Math.abs(row); if (half > 0) fill(context, x - half, y + row, half * 2, .5, passed ? '#3a2430' : row < 0 ? '#ffd0a0' : '#e8404a'); }
  });
  paintUiUnitNumber(context, art, bar, model.changing ? 'Cannot be hurt' : `${Math.ceil(model.now)} / ${Math.round(model.full)}`, { font: 'body', color: '#fffaf0' });
  const words = open > 0 ? 'Open: strike now' : model.phase, y = bar.y + bar.height + (small ? 3 : 4);
  paintUiUnitWords(context, art, words, left + 7, y, Math.min(bar.width - 10, measurePixelText(words, 1, 'body') + 4), { color: open > 0 ? '#ffe27a' : '#ffe8c4' });
  if (open > 0) { const wide = Math.min(60, bar.width / 3); fill(context, left + 7, y + 9, wide, 2, INK); fill(context, left + 7.5, y + 9.5, Math.max(0, (wide - 1) * open), 1, GOLD[0]); }
  // The medallion, over the near end of the bar.
  for (let index = 0; index < 16; index += 1) {
    const angle = Math.PI * 2 * (index + .5) / 16, long = index % 4 === 1 || index % 4 === 2 ? 5 : 3, dx = Math.cos(angle), dy = Math.sin(angle);
    for (let step = 0; step < long; step += .5) disc(context, cx + dx * (radius - .5 + step), cy + dy * (radius - .5 + step), 2.5 - step / long * 1.5, INK);
    for (let step = 0; step < long - .5; step += .5) disc(context, cx + dx * (radius - .5 + step), cy + dy * (radius - .5 + step), Math.max(.5, 1.5 - step / long * 1.3), dx + dy < 0 ? GOLD[0] : GOLD[1]);
  }
  disc(context, cx, cy, radius, INK);
  ring(context, cx, cy, radius - 3.5, radius - 1, (_turn, x, y) => x + y < -radius * .5 ? GOLD[0] : x + y > radius * .7 ? GOLD[2] : GOLD[1]);
  const hole = radius - 4;
  disc(context, cx, cy, hole + .5, INK);
  context.save(); clipDisc(context, cx, cy, hole);
  face(context, { x: cx - hole - .5, y: cy - hole - .5, width: hole * 2 + 1, height: hole * 2 + 1 });
  if (open > 0) { context.globalAlpha *= .18 * open; fill(context, cx - hole, cy - hole, hole * 2, hole * 2, '#ffe27a'); }
  context.restore();
}
