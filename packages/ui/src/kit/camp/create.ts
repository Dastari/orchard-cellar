import { sameAppearance, settledAppearance } from '@orchard/sim/stored-appearance';
import { measureText } from './brush.js';
import { camp, pictureShape, wordmark, type Backdrop } from './choose.js';
import type { CampScreen } from './host.js';
import type { CampIcon } from './icons.js';
import { campShape, footRoom, levelLine, nameCheck, sideRoom, type CampLooksDeeds, type CampLooksModel, type CampLooksPart, type CampLooksTab, type CampNameCheck } from './model.js';
import { isLooksColour, LOOKS_PART_WORDS, openLooksTabs } from '../components/looks/choices.js';
import { lookColours } from '../components/looks/colours.js';
import { looksHeading, showLooksPart, type LooksBoard, type LooksFigurePart, type LooksRules } from '../components/looks/picker.js';
import { BENCH, beamButton, beamHeight, bench, blocked, button, dock, eyeButton, field, glass, heading, main, namePlate, notice, over, panel, portrait, quiet, ring, roundButton, say, swatch, tabs } from './parts.js';
import { cog } from './settings.js';
import { LOOK } from './tones.js';
import type { CampPress, CampUi } from './ui.js';

const PANEL = 372, GAP = 9;
const ICONS: Readonly<Record<CampLooksTab, CampIcon>> = { body: 'person', hair: 'hair', face: 'face', clothes: 'shirt' };
/** How high the choices of a part want to be in the wide panel. */
const HIGH: Readonly<Record<CampLooksPart, number>> = { skin: 233, hairKind: 233, hairColour: 30, eyes: 30, beard: 161, shirtKind: 62, pantsKind: 62, shoesKind: 62 };
const partsOf = (model: CampLooksModel): readonly CampLooksPart[] => { const all = openLooksTabs(model.choices); return (all.find(({ id }) => id === model.tab) ?? all[0])?.parts ?? []; };
const even = (value: number): number => Math.round(value / 2) * 2;
const down = (value: number): number => Math.floor(value / 2) * 2;
const counted = (model: CampLooksModel): string => `${[...model.name.snapshot().value].length} of 20`;

// ---------- what can be chosen ----------
/** How a tile looks at a figure: picture pixels to one of the figure's, and the row of the figure in its middle. */
const VIEWS: Readonly<Record<LooksFigurePart, readonly [readonly [number, number], readonly [number, number]]>> = {
  skin: [[5, 28], [3, 28]], hairKind: [[5, 28], [3, 28]], beard: [[5, 31], [4, 31]], shirtKind: [[5, 32.5], [4, 32.5]], pantsKind: [[5, 33.5], [4, 33.5]], shoesKind: [[6, 35], [4, 34.5]],
};
const RULES: LooksRules = { gap: GAP, most: 120, tall: 1.1, loose: 24, from: 'middle', colour: 52 };
/** The choices as the camp shows them: dark tiles, square colours. */
const board = (c: CampUi, model: CampLooksModel): LooksBoard => ({
  heading: (x, y, w, title, chosen) => { heading(c, x, y, w, title, chosen); },
  tile({ x, y, w, h }, part, { kind, word }, on, run) {
    const [scale, row] = VIEWS[part][Math.min(w, h) >= 74 ? 0 : 1];
    // a finger may also touch the room around a small tile
    const look = c.press({ id: `${part}-${kind}`, label: `${LOOKS_PART_WORDS[part]}: ${word}`, x: x - 4, y: y - 4, w: w + 8, h: h + 8, run });
    portrait(c, x, y, w, { ...model.looks, [part]: kind }, { on, h, scale, top: row - h / scale / 2 });
    if (on || look.focused || look.hovered) ring(c, x, y, w, h, look.focused);
  },
  colour: (place, part, { kind, word }, on, run) => (part === 'eyes' ? eyeButton : swatch)(c, { id: `${part}-${kind}`, label: `${LOOKS_PART_WORDS[part]}: ${word}`, ...place, run }, lookColours(part, kind, model.looks), on),
});
const tiles = (c: CampUi, x: number, y: number, w: number, h: number, part: CampLooksPart, model: CampLooksModel, deeds: CampLooksDeeds): void => { showLooksPart(board(c, model), { x, y, w, h }, part, model, RULES, deeds.pick); };
const tabRow = (c: CampUi, x: number, y: number, w: number, model: CampLooksModel, deeds: CampLooksDeeds, h: number): void => {
  const all = openLooksTabs(model.choices); tabs(c, x, y, w, all.map(({ id, label }) => ({ id: `tab-${id}`, label, icon: ICONS[id] })), Math.max(0, all.findIndex(({ id }) => id === model.tab)), n => deeds.tab(all[n]!.id), h);
};
/** One part of a tab on a phone, in whatever height is left. */
function choices(c: CampUi, x: number, y: number, w: number, h: number, model: CampLooksModel, deeds: CampLooksDeeds): void {
  const parts = partsOf(model), shown = parts.find(part => part === model.part) ?? parts[0];
  if (shown === undefined) return;
  let top = y;
  if (parts.length > 1) {
    const a = down((w - 8 * (parts.length - 1)) / parts.length);
    parts.forEach((part, n) => {
      const name = LOOKS_PART_WORDS[part], press: CampPress = { id: `part-${part}`, label: name, x: even(x + n * (w - a) / (parts.length - 1)), y: even(y), w: a, h: 44, run: () => deeds.part(part) };
      quiet(c, press, { words: name, see: .5, ...(shown === part && { line: LOOK.gold }) });
    });
    top += 54;
  }
  if (y + h - top >= 146) { looksHeading(board(c, model), x, top, w, shown, model, parts.length > 1 && model.tab === 'clothes' ? 'Colour' : undefined); top += 27; }
  tiles(c, x, top, w, y + h - top, shown, model, deeds);
}

// ---------- the parts every layout has ----------
const sceneOf = (model: CampLooksModel, front: { readonly dx: number; readonly dy: number; readonly r: number }) => ({ people: [{ looks: model.looks }], selected: 0, facing: model.facing, front });
/** Whoever stands in front can be turned by dragging. */
function figure(c: CampUi, { scene }: Backdrop, deeds: CampLooksDeeds, left: number, right: number, top: number, bottom: number): void {
  const spot = scene.spots[0];
  if (!spot) return;
  const y = even(Math.max(top, spot.top)), h = down(Math.min(bottom, spot.y) - y), w = down(Math.min(260, 2 * Math.min(spot.x - left, right - spot.x)));
  if (w > 20 && h > 20) c.press({ id: 'figure', label: 'Drag to turn', x: even(spot.x - w / 2), y, w, h, drag: steps => deeds.turn(steps), pointerOnly: true });
}
function save(c: CampUi, model: CampLooksModel, deeds: CampLooksDeeds, check: CampNameCheck, box: Pick<CampPress, 'x' | 'y' | 'w' | 'h'>): void {
  const label = model.change ? 'Save looks' : 'Create', press = { id: 'save', label, ...box };
  if (check.why === undefined) main(c, { ...press, run: deeds.save }, { icon: 'check' }); else blocked(c, press, check.why, 'check');
}
function name(c: CampUi, x: number, y: number, w: number, model: CampLooksModel, deeds: CampLooksDeeds, { note }: CampNameCheck): void {
  field(c, x, y, w, { id: 'name', label: 'Name', editor: model.name, hint: 'Name', note, bare: true, onSubmit: () => { if (checkOf(model).why === undefined) deeds.save(); } });
}
const troubled = (c: CampUi, x: number, y: number, w: number, model: CampLooksModel): void => { if (model.problem) notice(c, x, y, w, { says: 'refused', title: 'That did not work', text: model.problem }); };
const turner = (c: CampUi, deeds: CampLooksDeeds, side: 'left' | 'right', x: number, y: number, small: boolean): void => {
  const press = { id: `turn-${side}`, label: side === 'left' ? 'Turn left' : 'Turn right', x: even(x), y: even(y), run: () => deeds.turn(side === 'left' ? -1 : 1) }, symbol = side === 'left' ? 'spinLeft' : 'spinRight';
  if (small) quiet(c, { ...press, w: 44, h: 44 }, { icon: symbol, see: .8 }); else roundButton(c, { ...press, d: 44 }, symbol);
};
/** Changing looks needs no name, only the server. */
export const checkOf = (model: CampLooksModel): CampNameCheck => model.change ? model.away || model.busy ? nameCheck('Name', model) : { note: ['good', ''] } : nameCheck(model.name.snapshot().value, model);

// ---------- a wide window ----------
function desk(c: CampUi, back: Backdrop, model: CampLooksModel, deeds: CampLooksDeeds, check: CampNameCheck): void {
  const m = even(c.width / 2), benchTop = c.height - BENCH, B = beamHeight(c), x = even(c.width - PANEL - 12), y = 92, W = PANEL - 30;
  camp(c, back, sceneOf(model, { dx: 0, dy: -27, r: 8 }));
  wordmark(c, back.pictures, 14, 4); over(c, 22, 69, model.change ? 'Change looks' : 'New character', { face: 'title', colour: LOOK.title });
  troubled(c, 22, 92, 268, model);
  cog(c, back, c.width - 60, 14);
  figure(c, back, deeds, 0, x - 8, 60, benchTop - 118);
  const parts = partsOf(model), tall = parts.reduce((sum, part) => sum + 27 + HIGH[part] + 12, -12), room = benchTop - 12 - y - B - 72, high = Math.min(tall, room);
  const less = (tall - high) / Math.max(1, parts.filter(part => !isLooksColour(part)).length);
  const f = panel(c, x, y, PANEL, B + 10 + 40 + 12 + high + 14, { title: 'Looks', beam: (right, top) => beamButton(c, right, top, { id: 'random', label: 'Random looks', run: deeds.random }, 'Random', 'dice', { after: true }) });
  tabRow(c, f.x, even(f.y - 6), W, model, deeds, 40);
  let top = f.y + 46;
  for (const part of parts) {
    const wanted = HIGH[part], tileHigh = isLooksColour(part) ? wanted : wanted - less, Y = Math.round(top);
    looksHeading(board(c, model), f.x, Y, W, part, model); tiles(c, f.x, Y + 27, W, tileHigh, part, model, deeds);
    top += 27 + tileHigh + 12;
  }
  if (model.change) {
    const plate = namePlate(c, m, benchTop - 60, model.change.name, levelLine(model.change));
    turner(c, deeds, 'left', plate.x - 56, benchTop - 58, false); turner(c, deeds, 'right', plate.x + plate.w + 12, benchTop - 58, false);
  } else {
    const w = 330, X = m - w / 2, Y = benchTop - 116;
    glass(c, X, Y, w, 108); say(c, X + 12, Y + 11, 'Name', { face: 'bold', colour: LOOK.gold }); say(c, X + w - 11, Y + 11, counted(model), { colour: LOOK.muted, align: 'right' });
    name(c, X + 13, Y + 32, w - 26, model, deeds, check);
    turner(c, deeds, 'left', X - 56, Y + 32, false); turner(c, deeds, 'right', X + w + 12, Y + 32, false);
  }
  const b = bench(c), by = even(b.mid - 21), right = c.width - 16;
  button(c, { id: 'back', label: 'Back', x: 16, y: by, w: 116, h: 44, run: deeds.back }, { icon: 'left' });
  if (model.change) button(c, { id: 'undo', label: 'Undo all', x: 140, y: by, w: 164, h: 44, disabled: !changed(model), run: deeds.undo }, { icon: 'turn' });
  save(c, model, deeds, check, { x: m - 132, y: even(b.mid - 26), w: 264, h: 52 });
  if (model.settings) button(c, { id: 'settings', label: 'Settings', x: right - 116, y: by, w: 116, h: 44, run: deeds.settings }, { icon: 'gear' });
}
const changed = ({ change, looks }: CampLooksModel): boolean => change !== undefined && !sameAppearance(settledAppearance(change.looks), settledAppearance(looks));

// ---------- a phone held upright ----------
function upright(c: CampUi, back: Backdrop, model: CampLooksModel, deeds: CampLooksDeeds, check: CampNameCheck): void {
  const w = down(Math.min(c.width - 32, 440)), x = even((c.width - w) / 2), top = c.height >= 760 ? 48 : 12, mid = c.width / 2, enter = even(c.height - footRoom(c) - 56);
  const under = top + (model.change ? 44 : 52 + 86);
  // the camp keeps as much as it needs, the choices get the rest; while the letters are open only the name counts
  let dockTop = Math.max(enter - 342, Math.min(under + 130, enter - 82 - 116)), room = enter - 12 - (dockTop + 72);
  if (c.view.writing === true && enter - 82 - under - 130 < 100) { room = 0; dockTop = enter - 16; }
  const tall = dockTop - under;
  camp(c, back, sceneOf(model, { dx: 0, dy: 0, r: model.change ? (tall > 300 ? 7 : tall > 230 ? 5 : 4) : tall > 205 ? 5 : tall > 160 ? 4 : 3 }), dockTop);
  figure(c, back, deeds, 62, c.width - 62, under + 4, dockTop - 4);
  quiet(c, { id: 'back', label: 'Back', x, y: top, w: 44, h: 44, run: deeds.back }, { icon: 'chevronLeft', see: .8 });
  over(c, mid, top + (model.change ? 7 : 16), model.change ? 'Change looks' : 'New character', { face: 'title', colour: LOOK.title, align: 'center' });
  if (model.change) over(c, mid, top + 30, `${model.change.name}, level ${model.change.level}`, { face: 'text', align: 'center' });
  quiet(c, { id: 'random', label: 'Random looks', x: x + w - 44, y: top, w: 44, h: 44, run: deeds.random }, { icon: 'dice', see: .8 });
  if (!model.change) {
    const y = top + 52; glass(c, x, y, w, 86); name(c, x + 12, y + 10, w - 24, model, deeds, check);
    say(c, x + w - 24, y + 28, counted(model), { face: 'small', colour: LOOK.muted, align: 'right' });
  }
  if (dockTop - under >= 112) cog(c, back, x + w - 44, under + 8);
  troubled(c, x, under + 8, back.settings ? w - 52 : w, model);
  turner(c, deeds, 'left', x, dockTop - 58, true); turner(c, deeds, 'right', x + w - 44, dockTop - 58, true);
  dock(c, dockTop);
  if (room > 0) { tabRow(c, x, even(dockTop + 14), w, model, deeds, 44); choices(c, x, dockTop + 72, w, room, model, deeds); }
  save(c, model, deeds, check, { x, y: enter, w, h: 56 });
}

// ---------- a phone lying down ----------
function flat(c: CampUi, back: Backdrop, model: CampLooksModel, deeds: CampLooksDeeds, check: CampNameCheck): void {
  const edge = even(sideRoom(c)), pw = down(Math.min(397, c.width - edge * 2 - 250)), px = even(c.width - edge - pw), short = c.view.writing === true && c.height < 300 && !model.change;
  const h = down(Math.min(362, c.height - 20)), py = even((c.height - h) / 2), left = edge, right = px - 12, wide = right - left;
  const corner = py >= 62;
  camp(c, back, sceneOf(model, { dx: -26, dy: pictureShape(c) === 'desk' ? -58 : -40, r: c.height >= 370 ? 6 : c.height >= 320 ? 5 : 4 }));
  figure(c, back, deeds, left, right, 62, c.height - 100);
  quiet(c, { id: 'back', label: 'Back', x: left, y: py, w: 44, h: 44, run: deeds.back }, { icon: 'chevronLeft', see: .8 });
  over(c, left + 56, py + 16, model.change ? 'Change looks' : 'New character', { face: 'title', colour: LOOK.title });
  if (short) {
    // the letters of a lying phone leave one strip: the name and the way on
    glass(c, left, py + 52, wide, 82); name(c, left + 12, py + 62, wide - 24, model, deeds, check);
    save(c, model, deeds, check, { x: px, y: py + 62, w: pw, h: 52 }); cog(c, back, right - 44, py);
    return;
  }
  quiet(c, { id: 'random', label: 'Random looks', x: right - 44, y: py, w: 44, h: 44, run: deeds.random }, { icon: 'dice', see: .8 });
  if (corner) cog(c, back, c.width - edge - 44, 14); else cog(c, back, right - 44, py + 52);
  troubled(c, left, py + 52, back.settings && !corner ? wide - 52 : wide, model);
  const inline = wide >= 300, foot = py + h, gw = down(Math.min(330, inline ? wide - 112 : wide)), gx = even(left + (wide - gw) / 2);
  if (model.change) {
    const plate = namePlate(c, left + wide / 2, foot - 56, model.change.name, levelLine(model.change));
    turner(c, deeds, 'left', Math.max(left, plate.x - 52), foot - 54, true); turner(c, deeds, 'right', Math.min(right - 44, plate.x + plate.w + 8), foot - 54, true);
  } else {
    const y = foot - 82, turn = inline ? y + 8 : y - 52;
    glass(c, gx, y, gw, 82); name(c, gx + 12, y + 8, gw - 24, model, deeds, check);
    if (measureText(check.note[1]) + measureText(counted(model), 'small') < gw - 58) say(c, gx + gw - 14, y + 65, counted(model), { face: 'small', colour: LOOK.muted, align: 'right' });
    turner(c, deeds, 'left', inline ? gx - 56 : left, turn, true); turner(c, deeds, 'right', inline ? gx + gw + 12 : right - 44, turn, true);
  }
  glass(c, px, py, pw, h); tabRow(c, px + 12, even(py + 4), down(pw - 24), model, deeds, 44);
  const enter = even(py + h - 64); choices(c, px + 14, py + 62, pw - 28, enter - 10 - py - 62, model, deeds); save(c, model, deeds, check, { x: px + 12, y: enter, w: down(pw - 24), h: 52 });
}

/** Make somebody new, or change the looks of somebody who is there. */
export function createScreen(back: Backdrop, model: CampLooksModel, deeds: CampLooksDeeds): CampScreen {
  const draw = (c: CampUi): void => { const shape = campShape(c.width, c.height); (shape === 'desk' ? desk : shape === 'upright' ? upright : flat)(c, back, model, deeds, checkOf(model)); };
  return {
    name: model.change ? 'looks' : 'create', layers: [draw], first: model.change ? `hairKind-${model.looks.hairKind}` : 'name', ...(!model.change && { write: 'name' }),
    escape: () => { deeds.back(); return true; },
    key: key => { if (key !== 'Enter' || checkOf(model).why !== undefined) return false; deeds.save(); return true; },
  };
}
