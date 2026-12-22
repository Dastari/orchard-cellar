import type { LoadedAsset } from '../../../assets.js';
import { artDetailVersion } from '../../../art-density.js';
import { pixelTextKey } from '../../../pixel-ui.js';
import type { UiPaintContext } from '../../runtime/element.js';
import { skillPicture } from './art.js';
import { MOMENT, paintSkillMoment, type SkillMoments } from './moment.js';
import { paintSkillCorners, paintSkillFlag, paintSkillPlate, paintSkillYou, skillLinkArt, skillLocked, skillYouText } from './plate.js';
import { artTextWidth, drawArtText } from './raster.js';
import { skillNameBox, skillNameFace, skillNameLine, skillPlateSize, type SkillRoad, type SkillRoadLink } from './roads.js';
import type { AreaPart, SkillPart } from './stage.js';
import { skillLinkState, type SkillTrackState } from './state.js';

/** The long road: one painted land from the first level to the last, with a plate for every skill at its place. The land, the links
 * and the plates are painted once for each state of the player and kept; only the choice, the flags and a moment of learning come on top. */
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
  /** The colour of the ground, until the land has loaded. */ readonly face: string;
  readonly label: (id: string) => string; readonly press: (id: string) => void;
}
/** Where the player stands: right of the column of their level, or nothing when every column is behind them. */
function standing(road: SkillRoad, level: number): number | null {
  const now = road.columns.findLast(([from]) => from <= level); if (!now) return road.columns[0]![1] - 6;
  return now === road.columns.at(-1) ? null : now[2] - 6;
}
const VEIL = [.24, .38, .46] as const;
function paintVeil(context: CanvasRenderingContext2D, road: SkillRoad, from: number, colour: string): void {
  context.save(); context.fillStyle = colour;
  for (let y = 0; y < road.height; y += 1) { const edge = Math.round(from + 3 + Math.sin(y / 19) * 5 + Math.sin(y / 7) * 2);
    for (let step = 0; step < 3; step += 1) { const x = edge + step * 26; context.globalAlpha = VEIL[step]!; context.fillRect(x, y, step === 2 ? road.width - x : 26, 1); } }
  context.restore();
}
function paintLand(context: CanvasRenderingContext2D, options: SkillRoadOptions, state: SkillTrackState): void {
  const { road, skillIcons } = options, picture = skillPicture(`road-${road.land}`), me = standing(road, state.level);
  context.fillStyle = options.face; context.fillRect(0, 0, road.width, road.height);
  if (picture) context.drawImage(picture, 0, 0, 1196, 410, 0, 0, Math.max(1196, road.width), 410);
  if (me !== null) paintVeil(context, road, me, state.track === 'magic' ? '#080614' : '#100a14');
  for (const [level, x] of road.columns) if (level > 1) { context.fillStyle = level > state.level ? '#8a8298' : '#f0c890'; for (let y = 20; y < road.height; y += 7) context.fillRect(x, y, 1, 3); }
  if (me !== null) { context.fillStyle = '#36121a'; context.fillRect(me - 1, 18, 3, road.height - 18); context.fillStyle = '#ffcf5a'; context.fillRect(me, 18, 1, road.height - 18); }
  const links = road.links.map(link => ({ link, from: state.skills.get(link.from)!, to: state.skills.get(link.to)!, a: road.places.get(link.from)!, b: road.places.get(link.to)! })).filter(({ from, to }) => from && to);
  for (const wanted of ['cold', 'next', 'lit'] as const) for (const { link, from, to, a, b } of links) if (skillRoadLinkState(link, state) === wanted) {
    const art = skillLinkArt(road.link, wanted, to.lane ?? from.lane ?? '', [a.x, a.y], [b.x, b.y], link.bend); context.drawImage(art.image, art.x, art.y); }
  const views = [...road.places.values()].flatMap(place => { const view = state.skills.get(place.node.id); return view ? [{ place, view }] : []; });
  for (const { place, view } of views) paintSkillPlate(context, skillIcons?.[view.id], place.x, place.y, view, state.track, { small: road.small });
  for (const { place, view } of views) { const box = skillNameBox(place.node.name, place.kind, road.small, place.x, place.y, place.side);
    box.lines.forEach((line, index) => drawArtText(context, line, place.x, box.y + index * skillNameLine(road.small), { face: skillNameFace(road.small), colour: skillLocked(view) ? '#cdc6d8' : '#fff4dc', rim: '#120a12', align: 'center' })); }
}
let kept: { readonly key: string; readonly canvas: HTMLCanvasElement } | null = null;
const stateKey = (state: SkillTrackState) => [...state.skills.values()].map(skill => `${skill.id}.${skill.node.name}.${skill.rank}.${skill.planned}.${skill.gear}.${skill.state}.${skill.fits}.${skill.max}`).join('|');
/** Draws the land at the density of the screen, so nothing in it is scaled twice. */
function drawLand(context: CanvasRenderingContext2D, options: SkillRoadOptions, state: SkillTrackState): void {
  const { road } = options, transform = context.getTransform(), scale = Math.min(3, Math.hypot(transform.a, transform.b) || 1);
  if (typeof document === 'undefined') { paintLand(context, options, state); return; }
  const loaded = skillPicture(`road-${road.land}`) !== null, icons = [...road.places.keys()].filter(id => options.skillIcons?.[id]).length;
  const key = [road.id, road.width, [...road.places.values()].map(place => `${place.x},${place.y}`).join(), state.level, scale, artDetailVersion(), pixelTextKey(), loaded, icons, options.face, stateKey(state)].join(';');
  if (kept?.key !== key) {
    const canvas = document.createElement('canvas'); canvas.width = Math.ceil(road.width * scale); canvas.height = Math.ceil(road.height * scale);
    const target = canvas.getContext('2d'); if (!target) { paintLand(context, options, state); return; }
    target.imageSmoothingEnabled = false; target.scale(scale, scale); paintLand(target, options, state); kept = { key, canvas };
  }
  context.drawImage(kept.canvas, 0, 0, kept.canvas.width / scale, kept.canvas.height / scale);
}
const even = (value: number) => Math.floor(value / 2) * 2;

export function skillRoadPart(options: SkillRoadOptions): AreaPart {
  const { road, track, moments } = options, ox = Math.max(0, Math.floor((options.w - road.width) / 2)), oy = Math.max(0, Math.floor((options.h - road.height) / 2));
  const moment = () => moments.current?.track === track.track && road.places.has(moments.current.id) ? moments.current : null;
  const inRoad = (paint: UiPaintContext, draw: () => void, stick = false) => { const { context } = paint, place = scrollOf(); context.save(); context.scale(.5, .5); context.translate(ox - place.x * 2, oy - (stick ? 0 : place.y * 2)); draw(); context.restore(); };
  // The stage hands the element's scroll to the painter through this holder.
  let place = { x: 0, y: 0 }; const scrollOf = () => place;
  const parts = [...road.places.values()].sort((a, b) => a.x - b.x || a.y - b.y).map((entry): SkillPart => {
    const id = entry.node.id, size = skillPlateSize(entry.kind, road.small), reach = (size.d ?? size.r) + 8, x = even(ox + entry.x - reach), y = even(oy + entry.y - reach), cx = ox + entry.x - x, cy = oy + entry.y - y, chosen = id === options.chosen;
    const view = track.skills.get(id);
    return { kind: 'spot', key: `skill:${id}`, x, y, w: reach * 2 + 2, h: reach * 2 + 2, label: options.label(id), group: 'skills.road', props: { selected: chosen, skillState: view?.state ?? 'before' }, press: () => options.press(id),
      paint: ({ context }, { hovered, focused, pressed }) => { if (!chosen && !hovered && !focused) return; context.save(); context.scale(.5, .5); if (hovered && !chosen && !focused) context.globalAlpha = pressed ? 1 : .75;
        paintSkillCorners(context, cx, cy, entry.kind, road.small, focused ? '#ffffff' : '#ffcf5a'); context.restore(); } };
  });
  return { kind: 'area', key: options.key, x: options.x, y: options.y, w: options.w, h: options.h, label: 'The road', scroll: 'both', bar: 'none', pan: true, page: { w: Math.max(options.w, road.width), h: Math.max(options.h, road.height) }, parts,
    animated: () => moment() !== null, props: { road: road.id },
    paint: (paint, _state, scroll) => { place = scroll; paint.context.fillStyle = options.face; paint.context.fillRect(0, 0, options.w / 2, options.h / 2);
      const now = moment(), seconds = now ? moments.at(paint.now, paint.reducedMotion) : null;
      inRoad(paint, () => drawLand(paint.context, options, now && seconds !== null && seconds < MOMENT.run ? now.before : track)); },
    over: (paint, _state, scroll) => { place = scroll; const now = moment(), seconds = now ? moments.at(paint.now, paint.reducedMotion) : null, { context } = paint;
      if (now && seconds !== null) inRoad(paint, () => paintSkillMoment(context, road, now, seconds));
      inRoad(paint, () => { const me = standing(road, track.level), column = road.columns.findLast(([from]) => from <= track.level);
        for (const [level, x] of road.columns) if (level > 1) paintSkillFlag(context, x, 1, `Level ${level}`, level > track.level);
        if (me !== null) { const from = column ? column[1] + (column[0] > 1 ? artTextWidth(`Level ${column[0]}`) + 18 : 0) : 0; paintSkillYou(context, me + 2, 1, skillYouText(track.level, me - from)); } }, true); } };
}
/** How far the page has to move to show a skill in the middle. */
export function skillRoadPlaceOf(road: SkillRoad, id: string, w: number, h: number): { readonly x: number; readonly y: number } | null {
  const place = road.places.get(id); return place ? { x: Math.max(0, Math.round((place.x - w / 2) / 2)), y: Math.max(0, Math.round((place.y - h / 2) / 2)) } : null;
}
