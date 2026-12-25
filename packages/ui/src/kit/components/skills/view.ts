import type { SkillNodeDefinition } from '@orchard/sim';
import type { Spell } from '@orchard/sim';
import type { SkillTreeModel } from '../../../skill-tree-ui.js';
import type { UiGround, UiGroundInks } from '../../skin/grounds.js';
import { paintSkillPicture, paintArtBox } from './plate.js';
import { drawArtText } from './raster.js';
import { skillPicture } from './art.js';
import type { SkillMoments } from './moment.js';
import type { SkillPen } from './pen.js';
import { skillLaneOf, type SkillLane, type SkillRoad, type SkillTrackLook } from './roads.js';
import type { SkillArtwork } from './road.js';
import { skillWaitWords, type SkillPlan, type SkillTrackState, type SkillView } from './state.js';
import type { SkillCarry } from './stage.js';
import type { SkillValue } from './values.js';

/** What every part of the page reads, and what its buttons do. */
export interface SkillDo {
  readonly track: (track: string) => void; readonly lane: (lane: string) => void;
  /** Chooses a skill of the open track; `show` also moves the road or the list to it. */ readonly choose: (id: string, show?: boolean) => void;
  readonly open: (id: string) => void; /** Goes to a skill of any track and ends the search. */ readonly show: (id: string) => void;
  readonly add: (id: string) => void; readonly undo: () => void; readonly learn: () => void;
  readonly askBack: (asking: boolean) => void; readonly takeBack: () => void; readonly prioritize: (id: string) => void;
  /** Puts the spell of a skill on the hotbar or takes it off. */ readonly bar: (id: string) => void; /** The gesture that carries a spell to a slot of the hotbar. */ readonly carry: (spell: Spell) => SkillCarry;
  readonly list: () => void; readonly more: () => void; /** Opens or closes the field that searches. */ readonly search: (open: boolean) => void; readonly find: (text: string) => void; readonly resetRoad: () => void;
}
/** A spell the player knows, and its slot on the hotbar, or -1. */
export interface SkillSpell { readonly spell: Spell; readonly name: string; readonly slot: number }
export interface SkillPageView {
  readonly model: SkillTreeModel; readonly nodes: readonly SkillNodeDefinition[]; readonly tracks: readonly string[]; readonly states: ReadonlyMap<string, SkillTrackState>;
  readonly track: string; readonly look: SkillTrackLook; readonly ground: UiGround; readonly g: UiGroundInks; readonly state: SkillTrackState; readonly plan: SkillPlan;
  readonly lanes: readonly SkillLane[]; readonly road: SkillRoad | null; readonly chosen: SkillView | null;
  readonly skillIcons: SkillArtwork; readonly moments: SkillMoments; readonly value: (id: string) => SkillValue | null;
  readonly busy: boolean; readonly notice: string | null; readonly asking: boolean; readonly affordable: boolean;
  readonly listed: boolean; readonly more: boolean; readonly searching: boolean; readonly query: string;
  /** Null when worn things cannot raise this skill or the host has no say in it. */ readonly priority: (skill: SkillView) => 'first' | 'later' | null;
  /** The spell a skill belongs to, once the player can cast it. */ readonly spell: (skill: SkillView) => SkillSpell | null;
  readonly do: SkillDo;
}
/** Ranks with what worn things lend; an unlearnt skill gets nothing from them. */
export const rankWithGear = (view: SkillPageView, skill: SkillView, rank: number): number => rank > 0 ? Math.min(rank + skill.gear, Math.max(rank, view.model.equipmentSkills?.maximums[skill.id] ?? Infinity)) : 0;
export interface SkillWords { readonly what: string; /** The value today, when there is one to compare with. */ readonly now: string | null; readonly next: string }
/** The value of a skill now and with the next (or the planned) rank. Null when the game has no number for it. */
export function skillWords(view: SkillPageView, skill: SkillView): SkillWords | null {
  const value = view.value(skill.id); if (!value) return null;
  const full = skill.rank >= skill.max, next = full ? skill.rank : Math.min(skill.max, skill.rank + Math.max(1, skill.planned));
  return { what: value.what, now: !full && skill.rank > 0 ? value.at(rankWithGear(view, skill, skill.rank)) : null, next: value.at(rankWithGear(view, skill, next)) };
}
export const skillSummary = (skill: SkillView): string => [skill.node.name, `rank ${skill.rank}/${skill.max}`, ...(skill.gear > 0 ? [`+${skill.gear} from gear`] : []), ...(skill.planned > 0 ? [`${skill.planned} planned`] : []),
  skill.state === 'later' ? `comes later, ${skillWaitWords(skill.id).replace('Waits', 'waits').replace('Not', 'not')}` : skill.state === 'level' ? `opens at level ${skill.level}` : skill.state === 'before' && skill.needs ? `needs ${skill.needs.name}` : skill.state === 'full' ? 'learnt in full' : skill.fits ? 'can be learnt now' : '', skill.node.description].filter(Boolean).join(', ');
/** The picture of a lane: its first skill, or the emblem of a trade whose skills come later. */
export function paintLaneIcon(pen: SkillPen, view: SkillPageView, lane: SkillLane, x: number, y: number, size: number): void {
  pen.px(context => {
    paintArtBox(context, x, y, size, size, '#140a12', '#2a1a22', '#2a1a22');
    if (lane.later) { const trades = skillPicture('trades'); if (trades) { const cut = (32 - size + 2) / 2; context.drawImage(trades, lane.later.picture * 32 + cut, cut, 32 - cut * 2, 32 - cut * 2, x + 1, y + 1, size - 2, size - 2); } return; }
    const first = view.nodes.find(node => node.track === view.track && !node.root && skillLaneOf(node) === lane.id); if (first) paintSkillPicture(context, view.skillIcons?.[first.id], x + 1, y + 1, size - 2, undefined, 34 - size);
  });
}
/** The picture of a skill in a small dark box, with a badge for the points that wait on it. */
export function paintSkillBox(pen: SkillPen, view: SkillPageView, id: string, x: number, y: number, size: number, badge?: string): void {
  pen.px(context => { paintArtBox(context, x, y, size, size, '#1a0c10', '#140a12', '#140a12'); paintSkillPicture(context, view.skillIcons?.[id], x + (size - 32) / 2, y + (size - 32) / 2, 32);
    if (badge) { paintArtBox(context, x + size - 16, y - 6, 24, 16, '#0a2028', '#1f7a45', '#a8e56c'); drawArtText(context, badge, x + size - 4, y - 2, { colour: '#ffffff', align: 'center' }); } });
}
/** Wraps the smallest letters, which the kit's own wrapping does not know. */
export function wrapSmall(text: string, width: number, measure: (text: string) => number): readonly string[] {
  const lines: string[] = []; let line = ''; for (const word of text.split(' ')) { const next = line ? `${line} ${word}` : word; if (line && measure(next) > width) { lines.push(line); line = word; } else line = next; } return [...lines, line];
}
