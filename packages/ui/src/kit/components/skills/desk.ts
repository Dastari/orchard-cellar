import type { SkillNodeDefinition } from '@orchard/sim';
import { uiInput } from '../input.js';
import { benchParts } from './bench.js';
import type { SkillRoadCamera } from './camera.js';
import { paintSkillPlate } from './plate.js';
import { skillRoadPart } from './road.js';
import { learnParts, penPaint, roadParts, ROW } from './rows.js';
import { skillKindOf, skillTrackLook } from './roads.js';
import type { SkillPart, SkillPartState } from './stage.js';
import { skillPoints } from './state.js';
import { laneCards, trackTabs } from './tabs.js';
import { skillSummary, type SkillPageView } from './view.js';

/** The window on a desktop: tabs, search, the long road or its list, the lanes, and the panel below. All measures in art px. */
export const DESK = { tabs: 50, road: 428, lanes: 36, bench: 200, benchLeast: 168 } as const;
export interface PageBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** Skills whose name or track holds the words, best first: a name that starts with them, then the road's order. */
export function findSkills(nodes: readonly SkillNodeDefinition[], tracks: readonly string[], query: string): readonly SkillNodeDefinition[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean); if (words.length === 0) return [];
  const rank = (node: SkillNodeDefinition) => { const name = node.name.toLowerCase(), all = `${name} ${skillTrackLook(node.track).name.toLowerCase()} ${node.description.toLowerCase()}`; return words.every(word => name.split(' ').some(part => part.startsWith(word))) ? 0 : words.every(word => name.includes(word)) ? 1 : words.every(word => all.includes(word)) ? 2 : 3; };
  return nodes.filter(node => !node.root && tracks.includes(node.track)).map(node => ({ node, rank: rank(node) })).filter(entry => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank || tracks.indexOf(a.node.track) - tracks.indexOf(b.node.track) || (a.node.requiresLevel ?? 0) - (b.node.requiresLevel ?? 0)).map(entry => entry.node);
}
function foundPart(view: SkillPageView, x: number, y: number, w: number, h: number): SkillPart {
  const paint = penPaint(view), { g } = view, found = findSkills(view.nodes, view.tracks, view.query), columns = 3, gap = 8, cw = Math.floor((w - 32 - gap * (columns - 1)) / columns / 2) * 2;
  const head: SkillPart = { kind: 'spot', key: 'skills.found.head', x: 0, y: 0, w: w - 32, h: 30, paint: at => paint(at, pen => pen.heading(2, 8, w - 36, found.length > 0 ? 'Found' : 'No skill has these words', found.length > 0 ? `${found.length} skill${found.length === 1 ? '' : 's'}` : undefined)) };
  return { kind: 'area', key: 'skills.found', x, y, w, h, label: `${found.length} skills found`, scroll: 'y', bar: 'rail', page: { w: w - 24, h: 34 + Math.ceil(found.length / columns) * 66 }, parts: [head, ...found.flatMap((node, index): SkillPart[] => { const skill = view.states.get(node.track)?.skills.get(node.id); if (!skill) return [];
    return [{ kind: 'spot', key: `skills.found.${node.id}`, x: 2 + index % columns * (cw + gap), y: 34 + Math.floor(index / columns) * 66, w: cw, h: 60, label: `${skillTrackLook(node.track).name}: ${skillSummary(skill)}`, group: 'skills.found', press: () => { view.do.find(''); view.do.track(node.track); view.do.choose(node.id, true); }, paint: (at, { hovered, focused }) => paint(at, pen => {
      pen.card(0, 0, cw, 60, 'plank'); if (hovered || focused) { pen.fill(2, 2, cw - 4, 2, focused ? '#ffffff' : '#ffcf5a'); pen.fill(2, 56, cw - 4, 2, focused ? '#ffffff' : '#ffcf5a'); }
      pen.px(context => paintSkillPlate(context, view.skillIcons?.[node.id], 32, 30, { ...skill, kind: skillKindOf(node) === 'step' ? 'step' : 'major' }, node.track, { small: true, below: false }));
      pen.text(66, 13, node.name, { face: 'bold', colour: g.text, room: cw - 78 }); pen.text(66, 32, `${skillTrackLook(node.track).name}, ${skill.rank > 0 ? `rank ${skill.rank} of ${skill.max}` : skill.state === 'later' ? 'comes later' : skill.state === 'level' ? `level ${skill.level}` : skill.state === 'before' ? `needs ${skill.needs?.name ?? 'more'}` : 'not learnt yet'}`, { colour: g.muted, room: cw - 78 }); }) }]; })] };
}
export interface DeskRoadHooks {
  readonly camera: (size: { readonly w: number; readonly h: number }) => SkillRoadCamera;
  readonly syncCamera: () => void;
  readonly plateState: (key: string) => SkillPartState | undefined;
}
/** `marks` holds the places of the road list, to scroll to a skill. */
export function deskParts(view: SkillPageView, box: PageBox, roadHooks: DeskRoadHooks): { readonly parts: readonly SkillPart[]; readonly marks: ReadonlyMap<string, number>; readonly road: { readonly w: number; readonly h: number } | null } {
  const { x, w } = box, paint = penPaint(view), parts: SkillPart[] = []; let y = box.y; const right = x + w - 4;
  const tabs = trackTabs(view, x + 4, y, null), free = right - 104 - (x + 4 + tabs.w + 14), field = Math.min(260, free);
  // The road gives way first a little, then the panel below, so both stay useful in a low window.
  const rest = box.y + box.h - y - DESK.tabs - 6 - DESK.lanes - 8, bench = Math.max(DESK.benchLeast, Math.min(DESK.bench, rest - DESK.road), rest - DESK.road), road = Math.min(DESK.road, rest - bench);
  y += DESK.tabs; const marks = new Map<string, number>(); let size: { readonly w: number; readonly h: number } | null = null;
  if (view.query.trim()) parts.push(foundPart(view, x, y + 4, w, road - 4));
  else if (view.listed || !view.road) {
    const lw = 396, rx = x + lw + 14, rw = w - lw - 14 - 24, learn = learnParts(view, 0, 0, lw - 8, { most: 99, button: false }), all = roadParts(view, 0, 0, rw), h = road - 4 - ROW.head;
    for (const [id, place] of all.marks) marks.set(id, place);
    parts.push({ kind: 'area', key: 'skills.learnable', x, y: y + 4, w: lw, h: road - 4, scroll: 'y', bar: 'thin', barInk: view.g.dark ? '#c89a5a' : '#8a5434', page: { w: lw - 8, h: learn.h }, parts: learn.parts },
      { kind: 'spot', key: 'skills.list.head', x: rx, y: y + 4, w: rw, h: ROW.head, paint: at => paint(at, pen => pen.heading(0, 6, rw, 'The whole road', `${skillPoints(view.state.spent)} spent`)) },
      { kind: 'area', key: 'skills.list', x: rx, y: y + 4 + ROW.head, w: rw + 24, h, label: 'The whole road', scroll: 'y', bar: 'rail', page: { w: rw, h: all.h }, parts: all.parts });
  } else { size = { w: w - 12, h: road - 16 };
    const camera = roadHooks.camera(size);
    parts.push(skillRoadPart({ key: 'skills.road', x: x + 6, y: y + 6, ...size, road: view.road, track: view.state, chosen: view.chosen?.id ?? null, skillIcons: view.skillIcons, moments: view.moments, camera, syncCamera: roadHooks.syncCamera, plateState: roadHooks.plateState, face: view.g.face, label: id => { const skill = view.state.skills.get(id); return skill ? skillSummary(skill) : id; }, press: id => view.do.open(id) }),
      { kind: 'spot', key: 'skills.road.rim', x, y, w, h: road, paint: at => paint(at, pen => pen.skin(`well.${view.look.well}`, 0, 0, w, road)) },
      { kind: 'button', key: 'skills.road.reset', x: x + 14, y: y + road - 44, w: 86, h: 32, text: 'All', icon: 'turn', size: 'sm', tone: 'neutral', label: 'Show all', press: () => view.do.resetRoad?.() }); }
  parts.push(...tabs.parts);
  if (free >= 100) parts.push({ kind: 'widget', key: 'skills.search', x: right - 104 - field, y: y - DESK.tabs + 9, w: field, h: 32, make: () => { const input = uiInput({ id: 'skills.find', label: 'Find a skill', placeholder: 'Find a skill', maxLength: 32, inputMode: 'search', clearable: true, search: true, size: 'sm', onChange: text => view.do.find(text) }); input.setProps({ skipAutoFocus: true }, false); return input; } });
  parts.push({ kind: 'button', key: 'skills.view', x: right - 96, y: y - DESK.tabs + 9, w: 96, h: 32, text: view.listed ? 'Road' : 'List', icon: view.listed ? 'swap' : 'list', label: view.listed ? 'Show the road' : 'Show the list', press: view.do.list });
  y += road + 6; parts.push(...laneCards(view, x, y, w, DESK.lanes)); y += DESK.lanes + 8;
  parts.push(...benchParts(view, x, y, w, box.y + box.h - y)); return { parts, marks, road: size };
}
