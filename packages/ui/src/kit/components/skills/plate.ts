import type { LoadedAsset } from '../../../assets.js';
import { drawArt } from '../../../art-density.js';
import { selectAtlasFrame } from '../../../sprite.js';
import { skillPlateSize, skillCurve, skillTrackLook, type ArtPoint, type SkillKind, type SkillLinkKind, type SkillMetal } from './roads.js';
import { ArtRaster, artPlate, artTextWidth, drawArtText, keptArt, mixColour, placeNoise, wrapNumber, type ArtPainter } from './raster.js';
import type { SkillView } from './state.js';

/** Plates, ranks, seals, links and flags of the skill window, ported from the approved drawings. All measures in art px, and every
 * context passed in here is in art px (`inArtPixels`). A state is never told by colour alone: lock, broken link, plus and tick say it too. */

interface Metal { readonly o: string; readonly d: string; readonly s: string; readonly f: string; readonly l: string; readonly h: string }
const METALS: Readonly<Record<SkillMetal | 'brass' | 'open' | 'dull', Metal>> = {
  iron: { o: '#12101c', d: '#333950', s: '#475069', f: '#626e88', l: '#a3b1c6', h: '#e4edf5' },
  rune: { o: '#0d0a20', d: '#262050', s: '#352e68', f: '#483f84', l: '#8678c8', h: '#c4b8f4' },
  oak: { o: '#26101a', d: '#74402a', s: '#985a33', f: '#bb7a42', l: '#e8b36c', h: '#fbd896' },
  wood: { o: '#1e0c18', d: '#552423', s: '#74362a', f: '#965033', l: '#cf8b52', h: '#eeb974' },
  copper: { o: '#2b0f18', d: '#7a3222', s: '#ab4f2c', f: '#d4733c', l: '#ffb27a', h: '#ffe3bd' },
  brass: { o: '#36121a', d: '#7c3a18', s: '#b4661c', f: '#e09a2e', l: '#ffcf5a', h: '#fff6c0' },
  open: { o: '#0a2028', d: '#145a3f', s: '#1f7a45', f: '#3aa04a', l: '#8fe06a', h: '#e2ffb0' },
  dull: { o: '#100d17', d: '#272839', s: '#373a4e', f: '#4a4e64', l: '#6a7088', h: '#8f97ac' },
};
const ROOT2 = Math.SQRT2;
type PlateSize = ReturnType<typeof skillPlateSize>;
/** How deep a point lies inside each shape: round a small step, square a skill of its own, star the end of a branch. */
const DEPTH: Readonly<Record<SkillKind, (x: number, y: number, size: PlateSize) => number>> = {
  step: (x, y, { r }) => r - Math.hypot(x, y),
  root: (x, y, { r }) => r - Math.max(Math.hypot(x, y) * .96, (Math.abs(x) + Math.abs(y)) * .72),
  major: (x, y, { r }) => Math.min(r - Math.abs(x), r - Math.abs(y), (r * 2 - 11 - Math.abs(x) - Math.abs(y)) / ROOT2),
  cap: (x, y, { r, d = r }) => Math.max(Math.min(r - Math.abs(x), r - Math.abs(y), (r * 2 - 14 - Math.abs(x) - Math.abs(y)) / ROOT2), (d - Math.abs(x) - Math.abs(y)) / ROOT2),
};
/** What a plate shows; a part of `SkillView`, so a list can draw a plate of another shape. */
export type SkillPlateView = Pick<SkillView, 'kind' | 'rank' | 'max' | 'gear' | 'planned' | 'state' | 'fits' | 'level'>;
/** `ranks` false: no ranks or lock below. `seal`: only plus or tick. */
export interface SkillPlateOptions { readonly small?: boolean; readonly below?: boolean; readonly seal?: boolean }
export const skillLocked = (view: Pick<SkillView, 'state' | 'planned'>): boolean => view.planned === 0 && (view.state === 'later' || view.state === 'level' || view.state === 'before');

export function rasterBox(raster: ArtRaster, x: number, y: number, width: number, height: number, edge: string, face: string, light: string): void {
  const plate = artPlate(width, height, { cut: 3 });
  raster.paint(x, y, width, height, (i, j) => { const at = plate(i, j); return !at ? null : at.d === 0 ? edge : at.d === 1 && at.l > 0 ? light : face; });
}
/** A small box with cut corners, painted as rectangles. */
export function paintArtBox(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, edge: string, face: string, light: string): void {
  context.drawImage(keptArt(`box:${width}:${height}:${edge}:${face}:${light}`, () => { const raster = new ArtRaster(width, height); rasterBox(raster, 0, 0, width, height, edge, face, light); return raster.toCanvas(); }), x, y);
}
const bolt = (raster: ArtRaster, x: number, y: number, metal: Metal) => raster.paint(x - 2, y - 2, 5, 5, (i, j) => { const q = Math.hypot(i - 2, j - 2); return q > 2.3 ? null : q > 1.5 ? metal.o : i + j < 4 ? metal.h : metal.l; });
const jewel = (raster: ArtRaster, x: number, y: number, r: number, [dark, mid, light]: readonly [string, string, string]) => raster.paint(x - r - 1, y - r - 1, r * 2 + 3, r * 2 + 3, (i, j) => {
  const q = Math.abs(i - r - 1) + Math.abs(j - r - 1); return q > r + 1 ? null : q > r - .1 ? '#140a18' : j < r + 1 ? i < r + 1 ? light : mid : i < r + 1 ? mid : dark; });
const seal = (raster: ArtRaster, x: number, y: number, kind: 'plus' | 'tick') => {
  const metal = kind === 'plus' ? METALS.open : { ...METALS.brass, f: '#f7b636' }, ink = kind === 'plus' ? '#ffffff' : '#36121a';
  raster.paint(x - 9, y - 9, 19, 19, (i, j) => { const q = Math.hypot(i - 9, j - 9); return q > 9.2 ? null : q > 7.9 ? metal.o : q > 6.8 ? i + j < 18 ? metal.h : metal.d : metal.f; });
  raster.paint(x - 6, y - 6, 13, 13, (a, b) => { const i = a - 6, j = b - 6;
    const on = kind === 'plus' ? Math.abs(i) < 1.6 && Math.abs(j) < 4.6 || Math.abs(j) < 1.6 && Math.abs(i) < 4.6 : i <= -1 ? Math.abs(j - i - 3) < 1.6 && i > -5 && j < 4.5 : Math.abs(j + i - 1.4) < 1.7 && i < 5;
    return on ? ink : null; });
};
const LOCK = ['..aaaa..', '.aa..aa.', '.aa..aa.', 'aaaaaaaa', 'aaabbaaa', 'aaabbaaa', 'aaaaaaaa', 'aaaaaaaa'], BROKEN = ['.aaaa......aaaa.', 'aa..aa.bb.aa..aa', 'aa....b..b....aa', 'aa..aa.bb.aa..aa', '.aaaa......aaaa.'];
const glyph = (raster: ArtRaster, rows: readonly string[], x: number, y: number, a: string, b: string) => rows.forEach((row, j) => [...row].forEach((letter, i) => { if (letter !== '.') raster.set(x + i, y + j, letter === 'a' ? a : b); }));
/** The closed lock (8 x 8) or the broken link (16 x 5). */
export function paintSkillGlyph(context: CanvasRenderingContext2D, kind: 'lock' | 'broken', x: number, y: number, ink: string, accent: string): void {
  context.drawImage(keptArt(`glyph:${kind}:${ink}:${accent}`, () => { const raster = new ArtRaster(16, 8); glyph(raster, kind === 'lock' ? LOCK : BROKEN, 0, 0, ink, accent); return raster.toCanvas(); }), x, y);
}

export const skillPipsWidth = (view: Pick<SkillView, 'max' | 'gear'>): number => view.max * 8 + 5 + (view.gear > 0 ? view.gear * 8 + 2 : 0);
/** Ranks: filled squares, green ones that are planned, empty ones, and blue diamonds for ranks lent by worn things. */
function rasterPips(raster: ArtRaster, x: number, y: number, view: SkillPlateView): void {
  rasterBox(raster, x, y, skillPipsWidth(view), 12, '#120b14', '#241a26', '#4a3a48');
  for (let k = 0; k < view.max; k += 1) raster.paint(x + 3 + k * 8, y + 3, 7, 6, (i, j) => { const edge = i === 0 || j === 0 || i === 6 || j === 5;
    return k < view.rank ? edge ? j === 0 || i === 0 ? '#fff2a8' : '#b4661c' : '#ffc63e' : k < view.rank + view.planned ? edge ? '#a8e56c' : '#1f7a45' : edge ? '#6e6076' : '#171019'; });
  for (let k = 0; k < view.gear; k += 1) raster.paint(x + 4 + (view.max + k) * 8, y + 2, 8, 8, (i, j) => { const q = Math.abs(i - 3.5) + Math.abs(j - 3.5); return q > 4 ? null : q > 3 ? '#a4e4ff' : '#2470bd'; });
}
export function paintSkillPips(context: CanvasRenderingContext2D, x: number, y: number, view: SkillPlateView): void {
  context.drawImage(keptArt(`pips:${view.rank}:${view.planned}:${view.max}:${view.gear}`, () => { const raster = new ArtRaster(skillPipsWidth(view), 12); rasterPips(raster, 0, 0, view); return raster.toCanvas(); }), x, y);
}

function rimOf(view: SkillPlateView, metal: SkillMetal): Metal {
  return skillLocked(view) ? METALS.dull : view.state === 'full' ? METALS.brass : view.rank === 0 ? METALS.open : METALS[metal];
}
/** The rim of a plate with everything that hangs on it; the middle stays open for the picture behind it. */
function plateArt(view: SkillPlateView, track: string, { small = false, below = true, seal: sealed = true }: SkillPlateOptions): { readonly image: HTMLCanvasElement; readonly middle: number } {
  const size = skillPlateSize(view.kind, small), locked = skillLocked(view), look = skillTrackLook(track), metal = rimOf(view, look.metal), out = (size.d ?? size.r) + 12, middle = out + 16, half = size.icon / 2;
  const image = keptArt(['plate', view.kind, small, below, sealed, track, view.state, view.rank, view.planned, view.max, view.gear, view.fits, locked && view.level].join(':'), () => {
    const raster = new ArtRaster(middle * 2, middle * 2), depth = DEPTH[view.kind], open = !locked && view.rank === 0 && view.state !== 'full';
    for (let j = -out; j <= out; j += 1) for (let i = -out; i <= out; i += 1) {
      const x = i + .5, y = j + .5, d = depth(x, y, size), px = middle + i, py = middle + j;
      if (d < 0) { if (depth(x - 2, y - 3, size) > 0) raster.set(px, py, '#120b14'); else if (open && d > -4 && d < -2 && (i + j & 3) < 2) raster.set(px, py, METALS.open.l); continue; }
      if (d >= size.rim - 1) { if (i < -half || j < -half || i >= half || j >= half) raster.set(px, py, metal.o); continue; }
      const gx = depth(x + 1, y, size) - depth(x - 1, y, size), gy = depth(x, y + 1, size) - depth(x, y - 1, size), light = (gx * .6 + gy * .8) / (Math.hypot(gx, gy) || 1);
      raster.set(px, py, d < 1.4 ? metal.o : d < 2.5 ? light > .2 ? metal.h : light > -.3 ? metal.l : metal.s : d >= size.rim - 2 ? metal.o : d >= size.rim - 3 ? light > .2 ? metal.d : metal.l : light > .5 ? metal.l : light > -.4 ? metal.f : metal.s);
    }
    if (view.kind === 'major' || view.kind === 'cap') { const e = size.r - (view.kind === 'cap' ? 10 : 9); for (const a of [-1, 1]) for (const b of [-1, 1]) bolt(raster, middle + a * e, middle + b * e, locked ? METALS.dull : METALS.brass); }
    if (size.d) { const e = size.d - 8; for (const [a, b] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) jewel(raster, middle + a * e, middle + b * e, 5, locked ? ['#3b3f54', '#565c74', '#7d859c'] : look.gem); }
    const foot = middle + (size.d ? size.r + 1 : size.r - 4); let words: { readonly text: string; readonly x: number; readonly y: number } | null = null;
    if (below && view.kind !== 'root') {
      if (!locked) rasterPips(raster, middle - (skillPipsWidth(view) >> 1), foot, view);
      else if (view.state === 'level') { const text = String(view.level), width = 20 + artTextWidth(text), left = middle - (width >> 1); rasterBox(raster, left, foot, width, 14, '#0d0a12', '#2b2838', '#6a7088'); glyph(raster, LOCK, left + 4, foot + 3, '#e6dcea', '#2b2838'); words = { text, x: left + 15, y: foot + 4 }; }
      else if (view.state === 'later') { const text = 'later', width = artTextWidth(text) + 10; rasterBox(raster, middle - (width >> 1), foot, width, 14, '#0d0a12', '#1c1a26', '#4c5064'); words = { text, x: middle - (width >> 1) + 5, y: foot + 4 }; }
      else { rasterBox(raster, middle - 12, foot, 24, 14, '#0d0a12', '#2b2838', '#6a7088'); glyph(raster, BROKEN, middle - 8, foot + 5, '#c9c0d0', '#ffb347'); }
    }
    if (sealed && view.kind !== 'root') { const e = Math.round(size.d ? size.r - 3 : view.kind === 'step' ? size.r * .72 : size.r - 5); if (view.fits) seal(raster, middle + e, middle - e, 'plus'); else if (view.state === 'full') seal(raster, middle + e, middle - e, 'tick'); }
    const badge = sealed && view.gear > 0 ? `+${view.gear}` : null; if (badge) rasterBox(raster, middle - size.r - 4, middle - size.r + 4, artTextWidth(badge) + 10, 15, '#10163c', '#2470bd', '#8fd4ff');
    const canvas = raster.toCanvas(), context = canvas.getContext('2d');
    if (context && words) drawArtText(context, words.text, words.x, words.y, { colour: '#ffffff' });
    if (context && badge) drawArtText(context, badge, middle - size.r + 1, middle - size.r + 8, { colour: '#ffffff' });
    return canvas;
  });
  return { image, middle };
}
/** Draws the square picture of a skill, `size` art px wide. `tone`: cold for what is locked, dim for what is in the background. */
export function paintSkillPicture(context: CanvasRenderingContext2D, asset: LoadedAsset | undefined, x: number, y: number, size: number, tone?: 'cold' | 'dim', crop = 0): void {
  const frame = asset && selectAtlasFrame(asset.metadata, 'base'); if (!asset || !frame) { context.fillStyle = '#2a1a22'; context.fillRect(x, y, size, size); return; }
  const cut = crop / size * frame.width;
  context.save(); context.beginPath(); context.rect(x, y, size, size); context.clip();
  drawArt(context, asset.image, frame.x + cut / 2, frame.y + cut / 2, frame.width - cut, frame.height - cut, x, y, size, size);
  // Grey and dark, as a stone relief: the light stays, the colour goes.
  if (tone === 'cold') { context.globalCompositeOperation = 'saturation'; context.fillStyle = '#000000'; context.fillRect(x, y, size, size); context.globalCompositeOperation = 'source-over'; context.fillStyle = 'rgba(26, 24, 38, .53)'; context.fillRect(x, y, size, size); }
  if (tone === 'dim') { context.fillStyle = 'rgba(0, 0, 0, .28)'; context.fillRect(x, y, size, size); }
  context.restore();
}
/** A whole plate, its middle at (x, y). */
export function paintSkillPlate(context: CanvasRenderingContext2D, asset: LoadedAsset | undefined, x: number, y: number, view: SkillPlateView, track: string, options: SkillPlateOptions = {}): void {
  const size = skillPlateSize(view.kind, options.small), { image, middle } = plateArt(view, track, options), half = size.icon / 2;
  paintSkillPicture(context, asset, x - half, y - half, size.icon, skillLocked(view) ? 'cold' : undefined); context.drawImage(image, x - middle, y - middle);
}
/** Four bright corners round the chosen plate. `focused` paints them white. */
export function paintSkillCorners(context: CanvasRenderingContext2D, x: number, y: number, kind: SkillKind, small: boolean, colour = '#ffcf5a'): void {
  const size = skillPlateSize(kind, small), e = (size.d ?? size.r) + 7;
  context.drawImage(keptArt(`corners:${e}:${colour}`, () => { const raster = new ArtRaster(e * 2 + 1, e * 2 + 1);
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (let k = 0; k < 15; k += 1) for (let w = 0; w < 5; w += 1) { const ink = w === 0 || w === 4 || k === 14 ? '#1a0c10' : w === 1 ? '#fffbe0' : colour;
      raster.set(e + a * (e - k), e + b * (e - w), ink); raster.set(e + a * (e - w), e + b * (e - k), k > 3 ? ink : w === 0 || k === 0 ? '#1a0c10' : '#fffbe0'); }
    return raster.toCanvas(); }), x - e, y - e);
}

// ---------- links: a line of points, painted by how far along (s) and how far to the side (d) ----------
export type SkillLinkState = 'lit' | 'next' | 'cold';
type LinkPainter = (s: number, d: number) => string | null;
type FiveInks = readonly [string, string, string, string, string];
const byState = <T>(lit: T, next: T, cold: T): Readonly<Record<SkillLinkState, T>> => ({ lit, next, cold });
const STEEL = byState<FiveInks>(['#2a0f12', '#6b3a1c', '#d98a2c', '#ffd268', '#fff6cc'], ['#0a2028', '#1f5a3a', '#56a850', '#a8e56c', '#e8ffc0'], ['#0e0b14', '#232433', '#3a3d50', '#565b72', '#7c839a']);
const VINE = byState<FiveInks>(['#0b2532', '#1f6a38', '#3fa644', '#8fdc55', '#e0ff9a'], ['#12261c', '#2f7a34', '#7cc23c', '#c8f060', '#f4ffc0'], ['#1c0f14', '#3b2420', '#5a3a2a', '#7a5438', '#99744c']);
const ROAD = byState<FiveInks>(['#2a1a1c', '#a8743c', '#e8b860', '#ffe49a', '#fff6cc'], ['#12241e', '#6a7a3c', '#a8c05a', '#d8ec8a', '#8fe06a'], ['#141a20', '#33404a', '#465560', '#5a6a74', '#465560']);
const ROPE = byState<readonly [string, string, string, string]>(['#2a1418', '#a8682c', '#e8b45c', '#ffe8a8'], ['#0e2a24', '#3f8a44', '#8fd05a', '#e8ffb0'], ['#0c1424', '#2c3c54', '#44587a', '#5c7298']);
const PIPE = byState<FiveInks>(['#1c0c12', '#6a321e', '#b8683a', '#eea85c', '#ffe0a8'], ['#0e2020', '#4a4a30', '#8a7a48', '#c8b870', '#f0f0b0'], ['#0e1218', '#262e38', '#3c4854', '#566470', '#7c8c98']);
const PIPE_GLASS = byState<readonly [string, string, string] | null>(['#c8501a', '#ff9a2a', '#fff0a0'], ['#1f7a45', '#5ac850', '#d8ffa0'], null);
const HUES: Readonly<Record<string, readonly [string, string, string]>> = { fire: ['#7a241c', '#f0702a', '#ffd268'], rain: ['#1a3a7c', '#3a86e0', '#b0e4ff'], wisp: ['#1a5a7c', '#27a9b8', '#a6fbf4'] }, NEXT_HUE = ['#1f5a3a', '#56a850', '#d8ffa0'] as const;
const LINKS: Readonly<Record<SkillLinkKind, (state: SkillLinkState, lane: string) => LinkPainter>> = {
  chain: state => { const m = STEEL[state]; return (s, d) => { const p = wrapNumber(s, 16), up = d < 0, q = Math.hypot((p - 5) / 7.4, d / 5.6), e = Math.hypot((p >= 5 ? p - 13 : p + 3) / 5.2, d / 2.4);
    if (e < 1) return e > .74 ? m[0] : up ? m[4] : m[2];
    return q >= 1 ? null : q > .82 ? m[0] : q > .5 ? up ? m[3] : m[1] : q > .36 ? m[0] : null; }; },
  vine: state => { const m = VINE[state]; return (s, d) => { const w = d - Math.sin(s / 10) * 2.4, a = Math.abs(w);
    if (state !== 'cold') { const n = Math.floor(s / 15), side = n % 2 ? 1 : -1, p = wrapNumber(s, 15) - 7, v = w * side - 6.5, q = Math.hypot((p - v * .5) / 5, v / 4.4);
      if (state === 'lit' && n % 3 === 1) { const r = Math.hypot(p, w * side - 6); if (r < 4) return r < 1.5 ? '#ffcf3f' : r < 3.2 ? '#fff6e0' : '#a8567c'; }
      if (q < 1) return q > .74 ? m[0] : p + v < 0 ? m[3] : m[2]; }
    return a >= 3.6 ? null : a > 2.6 ? m[0] : w < -.6 ? m[3] : w < 1.2 ? m[2] : m[1]; }; },
  light: (state, lane) => { const hue = state === 'next' ? NEXT_HUE : HUES[lane] ?? HUES['wisp']!; return (s, d) => {
    if (state === 'cold') { const q = Math.abs(wrapNumber(s, 12) - 6) + Math.abs(d); return q < 2 ? '#7a6cc0' : q < 3.4 ? '#2c2468' : null; }
    const q = Math.min(Math.abs(d - Math.sin(s / 8) * 3.6), Math.abs(d + Math.sin(s / 8) * 3.6));
    if (state === 'next') { const p = wrapNumber(s, 14); return q < 1 && p < 9 ? hue[2] : q < 2.2 && p < 10 ? hue[1] : null; }
    const g = Math.abs(wrapNumber(s, 44) - 22) + Math.abs(d); if (g < 6) return g < 2.6 ? '#ffffff' : g < 4.6 ? hue[2] : hue[0];
    return q < 1.1 ? '#ffffff' : q < 2 ? hue[2] : q < 3.2 ? hue[1] : Math.abs(d) < 6 && q < 4.2 ? hue[0] : null; }; },
  road: state => { const m = ROAD[state]; return (s, d) => { const a = Math.abs(d); if (a > 7.4) return null; if (a > 6.3) return m[0]; if (state === 'next' && a > 5.2) return wrapNumber(s, 10) < 6 ? m[4] : m[0];
    const row = Math.floor((d + 7) / 4.6), u = s + row * 5, k = Math.floor(u / 11), e = wrapNumber(u, 11), v = wrapNumber(d + 7, 4.6); return e < 1.1 || v < .9 ? state === 'cold' ? '#232c34' : m[0] : v < 1.9 ? m[3] : placeNoise(k, row, 3) > .5 ? m[2] : m[1]; }; },
  rope: state => { const m = ROPE[state], cold = state === 'cold'; return (s, d) => { const n = wrapNumber(s, 52) - 26, q = Math.hypot(n, d);
    if (q < 6.4) return q > 5.2 ? m[0] : d < -2.6 ? cold ? '#8094b4' : '#ffb09a' : Math.abs(n) < 1.6 ? cold ? '#8094b4' : '#fff6e0' : cold ? '#54688a' : d < 2 ? '#d8483c' : '#96283a';
    const a = Math.abs(d); if (a > 4) return null; if (a > 2.9) return m[0]; const t = wrapNumber(s + d * 1.6, 7); return t < 1.4 ? m[1] : t < 3.4 ? m[3] : t < 5.4 ? m[2] : m[1]; }; },
  pipe: state => { const m = PIPE[state], glass = PIPE_GLASS[state]; return (s, d) => { const p = wrapNumber(s, 40), a = Math.abs(d); if (p < 6) return a > 7.2 ? null : a > 6 || p < 1 || p >= 5 ? m[0] : d < -3 ? m[4] : d < 1.5 ? m[3] : m[1];
    if (a > 5.4) return null; if (a > 4.3) return m[0];
    if (p > 13 && p < 33 && a < 3.2) { if (p < 14.4 || p > 31.6 || a > 2.3) return m[0]; if (!glass) return d < -.8 ? '#2a323c' : '#161c22'; return d < -1.2 ? glass[2] : wrapNumber(s + d * 2, 12) < 5 ? glass[1] : glass[0]; }
    return d < -2.4 ? m[4] : d < 0 ? m[3] : d < 2.4 ? m[2] : m[1]; }; },
};
/** Paints a line of points: every pixel near it takes its colour from the nearest place on the line. */
export function rasterAlong(raster: ArtRaster, points: readonly ArtPoint[], reach: number, painter: LinkPainter): void {
  const best = new Map<number, readonly [near: number, s: number, d: number]>(), row = raster.width; let start = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const [ax, ay] = points[index]!, [bx, by] = points[index + 1]!, length = Math.hypot(bx - ax, by - ay); if (!length) continue;
    const ux = (bx - ax) / length, uy = (by - ay) / length, x0 = Math.max(0, Math.floor(Math.min(ax, bx) - reach)), x1 = Math.min(row - 1, Math.ceil(Math.max(ax, bx) + reach));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - reach)), y1 = Math.min(raster.height - 1, Math.ceil(Math.max(ay, by) + reach));
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) { const px = x + .5 - ax, py = y + .5 - ay, t = Math.max(0, Math.min(length, px * ux + py * uy)), near = Math.hypot(px - ux * t, py - uy * t);
      if (near > reach) continue; const key = y * row + x, known = best.get(key); if (!known || near < known[0]) best.set(key, [near, start + t, ux * py - uy * px < 0 ? -near : near]); }
    start += length;
  }
  for (const [key, [, s, d]] of best) { const colour = painter(s, d); if (colour) raster.set(key % row, Math.floor(key / row), colour); }
}
export const LINK_REACH = 11;
export function skillLinkPainter(kind: SkillLinkKind, state: SkillLinkState, lane = ''): LinkPainter { return LINKS[kind](state, lane); }
/** One link as a picture of its own, with the place of its corner. */
export function skillLinkArt(kind: SkillLinkKind, state: SkillLinkState, lane: string, from: ArtPoint, to: ArtPoint, bend: number): { readonly image: HTMLCanvasElement; readonly x: number; readonly y: number } {
  const points = skillCurve(from, to, bend), x = Math.floor(Math.min(from[0], to[0])) - 12, y = Math.floor(Math.min(...points.map(point => point[1]))) - 12, width = Math.ceil(Math.max(from[0], to[0])) + 13 - x, height = Math.ceil(Math.max(...points.map(point => point[1]))) + 13 - y;
  return { x, y, image: keptArt(['link', kind, state, lane, from, to, bend].join(':'), () => { const raster = new ArtRaster(width, height); rasterAlong(raster, points.map(([px, py]) => [px - x, py - y]), LINK_REACH, skillLinkPainter(kind, state, lane)); return raster.toCanvas(); }) };
}

// ---------- flags ----------
/** The pennant of a level. Returns its width. */
export function paintSkillFlag(context: CanvasRenderingContext2D, x: number, y: number, text: string, dark: boolean): number {
  const width = artTextWidth(text) + 14;
  context.drawImage(keptArt(`flag:${width}:${dark}`, () => { const raster = new ArtRaster(width, 19), point: ArtPainter = (i, j) => { const end = width - 1 - Math.abs(j - 9) * .55; if (i > end) return null;
    return j === 0 || j === 18 || i === 0 || i >= end - 1 ? '#1a0c12' : j < 3 ? dark ? '#6a6078' : '#ffc95a' : dark ? '#38303f' : '#8c2432'; }; raster.paint(0, 0, width, 19, point); return raster.toCanvas(); }), x, y);
  drawArtText(context, text, x + 7, y + 6, { colour: dark ? '#d8d0e0' : '#ffffff' }); return width;
}
export const skillYouText = (level: number, room: number): string => { const text = `You, level ${level}`; return artTextWidth(text) + 18 > room ? `You, ${level}` : text; };
/** Ends at x. */
export function paintSkillYou(context: CanvasRenderingContext2D, x: number, y: number, text: string): void {
  const width = artTextWidth(text) + 18; paintArtBox(context, x - width, y, width, 19, '#36121a', '#ffc23e', '#fff6c0'); drawArtText(context, text, x - width + 9, y + 6, { colour: '#2a0f14' });
}
/** Points to spend, as a small green plate. Returns its width. */
export function paintSkillBadge(context: CanvasRenderingContext2D, x: number, y: number, text: string): number {
  const width = artTextWidth(text) + 13; paintArtBox(context, x, y, width, 16, '#0a2028', '#1f7a45', '#a8e56c'); drawArtText(context, text, x + Math.round(width / 2), y + 4, { colour: '#ffffff', align: 'center' }); return width;
}
export function skillTabFace(face: string, dark: boolean, chosen: boolean): { readonly fill: string; readonly light: string; readonly edge: string } {
  const fill = chosen ? face : mixColour(face, dark ? '#000000' : '#6b4020', dark ? .38 : .34);
  return { fill, light: chosen ? dark ? mixColour(face, '#ffcb8a', .55) : '#fff8e4' : mixColour(fill, '#ffd9a0', .25), edge: dark ? '#0d060c' : '#4a2620' };
}
/** The folder tab of a track; the chosen one joins the page below it. */
export function paintSkillTab(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, face: string, dark: boolean, chosen: boolean): void {
  const colours = skillTabFace(face, dark, chosen);
  context.drawImage(keptArt(`tab:${width}:${height}:${face}:${chosen}`, () => { const raster = new ArtRaster(width, height), top = chosen ? 0 : 4, plate = artPlate(width, height + 30 - top, [{ r: 9 }, { r: 9 }, 0, 0]);
    raster.paint(0, 0, width, height, (i, j) => { const at = plate(i, j - top); return !at ? null : at.d === 0 ? colours.edge : at.d === 1 ? at.l > 0 ? colours.light : mixColour(colours.fill, '#000000', .3) : colours.fill; }); return raster.toCanvas(); }), x, y);
}
/** A filter chip of the phone: round corners, lit when chosen. */
export function paintSkillChip(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, face: string, dark: boolean, chosen: boolean): void {
  const fill = chosen ? dark ? '#8a5a1c' : '#ffd98c' : mixColour(face, dark ? '#000000' : '#a87848', dark ? .34 : .3);
  context.drawImage(keptArt(`chip:${width}:${height}:${face}:${chosen}`, () => { const raster = new ArtRaster(width, height), plate = artPlate(width, height, { r: 12 });
    raster.paint(0, 0, width, height, (i, j) => { const at = plate(i, j); return !at ? null : at.d === 0 ? dark ? '#0d060c' : '#4a2620' : at.d < (chosen ? 3 : 2) ? chosen ? '#ffcf5a' : mixColour(fill, '#ffffff', .2) : fill; }); return raster.toCanvas(); }), x, y);
}
