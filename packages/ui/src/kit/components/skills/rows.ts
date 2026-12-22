import type { UiPaintContext } from '../../runtime/element.js';
import type { UiGroundInks } from '../../skin/grounds.js';
import { MOMENT } from './moment.js';
import { SkillPen, penWidth, penWrap } from './pen.js';
import { paintArtBox, paintSkillBadge, paintSkillFlag, paintSkillGlyph, paintSkillPips, paintSkillPlate, skillLocked, skillPipsWidth } from './plate.js';
import { ArtRaster, artTextWidth, keptArt } from './raster.js';
import type { SkillPart, SkillPartState } from './stage.js';
import { skillPoints, skillsOpenedBy, skillsToLearn, skillWaitWords, type SkillView } from './state.js';
import { skillSummary, skillWords, type SkillPageView, type SkillWords } from './view.js';

/** The road as a list, the same on a phone and in the list view of a desktop: what can be learnt now stands first, then the road level by
 * level, with a thin line in the margin that shows which skill leads to which. No word is cut: a row grows with its text. Art px. */
export const ROW = { big: 84, step: 60, need: 74, gap: 6, level: 28, you: 30, head: 30, more: 44, rail: 9, line: 18 } as const;
const WIDE = 520;
type Paint = (paint: UiPaintContext, draw: (pen: SkillPen) => void) => void;
export const penPaint = (view: SkillPageView): Paint => (paint, draw) => { if (paint.art) draw(new SkillPen(paint.context, paint.art, view.ground)); };

interface RowShape { readonly h: number; readonly words: SkillWords | null; /** The value on a line, then its words on a line of their own. */ readonly split: boolean; readonly lines: readonly string[]; readonly tx: number; readonly right: number }
const valueWidth = (words: SkillWords) => (words.now ? penWidth(words.now) + 24 : 0) + penWidth(words.next, 'bold');
/** What stands in the way of a skill, on a last line of its row. */
const waitLine = (skill: SkillView): string | null => skill.state === 'before' && skill.needs ? `Needs ${skill.needs.name}` : skill.state === 'later' ? skillWaitWords(skill.id) : null;
function shapeOf(view: SkillPageView, skill: SkillView, width: number, big: boolean): RowShape {
  const words = skillWords(view, skill), tx = big ? 92 : 66, right = width - (big ? 58 : 12), top = big ? 14 : 13;
  if (!words) { const lines = penWrap(skill.node.description, right - tx), needs = waitLine(skill) && !big ? 1 : 0; return { words, split: false, lines, tx, right, h: Math.max(big ? ROW.big : ROW.step, top + 19 + (lines.length + needs) * ROW.line + 6) }; }
  const split = big || width < WIDE && valueWidth(words) + 7 + penWidth(words.what) > right - tx, lines = split ? penWrap(words.what, right - tx - 4) : [];
  if (big) return { words, split, lines, tx, right, h: ROW.big + (lines.length - 1) * ROW.line };
  const count = 1 + lines.length + (waitLine(skill) ? 1 : 0); return { words, split, lines, tx, right, h: count === 1 ? ROW.step : ROW.need + (count - 2) * ROW.line };
}
/** The accent of the light grounds is a touch too pale on a raised row. */
const fullInk = (g: UiGroundInks) => g.dark ? g.accent : '#742a04';
function paintValue(pen: SkillPen, x: number, y: number, words: SkillWords, colour: string): number {
  const { g } = pen; let at = x; if (words.now) { at += pen.text(at, y, words.now, { colour: g.text }) + 6; const from = at;
    pen.px(context => { context.fillStyle = g.muted; context.fillRect(from, y + 4, 7, 3); for (let i = 0; i < 5; i += 1) context.fillRect(from + 7 + i, y + 1 + i, 1, 9 - i * 2); }); at += 18; }
  return at + pen.text(at, y, words.next, { face: 'bold', colour });
}
function paintRow(pen: SkillPen, view: SkillPageView, skill: SkillView, width: number, shape: RowShape, big: boolean, chosen: boolean, state: SkillPartState, lit: boolean): void {
  const { g } = pen, { h, words, tx, right } = shape, locked = skillLocked(skill), top = big ? 14 : 13;
  pen.card(0, 0, width, h, locked ? 'sunk' : 'plank');
  if (state.hovered && !chosen) { pen.context.save(); pen.context.globalAlpha = state.pressed ? .16 : .08; pen.fill(2, 2, width - 4, h - 4, g.dark ? '#ffffff' : '#fffaf0'); pen.context.restore(); }
  if (chosen || state.focused || lit) { const ink = state.focused ? '#ffffff' : lit ? '#fff6c0' : '#ffcf5a'; for (const [inset, colour, thick] of [[0, '#1a0c10', 1], [1, ink, 2]] as const) { pen.fill(inset, inset, width - inset * 2, thick, colour); pen.fill(inset, h - inset - thick, width - inset * 2, thick, colour); pen.fill(inset, inset, thick, h - inset * 2, colour); pen.fill(width - inset - thick, inset, thick, h - inset * 2, colour); } }
  pen.px(context => { if (big) paintSkillPlate(context, view.skillIcons?.[skill.id], 43, 42, { ...skill, kind: 'major' }, view.track, { below: false, seal: false });
    else paintSkillPlate(context, view.skillIcons?.[skill.id], 32, 30, { ...skill, kind: skill.kind === 'cap' ? 'major' : skill.kind }, view.track, { small: true, below: false }); });
  const pips = skillPipsWidth(skill), later = skill.state === 'later', level = !big && skill.state === 'level' && skill.planned === 0, aside = later ? penWidth('Later') + 8 : level ? penWidth(`Level ${skill.level}`) + 20 : big && words || skill.state === 'before' && !big ? 0 : pips + 8;
  pen.text(tx, top, skill.node.name, { face: 'bold', colour: locked ? g.muted : g.text, room: right - tx - aside });
  if (later) pen.text(right, top, 'Later', { colour: g.muted, align: 'right' });
  else if (level) { const text = `Level ${skill.level}`, x = right - penWidth(text); pen.px(context => paintSkillGlyph(context, 'lock', x - 13, top + 1, g.muted, g.dark ? '#1a1018' : '#e8cfa0')); pen.text(x, top, text, { colour: g.muted }); }
  else if (big && words ? valueWidth(words) + pips + 14 <= right - tx : aside > 0) pen.px(context => paintSkillPips(context, right - pips - (big && words ? 8 : 0), top + (big && words ? 18 : -1), skill));
  let y = top + 19;
  if (words) { const end = paintValue(pen, tx, y, words, skill.rank >= skill.max ? fullInk(g) : locked ? g.text : g.good); if (shape.split) shape.lines.forEach((line, index) => { y += index === 0 && big ? 19 : ROW.line; pen.text(tx, y, line, { colour: g.muted }); }); else pen.text(end + 7, y, words.what, { colour: g.muted }); y += ROW.line; }
  else for (const line of shape.lines) { pen.text(tx, y, line, { colour: g.muted }); y += ROW.line; }
  const wait = waitLine(skill);
  if (!big && wait) { const glyph = y + 3; if (!later) pen.px(context => paintSkillGlyph(context, 'broken', tx, glyph, g.muted, g.warn)); pen.text(tx + (later ? 0 : 22), y, wait, { colour: g.text, room: right - tx - 22 }); }
  if (!big && width >= WIDE) { const used = Math.max(300, words ? valueWidth(words) + 7 + penWidth(words.what) + 16 : 1e6), opens = skillsOpenedBy(view.state, skill).filter(next => next.state !== 'full');
    if (opens.length > 0) { const room = right - tx - used, names = [`Opens ${opens.map(next => next.node.name).join(', ')}`, `Opens ${opens[0]!.node.name}${opens.length > 1 ? ` and ${opens.length - 1} more` : ''}`], text = names.find(name => penWidth(name) <= room); if (text) pen.text(right, top + 19, text, { colour: g.muted, align: 'right' }); } }
}
/** One skill as a row, and its own round Add button when `big`. */
function rowParts(view: SkillPageView, skill: SkillView, prefix: string, x: number, y: number, width: number, big: boolean): { readonly parts: readonly SkillPart[]; readonly h: number } {
  const shape = shapeOf(view, skill, width, big), chosen = view.chosen?.id === skill.id, paint = penPaint(view), moment = () => view.moments.current?.id === skill.id;
  const parts: SkillPart[] = [{ kind: 'spot', key: `${prefix}.${skill.id}`, x, y, w: width, h: shape.h, label: skillSummary(skill), group: prefix, props: { selected: chosen, skillState: skill.state }, press: () => view.do.open(skill.id), animated: moment,
    paint: (at, state) => { const seconds = moment() ? view.moments.at(at.now, at.reducedMotion) : null; paint(at, pen => paintRow(pen, view, skill, width, shape, big, chosen, state, seconds !== null && seconds < MOMENT.glow)); } }];
  if (big) { const cost = skill.node.pointCost, top = y + (shape.h - 44) / 2;
    parts.push({ kind: 'button', key: `${prefix}.add.${skill.id}`, x: x + width - 52, y: top, w: 44, h: 44, text: '', icon: 'plus', round: true, disabled: view.busy, label: `Add ${skillPoints(cost)} to ${skill.node.name}`, means: `${view.track}:${skill.id}:${skill.rank}:${skill.planned}`, press: () => view.do.add(skill.id) });
    if (cost > 1) parts.push({ kind: 'spot', key: `${prefix}.cost.${skill.id}`, x: x + width - 22, y: top - 4, w: 26, h: 18, paint: at => paint(at, pen => pen.px(context => paintSkillBadge(context, 0, 0, String(cost)))) }); }
  return { parts, h: shape.h };
}
export interface RowList { readonly parts: readonly SkillPart[]; readonly h: number }
/** The group on top: up to `most` big rows, then a button for the rest. */
export function learnParts(view: SkillPageView, x: number, y: number, width: number, options: { readonly most: number; readonly button: boolean }): RowList & { readonly rest: number } {
  const all = skillsToLearn(view.state, view.lane?.id), shown = all.slice(0, view.more && options.button ? all.length : options.most), rest = all.length - shown.length, left = view.state.left, paint = penPaint(view), parts: SkillPart[] = []; let at = y + ROW.head;
  parts.push({ kind: 'spot', key: 'skills.now.head', x, y, w: width, h: ROW.head, paint: place => paint(place, pen => pen.heading(2, 6, width - 4, left > 0 || view.state.used === 0 ? 'You can learn now' : 'All points placed', left > 0 ? skillPoints(left) : undefined)) });
  if (all.length === 0) { const [state, title, text] = left > 0 ? ['locked', 'Nothing here is open yet', view.lanes.length > 1 ? 'Look at another branch.' : 'The next level opens more.'] as const : ['waiting', 'No points left', 'The next level brings one.'] as const;
    parts.push({ kind: 'spot', key: 'skills.now.none', x, y: at, w: width, h: 44, label: `${title}. ${text}`, paint: place => paint(place, pen => pen.strip(0, 0, width, 44, state, state === 'locked' ? 'lock' : 'hourglass', title, [text])) }); at += 48; }
  for (const skill of shown) { const row = rowParts(view, skill, 'skills.now', x, at, width, true); parts.push(...row.parts); at += row.h + ROW.gap; }
  if (rest > 0 && options.button) { parts.push({ kind: 'button', key: 'skills.more', x, y: at, w: width, h: ROW.more, text: `Show ${rest} more`, icon: 'down', size: 'lg', press: view.do.more }); at += ROW.more + 6; }
  return { parts, h: at - y, rest };
}

/** Columns of the margin line, like the rails of a map: a skill hangs under the nearest skill before it, and the last child keeps the column. */
export function skillRails(list: readonly SkillView[]): { readonly parent: readonly number[]; readonly column: readonly number[]; readonly count: number } {
  const place = new Map(list.map((skill, index) => [skill.id, index]));
  const parent = list.map((skill, index) => { const before = skill.node.connects.flatMap(id => { const at = place.get(id); return at !== undefined && at < index ? [at] : []; });
    before.sort((a, b) => Number(list[b]!.lane === skill.lane) - Number(list[a]!.lane === skill.lane) || Number(list[b]!.rank > 0) - Number(list[a]!.rank > 0) || b - a); return before[0] ?? -1; });
  const children = (index: number) => parent.flatMap((at, child) => at === index ? [child] : []), last = (index: number) => Math.max(index, ...children(index)), column: number[] = [], busy: number[] = [];
  list.forEach((_, index) => { const from = parent[index]!; let at: number;
    if (from >= 0 && children(from).at(-1) === index) at = column[from]!; else { at = 0; while ((busy[at] ?? -1) >= index) at += 1; }
    column[index] = at; busy[at] = Math.max(busy[at] ?? -1, last(index), index);
    if (from >= 0 && children(from).at(-1) !== index) busy[column[from]!] = Math.max(busy[column[from]!]!, last(from)); });
  return { parent, column, count: Math.max(0, ...column) + 1 };
}
const RAIL_INK = { lit: '#ffc63e', next: '#5fbf52', cold: ['#8a8298', '#7a5a4a'] } as const;
/** Gold: learnt. Green dashes: open now. Grey dots: later. */
function railArt(list: readonly SkillView[], middles: readonly number[], rails: ReturnType<typeof skillRails>, left: number, height: number, dark: boolean): HTMLCanvasElement {
  const states = list.map(skill => skill.rank > 0 ? 'lit' as const : skill.state === 'open' ? 'next' as const : 'cold' as const), x = (index: number) => 5 + rails.column[index]! * ROW.rail;
  return keptArt(`rails:${dark}:${left}:${height}:${states.join('')}:${middles.join()}:${rails.column.join()}:${rails.parent.join()}`, () => {
    const raster = new ArtRaster(left + 6, height), edge = dark ? '#120b14' : '#5a3226', ink = (state: 'lit' | 'next' | 'cold') => state === 'cold' ? RAIL_INK.cold[dark ? 0 : 1] : RAIL_INK[state], on = (state: string, at: number) => state === 'lit' || (state === 'next' ? at % 9 < 6 : at % 6 < 3);
    const line = (state: 'lit' | 'next' | 'cold', from: number, to: number, set: (along: number, aside: number, colour: string) => void) => { for (let at = Math.min(from, to); at <= Math.max(from, to); at += 1) if (on(state, at)) { if (state !== 'cold') { set(at, -2, edge); set(at, 2, edge); } for (const aside of state === 'cold' ? [-1, 0] : [-1, 0, 1]) set(at, aside, ink(state)); } };
    const down = (state: 'lit' | 'next' | 'cold', at: number, from: number, to: number) => line(state, from, to, (along, aside, colour) => raster.set(at + aside, along, colour)), across = (state: 'lit' | 'next' | 'cold', from: number, to: number, y: number) => line(state, from, to, (along, aside, colour) => raster.set(along, y + aside, colour));
    for (const wanted of ['cold', 'next', 'lit'] as const) list.forEach((_, index) => { if (states[index] !== wanted) return; const from = rails.parent[index]!, middle = middles[index]!;
      if (from < 0) down(wanted, x(index), Math.max(0, middle - 26), middle); else if (rails.column[from] === rails.column[index]) down(wanted, x(index), middles[from]!, middle);
      else { const turn = middles[from]! + 14; across(wanted, x(from), x(index), turn); down(wanted, x(index), turn, middle); down(wanted, x(from), middles[from]!, turn); }
      across(wanted, x(index), left + 4, middle); });
    list.forEach((_, index) => raster.paint(x(index) - 5, middles[index]! - 5, 11, 11, (a, b) => { const d = Math.abs(a - 5) + Math.abs(b - 5); return d > 5 ? null : d > 4 ? edge : d < 2 && states[index] === 'cold' ? edge : ink(states[index]!); }));
    return raster.toCanvas(); });
}
/** The road, level by level. `marks` holds the place of every skill and of the "you" line. */
export function roadParts(view: SkillPageView, x: number, y: number, width: number): RowList & { readonly marks: ReadonlyMap<string, number> } {
  const order = view.lanes.map(lane => lane.id), list = [...view.state.skills.values()].filter(skill => skill.kind !== 'root' && (!view.lane || skill.lane === view.lane.id)).sort((a, b) => a.level - b.level || order.indexOf(a.lane ?? '') - order.indexOf(b.lane ?? ''));
  const rails = skillRails(list), left = rails.count * ROW.rail + 9, room = width - left, paint = penPaint(view), parts: SkillPart[] = [], marks = new Map<string, number>(), middles: number[] = [], levelNow = view.state.level; let at = y, level = 0, stood = false;
  const you = () => { marks.set('you', at); stood = true; parts.push({ kind: 'spot', key: 'skills.you', x: x + left, y: at + 2, w: room, h: 24, label: `You are here, level ${levelNow}`, paint: place => paint(place, pen => { pen.px(context => paintArtBox(context, 0, 1, room, 22, '#36121a', '#ffc23e', '#fff6c0')); pen.text(10, 7, 'You are here', { face: 'bold', colour: '#2a0f14' }); pen.text(room - 10, 7, `level ${levelNow}`, { face: 'bold', colour: '#2a0f14', align: 'right' }); }) }); at += ROW.you; };
  for (const skill of list) {
    if (skill.level !== level) { if (!stood && skill.level > levelNow) you(); level = skill.level; const text = `Level ${level}`, dark = level > levelNow, flag = artTextWidth(text) + 24;
      parts.push({ kind: 'spot', key: `skills.level.${level}`, x: x + left, y: at + 4, w: room, h: 20, paint: place => paint(place, pen => { pen.px(context => paintSkillFlag(context, 0, 0, text, dark)); pen.divider(flag, 8, room - flag - 2); }) }); at += ROW.level; }
    marks.set(skill.id, at); middles.push(at + 30 - y); const row = rowParts(view, skill, 'skills.row', x + left, at, room, false); parts.push(...row.parts); at += row.h + ROW.gap;
  }
  if (!stood) you(); const height = at - y;
  if (list.length > 0) parts.unshift({ kind: 'spot', key: 'skills.rails', x, y, w: left + 6, h: height, paint: place => paint(place, pen => pen.px(context => context.drawImage(railArt(list, middles, rails, left, height, pen.g.dark), 0, 0))) });
  return { parts, h: height, marks };
}
