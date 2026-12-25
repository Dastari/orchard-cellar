import type { SkillNodeDefinition } from '@orchard/sim';
import { paintSkillPlate } from './plate.js';
import { penPaint } from './rows.js';
import { skillKindOf, skillTrackLook } from './roads.js';
import type { SkillPart } from './stage.js';
import { skillSummary, type SkillPageView } from './view.js';

/** Skills whose name or track holds the words, best first: a name that starts with them, then the road's order. */
export function findSkills(nodes: readonly SkillNodeDefinition[], tracks: readonly string[], query: string): readonly SkillNodeDefinition[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean); if (words.length === 0) return [];
  const rank = (node: SkillNodeDefinition) => { const name = node.name.toLowerCase(), all = `${name} ${skillTrackLook(node.track).name.toLowerCase()} ${node.description.toLowerCase()}`; return words.every(word => name.split(' ').some(part => part.startsWith(word))) ? 0 : words.every(word => name.includes(word)) ? 1 : words.every(word => all.includes(word)) ? 2 : 3; };
  return nodes.filter(node => !node.root && tracks.includes(node.track)).map(node => ({ node, rank: rank(node) })).filter(entry => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank || tracks.indexOf(a.node.track) - tracks.indexOf(b.node.track) || (a.node.requiresLevel ?? 0) - (b.node.requiresLevel ?? 0)).map(entry => entry.node);
}
const HEAD = 34, ROW = 60;
/** What the search found, from every track, in the place of the tree. Design px. */
export function foundPart(view: SkillPageView, x: number, y: number, w: number, h: number): SkillPart {
  const paint = penPaint(view), { g } = view, found = findSkills(view.nodes, view.tracks, view.query), rw = w - 28;
  const head: SkillPart = { kind: 'spot', key: 'skills.found.head', x: 0, y: 0, w: rw, h: 30, paint: at => paint(at, pen => pen.heading(2, 8, rw - 4, found.length > 0 ? 'Found' : 'No skill has these words', found.length > 0 ? `${found.length} skill${found.length === 1 ? '' : 's'}` : undefined)) };
  return { kind: 'area', key: 'skills.found', x, y, w, h, label: `${found.length} skills found`, scroll: 'y', bar: 'rail', page: { w: rw, h: HEAD + found.length * (ROW + 6) }, parts: [head, ...found.flatMap((node, index): SkillPart[] => { const skill = view.states.get(node.track)?.skills.get(node.id); if (!skill) return [];
    return [{ kind: 'spot', key: `skills.found.${node.id}`, x: 0, y: HEAD + index * (ROW + 6), w: rw, h: ROW, label: `${skillTrackLook(node.track).name}: ${skillSummary(skill)}`, group: 'skills.found', press: () => view.do.show(node.id), paint: (at, { hovered, focused }) => paint(at, pen => {
      pen.card(0, 0, rw, ROW, 'plank'); if (hovered || focused) { pen.fill(2, 2, rw - 4, 2, focused ? '#ffffff' : '#ffcf5a'); pen.fill(2, ROW - 4, rw - 4, 2, focused ? '#ffffff' : '#ffcf5a'); }
      pen.px(context => paintSkillPlate(context, view.skillIcons?.[node.id], 32, 30, { ...skill, kind: skillKindOf(node) === 'step' ? 'step' : 'major' }, node.track, { small: true, below: false }));
      pen.text(66, 13, node.name, { face: 'bold', colour: g.text, room: rw - 78 }); pen.text(66, 32, `${skillTrackLook(node.track).name}, ${skill.rank > 0 ? `rank ${skill.rank} of ${skill.max}` : skill.state === 'later' ? 'comes later' : skill.state === 'level' ? `level ${skill.level}` : skill.state === 'before' ? `needs ${skill.needs?.name ?? 'more'}` : 'not learnt yet'}`, { colour: g.muted, room: rw - 78 }); }) }]; })] };
}
