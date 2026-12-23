import { artDetailVersion, drawArt } from '../../art-density.js';
import { selectAtlasFrame } from '../../sprite.js';
import type { CanvasTextEditor } from '../runtime/text-editor.js';
import { capHeight, fitText, measureText, textPens, wrapText, type CampFace, type CampTextOptions } from './brush.js';
import { campFigure, type CampLooks } from './figure.js';
import { campIconMask, type CampIcon } from './icons.js';
import { cut, disc, grain, mix, plate, round, type Colour, type Corner } from './shapes.js';
import { BRASS, DARKWOOD, LOOK, SAYS, SMOKED, TONES, VITALS, type CampSays, type CampTone, type CampVital } from './tones.js';
import type { CampLook, CampPress, CampUi } from './ui.js';

/** What every camp screen is built from. Counted in design pixels; x and y are the left top corner unless it says
 * otherwise. Things to press are 32 to 44 high with a mouse and 44 or more with a finger. */
type At = (x: number, y: number) => Colour | null;
const even = (value: number): number => Math.round(value / 2) * 2;

/** A picture whose edges and corners keep their size while the middle of each side is drawn longer. */
function framed(c: CampUi, key: string, x: number, y: number, w: number, h: number, edge: number, at: (w: number, h: number) => At): void {
  const small = edge * 2 + 1, W = Math.min(w, small), H = Math.min(h, small);
  if (w <= small && h <= small) { c.pixels(key, x, y, w, h, at(w, h)); return; }
  const cuts = (length: number, short: number): readonly (readonly [number, number, number, number])[] =>
    length <= small ? [[0, length, 0, length]] : [[0, edge, 0, edge], [edge, 1, edge, length - edge * 2], [short - edge, edge, length - edge, edge]];
  const picture = c.made(key, W, H, at(W, H));
  for (const [sx, sw, dx, dw] of cuts(w, W)) for (const [sy, sh, dy, dh] of cuts(h, H)) c.stretch(picture, sx, sy, sw, sh, x + dx, y + dy, dw, dh);
}

// ---------- letters ----------
export function say(c: CampUi, x: number, y: number, words: string, options: CampTextOptions = {}): number { return c.text(x, y, words, options); }
/** Letters on the open picture, with a dark rim. */
export function over(c: CampUi, x: number, y: number, words: string, options: CampTextOptions = {}): number {
  c.text(x, y + 1, words, { face: 'bold', ...options, colour: LOOK.night, outline: LOOK.night });
  return c.text(x, y, words, { face: 'bold', ...options, outline: LOOK.night });
}
function carved(c: CampUi, x: number, y: number, words: string, align?: 'center', shade: Colour = '#2a1018'): void {
  c.text(x, y + 1, words, { face: 'title', colour: shade, align }); c.text(x, y, words, { face: 'title', align });
}
export const middle = (y: number, h: number, face: CampFace = 'text'): number => y + Math.round((h - capHeight(face)) / 2);

// ---------- symbols and pictures ----------
export function icon(c: CampUi, x: number, y: number, name: CampIcon, colour: Colour = LOOK.text, foot: Colour = mix(colour, '#17131f', .25)): void {
  const on = campIconMask(name);
  c.pixels(`icon:${name}:${colour}:${foot}`, x, y, 20, 20, (i, j) => !on(i, j) ? null : j < 19 && on(i, j + 1) ? colour : foot);
}
/** A finished picture of the game's own, by its name. */
export function sprite(c: CampUi, x: number, y: number, name: string, size = 32): void {
  const asset = c.art(name), frame = asset && (selectAtlasFrame(asset.metadata, 'base', 0) ?? selectAtlasFrame(asset.metadata, 'idle', 0) ?? Object.values(asset.metadata.animations)[0]?.[0]);
  if (!asset || !frame) return;
  const zoom = size / Math.max(frame.width, frame.height), w = Math.round(frame.width * zoom), h = Math.round(frame.height * zoom);
  drawArt(c.context, asset.image, frame.x, frame.y, frame.width, frame.height, x + ((size - w) >> 1), y + ((size - h) >> 1), w, h);
}

// ---------- panes and wood ----------
export interface GlassOptions { readonly see?: number; readonly line?: Colour; readonly low?: Colour; readonly ground?: Colour }
/** One even step over the picture, never a gradient, inside a thin lit edge. */
export function glass(c: CampUi, x: number, y: number, w: number, h: number, { see = LOOK.see, line = LOOK.line, low = LOOK.soft, ground = LOOK.glass }: GlassOptions = {}): void {
  veil(c, x, y, w, h, cut(4), ground, see, 2);
  framed(c, `glass:${line}:${low}`, x, y, w, h, 8, (W, H) => { const P = plate(W, H, cut(4)); return (i, j) => { const r = P(i, j); return !r || r.d > 1 ? null : r.d === 0 ? LOOK.rim : r.l > 0 ? line : low; }; });
}
/** A see-through ground with the plate's own corners. */
function veil(c: CampUi, x: number, y: number, w: number, h: number, corner: Corner, ground: Colour, see: number, inset = 0): void {
  const before = c.context.globalAlpha;
  c.context.globalAlpha = before * see;
  framed(c, `veil:${ground}:${JSON.stringify(corner)}:${inset}`, x, y, w, h, 'r' in Object(corner) ? Math.ceil((corner as { r: number }).r) : 8, (W, H) => { const P = plate(W, H, corner); return (i, j) => (P(i, j)?.d ?? -1) >= inset ? ground : null; });
  c.context.globalAlpha = before;
}
/** Calm grain: every third line of the wood at most carries a stroke, so words stay easy to read on it. */
const fibre = (i: number, j: number, seed: number, period: number, dark: Colour, light: Colour): Colour | null => {
  if ((j * 5 + seed) % 7 > 2) return null;
  const g = grain(i, j, seed, period);
  return g < 0 ? dark : g > 0 ? light : null;
};
function boards(c: CampUi, key: string, x: number, y: number, w: number, h: number, period: number, at: At): void {
  const picture = c.made(`${key}:${h}`, period, h, at);
  for (let i = 0; i < w; i += period) c.picture(picture, 0, 0, Math.min(period, w - i), h, x + i, y);
}
export function plank(c: CampUi, x: number, y: number, w: number, h: number, { corner = cut(3), seed = 3, nails = true }: { readonly corner?: Corner; readonly seed?: number; readonly nails?: boolean } = {}): void {
  const D = DARKWOOD;
  boards(c, `plank:${seed}`, x + 2, y + 6, w - 4, h - 11, 118, (i, j) => fibre(i, j + 6, seed, 118, D.s, D.m) ?? D.f);
  framed(c, `beam:${JSON.stringify(corner)}`, x, y, w, h, 7, (W, H) => {
    const P = plate(W, H, corner);
    return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? D.o : j === 1 ? D.h : j === 2 ? D.l : j >= H - 4 ? (j === H - 4 ? D.s : D.d) : r.d === 1 ? (r.l > 0 ? D.l : D.d) : j < 6 || j >= H - 5 ? D.f : null; };
  });
  if (nails) for (const at of [x + 8, x + w - 12]) c.pixels('nail', at, y + (h >> 1) - 2, 4, 4, (i, j) => (i === 0 || i === 3) && (j === 0 || j === 3) ? null : i + j < 3 ? '#c9925a' : i + j < 5 ? '#7a4a30' : '#2a1018');
}
export const beamHeight = (c: CampUi): number => c.touch ? 48 : 36;
export interface PanelInside { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** Glass hung from a wooden beam. Answers the room inside. `beam` draws what sits at the beam's right end and says how wide it is. */
export function panel(c: CampUi, x: number, y: number, w: number, h: number, { title, right, see, beam }: { readonly title?: string; readonly right?: string; readonly see?: number; readonly beam?: (right: number, top: number) => number } = {}): PanelInside {
  const B = beamHeight(c);
  glass(c, x + 3, y + B - 6, w - 6, h - B + 6, { see }); plank(c, x, y, w, B);
  let edge = x + w - 20;
  if (beam) edge = x + w - 16 - beam(x + w - 16, y + 5) - 10;
  if (right) edge -= say(c, edge, middle(y, B), right, { colour: LOOK.beam, align: 'right' }) + 10;
  if (title) carved(c, x + 20, y + (B >> 1) - 7, fitText(title, edge - x - 20, 'title'));
  return { x: x + 15, y: y + B + 10, w: w - 30, h: h - B - 20 };
}
/** A small dark button let into a beam. Its right top corner is given; all of the beam answers a finger. */
export function beamButton(c: CampUi, right: number, y: number, press: Omit<CampPress, 'x' | 'y' | 'w' | 'h'>, label: string, name: CampIcon, { open = false, after = false }: { readonly open?: boolean; readonly after?: boolean } = {}): number {
  const h = c.touch ? 38 : 26, bare = label === '', x = even(right - (bare ? 36 : measureText(label) + 47)), w = right - x;
  const look = c.press({ ...press, x, y: even(y - 6), w: even(w), h: even(h + 12) }), lit = open || look.hovered || look.focused, ink = open || look.focused ? LOOK.gold : LOOK.text;
  framed(c, `beam-button:${open}:${lit}`, x, y, w, h, 5, (W, H) => { const P = plate(W, H, cut(3)); return (i, j) => { const q = P(i, j); return !q ? null : q.d === 0 ? '#1a0a16' : q.d === 1 ? (lit ? LOOK.gold : q.l > 0 ? '#4a262a' : '#a86b46') : open ? '#1d1420' : '#33191f'; }; });
  say(c, x + (after ? 36 : 10), middle(y, h), label, { colour: ink }); icon(c, bare ? x + ((w - 20) >> 1) : after ? x + 10 : x + w - 27, y + (h >> 1) - 10, name, ink);
  return w;
}
export interface Bench { readonly y: number; readonly mid: number }
export const BENCH = 64;
/** The wooden bench across the foot of a wide window. mid is the middle line for buttons. */
export function bench(c: CampUi): Bench {
  const h = BENCH, y = c.height - h, b = h, D = DARKWOOD, half = (b >> 1) + 2;
  boards(c, 'bench', 0, y, c.width, h, 260, (i, j) => j === 0 || j === b ? D.o : j === 1 ? D.h : j === 2 ? D.l
    : j >= b - 4 ? (j === b - 4 ? D.s : D.d) : j === half ? D.k : j === half + 1 ? D.m : fibre(i, j, 5, 260, D.d, D.f) ?? D.s);
  return { y, mid: y + (b >> 1) - 1 };
}
export function gripLines(c: CampUi, x: number, y: number, upright = false): void {
  for (const k of [0, 5]) if (upright) { c.fill(x + k, y, 1, 26, '#1a0a16'); c.fill(x + 1 + k, y, 1, 26, '#d79a62'); } else { c.fill(x, y + k, 26, 1, '#1a0a16'); c.fill(x, y + 1 + k, 26, 1, '#d79a62'); }
}
/** The sheet of a phone, up from below. With a handle it can be pulled open. */
export function dock(c: CampUi, y: number, { handle, see = .92 }: { readonly handle?: Omit<CampPress, 'x' | 'y' | 'w' | 'h'>; readonly see?: number } = {}): void {
  c.veil(0, y + 3, c.width, c.height - y, LOOK.glass, see); plank(c, -4, y, c.width + 8, 12, { nails: false, corner: 0 });
  if (!handle) return;
  const m = c.width >> 1, look = c.press({ ...handle, x: even(m - 60), y: even(y - 16), w: 120, h: 40 });
  plank(c, m - 32, y - 5, 64, 20, { nails: false, corner: cut(5), seed: 8 });
  if (look.focused || look.hovered) ring(c, m - 32, y - 5, 64, 20, look.focused);
  gripLines(c, m - 13, y + 1);
}
export function rule(c: CampUi, x: number, y: number, w: number): void { c.fill(x, y, w, 1, LOOK.soft); c.fill(x, y + 1, w, 1, LOOK.rim); }
/** A quiet ring just outside something: gold for the mouse, white for the keyboard. */
export function ring(c: CampUi, x: number, y: number, w: number, h: number, focused = false, corner: Corner = cut(6)): void {
  const [a, b] = focused ? ['#ffffff', '#cfe2ff'] : ['#ffe79a', '#e9a63a'];
  framed(c, `ring:${focused}:${JSON.stringify(corner)}`, x - 3, y - 3, w + 6, h + 6, 'r' in Object(corner) ? Math.ceil((corner as { r: number }).r) : 9, (W, H) => { const P = plate(W, H, corner); return (i, j) => { const r = P(i, j); return !r || r.d > 1 ? null : r.l > 0 ? a : b; }; });
}
/** Words with a line behind them; `right` stands at its end. 22 high. */
export function heading(c: CampUi, x: number, y: number, w: number, words: string, right = ''): number {
  const a = x + say(c, x, y + 3, words, { face: 'bold', colour: LOOK.gold }) + 10, b = x + w - (right ? say(c, x + w, y + 3, right, { colour: LOOK.muted, align: 'right' }) + 8 : 0);
  if (b - a > 14) {
    c.fill(a, y + 8, b - a - 8, 1, '#5b4a4e'); c.fill(a, y + 9, b - a - 8, 1, '#0d0a14');
    c.pixels('gem', b - 9, y + 5, 7, 7, (i, j) => { const d = Math.abs(i - 3) + Math.abs(j - 3); return d > 3 ? null : d === 3 ? '#140e1c' : i + j < 6 ? BRASS.l : BRASS.s; });
  }
  return 22;
}

// ---------- things to press ----------
type Pose = 'idle' | 'pressed' | 'disabled';
const poseOf = (look: CampLook): Pose => look.disabled ? 'disabled' : look.pressed ? 'pressed' : 'idle';
const LIP = { idle: 4, pressed: 2, disabled: 0 } as const, SINK = { idle: 0, pressed: 1, disabled: 2 } as const;
function buttonFace(c: CampUi, x: number, y: number, w: number, h: number, tone: CampTone, pose: Pose, bright = false): void {
  const T = pose === 'disabled' ? TONES[tone].off : TONES[tone], lip = LIP[pose], dy = 4 - lip, face = bright ? mix(T.f, T.l, .16) : T.f, high = mix(T.f, T.l, .5), low = mix(T.f, T.s, .5);
  framed(c, `button:${tone}:${pose}:${bright}`, x, y, w, h, 16, (W, H) => {
    const body = plate(W, H - dy, cut(8)), top = plate(W, H - dy - lip, cut(8));
    return (i, j) => {
      const b = body(i, j - dy);
      if (!b) return null;
      if (b.d === 0) return T.o;
      const p = top(i, j - dy);
      if (!p || lip > 0 && p.d === 0 && p.l < 0) return j >= H - 2 || b.d === 1 && lip > 2 ? T.d : T.s;
      if (pose === 'disabled') return p.d === 1 ? (p.l > 0 ? T.s : T.l) : face;
      if (p.d === 1) return p.l === 1 ? T.h : p.l > 0 ? T.l : T.s;
      return p.d === 2 ? (p.l > 0 ? high : low) : p.d === 3 ? (p.l > 0 ? low : high) : face;
    };
  });
}
function brassRing(c: CampUi, x: number, y: number, w: number, h: number, focused: boolean): void {
  const [a, b, d] = focused ? ['#ffffff', '#dfe8ee', '#9fb0c4'] : [BRASS.h, BRASS.l, BRASS.f];
  framed(c, `button-ring:${focused}`, x - 2, y - 2, w + 4, h + 4, 16, (W, H) => { const P = plate(W, H, cut(9)); return (i, j) => { const r = P(i, j); return !r || r.d > 1 ? null : r.d === 0 ? (r.l > 0 ? a : b) : d; }; });
}
export interface ButtonOptions { readonly icon?: CampIcon; readonly tone?: CampTone }
export const buttonWidth = (label: string, name?: CampIcon): number => even(measureText(label, 'bold') + (name ? 26 : 0) + 26);
export function button(c: CampUi, press: CampPress, { icon: name, tone = 'peach' }: ButtonOptions = {}): CampLook {
  const { x, y, w, h, label } = press, look = c.press(press), pose = poseOf(look);
  buttonFace(c, x, y, w, h, tone, pose);
  if (look.hovered || look.focused) brassRing(c, x, y, w, h, look.focused);
  const ink = look.disabled ? '#fff2dc' : TONES[tone].ink, tw = measureText(label, 'bold') + (name ? 26 : 0), a = x + Math.round((w - tw) / 2), mid = y + Math.round((h - 4) / 2) + SINK[pose];
  if (name) icon(c, a, mid - 10, name, ink, ink);
  c.text(a + (name ? 26 : 0), mid - Math.round(capHeight('bold') / 2), label, { face: 'bold', colour: ink });
  return look;
}
/** The one green button of a screen. */
export function main(c: CampUi, press: CampPress, { icon: name, tone = 'green' }: ButtonOptions = {}): CampLook {
  const { x, y, w, h, label } = press, look = c.press(press), pose = poseOf(look);
  buttonFace(c, x, y, w, h, tone, pose, look.hovered);
  if (!look.disabled) brassRing(c, x, y, w, h, look.focused);
  const ink = look.disabled ? '#d3ccbd' : LOOK.text, tw = measureText(label, 'title') + (name ? 28 : 0), a = x + Math.round((w - tw) / 2), dy = SINK[pose], ty = middle(y, h - 4, 'title') + dy, tx = a + (name ? 28 : 0);
  if (name) icon(c, a, y + ((h - 4) >> 1) - 10 + dy, name, ink, look.disabled ? ink : '#cfe6b8');
  if (!look.disabled) c.text(tx, ty + 1, label, { face: 'title', colour: '#0f3a26' });
  c.text(tx, ty, label, { face: 'title', colour: ink });
  return look;
}
/** A button that cannot be pressed now says why, in its own second line. */
export function blocked(c: CampUi, press: Omit<CampPress, 'run' | 'disabled'>, why: string, name?: CampIcon): void {
  const { x, y, w, h, label } = press, ink = '#fff2dc';
  c.press({ ...press, label: `${label}. ${why}`, disabled: true });
  buttonFace(c, x, y, w, h, 'peach', 'disabled');
  const tw = measureText(label, 'bold') + (name ? 24 : 0), a = x + Math.round((w - tw) / 2), q = y + Math.round((h - 26) / 2) + 1;
  if (name) icon(c, a - 2, q - 5, name, ink, ink);
  say(c, a + (name ? 24 : 0), q, label, { face: 'bold', colour: ink }); say(c, x + (w >> 1), q + 17, why, { face: 'small', colour: ink, align: 'center' });
}
/** Round button for one symbol. */
export function roundButton(c: CampUi, press: Omit<CampPress, 'w' | 'h'> & { readonly d: number }, name: CampIcon, tone: CampTone = 'peach'): CampLook {
  const { d, ...rest } = press, { x, y } = rest, look = c.press({ ...rest, w: d, h: d }), pose = poseOf(look), T = pose === 'disabled' ? TONES[tone].off : TONES[tone], lip = LIP[pose], dy = 4 - lip, dd = d - 2;
  const lit = look.hovered ? BRASS.l : look.focused ? '#ffffff' : T.o, inside = (k: number) => (i: number, j: number) => Math.hypot(i + .5 - d / 2, j + .5 - dd / 2 - dy - k) <= dd / 2 + .1;
  const top = inside(0), body = (i: number, j: number) => { for (let k = 0; k <= lip; k += 1) if (inside(k)(i, j)) return true; return false; };
  const depth = (on: (i: number, j: number) => boolean, i: number, j: number): number => { if (!on(i, j)) return -1; for (let n = 1; n < 6; n += 1) for (let a = -n; a <= n; a += 1) for (const [u, v] of [[a, -n], [a, n], [-n, a], [n, a]] as const) if (u * u + v * v <= n * n + .5 && !on(i + u, j + v)) return n - 1; return 6; };
  c.pixels(`round:${tone}:${pose}:${lit}`, x, y, d, d + 3, (i, j) => {
    const b = depth(body, i, j);
    if (b < 0) return null;
    if (b === 0) return lit;
    const r = depth(top, i, j), light = (d / 2 - i) * .5 + (dd / 2 + dy - j);
    if (r < 0 || r === 0 && light < dd * .2) return T.s;
    if (r <= 1) return light > dd * .28 ? T.h : light > 0 ? T.l : T.s;
    return r === 4 ? mix(T.f, light > 0 ? T.s : T.l, .5) : T.f;
  });
  const ink = look.disabled ? '#fff2dc' : TONES[tone].ink;
  icon(c, x + ((d - 20) >> 1), y + dy + ((dd - 20) >> 1), name, ink, ink);
  return look;
}
/** A small button of glass on the open picture. */
export function quiet(c: CampUi, press: CampPress, { icon: name, words, see = .84, line }: { readonly icon?: CampIcon; readonly words?: string; readonly see?: number; readonly line?: Colour } = {}): CampLook {
  const { x, y, w, h } = press, look = c.press(press), lit = line ?? (look.focused ? '#ffffff' : look.hovered ? LOOK.gold : undefined), tw = words ? measureText(words) : 0, ink = look.disabled ? '#8d869a' : LOOK.text;
  glass(c, x, y, w, h, { see: look.pressed ? 1 : see, ...(lit && { line: lit, low: lit }) });
  let a = x + Math.round((w - tw - (name ? 20 : 0) - (name && words ? 6 : 0)) / 2);
  if (name) { icon(c, a, y + (h >> 1) - 10, name, ink); a += 26; }
  if (words) say(c, a, middle(y, h), words, { colour: ink });
  return look;
}
/** Words that can be pressed, underlined. x is the left, middle or right of them; the finger has 44 to hit. */
export function link(c: CampUi, press: Omit<CampPress, 'w' | 'h'>, align: 'left' | 'center' | 'right' = 'left', name?: CampIcon): number {
  const { label } = press, w = measureText(label) + (name ? 26 : 0), x = Math.round(align === 'center' ? press.x - w / 2 : align === 'right' ? press.x - w : press.x);
  const look = c.press({ ...press, x: even(x - 6), y: even(press.y - 16), w: even(w + 12), h: 44 }), ink = look.focused ? '#ffffff' : look.hovered ? '#fff0c8' : LOOK.link, tx = x + (name ? 26 : 0);
  if (name) icon(c, x, press.y - 5, name, ink);
  say(c, tx, press.y, label, { colour: ink }); c.fill(tx, press.y + 15, w - (name ? 26 : 0), 1, look.hovered || look.focused ? ink : LOOK.goldDark);
  return w;
}
export function tabs(c: CampUi, x: number, y: number, w: number, list: readonly { readonly id: string; readonly label: string; readonly icon: CampIcon }[], on: number, pick: (index: number) => void, h = 40): void {
  const a = w / list.length;
  list.forEach((tab, n) => {
    const X = even(x + n * a), W = even(x + (n + 1) * a) - X, look = c.press({ id: tab.id, label: tab.label, x: X, y, w: W, h, run: () => pick(n) }), chosen = n === on;
    const ink = look.focused ? '#ffffff' : chosen ? LOOK.gold : look.hovered ? LOOK.text : LOOK.muted, q = X + Math.round((W - measureText(tab.label, 'bold') - 25) / 2);
    icon(c, q, y + (h >> 1) - 11, tab.icon, ink); say(c, q + 25, y + (h >> 1) - 6, tab.label, { face: 'bold', colour: ink });
    c.fill(X, y + h - 2, W, 1, LOOK.soft); c.fill(X, y + h - 1, W, 1, LOOK.rim);
    if (chosen) { c.fill(X + 6, y + h - 4, W - 12, 3, LOOK.gold); c.fill(X + 6, y + h - 1, W - 12, 1, LOOK.goldDark); }
  });
}
export function swatch(c: CampUi, press: CampPress, [dark, face, light]: readonly [Colour, Colour, Colour], on: boolean): void {
  const { x, y, w, h } = press, look = c.press(press);
  if (on || look.focused) { ring(c, x, y, w, h, look.focused); }
  framed(c, `swatch:${dark}${face}${light}`, x, y, w, h, 6, (W, H) => { const P = plate(W, H, cut(4)); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? LOOK.rim : r.d === 1 ? (r.l > 0 ? light : dark) : face; }; });
  if (look.hovered && !on) ring(c, x + 3, y + 3, w - 6, h - 6);
}
/** An eye of this colour, looking out of its button. */
export function eyeButton(c: CampUi, press: CampPress, [dark, iris, light]: readonly [Colour, Colour, Colour], on: boolean): void {
  const { x, y, w, h } = press, look = c.press(press), r = Math.min(w, h) * .34;
  if (on || look.focused || look.hovered) ring(c, x, y, w, h, look.focused);
  c.pixels(`eye:${dark}${iris}`, x, y, w, h, (() => { const P = plate(w, h, cut(4)); return (i: number, j: number) => {
    const p = P(i, j), d = Math.hypot(i + .5 - w / 2, j + .5 - h / 2);
    if (!p) return null;
    if (p.d === 0) return LOOK.rim;
    if (Math.hypot(i + .5 - w / 2 + r * .4, j + .5 - h / 2 + r * .4) < r * .24) return '#ffffff';
    return d < r * .46 ? '#120a16' : d < r - 1.5 ? (j > h / 2 + r * .3 ? light : iris) : d < r ? dark : j < h * .2 ? '#cfc6cf' : '#f6f0ea';
  }; })());
}
export interface MenuEntry { readonly id: string; readonly label: string; readonly icon: CampIcon; readonly bad?: boolean; readonly off?: boolean; readonly run: () => void }
/** Lower rows on a very low window, so the menu always fits. */
const menuRow = (c: CampUi, entries: readonly (MenuEntry | null)[]): number => {
  const rows = entries.filter(entry => entry !== null).length, room = c.height - 12 - 38 - (entries.length - rows) * 11;
  return Math.min(c.touch ? 48 : 44, Math.floor(room / Math.max(1, rows) / 2) * 2);
};
export const menuHeight = (c: CampUi, entries: readonly (MenuEntry | null)[]): number => { const row = menuRow(c, entries); return 38 + entries.reduce((sum, entry) => sum + (entry ? row : 11), 0); };
export function menu(c: CampUi, x: number, y: number, w: number, title: string, entries: readonly (MenuEntry | null)[]): void {
  const row = menuRow(c, entries);
  glass(c, x, y, w, menuHeight(c, entries), { see: 1, line: LOOK.gold, low: LOOK.goldDark, ground: '#1d1420' });
  say(c, x + 16, y + 15, fitText(title, w - 32, 'bold'), { face: 'bold', colour: LOOK.gold });
  let q = y + 32;
  for (const entry of entries) {
    if (!entry) { rule(c, x + 12, q + 5, w - 24); q += 11; continue; }
    const look = c.press({ id: entry.id, label: entry.label, x: x + 4, y: even(q), w: w - 8, h: row, run: entry.run, disabled: entry.off }), lit = look.hovered || look.focused, ink = entry.off ? '#8d869a' : entry.bad ? LOOK.bad : LOOK.text;
    if (lit) c.veil(x + 4, q, w - 8, row, '#8a5a30', .5);
    if (look.focused) ring(c, x + 7, q + 3, w - 14, row - 6, true);
    icon(c, x + 16, q + (row >> 1) - 10, entry.icon, ink); say(c, x + 48, q + (row >> 1) - 5, entry.label, { colour: ink, face: lit ? 'bold' : 'text' });
    q += row;
  }
}

// ---------- writing ----------
const NOTES = { good: [LOOK.good, 'check'], bad: [LOOK.bad, 'cross'], wait: ['#98ecec', 'hourglass'], hint: [LOOK.muted, null] } as const;
export type CampNote = readonly [keyof typeof NOTES, string];
export interface FieldOptions {
  readonly id: string; readonly label: string; readonly editor: CanvasTextEditor; readonly hint?: string; readonly note?: CampNote; readonly h?: number;
  /** The label stands over the field unless the screen says it elsewhere. */
  readonly bare?: boolean; readonly onChange?: (value: string) => void; readonly onSubmit?: () => void;
}
const NOTE_ROW = 26;
export const fieldHeight = ({ note, h = 44, bare }: Pick<FieldOptions, 'note' | 'h' | 'bare'>): number => (bare ? 0 : 20) + h + (note ? NOTE_ROW : 0);
/** Where each field shows its text from, when the line is longer than the field. */
export const fieldText = (editor: CanvasTextEditor, w: number): { readonly pens: readonly number[]; readonly shift: number } => {
  const state = editor.snapshot(), pens = textPens(state.value), at = pens[[...state.value.slice(0, state.focus)].length] ?? 0;
  return { pens, shift: Math.max(0, Math.ceil(at) - (w - 32)) };
};
export function field(c: CampUi, x: number, y: number, w: number, options: FieldOptions): number {
  const { id, label, editor, hint = '', note, h = 44, bare } = options, top = bare ? y : y + 20;
  const { focused, caret } = c.hands.write({ id, label, x: even(x), y: even(top), w: even(w), h, editor, onChange: options.onChange, onSubmit: options.onSubmit });
  if (!bare) say(c, x, y, label, { face: 'bold', colour: focused ? LOOK.gold : LOOK.text });
  const edge = focused ? LOOK.gold : note?.[0] === 'bad' ? '#d63c40' : null, X = even(x), Y = even(top), W = even(w);
  framed(c, `field:${edge}:${focused}`, X, Y, W, h, 6, (A, B) => { const P = plate(A, B, cut(3)); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? LOOK.rim : r.d === 1 ? edge ?? (r.l > 0 ? '#4a5178' : '#6d759e') : focused && r.d === 2 ? LOOK.goldDark : r.d === 2 && r.l > 0 ? '#050409' : LOOK.well; }; });
  const state = editor.snapshot(), { pens, shift } = fieldText(editor, W), ty = middle(Y, h), place = (offset: number) => X + 14 + Math.round(pens[[...state.value.slice(0, offset)].length] ?? 0) - shift;
  c.within(X + 8, Y + 3, W - 16, h - 6, () => {
    if (focused && state.caretEnd > state.caretStart) c.fill(place(state.caretStart), ty - 4, place(state.caretEnd) - place(state.caretStart), 19, '#3d4a80');
    if (state.value) say(c, X + 14 - shift, ty, state.value); else say(c, X + 14, ty, hint, { colour: '#a19bb0' });
    if (focused && caret) c.fill(place(state.focus), ty - 3, 2, 17, LOOK.gold);
  });
  if (note) { const [colour, name] = NOTES[note[0]]; if (name) icon(c, x, Y + h + 6, name, colour); say(c, x + (name ? 24 : 2), Y + h + 11, note[1], { colour }); }
  return Y + h + (note ? NOTE_ROW : 0);
}

// ---------- what is going on ----------
export interface Notice { readonly says: CampSays; readonly title: string; readonly text?: string; readonly icon?: CampIcon }
const noticeLines = (w: number, { title, text }: Notice) => { const T = wrapText(title, w - 56, 'bold'), L = text ? wrapText(text, w - 56) : []; return { T, L, h: Math.max(44, (T.length + L.length) * 18 + 10) }; };
export const noticeHeight = (w: number, notice: Notice): number => noticeLines(w, notice).h;
export function notice(c: CampUi, x: number, y: number, w: number, what: Notice): number {
  const { T, L, h } = noticeLines(w, what), s = SAYS[what.says];
  framed(c, `notice:${what.says}`, x, y, w, h, 40, (W, H) => { const P = plate(W, H, cut(4)); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? '#120a12' : r.d === 1 ? (r.l > 0 ? s.f : s.m) : i < 33 ? (r.d === 2 && r.l > .8 ? s.l : j === H - 3 ? s.m : s.f) : i === 33 ? '#120a12' : i === 34 ? mix(s.d, s.m, .5) : s.d; }; });
  icon(c, x + 8, y + Math.round((h - 20) / 2), what.icon ?? s.icon, '#ffffff', mix('#ffffff', s.m, .45));
  let v = y + Math.round((h - ((T.length + L.length) * 18 - 6)) / 2) + 1;
  for (const line of T) { say(c, x + 44, v, line, { face: 'bold', colour: s.l }); v += 18; }
  for (const line of L) { say(c, x + 44, v, line); v += 18; }
  return h;
}
const FUEL = { d: '#8e3a10', s: '#c65a14', f: '#f08a20', l: '#ffc13a', h: '#fff0a0' }, WATER = { d: SAYS.waiting.d, s: SAYS.waiting.m, f: SAYS.waiting.f, l: SAYS.waiting.l, h: '#ffffff' };
/** A glass tube that fills. */
export function tube(c: CampUi, x: number, y: number, w: number, value: number, { h = 12, kind = 'fuel' }: { readonly h?: number; readonly kind?: 'fuel' | 'waiting' } = {}): void {
  const m = kind === 'fuel' ? FUEL : WATER, part = Math.max(0, Math.min(1, value)), end = 2 + Math.round((w - 4) * part);
  framed(c, 'tube', x, y, w, h, 5, (W, H) => { const P = plate(W, H, cut(2)); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? '#120c1a' : i === 1 || i === W - 2 || j <= 2 || j === H - 2 ? '#1d1626' : j === H - 3 ? '#3f3348' : '#2a2032'; }; });
  const fill = end - 2 - (part < 1 ? 2 : 0);
  if (part <= 0) return;
  if (fill > 0) { c.fill(x + 2, y + 2, fill, 1, m.l); c.fill(x + 2, y + 3, fill, h - 7, m.f); c.fill(x + 2, y + h - 4, fill, 1, m.s); c.fill(x + 2, y + h - 3, fill, 1, m.d); }
  if (part < 1) { c.fill(x + Math.max(2, end - 2), y + 2, 2, h - 5, m.h); c.fill(x + Math.max(2, end - 2), y + h - 3, 2, 1, m.l); }
}
/** Room at both ends of a slider, so that its knob stays inside. */
export const SLIDER_END = 8;
/** A tube to set. `steps` marks its whole steps below it. */
export function slider(c: CampUi, press: Omit<CampPress, 'run' | 'drag'>, value: number, steps = 0): void {
  const { x, y, w, h } = press, look = c.press(press), from = x + SLIDER_END, long = w - SLIDER_END * 2, mid = y + (h >> 1), at = from + Math.round(long * Math.max(0, Math.min(1, value)));
  tube(c, x + 2, mid - 6, w - 4, Math.max(0, Math.min(1, (at - x - 2) / (w - 4))));
  if (steps > 0) for (let n = 0; n <= steps; n += 1) c.fill(from + Math.round(long * n / steps) - 1, mid + 9, 2, 4, LOOK.muted);
  const T = TONES.peach, face = look.pressed || look.hovered ? mix(T.f, T.l, .5) : T.f;
  c.pixels(`knob:${face}`, at - 7, mid - 11, 14, 22, (() => { const P = plate(14, 22, cut(3)); return (i: number, j: number) => { const r = P(i, j); return !r ? null : r.d === 0 ? T.o : r.d === 1 ? (r.l > 0 ? T.h : T.d) : j > 17 ? T.s : i > 5 && i < 8 && j > 6 && j < 15 ? T.s : face; }; })());
  if (look.focused) ring(c, at - 7, mid - 11, 14, 22, true);
}
/** Words with a switch at the end of the row; all of it can be pressed. */
export function switchRow(c: CampUi, press: CampPress, on: boolean): void {
  const { x, y, w, h, label } = press, look = c.press({ ...press, label: `${label}, ${on ? 'on' : 'off'}` }), W = 44, H = 22, X = x + w - W, Y = y + ((h - H) >> 1), T = TONES[on ? 'green' : 'peach'];
  say(c, x, middle(y, h), label, { face: 'bold' });
  c.pixels(`switch:${on}`, X, Y, W, H, (() => { const P = plate(W, H, cut(6)); return (i: number, j: number) => { const r = P(i, j); return !r ? null : r.d === 0 ? '#120c1a' : r.d === 1 && r.l > 0 ? '#1d1626' : on ? T.s : '#2a2032'; }; })());
  c.pixels(`switch-knob:${on}`, on ? X + W - 21 : X + 3, Y + 3, 18, 16, (() => { const P = plate(18, 16, cut(4)); return (i: number, j: number) => { const r = P(i, j); return !r ? null : r.d === 0 ? T.o : r.d === 1 ? (r.l > 0 ? T.h : T.d) : T.f; }; })());
  if (look.focused || look.hovered) ring(c, X, Y, W, H, look.focused);
}
export function meter(c: CampUi, x: number, y: number, w: number, kind: CampVital, [now, most]: readonly [number, number], slim = false): number {
  const F = VITALS[kind], X = x + (slim ? 24 : 26), W = w - (slim ? 24 : 26), Y = y + (slim ? 13 : 16);
  if (slim) { icon(c, x - 2, y, F.icon, F.colour); const a = say(c, X, y, String(now), { face: 'small' }); say(c, X + a + 5, y, `/ ${most}`, { face: 'small', colour: LOOK.muted }); }
  else { icon(c, x - 2, y + 2, F.icon, F.colour); say(c, X, y, F.name); say(c, x + w, y, `${now} / ${most}`, { face: 'bold', align: 'right' }); }
  framed(c, 'meter', X, Y, W, 8, 3, (A, B) => { const P = plate(A, B, cut(2)); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? '#07050d' : i === 1 || i === A - 2 || j === 1 || j === B - 2 ? '#1d1626' : '#2d2436'; }; });
  const part = Math.max(0, Math.min(1, now / Math.max(1, most))), end = Math.round((W - 4) * part), full = part >= 1 || end < 3 ? end : end - 2;
  if (end > 0) { c.fill(X + 2, Y + 2, full, 1, F.l); c.fill(X + 2, Y + 3, full, 2, F.f); c.fill(X + 2, Y + 5, full, 1, F.s); if (full < end) c.fill(X + 2 + full, Y + 2, 2, 4, F.h); }
  return slim ? 22 : 30;
}

// ---------- people ----------
/** What stands behind a head: evening blue with the firelight coming up from below. */
const SKY = { on: ['#3d2f4e', '#7a4030', '#b86a35'], off: ['#26335c', '#202a50', '#1b2244'], dim: ['#2b2935', '#26242f', '#22202a'] } as const;
export interface PortraitOptions { readonly round?: boolean; readonly on?: boolean; readonly dim?: boolean; readonly h?: number; readonly scale?: number; readonly top?: number }
/** The real head of a figure. `top` is the row of the figure at the upper edge, in its own pixels. */
export function portrait(c: CampUi, x: number, y: number, s: number, looks: CampLooks, { round: ball = false, on = false, dim = false, h = s, scale = 2, top = 12.5 }: PortraitOptions = {}): void {
  const corner = ball ? round(s / 2) : cut(4), rim = on ? 3 : 2, kind = dim ? 'dim' : on ? 'on' : 'off', sky = SKY[kind];
  c.pixels(`sky:${kind}:${ball}`, x, y, s, h, (() => { const P = plate(s, h, corner); return (i: number, j: number) => P(i, j) ? sky[j > h * .8 ? 2 : j > h * .58 ? 1 : 0] : null; })());
  const figure = campFigure(looks, 'down', scale, c.art, dim ? 'moonlight' : undefined);
  if (figure) {
    c.context.save(); c.context.beginPath();
    if (ball) c.context.arc(x + s / 2, y + h / 2, s / 2 - rim + .5, 0, Math.PI * 2); else c.context.rect(x + rim, y + rim, s - rim * 2, h - rim * 2);
    c.context.clip();
    const left = Math.round(32 * scale - s / 2), from = Math.round(top * scale), sx = Math.max(0, left), sy = Math.max(0, from), wide = Math.min(figure.size - sx, s), high = Math.min(figure.size - sy, h);
    c.picture(figure.canvas, sx, sy, wide, high, x + sx - left, y + sy - from);
    c.context.restore();
  }
  c.pixels(`frame:${dim}:${on}:${ball}`, x, y, s, h, (() => { const P = plate(s, h, corner); return (i: number, j: number) => { const r = P(i, j); return !r || r.d >= rim ? null : r.d === 0 ? LOOK.rim : on ? (r.d === 1 ? (r.l > 0 ? '#ffe79a' : '#e9a63a') : '#7a4318') : r.l > 0 ? (dim ? '#56526a' : LOOK.line) : LOOK.soft; }; })());
}
/** Portraits follow the art that arrives later. */
export const artVersion = (): number => artDetailVersion();
export function dot(c: CampUi, x: number, y: number, r: number, colour: Colour): void { const on = disc(r, r, r); c.pixels(`dot:${r}:${colour}`, x, y, Math.ceil(r * 2), Math.ceil(r * 2), (i, j) => on(i, j) ? colour : null); }
/** A slip of parchment for the chosen line, a plank for the others: bright means "this one". */
export function slip(c: CampUi, x: number, y: number, w: number, h: number, on: boolean, look?: CampLook): void {
  if (on) framed(c, 'paper', x, y, w, h, 8, (W, H) => { const P = plate(W, H, cut(4)); return (i, j) => { const r = P(i, j); return !r ? null : j > H - 3 && r.d > 0 ? '#d9ae78' : r.d === 0 ? '#3a1420' : r.d === 1 ? (r.l > 0 ? '#ffe79a' : '#e9a63a') : r.d === 2 ? '#b4661c' : '#f8e3ba'; }; });
  else { const face = mix('#36211f', SMOKED.m, look?.hovered ? .85 : .5); framed(c, `slip:${face}`, x, y, w, h, 8, (W, H) => { const P = plate(W, H, cut(4)); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? SMOKED.o : r.d === 1 ? (r.l > 0 ? SMOKED.l : SMOKED.k) : j >= H - 4 ? SMOKED.d : face; }; }); }
  if (look?.focused) ring(c, x, y, w, h, true);
}
/** A sunken plate for a small fact. */
export function sunk(c: CampUi, x: number, y: number, w: number, h: number, ground: Colour = '#120e18', edge: Colour = '#07050d', low: Colour = '#343a58'): void {
  framed(c, `sunk:${ground}:${edge}:${low}`, x, y, w, h, 8, (W, H) => { const P = plate(W, H, cut(4)); return (i, j) => { const r = P(i, j); return !r ? null : r.d === 0 ? (r.l > 0 ? edge : low) : ground; }; });
}
/** A free place: a dashed outline. */
export function dashed(c: CampUi, x: number, y: number, w: number, h: number, lit: boolean, ball = false): void {
  const corner = ball ? round(w / 2) : cut(4);
  veil(c, x, y, w, h, corner, '#0a0812', ball ? .5 : .35);
  const ink = lit ? LOOK.gold : ball ? '#6d6786' : '#5a5570', P = plate(w, h, corner);
  c.pixels(`dashed:${ink}:${ball}`, x, y, w, h, (i, j) => {
    const r = P(i, j);
    if (!r || r.d > (ball ? 1 : 0)) return null;
    const a = Math.atan2(j - h / 2, i - w / 2) / Math.PI * 9;
    return (ball ? a - Math.floor(a) < .62 : (i + j) % 10 < 6) ? ink : null;
  });
}
/** Name and facts on a plank. x is its middle. */
export function namePlate(c: CampUi, x: number, y: number, name: string, line: string): { readonly x: number; readonly w: number } {
  const w = even(Math.max(measureText(name, 'title'), measureText(line)) + 44), X = even(x - w / 2);
  plank(c, X, y, w, 48); carved(c, x, y + 8, name, 'center'); say(c, x, y + 28, line, { colour: LOOK.beam, align: 'center' });
  return { x: X, w };
}
/** Over somebody's head: x is the middle, y the lower edge. */
export function nameTag(c: CampUi, x: number, y: number, name: string, facts: string): void {
  const a = measureText(name, 'bold'), w = a + 7 + measureText(facts) + 18, X = Math.round(x - w / 2);
  glass(c, X, y - 24, w, 24, { see: .72, line: '#3b4266', low: '#2a2f4c' }); say(c, X + 9, y - 18, name, { face: 'bold' }); say(c, X + 16 + a, y - 18, facts, { colour: '#ded8ea' });
}
export const nameTagWidth = (name: string, facts: string): number => measureText(name, 'bold') + measureText(facts) + 25;
