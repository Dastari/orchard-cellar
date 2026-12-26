import { artTextWidth, mixColour } from './raster.js';
import { penWidth } from './pen.js';
import { paintArtBox, paintSkillBadge, paintSkillPicture, paintSkillTab } from './plate.js';
import { skillTrackLook, type SkillLane } from './roads.js';
import { penPaint } from './rows.js';
import type { SkillPart } from './stage.js';
import { skillLaneRanks, skillPoints, type SkillTrackState } from './state.js';
import { paintLaneIcon, wrapSmall, type SkillPageView } from './view.js';

/** The tabs of the trees, and the cards of a tree's lanes. */
const rootOf = (view: SkillPageView, track: string) => view.nodes.find(node => node.track === track && node.root)?.id ?? view.nodes.find(node => node.track === track)?.id ?? '';
const tabLabel = (track: string, state: SkillTrackState) => `${skillTrackLook(track).name}, level ${state.level}${state.points > 0 ? `, ${skillPoints(state.points)} to spend` : ''}`;
export function trackTabs(view: SkillPageView, x: number, y: number, room: { readonly w: number; readonly h: number }): { readonly parts: readonly SkillPart[] } {
  const paint = penPaint(view), { g } = view, gap = 4, { h } = room, w = Math.floor((room.w - gap * (view.tracks.length - 1)) / Math.max(1, view.tracks.length));
  return { parts: view.tracks.map((track, index): SkillPart => { const state = view.states.get(track)!, on = track === view.track, level = String(state.level), beside = w >= 62, icon = { x: beside ? 5 : Math.round((w - 36) / 2), y: (on ? 0 : 3) + Math.round((h - 36) / 2) };
    return { kind: 'spot', key: `skills.track.${track}`, x: x + index * (w + gap), y: y - 6, w, h: h + 8, label: tabLabel(track, state), group: 'skills.tracks', props: { selected: on }, press: () => view.do.track(track), paint: (place, { hovered, focused }) => paint(place, pen => pen.px(context => { context.translate(0, 6);
      paintSkillTab(context, 0, 0, w, h, !on && hovered ? mixColour(g.face, '#fff4d8', .2) : g.face, false, on); if (on) { context.fillStyle = g.face; context.fillRect(1, h, w - 2, 2); }
      paintArtBox(context, icon.x, icon.y, 36, 36, '#140a12', '#140a12', '#140a12'); paintSkillPicture(context, view.skillIcons?.[rootOf(view, track)], icon.x + 2, icon.y + 2, 32, on ? undefined : 'dim');
      if (beside) { context.save(); context.scale(2, 2); pen.text(44 + (w - 48) / 2, icon.y + 13, level, { face: 'bold', colour: on ? g.accent : '#4a2418', align: 'center' }); context.restore(); }
      if (state.points > 0) paintSkillBadge(context, 2, icon.y - 5, String(state.points));
      if (focused) { context.fillStyle = '#ffffff'; context.fillRect(8, h - 5, w - 16, 2); } })) }; }) };
}
const laneLabel = (view: SkillPageView, lane: SkillLane) => { if (lane.later) return `${lane.name}, ${lane.later.ranks} ranks, later`; const { rank, max } = skillLaneRanks(view.state, lane.id); return `${lane.name}, ${rank} of ${max} ranks`; };
type LaneFace = 'bold' | 'body' | 'small';
interface LaneWords { readonly face: LaneFace; readonly lines: readonly string[] }
/** The words of a lane, whole, or nothing where these letters do not fit. */
function laneWords(name: string, face: LaneFace, room: number, high: number): LaneWords | null {
  if (face !== 'small') return penWidth(name, face) <= room ? { face, lines: [name] } : null;
  const lines = wrapSmall(name, room, artTextWidth); return lines.length * 11 + 6 <= high && lines.every(line => artTextWidth(line) <= room) ? { face, lines } : null;
}
/** How the cards of a row are filled: all alike, with the biggest picture and letters that keep every name whole. A long name may take two lines of small letters beside the others. */
export function laneShape(names: readonly string[], w: number, h: number): { readonly icon: number; readonly words: readonly (LaneWords | null)[] } {
  const big = Math.min(h - 8, 48), one = names.map(name => !name.includes(' '));
  for (const icon of [big, Math.min(big, 28), 0]) for (const face of ['bold', 'body', 'small'] as const) {
    const room = w - (icon ? icon + 12 : 6) - 4, words = names.map((name, index) => laneWords(name, face, room, h - 8) ?? (one[index] ? null : laneWords(name, 'small', room, h - 8)));
    if (words.every(Boolean)) return { icon, words };
  }
  return { icon: Math.min(big, w - 8), words: names.map(() => null) };
}
const LANE_GAP = 6, laneWidth = (w: number, across: number): number => Math.floor((w - LANE_GAP * (across - 1)) / Math.max(1, across) / 2) * 2;
/** Two rows of cards where one row has no room for the names of all lanes. */
export function laneRows(view: SkillPageView, w: number, h: number): 1 | 2 {
  const names = view.lanes.filter(lane => !lane.later).map(lane => lane.name);
  return names.length < 4 || laneShape(names, laneWidth(w, names.length), h).words.every(Boolean) ? 1 : 2;
}
/** Cards that lead to a lane; the shown ones are raised. A trade whose skills come later is its picture only: it cannot be opened yet, and the list says what it will be. */
export function laneCards(view: SkillPageView, x: number, top: number, w: number, full: number): readonly SkillPart[] {
  const paint = penPaint(view), { g } = view, gap = LANE_GAP, rows = laneRows(view, w, full), h = Math.floor((full - gap * (rows - 1)) / rows / 2) * 2, lanes = w < 300 || rows > 1 ? view.lanes.filter(lane => !lane.later) : view.lanes, later = lanes.filter(lane => lane.later).length;
  const open = lanes.length - later, across = Math.ceil(open / rows), small = Math.min(h, 36), cw = laneWidth(w - later * (small + gap), across), shape = laneShape(lanes.filter(lane => !lane.later).map(lane => lane.name), cw, h), shown = view.listed ? lanes.map(lane => lane.id) : view.road?.lanes ?? []; let at = x;
  return lanes.map((lane, index): SkillPart => { const lw = lane.later ? small : cw, row = rows > 1 ? Math.floor(index / across) : 0; if (rows > 1 && index % across === 0) at = x; const left = at, y = top + row * (h + gap), up = !lane.later && shown.includes(lane.id); at += lw + gap;
    const { rank, max } = skillLaneRanks(view.state, lane.id), { icon, words } = lane.later ? { icon: small - 8, words: null } : { icon: shape.icon, words: shape.words[lanes.filter(other => !other.later).indexOf(lane)] ?? null }, tx = icon ? icon + 12 : 6;
    return { kind: 'spot', key: `skills.lane.${lane.id}`, x: left, y, w: lw, h, label: laneLabel(view, lane), group: 'skills.lanes', props: { selected: up }, ...(lane.later ? {} : { press: () => view.do.lane(lane.id) }), paint: (place, { hovered, focused }) => paint(place, pen => {
      pen.card(0, 0, lw, h, up ? 'plank' : 'sunk'); if (hovered && !lane.later) { pen.context.save(); pen.context.globalAlpha = .08; pen.fill(2, 2, lw - 4, h - 4, '#ffffff'); pen.context.restore(); }
      if (icon) { pen.context.save(); if (lane.later) pen.context.globalAlpha = .45; paintLaneIcon(pen, view, lane, words ? 6 : Math.round((lw - icon) / 2), Math.round((h - icon) / 2), icon); pen.context.restore(); }
      if (words) { const step = words.face === 'small' ? 11 : 16, high = words.lines.length * step, bar = high + 12 <= h - 8, top = Math.round((h - high - (bar ? 8 : 0)) / 2) + (words.face === 'small' ? 1 : 3); words.lines.forEach((line, index) => pen.text(tx, top + index * step, line, { face: words.face, colour: up ? g.text : g.muted }));
        if (bar) pen.bar(tx, top + high + (words.face === 'small' ? 1 : -1), lw - tx - 8, max > 0 ? rank / max : 0, 'work'); }
      if (focused) pen.fill(4, h - 3, lw - 8, 2, '#ffffff'); }) }; });
}
