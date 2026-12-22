import { normalizeCharacterName } from '@orchard/sim/character-name';
import type { CanvasTextEditor } from '../runtime/text-editor.js';
import { fitText, measureText, wrapText } from './brush.js';
import { purseWords } from './choose.js';
import type { CampScreen } from './host.js';
import type { CampIcon } from './icons.js';
import { levelLine, nameCheck, type CampCharacter, type CampNameCheck, type CampNameState } from './model.js';
import { beamHeight, blocked, button, field, icon, panel, portrait, say, sprite } from './parts.js';
import { cut, mix, plate, type Colour } from './shapes.js';
import { LOOK, SAYS } from './tones.js';
import type { CampPress, CampUi } from './ui.js';

/** Boxes over the screen they were opened from, which stays in sight behind a dark veil. */
const even = (value: number): number => Math.round(value / 2) * 2;
const down = (value: number): number => Math.floor(value / 2) * 2;
const veiled = (under: CampScreen, box: (c: CampUi) => void): CampScreen['layers'] => [under.layers[0]!, c => { c.veil(0, 0, c.width, c.height, LOOK.veil, .62); box(c); }];

// ---------- another name ----------
export interface CampRenameModel extends CampNameState { readonly character: CampCharacter; readonly name: CanvasTextEditor; readonly problem?: string }
export interface CampBoxDeeds { go(): void; cancel(): void }
export function renameCheck(model: CampRenameModel): CampNameCheck {
  const value = model.name.snapshot().value, check = nameCheck(value, model);
  if (check.why === undefined && normalizeCharacterName(value) === model.character.name) return { note: ['hint', 'That is the name now'], why: 'Write another name' };
  return check.why === undefined && model.problem ? { note: ['bad', model.problem] } : check;
}
export function renameScreen(under: CampScreen, model: CampRenameModel, deeds: CampBoxDeeds): CampScreen {
  // the name changes under the same screen, so it is looked at each time
  const good = (): boolean => renameCheck(model).why === undefined;
  const box = (c: CampUi): void => {
    const check = renameCheck(model), can = check.why === undefined;
    const B = beamHeight(c), row = c.height < 200 + B, w = down(Math.min(row ? 620 : 400, c.width - 16)), long = c.height >= 236 + B, h = row ? B + 104 : B + (long ? 210 : 186);
    const x = even((c.width - w) / 2), y = even(row ? Math.max(4, (c.height - h) / 2) : c.width < 640 ? Math.min(96, Math.max(8, (c.height - h) / 2)) : (c.height - h) * .44), f = panel(c, x, y, w, h, { title: `Rename ${model.character.name}`, see: .97 });
    const wide = row ? f.w - 268 : f.w, goW = 128, count = `${[...model.name.snapshot().value].length} of 20`;
    say(c, f.x, f.y + 4, 'New name', { face: 'bold', colour: LOOK.gold }); say(c, f.x + wide, f.y + 4, count, { colour: LOOK.muted, align: 'right' });
    field(c, even(f.x) + 1, f.y + 24, wide - 2, { id: 'name', label: 'New name', editor: model.name, hint: model.character.name, note: check.note, bare: true, onSubmit: () => { if (good()) deeds.go(); } });
    if (!row && long) say(c, f.x, f.y + 106, 'Level, bag and clothes stay as they are.', { colour: LOOK.muted });
    const by = even(row ? f.y + 24 : y + h - 60), right = even(f.x + f.w), narrow = !row && c.width < 440, half = down((f.w - 8) / 2), cw = narrow ? half : 116, gw = narrow ? half : goW;
    button(c, { id: 'cancel', label: 'Cancel', x: right - gw - 8 - cw, y: by, w: cw, h: 44, run: deeds.cancel });
    const go: CampPress = { id: 'go-box', label: 'Rename', x: right - gw, y: by, w: gw, h: 44, run: deeds.go };
    if (can) button(c, go, { icon: 'pencil', tone: 'green' }); else blocked(c, go, shortWhy(check.why!, gw), undefined);
  };
  return { name: 'rename', layers: veiled(under, box), write: 'name', first: 'name', escape: () => { deeds.cancel(); return true; }, key: key => { if (key !== 'Enter' || !good()) return false; deeds.go(); return true; } };
}
const shortWhy = (why: string, w: number): string => measureText(why, 'small') <= w - 16 ? why : 'Look at the name';

// ---------- the letter that asks once more ----------
const PAPER = { text: '#3f2832', muted: '#7a4632', good: '#22593e', bad: '#9e2835', title: '#5a1a24' } as const;
const STRIPES = ['#c4404a', '#f7e6c4', '#3d78a8', '#f7e6c4'] as const;
/** A sheet on its striped envelope, with the title on a tag and a wax seal to close it. */
function letter(c: CampUi, x: number, y: number, w: number, h: number, title: string, close: () => void): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } {
  c.pixels('letter', x, y, w, h, (() => {
    const envelope = plate(w, h, cut(3)), sheet = plate(w - 20, h - 20, cut(3));
    return (i, j) => {
      const s = sheet(i - 10, j - 9);
      if (s) return s.d === 0 ? (s.l > 0 ? '#c08a5c' : '#8c5638') : s.d === 1 ? (s.l > 0 ? '#ffffff' : '#d8b483') : s.d === 2 ? '#fdeed0' : s.d === 6 ? '#ecd2a4' : '#fcecca';
      const e = envelope(i, j);
      return !e ? null : e.d === 0 ? '#2a0f18' : e.d === 1 ? (e.l > 0 ? '#fff6dc' : '#c9a77c') : e.d >= 8 ? '#c9a077' : STRIPES[Math.floor(((i + j) % 24 + 24) % 24 / 6)]!;
    };
  })());
  const tw = even(measureText(title, 'title') + 40), tx = Math.round(x + (w - tw) / 2), ty = y - 9;
  c.pixels('letter-tag', tx, ty, tw, 34, (() => { const P = plate(tw, 34, cut(8)); return (i, j) => { const r = P(i, j), q = Math.hypot(Math.min(i, tw - 1 - i) - 9.5, j - 16); return !r ? null : q < 3.4 ? (q < 1.9 ? '#a8303c' : '#5e1226') : r.d === 0 ? '#5a3026' : r.d === 1 ? (r.l > 0 ? '#ffffff' : '#b9875a') : r.d === 2 && r.l < 0 ? '#e0bd86' : '#f7dfb0'; }; })());
  say(c, tx + 20, ty + 10, title, { face: 'title', colour: PAPER.title });
  const sx = x + w - 34, sy = y - 6, look = c.press({ id: 'close', label: 'Close', x: even(sx - 6), y: even(sy - 6), w: 44, h: 44, run: close }), hot = look.hovered || look.focused;
  const [o, d, s, f, l] = hot ? ['#3c0a1c', '#8c1c2e', '#b42a38', '#dc4644', '#ff8a72'] : ['#34081a', '#701428', '#94202f', '#b8303a', '#e25a50'];
  c.pixels(`seal:${hot}:${look.focused}`, sx, sy, 32, 32, (i, j) => {
    const X = i + .5 - 16, Y = j + .5 - 16, a = Math.atan2(Y, X), edge = 14.4 + 1.1 * Math.sin(a * 5 + .6) + .7 * Math.sin(a * 3 + 2) - Math.hypot(X, Y);
    return edge < 0 ? null : edge < 1 ? (look.focused ? '#ffffff' : o) : edge < 2.6 ? (X + Y < 0 ? l : d) : Math.abs(edge - 5.4) < .7 ? (X + Y < 0 ? d : l) : edge > 6 ? f : s;
  });
  icon(c, sx + 6, sy + 6, 'cross', '#ffe8d8', '#ffe8d8');
  return { x: x + 18, y: y + 17, w: w - 36, h: h - 36 };
}
function card(c: CampUi, x: number, y: number, w: number, h: number, edge: Colour): void {
  c.pixels(`card:${edge}`, x, y, w, h, (() => { const P = plate(w, h, cut(4)), face = mix('#f8e3ba', '#c08a5c', .2); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? edge : r.d === 1 && r.l > 0 ? '#dcb98c' : face; }; })());
}
export interface CampDeleteModel { readonly character: CampCharacter; readonly typed: CanvasTextEditor; readonly farm?: string; readonly busy?: boolean; readonly away?: boolean; readonly problem?: string }
/** The name has to be written as it is; capitals do not matter. */
export const nameTyped = ({ character, typed }: Pick<CampDeleteModel, 'character' | 'typed'>): boolean => typed.snapshot().value.trim().replace(/\s+/gu, ' ').toLowerCase() === character.name.toLowerCase();
const deleteWhy = (model: CampDeleteModel): string | undefined => model.away ? 'No answer yet' : model.busy ? 'One moment' : nameTyped(model) ? undefined : 'Type the name';

interface Row { readonly h: number; readonly draw: (y: number) => void }
export function deleteScreen(under: CampScreen, model: CampDeleteModel, deeds: CampBoxDeeds): CampScreen {
  const { character, typed } = model, { name } = character;
  const box = (c: CampUi): void => {
    const why = deleteWhy(model);
    const phone = c.width < 560, w = down(Math.min(528, c.width - (phone ? 22 : 32))), x = even((c.width - w) / 2), m = phone ? 6 : 14, X = x + 18 + m, W = down(w - 36 - 2 * m);
    const s = phone ? 56 : 56, head: Row = { h: s + 12, draw: y => { portrait(c, X, y, s, character.looks, { top: 13.5 }); say(c, X + s + 14, y + 9, name, { face: 'title', colour: PAPER.text }); say(c, X + s + 14, y + 33, `${levelLine(character)}${character.where && !phone ? `, ${character.where}` : ''}`, { colour: PAPER.muted }); } };
    const lost: readonly (readonly [string, string])[] = [['item_cf_backpack', 'The bag and all in it'], ['icon_gear_hearth_common_head', 'Clothes and gear'], ['icon_skill_combat_root', 'Level and skills'], ...(character.sheet ? [['icon_cf_coin_gold', `Purse of ${purseWords(character.sheet.purse)}`] as const] : [])];
    const kept: readonly (readonly [CampIcon, string])[] = [['barn', model.farm ? `The farm, ${model.farm.replace(/^Farm: /u, '')}` : 'The farm'], ['box', 'All chests on it'], ['person', 'Your other characters']];
    const losing = (x0: number, y: number, wide: number, h: number, step: number): void => { card(c, x0, y, wide, h, '#c4404a'); say(c, x0 + 12, y + 11, `${fitText(name, wide - 30 - measureText(' loses', 'bold'), 'bold')} loses`, { face: 'bold', colour: PAPER.bad }); lost.forEach(([picture, words], n) => { sprite(c, x0 + 10, y + 28 + n * step, picture); say(c, x0 + 50, y + 39 + n * step, words, { colour: PAPER.text }); }); };
    const keeping = (x0: number, y: number, wide: number, h: number, step: number): void => { card(c, x0, y, wide, h, '#2f8a4a'); say(c, x0 + 12, y + 11, 'You keep', { face: 'bold', colour: PAPER.good }); kept.forEach(([picture, words], n) => { const q = y + 33 + n * step; icon(c, x0 + 14, q, picture, PAPER.good, PAPER.good); say(c, x0 + 44, q + 5, fitText(words, wide - 52), { colour: PAPER.text }); }); };
    const step = phone ? 32 : 34, ch = 34 + lost.length * step, half = (W - 12) / 2;
    const cards: Row = phone ? { h: ch + 8 + 112 + 12, draw: y => { losing(X, y, W, ch, step); keeping(X, y + ch + 8, W, 112, 26); } } : { h: ch + 12, draw: y => { losing(X, y, half, ch, step); keeping(X + half + 12, y, half, ch, step); } };
    const again = wrapText(`You can bring ${name} back for 30 days. Then ${name} is gone for good.`, W - 56), think: Row = { h: Math.max(44, again.length * 18 + 28) + 12, draw: y => {
      const h = Math.max(44, again.length * 18 + 28), t = SAYS.waiting;
      c.pixels('paper-notice', X, y, W, h, (() => { const P = plate(W, h, cut(4)); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? '#13525e' : r.d === 1 ? (r.l > 0 ? t.f : t.m) : i < 33 ? t.f : i === 33 ? '#13525e' : '#c2dcd2'; }; })());
      icon(c, X + 8, y + Math.round((h - 20) / 2), 'hourglass', '#ffffff', '#cfe8ea'); say(c, X + 43, y + 10, '30 days to think again', { face: 'bold', colour: '#13525e' }); again.forEach((line, n) => say(c, X + 43, y + 28 + n * 18, line, { colour: PAPER.text }));
    } };
    const brief: Row = { h: 62, draw: y => { say(c, X, y, 'Lost: bag, clothes, level, purse', { colour: PAPER.bad }); say(c, X, y + 18, 'Kept: the farm, all chests on it', { colour: PAPER.good }); say(c, X, y + 36, `${fitText(name, W - 180)} can come back for 30 days`, { colour: PAPER.text }); } };
    const trouble: readonly Row[] = model.problem ? [{ h: wrapText(model.problem, W).length * 18 + 6, draw: y => wrapText(model.problem!, W).forEach((line, n) => say(c, X, y + n * 18, line, { colour: PAPER.bad })) }] : [];
    // one row when it is wide enough, else the buttons under the field; then both get half of it
    const together = W >= 440, gw = together ? 132 : down((W - 8) / 2), kw = together ? 122 : W - 8 - gw, fw = together ? W - gw - kw - 20 : W, keep = label(`Keep ${name}`, 'Keep', kw), remove = label(`Delete ${name}`, 'Delete', gw);
    const confirm: Row = { h: (together ? 68 : 120), draw: y => {
      say(c, X, y, `Type ${name} to confirm`, { face: 'bold', colour: PAPER.text });
      field(c, X, y + 20, fw, { id: 'name', label: `Type ${name} to confirm`, editor: typed, bare: true, onSubmit: () => { if (deleteWhy(model) === undefined) deeds.go(); } });
      const by = even(y + (together ? 20 : 72)), right = even(X + W), go: CampPress = { id: 'go-box', label: remove, x: right - gw, y: by, w: gw, h: 44, run: deeds.go };
      button(c, { id: 'cancel', label: keep, x: right - gw - 8 - kw, y: by, w: kw, h: 44, run: deeds.cancel });
      if (why === undefined) button(c, go, { tone: 'red' }); else blocked(c, go, why);
    } };
    const room = c.height - 24, sizeOf = (rows: readonly Row[]) => rows.reduce((sum, { h }) => sum + h, 0) + (phone ? 20 : 18) + 32;
    const options: readonly (readonly Row[])[] = [[head, cards, think, ...trouble, confirm], [head, cards, ...trouble, confirm], [head, brief, ...trouble, confirm], [brief, ...trouble, confirm], [...trouble, confirm]];
    const rows = options.find(list => sizeOf(list) <= room) ?? options.at(-1)!, h = down(sizeOf(rows)), y = even(Math.max(12, phone && c.height >= 760 ? Math.min(72, (c.height - h) / 2) : (c.height - h) / 2 + 4)), f = letter(c, x, y, w, h, fitText(`Delete ${name}?`, w - 120, 'title'), deeds.cancel);
    let q = even(f.y + (phone ? 12 : 10));
    for (const row of rows) { row.draw(q); q += row.h; }
  };
  return { name: 'delete', layers: veiled(under, box), write: 'name', first: 'name', escape: () => { deeds.cancel(); return true; }, key: key => { if (key !== 'Enter' || deleteWhy(model) !== undefined) return false; deeds.go(); return true; } };
}
const label = (long: string, short: string, w: number): string => measureText(long, 'bold') <= w - 16 ? long : short;
