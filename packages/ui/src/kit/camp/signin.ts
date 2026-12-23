import { drawCard, type CampBehind, type CampChoice, type CampRow, behind } from './cards.js';
import { restingDock, wordmark, type Backdrop } from './choose.js';
import type { CampScreen } from './host.js';
import { campShape, sideRoom } from './model.js';
import { beamHeight, button, buttonWidth, main, notice, noticeHeight, over, say, tube, type Notice } from './parts.js';
import { cog } from './settings.js';
import type { CampPress, CampUi } from './ui.js';

const even = (value: number): number => Math.round(value / 2) * 2, down = (value: number): number => Math.floor(value / 2) * 2;

/** Where the form belongs, in design pixels, and how many of them the whole window has. */
export interface CampFrameRoom { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly across: number; /** The open settings lie here, over the form, which waits. */ readonly under?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } }
export interface CampSignInModel extends CampBehind {
  /** Another page of the form is another screen, so that one fades into the other. */
  readonly name: string;
  readonly title: string;
  /** The form is there and this high. The game draws the card around it and nothing in it. */
  readonly form?: { readonly height: number; readonly place: (room: CampFrameRoom) => void };
  /** The answer is on its way. */
  readonly wait?: string;
  readonly problem?: Notice; readonly main?: CampChoice; readonly other?: CampChoice;
  /** Laid over what was being looked at instead of the camp. */
  readonly bare?: boolean;
  readonly version?: string;
}
/** Room around the form for the rings of its buttons. */
const RIM = 3;

/** Signing in, at the camp or over the world. */
export function signInScreen(back: Backdrop, model: CampSignInModel): CampScreen {
  const { form, wait, problem, main: go, other } = model;
  const rows = (c: CampUi, w: number): readonly CampRow[] => {
    const W = down(w), side = other ? Math.max(112, buttonWidth(other.label, other.icon)) : 0, both = go !== undefined && other !== undefined;
    const at = (choice: CampChoice, x: number, y: number, width: number, h: number): CampPress => ({ id: choice.id, label: choice.label, x: even(x), y: even(y + 12 + (52 - h) / 2), w: down(width), h, run: choice.run, disabled: choice.disabled });
    return [
      ...(problem ? [{ h: noticeHeight(W, problem) + 16, draw: (x: number, y: number) => { notice(c, x, y + 14, W, problem); } }] : []),
      // a low window shows part of the form, which then moves under the finger by itself
      ...(form ? [{ h: 14 + Math.min(form.height - RIM * 2, Math.max(80, c.height - beamHeight(c) - 14 - 34)), draw: (x: number, y: number) => {
        const h = Math.min(form.height, Math.max(80, c.height - beamHeight(c) - 14 - 34) + RIM * 2);
        form.place({ x: x - RIM, y: y + 14 - RIM, w: W + RIM * 2, h, across: c.width, ...(back.settings?.open === true && !model.bare && { under: back.settings.box(c) }) });
      } }] : []),
      ...(wait ? [{ h: 64, draw: (x: number, y: number) => { say(c, x, y + 18, wait); tube(c, x, y + 40, W, .18 + .64 * Math.abs((c.view.frame % 24) / 12 - 1), { h: 8, kind: 'waiting' }); } }] : []),
      ...(go || other ? [{ h: 66, draw: (x: number, y: number) => {
        if (other) button(c, at(other, x, y, side, 44), { icon: other.icon });
        if (go) main(c, at(go, x + (both ? side + 12 : 0), y, W - (both ? side + 12 : 0), 52), { icon: go.icon });
      } }] : []),
    ];
  };
  return {
    name: model.name, ...(go && { first: go.id }), layers: [c => { drawCard(c, back, { ...model, rows }); }],
    key: key => { if (key !== 'Enter' || !go || go.disabled) return false; go.run(); return true; },
  };
}
const ARRIVAL_WORDS_MS = 1_500;
/** The camp before anybody has come: the game opens with it, and what follows comes to it. */
export function arrivalScreen(back: Backdrop, { words, since = 0 }: { readonly words?: string; /** Words come only when it takes a while from here on. */ readonly since?: number } = {}): CampScreen {
  return { name: 'arrival', layers: [c => {
    const shape = campShape(c.width, c.height);
    behind(c, back, {}, restingDock(c));
    wordmark(c, back.pictures, shape === 'desk' ? 40 : c.width / 2, shape === 'desk' ? 16 : shape === 'upright' && c.height >= 760 ? 52 : 12, { zoom: shape === 'desk' && c.width >= 1180 ? 2 : 1, center: shape !== 'desk' });
    cog(c, back, c.width - (shape === 'flat' ? sideRoom(c) + 44 : 60), shape === 'upright' ? (c.height >= 760 ? 114 : 76) : 14);
    if (words && performance.now() - since > ARRIVAL_WORDS_MS) over(c, c.width / 2, c.height - 40, words, { align: 'center' });
  }] };
}
