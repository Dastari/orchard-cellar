import type { LoadedAsset } from '../../../assets.js';
import { artDetailVersion } from '../../../art-density.js';
import type { UiPoint } from '../../../geometry.js';
import type { UiElement, UiPaintContext } from '../../runtime/element.js';
import { skillPicture } from './art.js';
import { clampRoadPose, SkillRoadCamera, zoomRoadAt, type SkillRoadPose } from './camera.js';
import { MOMENT, paintSkillMoment, type SkillMoments } from './moment.js';
import { paintSkillCorners, paintSkillFlag, paintSkillPlate, paintSkillYou, skillLinkArt, skillLocked, skillYouText } from './plate.js';
import { artTextWidth, drawArtText } from './raster.js';
import { skillNameBox, skillNameFace, skillNameLine, skillPlateSize, type SkillRoad, type SkillRoadLink } from './roads.js';
import type { AreaPart, SkillPanZoomHooks, SkillPart, SkillPartState } from './stage.js';
import { skillLinkState, type SkillTrackState } from './state.js';

/** The long road: one painted land from the first level to the last, with a plate for every skill at its place. The land, the links
 * and the plates are painted once for each state of the player and kept; pan and zoom transform that cached image without re-rastering,
 * while skill names, corners, moments and top level flags paint crisp at normal size on top. */
const LINK_ORDER = ['lit', 'next', 'cold'] as const;
/** The state of a drawn link; one that leads through a skill that comes later has the best state of the ways it carries. */
export function skillRoadLinkState(link: SkillRoadLink, state: SkillTrackState): (typeof LINK_ORDER)[number] {
  const states = (link.carries ?? [[link.from, link.to]] as const).map(([a, b]) => { const from = state.skills.get(a), to = state.skills.get(b); return from && to ? skillLinkState(from, to) : 'cold'; });
  return LINK_ORDER.find(entry => states.includes(entry)) ?? 'cold';
}
export type SkillArtwork = Readonly<Record<string, LoadedAsset>> | undefined;
export interface SkillRoadOptions {
  readonly key: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly road: SkillRoad; readonly track: SkillTrackState; readonly chosen: string | null; readonly skillIcons: SkillArtwork; readonly moments: SkillMoments;
  readonly camera: SkillRoadCamera;
  /** Syncs the scrollable spacer, scroll offsets and plate hitboxes after pan/zoom changes. */
  readonly syncCamera: () => void;
  /** Reads live hover/focus/press state for a plate key (`skill:<id>`). */
  readonly plateState?: (key: string) => SkillPartState | undefined;
  /** The colour of the ground, until the land has loaded. */ readonly face: string;
  readonly label: (id: string) => string; readonly press: (id: string) => void;
}
/** Full width of the painted background art (at least the 1196 px source picture, wider if extra columns were added). */
export const skillRoadBackgroundWidth = (road: SkillRoad): number => Math.max(1196, road.width);

/** Where the player stands: right of the column of their level, or nothing when every column is behind them. */
function standing(road: SkillRoad, level: number): number | null {
  const now = road.columns.findLast(([from]) => from <= level); if (!now) return road.columns[0]![1] - 6;
  return now === road.columns.at(-1) ? null : now[2] - 6;
}
const VEIL = [.24, .38, .46] as const;
function paintVeil(context: CanvasRenderingContext2D, road: SkillRoad, bgW: number, from: number, colour: string): void {
  context.save(); context.fillStyle = colour;
  for (let y = 0; y < road.height; y += 1) { const edge = Math.round(from + 3 + Math.sin(y / 19) * 5 + Math.sin(y / 7) * 2);
    for (let step = 0; step < 3; step += 1) { const x = edge + step * 26; context.globalAlpha = VEIL[step]!; context.fillRect(x, y, step === 2 ? Math.max(0, bgW - x) : 26, 1); } }
  context.restore();
}
/** Paints the background, veil, column lines, links and skill plates (without text) into the cached world surface. */
function paintLand(context: CanvasRenderingContext2D, options: SkillRoadOptions, state: SkillTrackState): void {
  const { road, skillIcons } = options, bgW = skillRoadBackgroundWidth(road), picture = skillPicture(`road-${road.land}`), me = standing(road, state.level);
  context.fillStyle = options.face; context.fillRect(0, 0, bgW, road.height);
  if (picture) context.drawImage(picture, 0, 0, 1196, 410, 0, 0, bgW, road.height);
  if (me !== null) paintVeil(context, road, bgW, me, state.track === 'magic' ? '#080614' : '#100a14');
  for (const [level, x] of road.columns) if (level > 1) { context.fillStyle = level > state.level ? '#8a8298' : '#f0c890'; for (let y = 20; y < road.height; y += 7) context.fillRect(x, y, 1, 3); }
  if (me !== null) { context.fillStyle = '#36121a'; context.fillRect(me - 1, 18, 3, road.height - 18); context.fillStyle = '#ffcf5a'; context.fillRect(me, 18, 1, road.height - 18); }
  const links = road.links.map(link => ({ link, from: state.skills.get(link.from)!, to: state.skills.get(link.to)!, a: road.places.get(link.from)!, b: road.places.get(link.to)! })).filter(({ from, to }) => from && to);
  for (const wanted of ['cold', 'next', 'lit'] as const) for (const { link, from, to, a, b } of links) if (skillRoadLinkState(link, state) === wanted) {
    const art = skillLinkArt(road.link, wanted, to.lane ?? from.lane ?? '', [a.x, a.y], [b.x, b.y], link.bend); context.drawImage(art.image, art.x, art.y); }
  const views = [...road.places.values()].flatMap(place => { const view = state.skills.get(place.node.id); return view ? [{ place, view }] : []; });
  for (const { place, view } of views) paintSkillPlate(context, skillIcons?.[view.id], place.x, place.y, view, state.track, { small: road.small });
}
let kept: { readonly key: string; readonly canvas: HTMLCanvasElement } | null = null;
let rasterCount = 0;
/** Number of times the cached road world image was rastered (used in tests to verify pan/zoom/glide never re-raster). */
export function skillRoadRasterCount(): number { return rasterCount; }

const stateKey = (state: SkillTrackState) => [...state.skills.values()].map(skill => `${skill.id}.${skill.node.name}.${skill.rank}.${skill.planned}.${skill.gear}.${skill.state}.${skill.fits}.${skill.max}`).join('|');

/** Draws the cached world surface under the current camera pose with crisp pixels and zero per-frame re-rastering. */
function drawLand(context: CanvasRenderingContext2D, options: SkillRoadOptions, state: SkillTrackState, pose: SkillRoadPose): void {
  const { road } = options, bgW = skillRoadBackgroundWidth(road), transform = context.getTransform();
  const screenScale = Math.hypot(transform.a, transform.b) || 1;
  // Fixed raster scale from the display density (never from camera zoom), so zooming/panning/gliding never re-rasters.
  const artScale = Math.min(2, Math.max(1, Math.round(screenScale)));
  if (typeof document === 'undefined') {
    context.save();
    context.imageSmoothingEnabled = false;
    context.translate(Math.round(-pose.x * pose.zoom), Math.round(-pose.y * pose.zoom));
    context.scale(pose.zoom, pose.zoom);
    paintLand(context, options, state);
    context.restore();
    return;
  }
  const loaded = skillPicture(`road-${road.land}`) !== null, icons = [...road.places.keys()].filter(id => options.skillIcons?.[id]).length;
  const key = [road.id, bgW, [...road.places.values()].map(place => `${place.x},${place.y}`).join(), state.level, artScale, artDetailVersion(), loaded, icons, options.face, stateKey(state)].join(';');
  if (kept?.key !== key) {
    const canvas = document.createElement('canvas'); canvas.width = Math.ceil(bgW * artScale); canvas.height = Math.ceil(road.height * artScale);
    const target = canvas.getContext('2d'); if (!target) { paintLand(context, options, state); return; }
    target.imageSmoothingEnabled = false; target.scale(artScale, artScale); paintLand(target, options, state); kept = { key, canvas };
    rasterCount += 1;
  }
  const dx = Math.round(-pose.x * pose.zoom), dy = Math.round(-pose.y * pose.zoom);
  const dw = Math.round(bgW * pose.zoom), dh = Math.round(road.height * pose.zoom);
  context.save();
  context.imageSmoothingEnabled = false;
  context.drawImage(kept.canvas, 0, 0, kept.canvas.width, kept.canvas.height, dx, dy, dw, dh);
  context.restore();
}

/** Paints crisp normal-size skill names anchored cleanly above or below each zoomed plate. */
function paintRoadLabels(context: CanvasRenderingContext2D, road: SkillRoad, state: SkillTrackState, pose: SkillRoadPose, viewW: number, viewH: number): void {
  const lineH = skillNameLine(road.small), face = skillNameFace(road.small);
  for (const place of road.places.values()) {
    const view = state.skills.get(place.node.id); if (!view) continue;
    const vx = (place.x - pose.x) * pose.zoom, vy = (place.y - pose.y) * pose.zoom;
    if (vx < -160 || vx > viewW + 160 || vy < -120 || vy > viewH + 120) continue;
    const box = skillNameBox(place.node.name, place.kind, road.small, place.x, place.y, place.side);
    const size = skillPlateSize(place.kind, road.small);
    const top = place.side === 't'
      ? vy - (size.d ?? size.r) * pose.zoom - 7 - box.h
      : vy + (place.kind === 'root' ? size.r * pose.zoom + 7 : size.d ? Math.max((size.r + 16) * pose.zoom + 4, (size.d - 14) * pose.zoom) : (size.r + 11) * pose.zoom + 4);
    const colour = skillLocked(view) ? '#cdc6d8' : '#fff4dc';
    box.lines.forEach((line, index) => drawArtText(context, line, Math.round(vx), Math.round(top + index * lineH), { face, colour, rim: '#120a12', align: 'center' }));
  }
}

const even = (value: number) => Math.floor(value / 2) * 2;

/** Hitbox rectangles (in zoomed page art pixels) for every skill plate on `road`. */
export function skillRoadPlateBoxes(road: SkillRoad, zoom: number): Map<string, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }> {
  const boxes = new Map<string, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>();
  for (const entry of road.places.values()) {
    const size = skillPlateSize(entry.kind, road.small), reach = Math.round(((size.d ?? size.r) + 8) * zoom);
    const x = even(entry.x * zoom - reach), y = even(entry.y * zoom - reach);
    boxes.set(`skill:${entry.node.id}`, { x, y, w: Math.max(24, even(reach * 2) + 2), h: Math.max(24, even(reach * 2) + 2) });
  }
  return boxes;
}

interface RoadGesture {
  readonly pointers: Map<number, UiPoint>;
  drag: { readonly pointerId: number; readonly startPoint: UiPoint; readonly startPose: SkillRoadPose } | null;
  pinch: { readonly dist: number; readonly startZoom: number; readonly roadMidX: number; readonly roadMidY: number; lastViewMid: UiPoint } | null;
  pinchSnapMid: UiPoint | null;
  moved: boolean;
  lastTap: { readonly time: number; readonly point: UiPoint } | null;
  reducedMotion: boolean;
  syncingScroll: boolean;
}
const gestures = new WeakMap<SkillRoadCamera, RoadGesture>();
function gestureOf(camera: SkillRoadCamera): RoadGesture {
  let g = gestures.get(camera);
  if (!g) gestures.set(camera, g = { pointers: new Map(), drag: null, pinch: null, pinchSnapMid: null, moved: false, lastTap: null, reducedMotion: false, syncingScroll: false });
  return g;
}

const DOUBLE_CLICK_MS = 360;

export function skillRoadPart(options: SkillRoadOptions): AreaPart {
  const { road, track, moments, camera } = options;
  const g = gestureOf(camera);
  const moment = () => moments.current?.track === track.track && road.places.has(moments.current.id) ? moments.current : null;
  const sync = () => {
    g.syncingScroll = true;
    try { options.syncCamera(); } finally { g.syncingScroll = false; }
  };
  const viewArt = (point: UiPoint, element: UiElement): { readonly x: number; readonly y: number } => ({
    x: (point.x - element.rect.x) * 2,
    y: (point.y - element.rect.y) * 2,
  });
  const startPinch = (element: UiElement): void => {
    const [a, b] = [...g.pointers.values()];
    if (!a || !b) return;
    camera.stopGlide();
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const midArt = viewArt(mid, element);
    g.pinch = {
      dist: Math.max(8, Math.hypot(b.x - a.x, b.y - a.y)),
      startZoom: camera.target.zoom,
      roadMidX: camera.target.x + midArt.x / camera.target.zoom,
      roadMidY: camera.target.y + midArt.y / camera.target.zoom,
      lastViewMid: midArt,
    };
    g.drag = null;
    g.moved = true;
  };
  const panZoom: SkillPanZoomHooks = {
    pointerDown(pointerId, point, element, onPlate) {
      g.pointers.set(pointerId, point);
      if (g.pointers.size >= 2) {
        startPinch(element);
        return 'pinch';
      }
      g.moved = false;
      g.pinch = null;
      g.pinchSnapMid = null;
      if (!onPlate) {
        camera.stopGlide();
        g.drag = { pointerId, startPoint: point, startPose: { ...camera.target } };
        return 'pan';
      }
      g.drag = null;
      return 'ignore';
    },
    beginDrag(pointerId, start) {
      if (g.pinch) return false;
      camera.stopGlide();
      g.pointers.set(pointerId, start);
      g.drag = { pointerId, startPoint: start, startPose: { ...camera.target } };
      g.moved = true;
      return true;
    },
    pointerMove(pointerId, point, element) {
      if (!g.pointers.has(pointerId)) return false;
      g.pointers.set(pointerId, point);
      if (g.pinch && g.pointers.size >= 2) {
        const [a, b] = [...g.pointers.values()];
        if (!a || !b) return false;
        const dist = Math.max(8, Math.hypot(b.x - a.x, b.y - a.y));
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const midArt = viewArt(mid, element);
        g.pinch.lastViewMid = midArt;
        const nextZoom = Math.max(camera.minZoom, Math.min(camera.maxZoom, g.pinch.startZoom * (dist / g.pinch.dist)));
        const nextPose = clampRoadPose({ x: g.pinch.roadMidX - midArt.x / nextZoom, y: g.pinch.roadMidY - midArt.y / nextZoom, zoom: nextZoom }, camera.bounds);
        camera.moveTo(nextPose, { glide: false });
        sync();
        return true;
      }
      if (g.drag && g.drag.pointerId === pointerId) {
        const dx = point.x - g.drag.startPoint.x, dy = point.y - g.drag.startPoint.y;
        if (!g.moved && Math.hypot(dx, dy) > 4) g.moved = true;
        if (g.moved) {
          const { startPose } = g.drag;
          const next = clampRoadPose({ x: startPose.x - (dx * 2) / startPose.zoom, y: startPose.y - (dy * 2) / startPose.zoom, zoom: startPose.zoom }, camera.bounds);
          camera.moveTo(next, { glide: false });
          sync();
        }
        return true;
      }
      return false;
    },
    pointerUp(pointerId, point, _element, cancelled, onPlate) {
      const wasPinch = g.pinch !== null;
      if (g.pinch) g.pinchSnapMid = g.pinch.lastViewMid;
      const wasMoved = g.moved;
      g.pointers.delete(pointerId);
      if (g.pointers.size >= 2) {
        return;
      }
      if (wasPinch) {
        g.pinch = null;
        if (g.pointers.size === 1) {
          const [remId, remPoint] = [...g.pointers.entries()][0]!;
          g.drag = { pointerId: remId, startPoint: remPoint, startPose: { ...camera.target } };
          g.moved = true;
          return;
        }
      }
      g.drag = null;
      if (g.pointers.size === 0) {
        const snapMid = g.pinchSnapMid;
        g.pinchSnapMid = null;
        g.moved = false;
        if (snapMid) {
          if (!cancelled && camera.snapZoom(snapMid.x, snapMid.y, g.reducedMotion)) sync();
          g.lastTap = null;
          return;
        }
      }
      if (!cancelled && !onPlate && !wasMoved) {
        const now = Date.now();
        if (g.lastTap && now - g.lastTap.time <= DOUBLE_CLICK_MS && Math.hypot(point.x - g.lastTap.point.x, point.y - g.lastTap.point.y) <= 6) {
          g.lastTap = null;
          if (camera.reset(g.reducedMotion)) sync();
        } else {
          g.lastTap = { time: now, point };
        }
      } else if (wasMoved || cancelled) {
        g.lastTap = null;
      }
    },
    wheel(event, element) {
      if (event.deltaY === 0) return false;
      const dir: -1 | 1 = event.deltaY < 0 ? 1 : -1;
      const at = viewArt(event.point, element);
      if (camera.stepZoom(dir, at.x, at.y, g.reducedMotion)) sync();
      return true;
    },
    scroll(element) {
      if (g.syncingScroll) return;
      camera.syncFromScroll(element.scroll.x, element.scroll.y, { glide: false });
      element.invalidateRoot?.(false);
    },
  };

  const boxes = skillRoadPlateBoxes(road, camera.target.zoom);
  const parts = [...road.places.values()].sort((a, b) => a.x - b.x || a.y - b.y).map((entry): SkillPart => {
    const id = entry.node.id, key = `skill:${id}`, box = boxes.get(key)!, chosen = id === options.chosen;
    const view = track.skills.get(id);
    return { kind: 'spot', key, ...box, label: options.label(id), group: 'skills.road', props: { selected: chosen, skillState: view?.state ?? 'before' }, press: () => options.press(id) };
  });
  const scrollTarget = camera.scrollTarget();
  const artContext = (paint: UiPaintContext, draw: () => void) => {
    const { context } = paint;
    context.save(); context.scale(.5, .5); draw(); context.restore();
  };

  return {
    kind: 'area', key: options.key, x: options.x, y: options.y, w: options.w, h: options.h, label: 'The road', scroll: 'both', bar: 'none', panZoom,
    page: { w: scrollTarget.pageW, h: scrollTarget.pageH }, parts,
    animated: () => moment() !== null || camera.gliding,
    props: { road: road.id, zoom: camera.target.zoom },
    paint: (paint) => {
      g.reducedMotion = paint.reducedMotion;
      const transform = paint.context.getTransform();
      camera.setArtPixelScale((Math.hypot(transform.a, transform.b) || 1) * 0.5);
      const pose = camera.step(paint.now, paint.reducedMotion);
      paint.context.fillStyle = options.face;
      paint.context.fillRect(0, 0, options.w / 2, options.h / 2);
      const now = moment(), seconds = now ? moments.at(paint.now, paint.reducedMotion) : null;
      const state = now && seconds !== null && seconds < MOMENT.run ? now.before : track;
      artContext(paint, () => drawLand(paint.context, options, state, pose));
    },
    over: (paint) => {
      g.reducedMotion = paint.reducedMotion;
      const pose = camera.step(paint.now, paint.reducedMotion);
      const now = moment(), seconds = now ? moments.at(paint.now, paint.reducedMotion) : null, { context } = paint;
      artContext(paint, () => {
        // Selection/hover/focus corners locked to the zoomed plates.
        for (const entry of road.places.values()) {
          const id = entry.node.id, chosen = id === options.chosen;
          const st = options.plateState?.(`skill:${id}`);
          const hovered = st?.hovered === true, focused = st?.focused === true, pressed = st?.pressed === true;
          if (!chosen && !hovered && !focused) continue;
          const cx = Math.round((entry.x - pose.x) * pose.zoom), cy = Math.round((entry.y - pose.y) * pose.zoom);
          context.save();
          context.translate(cx, cy);
          context.scale(pose.zoom, pose.zoom);
          if (hovered && !chosen && !focused) context.globalAlpha = pressed ? 1 : .75;
          paintSkillCorners(context, 0, 0, entry.kind, road.small, focused ? '#ffffff' : '#ffcf5a');
          context.restore();
        }
        // Learning animation in zoomed road space.
        if (now && seconds !== null) {
          context.save();
          context.translate(Math.round(-pose.x * pose.zoom), Math.round(-pose.y * pose.zoom));
          context.scale(pose.zoom, pose.zoom);
          paintSkillMoment(context, road, now, seconds);
          context.restore();
        }
        // Crisp normal-size skill names positioned relative to each zoomed plate.
        const labelState = now && seconds !== null && seconds < MOMENT.run ? now.before : track;
        paintRoadLabels(context, road, labelState, pose, options.w, options.h);
        // Level labels stay pinned to the top and move sideways with their lines.
        const me = standing(road, track.level), column = road.columns.findLast(([from]) => from <= track.level);
        for (const [level, x] of road.columns) {
          if (level <= 1) continue;
          const sx = Math.round((x - pose.x) * pose.zoom);
          if (sx > -120 && sx < options.w + 20) paintSkillFlag(context, sx, 1, `Level ${level}`, level > track.level);
        }
        if (me !== null) {
          const meSx = Math.round((me - pose.x) * pose.zoom);
          const colSx = column ? Math.round((column[1] - pose.x) * pose.zoom) : 0;
          const fromSx = column ? colSx + (column[0] > 1 ? artTextWidth(`Level ${column[0]}`) + 18 : 0) : 0;
          paintSkillYou(context, meSx + 2, 1, skillYouText(track.level, Math.max(40, meSx - fromSx)));
        }
      });
    },
  };
}

/** How far the page has to move to show a skill in the middle. */
export function skillRoadPlaceOf(road: SkillRoad, id: string, w: number, h: number): { readonly x: number; readonly y: number } | null {
  const place = road.places.get(id); return place ? { x: Math.max(0, Math.round((place.x - w / 2) / 2)), y: Math.max(0, Math.round((place.y - h / 2) / 2)) } : null;
}

export { zoomRoadAt };
