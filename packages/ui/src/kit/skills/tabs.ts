import { artTextWidth, drawArtText, mixColour } from './raster.js';
import { penWidth } from './pen.js';
import { paintArtBox, paintSkillBadge, paintSkillChip, paintSkillPicture, paintSkillTab } from './plate.js';
import { skillTrackLook, type SkillLane } from './roads.js';
import { penPaint } from './rows.js';
import type { SkillPart } from './stage.js';
import { skillLaneRanks, skillPoints, type SkillTrackState } from './state.js';
import { paintLaneIcon, type SkillPageView } from './view.js';

/** The tabs of the tracks, and the lanes of a track: cards on a desktop, chips on a phone. */
const rootOf = (view: SkillPageView, track: string) => view.nodes.find(node => node.track === track && node.root)?.id ?? view.nodes.find(node => node.track === track)?.id ?? '';
const tabLabel = (track: string, state: SkillTrackState) => `${skillTrackLook(track).name}, level ${state.level}${state.points > 0 ? `, ${skillPoints(state.points)} to spend` : ''}`;
export function trackTabs(view: SkillPageView, x: number, y: number, small: null | { readonly w: number; readonly h: number }): { readonly parts: readonly SkillPart[]; readonly w: number } {
  const paint = penPaint(view), { g } = view, gap = 4, h = small?.h ?? 50; let at = x;
  const parts = view.tracks.map((track): SkillPart => { const state = view.states.get(track)!, look = skillTrackLook(track), on = track === view.track, w = small ? Math.floor((small.w - gap * (view.tracks.length - 1)) / view.tracks.length) : 90 + Math.max(78, penWidth(look.name, 'bold') + 8), left = at; at += w + gap;
    const icon = small ? { x: 5, y: on ? 6 : 9 } : { x: 9, y: (on ? 0 : 3) + Math.round((h - 36) / 2) }, ink = on ? g.text : g.dark ? g.muted : '#4a2418', level = String(state.level);
    return { kind: 'spot', key: `skills.track.${track}`, x: left, y: y - 6, w, h: h + 8, label: tabLabel(track, state), group: 'skills.tracks', props: { selected: on }, press: () => view.do.track(track), paint: (place, { hovered, focused }) => paint(place, pen => pen.px(context => { context.translate(0, 6);
      paintSkillTab(context, 0, 0, w, h, !on && hovered ? mixColour(g.face, g.dark ? '#ffffff' : '#fff4d8', g.dark ? .08 : .2) : g.face, g.dark, on); if (on) { context.fillStyle = g.face; context.fillRect(1, h, w - 2, 2); }
      paintArtBox(context, icon.x, icon.y, 36, 36, '#140a12', '#140a12', '#140a12'); paintSkillPicture(context, view.skillIcons?.[rootOf(view, track)], icon.x + 2, icon.y + 2, 32, on ? undefined : 'dim');
      context.save(); context.scale(2, 2);
      if (small) { const middle = 44 + (w - 48) / 2; if (w >= 62) pen.text(middle, icon.y + 13, level, { face: 'bold', colour: on ? g.accent : ink, align: 'center' }); }
      else { pen.text(52, icon.y + 3, look.name, { face: 'bold', colour: ink }); pen.text(w - 11, icon.y + 3, level, { face: 'bold', colour: on ? g.accent : ink, align: 'right' }); pen.bar(52, icon.y + 21, w - 63, state.progress, 'power'); }
      context.restore();
      if (state.points > 0) paintSkillBadge(context, small ? 2 : 4, icon.y - (small ? 5 : 6), String(state.points));
      if (focused) { context.fillStyle = '#ffffff'; context.fillRect(8, h - 5, w - 16, 2); } })) }; });
  return { parts, w: at - gap - x };
}
const laneLabel = (view: SkillPageView, lane: SkillLane) => { if (lane.later) return `${lane.name}, ${lane.later.ranks} ranks, later`; const { rank, max } = skillLaneRanks(view.state, lane.id); return `${lane.name}, ${rank} of ${max} ranks`; };
/** Cards that jump to a lane; the shown ones are raised. A trade whose skills come later says so. */
export function laneCards(view: SkillPageView, x: number, y: number, w: number, h: number): readonly SkillPart[] {
  const paint = penPaint(view), { g, lanes } = view, gap = 8, cw = Math.floor((w - gap * (lanes.length - 1)) / Math.max(1, lanes.length) / 2) * 2, shown = view.listed ? lanes.map(lane => lane.id) : view.road?.lanes ?? [];
  return lanes.map((lane, index): SkillPart => { const up = shown.includes(lane.id) && !lane.later, { rank, max } = skillLaneRanks(view.state, lane.id), tx = h + 4, narrow = cw < 190;
    return { kind: 'spot', key: `skills.lane.${lane.id}`, x: x + index * (cw + gap), y, w: cw, h, label: laneLabel(view, lane), group: 'skills.lanes', props: { selected: up }, ...(lane.later ? {} : { press: () => view.do.lane(lane.id) }), paint: (at, { hovered, focused }) => paint(at, pen => {
      pen.card(0, 0, cw, h, up ? 'plank' : 'sunk'); if (hovered) { pen.context.save(); pen.context.globalAlpha = .08; pen.fill(2, 2, cw - 4, h - 4, '#ffffff'); pen.context.restore(); }
      paintLaneIcon(pen, view, lane, 6, 4, h - 8); pen.text(tx, narrow ? 6 : 7, lane.name, { face: 'bold', colour: up ? g.text : g.muted, room: cw - tx - 8 });
      if (lane.later) { const text = `${lane.later.ranks} ranks, later`; pen.px(context => drawArtText(context, artTextWidth(text) <= cw - tx - 6 ? text : 'later', tx, h - 14, { colour: g.muted })); }
      else { const sum = `${rank} of ${max}`; if (penWidth(sum) + penWidth(lane.name, 'bold') + tx + 24 <= cw) pen.text(cw - 10, 7, sum, { colour: g.muted, align: 'right' }); pen.bar(tx, h - 13, cw - 10 - tx, max > 0 ? rank / max : 0, 'work'); }
      if (focused) pen.fill(4, h - 3, cw - 8, 2, '#ffffff'); }) }; });
}
/** The only thing on a phone that slides sideways. */
export function laneChips(view: SkillPageView): { readonly parts: readonly SkillPart[]; readonly w: number } {
  const paint = penPaint(view), { g } = view; let at = 0;
  const parts = view.lanes.map((lane): SkillPart => { const on = lane.id === view.lane?.id, w = 52 + penWidth(lane.name, 'bold'), left = at; at += w + 6;
    return { kind: 'spot', key: `skills.lane.${lane.id}`, x: left, y: 0, w, h: 44, label: laneLabel(view, lane), group: 'skills.lanes', props: { selected: on }, press: () => view.do.lane(lane.id), paint: (place, { focused }) => paint(place, pen => { pen.px(context => paintSkillChip(context, 0, 2, w, 40, g.face, g.dark, on)); paintLaneIcon(pen, view, lane, 7, 8, 28);
      pen.text(41, 17, lane.name, { face: 'bold', colour: on ? g.dark ? '#fff4dc' : '#4a2418' : g.dark ? '#e6d8c4' : '#4a2418' }); if (focused) pen.fill(12, 38, w - 24, 2, '#ffffff'); }) }; });
  return { parts, w: Math.max(0, at - 6) };
}
