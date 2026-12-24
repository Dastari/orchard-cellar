import type { CampLooks } from './figure.js';
import { camp, restingDock, wordmark, type Backdrop } from './choose.js';
import type { CampScreen } from './host.js';
import type { CampIcon } from './icons.js';
import { campShape, sideRoom } from './model.js';
import { wrapText } from './brush.js';
import { beamHeight, button, buttonWidth, icon, main, notice, noticeHeight, over, panel, say, tube, type Notice } from './parts.js';
import type { CampShape } from './scene.js';
import { cog } from './settings.js';
import { LOOK } from './tones.js';
import type { CampPress, CampUi } from './ui.js';

/** One card beside the fire: signing in, a lost connection, a new version. */
const even = (value: number): number => Math.round(value / 2) * 2;
const down = (value: number): number => Math.floor(value / 2) * 2;

/** Whoever is played, so the way into the world shows the same person as the camp. */
export interface CampHero { readonly looks: CampLooks; readonly name: string; /** Under the name: a place or a level. */ readonly line: string }
export interface CampRow { readonly h: number; readonly draw: (x: number, y: number, w: number) => void }
export const rowsHeight = (rows: readonly CampRow[]): number => rows.reduce((sum, { h }) => sum + h, 0);
export interface CampBehind {
  /** Without a hero the fire burns alone, as before anybody has signed in. */
  readonly hero?: CampHero;
  readonly hour?: 'night' | 'dawn'; readonly low?: boolean;
}
const SIDE = 20, CARD = 402;

/** The camp behind a card or a bar. `top` is where the card of an upright phone begins. */
export function behind(c: CampUi, back: Backdrop, { hero, hour = 'night', low }: CampBehind, top: number): CampShape {
  const shape = campShape(c.width, c.height);
  if (hero) { camp(c, back, { people: [{ looks: hero.looks }], selected: 0, facing: 'down', hour, ...(low && { low }), ...(shape === 'upright' && top < 330 && { front: { dx: 0, dy: 0, r: top < 262 ? 3 : 4 } }) }, top); return shape; }
  // the very place the characters come to: whatever follows, the camp itself stands still
  return camp(c, back, { people: [], selected: 0, hour, ...(low && { low }) }, restingDock(c));
}
export interface CampCard extends CampBehind { /** What was on the screen stays behind the card, in place of the camp. */ readonly bare?: boolean; readonly title: string; readonly rows: (c: CampUi, w: number) => readonly CampRow[]; readonly version?: string; readonly width?: number }
/** Draws the camp, the game's name and the card with its rows. */
export function drawCard(c: CampUi, back: Backdrop, card: CampCard): void {
  const shape = campShape(c.width, c.height), beam = c.touch ? 48 : 36, side = sideRoom(c), most = card.width ?? CARD;
  const w = down(shape === 'upright' ? Math.min(CARD, c.width - 16) : Math.min(shape === 'flat' && card.hero ? Math.min(most, 330) : most, c.width - side * 2)), rows = card.rows(c, w - SIDE * 2), h = down(beam + 4 + rowsHeight(rows) + 16);
  const x = even(shape === 'upright' ? (c.width - w) / 2 : shape === 'desk' ? c.width - 40 - w : c.width - side - w);
  // beside the name of the game where both fit, below it where they do not
  const beside = shape === 'upright' ? false : x >= 380, nameTop = shape === 'upright' ? (c.height >= 760 ? 52 : 14) : 10, under = nameTop + 66;
  const roomy = beside || c.height - h - 8 >= under;
  const y = even(shape === 'upright' ? Math.max(8, c.height - (c.height >= 780 ? 24 : 8) - h) : beside ? Math.max(6, (c.height - h) / 2 + (shape === 'desk' ? 16 : 0)) : roomy ? Math.max(under, (c.height - h) / 2) : Math.max(4, (c.height - h) / 2));
  if (!card.bare) behind(c, back, card, y);
  if (card.bare) { /* the world, or whatever else was being looked at */ } else if (shape === 'desk') wordmark(c, back.pictures, card.hero ? 14 : 40, card.hero ? 8 : 16, { zoom: !card.hero && x >= 740 ? 2 : 1 });
  else if (shape === 'upright' ? y >= nameTop + 60 : roomy) wordmark(c, back.pictures, beside ? Math.max(8, Math.min(28, x - 352)) : shape === 'upright' ? c.width / 2 : x + w / 2, nameTop, { center: !beside });
  if (card.version && shape === 'desk' && !card.bare) over(c, card.hero ? 18 : 40, c.height - 28, card.version, { face: 'small' });
  // in the corner of the window, or in the beam of a card that reaches into it
  const { settings } = back, corner = shape === 'upright' ? nameTop + 66 : 14, free = y >= corner + 48 || x + w <= c.width - side - 52, inBeam = settings !== undefined && !card.bare && !free;
  if (!card.bare && free) cog(c, back, c.width - (shape === 'flat' ? side + 44 : 60), corner);
  panel(c, x, y, w, h, { title: card.title, see: .9, ...(inBeam && { beam: (right, top) => settings.inBeam(c, right, top) }) });
  let q = y + beam + 4;
  for (const row of rows) { row.draw(x + SIDE, q, w - SIDE * 2); q += row.h; }
}

// ---------- rows ----------
export interface CampChoice { readonly id: string; readonly label: string; readonly run: () => void; readonly icon?: CampIcon; readonly disabled?: boolean }
export interface CampCardModel extends CampBehind { /** Over what was on the screen, in place of the camp. */ readonly bare?: boolean;
  readonly name: string; readonly title: string; readonly notice: Notice;
  /** A line about waiting; `value` fills the tube from 0 to 1. */
  readonly wait?: { readonly text: string; readonly value: number };
  readonly main?: CampChoice; readonly other?: CampChoice;
  readonly version?: string;
}
/** Something the player has to know before the world can go on. */
export function cardScreen(back: Backdrop, model: CampCardModel): CampScreen {
  const { main: go, other } = model;
  const rows = (c: CampUi, w: number): readonly CampRow[] => {
    const both = go !== undefined && other !== undefined, side = other ? Math.max(112, buttonWidth(other.label, other.icon)) : 0;
    return [
      { h: noticeHeight(w, model.notice) + 20, draw: (x, y) => { notice(c, x, y + 14, w, model.notice); } },
      ...(model.wait ? [{ h: 44, draw: (x: number, y: number) => { say(c, x, y + 10, model.wait!.text); tube(c, x, y + 28, w, model.wait!.value, { h: 8, kind: 'waiting' }); } }] : []),
      ...(go || other ? [{ h: 66, draw: (x: number, y: number) => {
        const at = (choice: CampChoice, X: number, W: number, H: number): CampPress => ({ id: choice.id, label: choice.label, x: even(X), y: even(y + 12 + (52 - H) / 2), w: down(W), h: H, run: choice.run, disabled: choice.disabled });
        if (other) button(c, at(other, x, side, 44), { icon: other.icon });
        if (go) main(c, at(go, x + (both ? side + 12 : 0), w - (both ? side + 12 : 0), 52), { icon: go.icon });
      } }] : []),
    ];
  };
  return {
    name: model.name, first: go?.id, layers: [c => { drawCard(c, back, { ...model, rows }); }],
    key: key => { if (key !== 'Enter' && key !== ' ' || !go || go.disabled) return false; go.run(); return true; },
  };
}
/** A word over the world while it stands still for a moment: nothing to press, and the world stays in sight. */
export function noteScreen(title: string, text: string): CampScreen {
  return { name: 'note', layers: [c => {
    const beam = beamHeight(c), w = down(Math.min(380, c.width - 24)), lines = wrapText(text, w - 76), h = down(beam + 28 + lines.length * 18), x = even((c.width - w) / 2), y = even((c.height - h) / 2);
    panel(c, x, y, w, h, { title, see: .92 }); icon(c, x + 18, y + beam + 10, 'hourglass', LOOK.beam);
    lines.forEach((line, n) => { say(c, x + 50, y + beam + 16 + n * 18, line); });
  }] };
}
