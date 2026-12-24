import { skillPlateBox, type SkillRoad, type SkillRoadPlace } from './roads.js';
import type { SkillTrackState, SkillView } from './state.js';

/** Camera pose in road art pixels: (x, y) is the viewport top-left on the road, zoom is viewport art px per road art px. */
export interface SkillRoadPose {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/** Viewport and background dimensions, all in art pixels (2 art px = 1 logical px). */
export interface SkillRoadBounds {
  readonly viewW: number;
  readonly viewH: number;
  readonly bgW: number;
  readonly bgH: number;
}

const GLIDE_MS = 160;
const EPS = 1e-4;

/** Smallest zoom where the background fills the whole frame so its edge is never visible. */
export function skillRoadMinZoom(bounds: SkillRoadBounds): number {
  return Math.max(0.1, bounds.viewW / Math.max(1, bounds.bgW), bounds.viewH / Math.max(1, bounds.bgH));
}

export function skillRoadMaxZoom(bounds: SkillRoadBounds): number {
  return Math.max(3, skillRoadMinZoom(bounds) * 2.5);
}

/**
 * Preferred zoom stops, starting at `minZoom` (fills the frame) and preferring steps that keep whole screen pixels
 * per art pixel (`artPixelScale` = screen pixels per art pixel, e.g. 1 on a 2x display, 2 on HiDPI 2x).
 */
export function skillRoadZoomSteps(bounds: SkillRoadBounds, artPixelScale = 1): readonly number[] {
  const min = skillRoadMinZoom(bounds), max = skillRoadMaxZoom(bounds);
  const unit = artPixelScale > 0 && Number.isFinite(artPixelScale) ? artPixelScale : 1;
  const steps: number[] = [min];
  const maxInteger = Math.ceil(max * unit);
  for (let k = 1; k <= maxInteger; k += 1) {
    const z = k / unit;
    if (z <= min + 0.08 || z > max + EPS) continue;
    if (z - steps.at(-1)! < 0.45) continue;
    steps.push(Math.min(max, z));
  }
  if (steps.length === 1) steps.push(Math.min(max, Math.max(min * 1.5, 2)));
  return steps;
}

export function clampRoadPose(pose: SkillRoadPose, bounds: SkillRoadBounds): SkillRoadPose {
  const min = skillRoadMinZoom(bounds), max = skillRoadMaxZoom(bounds);
  const zoom = Math.max(min, Math.min(max, Number.isFinite(pose.zoom) ? pose.zoom : min));
  const maxX = Math.max(0, bounds.bgW - bounds.viewW / zoom);
  const maxY = Math.max(0, bounds.bgH - bounds.viewH / zoom);
  const x = Math.max(0, Math.min(maxX, Number.isFinite(pose.x) ? pose.x : 0));
  const y = Math.max(0, Math.min(maxY, Number.isFinite(pose.y) ? pose.y : 0));
  return { x, y, zoom };
}

/** Zooms to `nextZoom` while keeping the road point under `(viewArtX, viewArtY)` pinned to that viewport pixel. */
export function zoomRoadAt(pose: SkillRoadPose, nextZoom: number, viewArtX: number, viewArtY: number, bounds: SkillRoadBounds): SkillRoadPose {
  const min = skillRoadMinZoom(bounds), max = skillRoadMaxZoom(bounds);
  const zoom = Math.max(min, Math.min(max, nextZoom));
  const roadX = pose.x + viewArtX / pose.zoom;
  const roadY = pose.y + viewArtY / pose.zoom;
  return clampRoadPose({ x: roadX - viewArtX / zoom, y: roadY - viewArtY / zoom, zoom }, bounds);
}

/** Centers a box (in road art pixels) inside the viewport at `zoom`, clamped so the background always fills the frame. */
export function frameRoadBox(box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, bounds: SkillRoadBounds, zoom = skillRoadMinZoom(bounds)): SkillRoadPose {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  return clampRoadPose({ x: cx - bounds.viewW / (2 * zoom), y: cy - bounds.viewH / (2 * zoom), zoom }, bounds);
}

/** Initial pose when a tree first opens: shows the skills one can learn now, falling back to the chosen skill. */
export function initialRoadPose(road: SkillRoad, track: SkillTrackState, chosen: SkillView | null, bounds: SkillRoadBounds): SkillRoadPose {
  const min = skillRoadMinZoom(bounds);
  const learnable = [...road.places.values()].filter(place => track.skills.get(place.node.id)?.fits === true);
  if (learnable.length > 0) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const place of learnable) {
      const box = skillPlateBox(place.kind, road.small, place.x, place.y);
      left = Math.min(left, box.x); top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.w); bottom = Math.max(bottom, box.y + box.h);
    }
    return frameRoadBox({ x: left, y: top, w: right - left, h: bottom - top }, bounds, min);
  }
  const focus = chosen ? road.places.get(chosen.id) : undefined;
  if (focus) return frameRoadBox({ x: focus.x - 40, y: focus.y - 40, w: 80, h: 80 }, bounds, min);
  return clampRoadPose({ x: 0, y: 0, zoom: min }, bounds);
}

/** Shifts `pose` only as far as needed so `(place.x, place.y)` plus `margin` is inside the viewport. Null if already visible. */
export function ensurePlaceVisible(pose: SkillRoadPose, place: SkillRoadPlace, road: SkillRoad, bounds: SkillRoadBounds): SkillRoadPose | null {
  const box = skillPlateBox(place.kind, road.small, place.x, place.y);
  const pad = 28;
  const viewLeft = pose.x, viewTop = pose.y;
  const viewRight = pose.x + bounds.viewW / pose.zoom, viewBottom = pose.y + bounds.viewH / pose.zoom;
  const needLeft = box.x - pad, needRight = box.x + box.w + pad;
  const needTop = box.y - pad - 24, needBottom = box.y + box.h + pad + 16;
  let nextX = pose.x, nextY = pose.y;
  if (needRight - needLeft > bounds.viewW / pose.zoom) nextX = place.x - bounds.viewW / (2 * pose.zoom);
  else if (needLeft < viewLeft) nextX = needLeft;
  else if (needRight > viewRight) nextX = needRight - bounds.viewW / pose.zoom;
  if (needBottom - needTop > bounds.viewH / pose.zoom) nextY = place.y - bounds.viewH / (2 * pose.zoom);
  else if (needTop < viewTop) nextY = needTop;
  else if (needBottom > viewBottom) nextY = needBottom - bounds.viewH / pose.zoom;
  const clamped = clampRoadPose({ x: nextX, y: nextY, zoom: pose.zoom }, bounds);
  return Math.abs(clamped.x - pose.x) < 0.5 && Math.abs(clamped.y - pose.y) < 0.5 ? null : clamped;
}

function samePose(a: SkillRoadPose, b: SkillRoadPose): boolean {
  return Math.abs(a.x - b.x) < 0.25 && Math.abs(a.y - b.y) < 0.25 && Math.abs(a.zoom - b.zoom) < 0.002;
}

/**
 * Camera state for one skill road while the Skills window is open.
 * `target` is the settled logical pose (driving scroll offsets and plate hitboxes);
 * `shown` smoothly glides toward `target` (skipped immediately when reduced motion is active).
 */
export class SkillRoadCamera {
  bounds: SkillRoadBounds;
  target: SkillRoadPose;
  shown: SkillRoadPose;
  private glide: { readonly from: SkillRoadPose; start: number | null; readonly duration: number } | null = null;
  private artPixelScale = 1;

  constructor(bounds: SkillRoadBounds, initial: SkillRoadPose) {
    this.bounds = bounds;
    this.target = clampRoadPose(initial, bounds);
    this.shown = this.target;
  }

  get gliding(): boolean { return this.glide !== null; }
  get minZoom(): number { return skillRoadMinZoom(this.bounds); }
  get maxZoom(): number { return skillRoadMaxZoom(this.bounds); }

  setArtPixelScale(scale: number): void {
    if (scale > 0 && Number.isFinite(scale)) this.artPixelScale = scale;
  }

  resize(next: SkillRoadBounds): boolean {
    const unchanged = next.viewW === this.bounds.viewW && next.viewH === this.bounds.viewH && next.bgW === this.bounds.bgW && next.bgH === this.bounds.bgH;
    this.bounds = next;
    const clampedTarget = clampRoadPose(this.target, next);
    const clampedShown = clampRoadPose(this.shown, next);
    const changed = !unchanged || !samePose(clampedTarget, this.target);
    this.target = clampedTarget;
    this.shown = this.glide ? clampedShown : clampedTarget;
    return changed;
  }

  /** Moves to `next` either immediately (direct drag/pinch or reduced motion) or with a short calm glide. */
  moveTo(next: SkillRoadPose, options: { readonly glide?: boolean; readonly reducedMotion?: boolean } = {}): boolean {
    const clamped = clampRoadPose(next, this.bounds);
    if (samePose(clamped, this.target) && !this.glide) return false;
    const shouldGlide = options.glide === true && options.reducedMotion !== true && !samePose(this.shown, clamped);
    this.target = clamped;
    if (shouldGlide) {
      this.glide = { from: { ...this.shown }, start: null, duration: GLIDE_MS };
    } else {
      this.glide = null;
      this.shown = clamped;
    }
    return true;
  }

  /** Stops an active glide at its current visual pose (for example when the user grabs to drag). */
  stopGlide(): void {
    if (!this.glide) return;
    this.target = clampRoadPose(this.shown, this.bounds);
    this.shown = this.target;
    this.glide = null;
  }

  /** Steps one preferred whole-pixel zoom stop toward the pointer (`direction > 0` zooms in, `< 0` zooms out). */
  stepZoom(direction: -1 | 1, viewArtX: number, viewArtY: number, reducedMotion = false): boolean {
    const steps = skillRoadZoomSteps(this.bounds, this.artPixelScale);
    const current = this.target.zoom;
    let nextZoom: number;
    if (direction > 0) {
      nextZoom = steps.find(step => step > current + 0.02) ?? steps.at(-1)!;
    } else {
      nextZoom = [...steps].reverse().find(step => step < current - 0.02) ?? steps[0]!;
    }
    if (Math.abs(nextZoom - current) < 0.002) return false;
    return this.moveTo(zoomRoadAt(this.target, nextZoom, viewArtX, viewArtY, this.bounds), { glide: true, reducedMotion });
  }

  /** Snaps to the nearest preferred whole-pixel zoom stop after a two-finger pinch ends. */
  snapZoom(viewArtX: number, viewArtY: number, reducedMotion = false): boolean {
    const steps = skillRoadZoomSteps(this.bounds, this.artPixelScale);
    let nearest = steps[0]!, best = Math.abs(this.target.zoom - nearest);
    for (const step of steps) {
      const diff = Math.abs(this.target.zoom - step);
      if (diff < best) { best = diff; nearest = step; }
    }
    if (Math.abs(nearest - this.target.zoom) < 0.002) return false;
    return this.moveTo(zoomRoadAt(this.target, nearest, viewArtX, viewArtY, this.bounds), { glide: true, reducedMotion });
  }

  /** Resets to the smallest zoom where the whole picture fills the frame. */
  reset(reducedMotion = false): boolean {
    return this.moveTo(clampRoadPose({ x: 0, y: 0, zoom: this.minZoom }, this.bounds), { glide: true, reducedMotion });
  }

  /** Brings a skill plate into view when moved to by keyboard, gamepad or search. */
  revealPlace(place: SkillRoadPlace, road: SkillRoad, options: { readonly glide?: boolean; readonly reducedMotion?: boolean } = {}): boolean {
    const next = ensurePlaceVisible(this.target, place, road, this.bounds);
    return next !== null && this.moveTo(next, options);
  }

  /** Advances any active glide and returns the current visual pose, always clamped to the background. */
  step(now: number, reducedMotion: boolean): SkillRoadPose {
    if (!this.glide) { this.shown = this.target; return this.shown; }
    if (reducedMotion) { this.glide = null; this.shown = this.target; return this.shown; }
    if (this.glide.start === null) this.glide.start = now;
    const t = Math.min(1, Math.max(0, (now - this.glide.start) / this.glide.duration));
    if (t >= 1) { this.glide = null; this.shown = this.target; return this.shown; }
    const ease = 1 - (1 - t) ** 3, { from } = this.glide;
    this.shown = clampRoadPose({
      x: from.x + (this.target.x - from.x) * ease,
      y: from.y + (this.target.y - from.y) * ease,
      zoom: from.zoom + (this.target.zoom - from.zoom) * ease,
    }, this.bounds);
    return this.shown;
  }

  /** Logical scroll offset matching `target` (in logical pixels = half art pixels). */
  scrollTarget(): { readonly x: number; readonly y: number; readonly maxX: number; readonly maxY: number; readonly pageW: number; readonly pageH: number } {
    const pageW = Math.max(this.bounds.viewW, Math.round(this.bounds.bgW * this.target.zoom));
    const pageH = Math.max(this.bounds.viewH, Math.round(this.bounds.bgH * this.target.zoom));
    const maxX = Math.max(0, Math.round(pageW / 2) - Math.round(this.bounds.viewW / 2));
    const maxY = Math.max(0, Math.round(pageH / 2) - Math.round(this.bounds.viewH / 2));
    return {
      x: Math.max(0, Math.min(maxX, Math.round(this.target.x * this.target.zoom / 2))),
      y: Math.max(0, Math.min(maxY, Math.round(this.target.y * this.target.zoom / 2))),
      maxX, maxY, pageW, pageH,
    };
  }

  /** Syncs `target` from an external scroll change (for example `UiFocus.reveal` or `scrollUiElement`). */
  syncFromScroll(scrollX: number, scrollY: number, options: { readonly glide?: boolean; readonly reducedMotion?: boolean } = {}): void {
    const next = clampRoadPose({ x: scrollX * 2 / this.target.zoom, y: scrollY * 2 / this.target.zoom, zoom: this.target.zoom }, this.bounds);
    this.moveTo(next, options);
  }
}
