import type { ArtPoint, SkillRoad } from './roads.js';
import { skillCurve } from './roads.js';
import { ArtRaster, keptArt } from './raster.js';
import type { SkillTrackState } from './state.js';

/** The moment of learning: light runs down the link from the skill before, the plate bursts, and it is yours. Seconds from the press. */
export const MOMENT = { run: .25, burst: .4, glow: .6, end: 1 } as const;
export interface SkillMoment { readonly id: string; readonly track: string; /** The road as it was, shown until the light arrives. */ readonly before: SkillTrackState; readonly after: SkillTrackState; readonly rank: number }
/** Keeps the newest moment and its clock. The clock starts at the first picture, so a hidden window misses nothing. */
export class SkillMoments {
  private now: SkillMoment | null = null; private since: number | null = null; private spent = 0;
  begin(moment: SkillMoment): void { this.now = moment; this.since = null; this.spent = 0; }
  clear(): void { this.now = null; }
  get current(): SkillMoment | null { return this.now; }
  /** Seconds into the moment, or null when none is running. */
  at(milliseconds: number, reducedMotion: boolean): number | null {
    if (!this.now) return null; if (reducedMotion) { this.now = null; return null; }
    this.since ??= milliseconds; this.spent = Math.max(0, (milliseconds - this.since) / 1000);
    if (this.spent >= MOMENT.end) { this.now = null; return null; } return this.spent;
  }
}

const GOLD = ['#7a2a14', '#f0962a', '#ffd268', '#fff6c0', '#ffffff'] as const;
type Context = CanvasRenderingContext2D;
const dot = (context: Context, x: number, y: number, colour: string, size = 1) => { context.fillStyle = colour; context.fillRect(Math.round(x), Math.round(y), size, size); };
const star = (context: Context, x: number, y: number, r: number) => { if (r > 0) context.drawImage(keptArt(`star:${r}`, () => { const raster = new ArtRaster(r * 2 + 1, r * 2 + 1);
  raster.paint(0, 0, r * 2 + 1, r * 2 + 1, (a, b) => { const i = a - r, j = b - r, k = (Math.abs(i) * Math.abs(j) * 1.4 + Math.hypot(i, j) * .9) / r; return k >= 1 ? null : k < .3 ? GOLD[4] : k < .6 ? GOLD[3] : GOLD[2]; }); return raster.toCanvas(); }), Math.round(x) - r, Math.round(y) - r); };
const chance = (i: number, q: number, seed: number) => { const value = Math.sin((i + 1) * 12.9898 + q * 78.233 + seed) * 43758.5453; return value - Math.floor(value); };
function sparks(context: Context, x: number, y: number, count: number, from: number, to: number, seed: number, length = 5): void {
  for (let i = 0; i < count; i += 1) { const angle = i / count * Math.PI * 2 + chance(i, 1, seed) * .5, r = from + chance(i, 2, seed) * (to - from), l = 2 + chance(i, 3, seed) * length;
    for (let k = 0; k < l; k += 1) dot(context, x + Math.cos(angle) * (r + k), y + Math.sin(angle) * (r + k), k > l - 2 ? GOLD[4] : k > l / 2 ? GOLD[2] : GOLD[1], 2); }
}
/** Light on what is painted already, in hard steps. */
function shine(context: Context, x: number, y: number, colour: string, steps: readonly (readonly [radius: number, strength: number])[]): void {
  context.save(); context.fillStyle = colour; let inner = 0; const cx = Math.round(x), cy = Math.round(y);
  for (const [radius, strength] of steps) { context.globalAlpha = strength;
    for (let j = -radius; j <= radius; j += 2) { const out = Math.round(Math.sqrt(Math.max(0, radius * radius - j * j)) / 2) * 2, gap = Math.abs(j) < inner ? Math.round(Math.sqrt(inner * inner - j * j) / 2) * 2 : 0;
      if (gap > 0) { context.fillRect(cx - out, cy + j, out - gap, 2); context.fillRect(cx + gap, cy + j, out - gap, 2); } else context.fillRect(cx - out, cy + j, out * 2, 2); }
    inner = radius; }
  context.restore();
}
const rays = (grown: number) => keptArt(`rays:${grown}`, () => { const raster = new ArtRaster(225, 225);
  raster.paint(0, 0, 225, 225, (a, b) => { const i = a - 112, j = b - 112, d = Math.hypot(i, j), e = Math.max(Math.abs(i), Math.abs(j), (Math.abs(i) + Math.abs(j)) * .72), turn = (Math.atan2(j, i) / Math.PI / 2 + 1) * 16, k = Math.abs(turn % 1 - .5) * 2, long = (Math.floor(turn) % 2 ? 108 : 82) * grown / 3;
    if (e > 41 && e < 49) return e < 43 || e > 47 ? GOLD[2] : GOLD[4];
    return e > 45 && d < long && k < .34 * (1 - (d - 40) / 90) ? d < 62 ? GOLD[4] : d < 80 ? GOLD[3] : GOLD[2] : null; });
  return raster.toCanvas(); });
/** Paints the moment on the road, in art px. */
export function paintSkillMoment(context: Context, road: SkillRoad, moment: SkillMoment, seconds: number): void {
  const place = road.places.get(moment.id); if (!place) return; const { x, y } = place;
  if (seconds < MOMENT.run) {
    const owned = (id: string) => { const skill = moment.before.skills.get(id); return skill !== undefined && (skill.kind === 'root' || skill.rank > 0); };
    const link = road.links.find(entry => entry.to === moment.id && owned(entry.from)) ?? road.links.find(entry => entry.from === moment.id && owned(entry.to)), start = link && road.places.get(link.from), end = link && road.places.get(link.to);
    if (!link || !start || !end) { shine(context, x, y, '#ffd268', [[30, .3], [52, .16]]); return; }
    const way = skillCurve([start.x, start.y], [end.x, end.y], link.bend, 200), share = seconds / MOMENT.run, along = (q: number): ArtPoint => way[Math.max(0, Math.min(200, Math.round((link.to === moment.id ? q : 1 - q) * 200)))]!;
    const [px, py] = along(share); shine(context, px, py, '#ffd268', [[16, .5], [30, .28], [48, .14]]); star(context, px, py, 19); sparks(context, px, py, 12, 16, 34, Math.floor(share * 6));
    for (const [back, size] of [[.12, 6], [.2, 4], [.28, 3]] as const) if (share > back) { const [qx, qy] = along(share - back); star(context, qx, qy, size); }
    return;
  }
  if (seconds < MOMENT.burst) { const share = (seconds - MOMENT.run) / (MOMENT.burst - MOMENT.run), grown = Math.min(3, 1 + Math.floor(share * 3));
    shine(context, x, y, '#ffcf5a', [[60, .42], [82, .26], [108, .13]]); context.drawImage(rays(grown), x - 112, y - 112); context.save(); context.globalAlpha = .5 * (1 - share); context.fillStyle = '#ffffff'; context.fillRect(x - 36, y - 36, 72, 72); context.restore(); sparks(context, x, y, 26, 40 + share * 24, 80 + share * 42, 5, 8); return; }
  const fade = 1 - (seconds - MOMENT.burst) / (MOMENT.end - MOMENT.burst);
  shine(context, x, y, '#ffcf5a', [[62, .2 * fade], [92, .1 * fade]]); sparks(context, x, y + 8 + (1 - fade) * 26, Math.round(18 * fade), 66, 112 + (1 - fade) * 20, 9, 2);
}
