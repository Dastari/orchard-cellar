import { paintUiSkin } from '../art.js';
import { uiCurrencyLabel } from '../currency.js';
import { uiInput } from '../input.js';
import type { UiGameBookPage } from '../character-book.js';
import { actionPart, barButton, learnButtons, meaning, paintLinkPiece, paintValueCard, planRows, scenePart, statusParts, valueCards, wordsStrip } from './bench.js';
import type { SkillRoadCamera } from './camera.js';
import { foundPart } from './find.js';
import { penChoice, penWidth, penWrap } from './pen.js';
import { paintArtBox, paintSkillPlate } from './plate.js';
import { drawArtText } from './raster.js';
import { skillRoadPart } from './road.js';
import { learnParts, penPaint, roadParts, ROW } from './rows.js';
import type { SkillPart, SkillPartState } from './stage.js';
import { skillKindWord, skillLeadsLater, skillPoints, skillsOpenedBy, skillStatus, skillWaitWords } from './state.js';
import { laneCards, laneRows, trackTabs } from './tabs.js';
import { paintSkillBox, rankWithGear, skillSummary, type SkillPageView } from './view.js';

/** The Skills chapter of the player's book. Left: the trees, the open one as a picture in the page that pans and zooms, or its list. Right: the
 * chosen skill, and the plan. On a phone held upright the tree stands above the skill. All measures in design px, two to a logical one. */
export interface SkillsPageHooks {
  readonly camera: (size: { readonly w: number; readonly h: number }) => SkillRoadCamera; readonly syncCamera: () => void; readonly painted: (reducedMotion: boolean) => void; readonly plateState: (key: string) => SkillPartState | undefined;
}
export interface SkillsPageParts { readonly left: readonly SkillPart[]; readonly right: readonly SkillPart[]; /** Places of the list, to scroll to a skill. */ readonly marks: ReadonlyMap<string, number> }
interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
const RIM = 8, THUMB = '#8a5434';

/** Name, level, progress and points of the open tree, and the ways to look at it. Searching, the field takes their place. */
function levelRow(view: SkillPageView, { x, y, w, h }: Box, all: boolean): readonly SkillPart[] {
  const paint = penPaint(view), { state, look } = view, size = h > 40 ? 'lg' as const : 'sm' as const, gap = 6, whole = Math.max(h, 56), tree = all && !view.listed && !view.searching;
  const buttons: SkillPart[] = [{ kind: 'button', key: 'skills.view', x: x + w - h, y, w: h, h, text: '', icon: view.listed ? 'swap' : 'list', size, tone: 'neutral', label: view.listed ? 'Show the tree' : 'Show the list', press: view.do.list },
    { kind: 'button', key: 'skills.search.open', x: x + w - 2 * h - gap, y, w: h, h, text: '', icon: view.searching ? 'cross' : 'search', size, tone: 'neutral', label: view.searching ? 'Close the search' : 'Find a skill', press: () => view.do.search(!view.searching) },
    ...(tree ? [{ kind: 'button', key: 'skills.road.reset', x: x + w - 2 * (h + gap) - whole, y, w: whole, h, text: 'All', size, tone: 'neutral', label: 'Show the whole tree', press: () => view.do.resetRoad() } as const] : [])];
  if (view.searching) return [{ kind: 'widget', key: 'skills.search', x, y, w: w - 2 * (h + gap), h, make: () => { const input = uiInput({ id: 'skills.find', label: 'Find a skill', placeholder: 'Find a skill', maxLength: 32, inputMode: 'search', clearable: true, search: true, size, onChange: text => view.do.find(text) }); input.setProps({ skipAutoFocus: true }, false); return input; } }, ...buttons];
  const room = w - 2 * (h + gap) - (tree ? whole + gap : 0), { points } = state, name = penWidth(look.name, 'title'), level = penWidth(String(state.level), 'title');
  const words = points > 0 ? penChoice(room - name - level - 40, 'body', `${skillPoints(points)} to spend`, `${points} to spend`, String(points)) : penChoice(room - name - level - 40, 'body', 'No points', '0'), tag = penWidth(words) + 16;
  return [{ kind: 'spot', key: 'skills.level', x, y, w: room, h, label: `${look.name}, level ${state.level}, ${points > 0 ? `${skillPoints(points)} to spend` : 'no points'}`, paint: at => paint(at, pen => {
    const mid = Math.round(h / 2), end = room - tag; let left = pen.text(0, mid - 8, look.name, { face: 'title', colour: pen.g.text, room: end - level - 14 }) + 8; left += pen.text(left, mid - 8, String(state.level), { face: 'title', colour: pen.g.accent }) + 12;
    if (end - 10 - left > 24) pen.bar(left, mid - 4, end - 10 - left, state.progress, 'power');
    pen.px(context => { const on = points > 0; paintArtBox(context, end, mid - 11, tag, 22, on ? '#0a2028' : '#8a5434', on ? '#1f7a45' : '#e8cfa0', on ? '#a8e56c' : '#f4e2bc'); }); pen.text(end + tag / 2, mid - 5, words, { colour: points > 0 ? '#ffffff' : pen.g.muted, align: 'center' }); }) }, ...buttons];
}
/** The line the tabs stand on. */
const tabLine = (view: SkillPageView, tabs: readonly SkillPart[], x: number, y: number, w: number): SkillPart => ({ kind: 'spot', key: 'skills.tabs.line', x, y, w, h: 2, paint: at => penPaint(view)(at, pen => {
  pen.fill(0, 0, w, 1, '#4a2620'); pen.fill(0, 1, w, 1, '#fffaf0'); const on = tabs.find(tab => tab.props?.['selected'] === true); if (on) pen.fill(on.x - x + 1, 0, on.w - 2, 2, pen.g.face); }) });
function treeParts(view: SkillPageView, { x, y, w, h }: Box, hooks: SkillsPageHooks): readonly SkillPart[] {
  const size = { w: w - RIM * 2, h: h - RIM * 2 };
  return [{ kind: 'spot', key: 'skills.road.rim', x, y, w, h, paint: ({ context, art, reducedMotion }) => { hooks.painted(reducedMotion); if (art) paintUiSkin(context, art.skin.frame, 'thin', { x: 0, y: 0, width: w / 2, height: h / 2 }); } },
    skillRoadPart({ key: 'skills.road', x: x + RIM, y: y + RIM, ...size, road: view.road!, track: view.state, chosen: view.chosen?.id ?? null, skillIcons: view.skillIcons, moments: view.moments, camera: hooks.camera(size), syncCamera: hooks.syncCamera, plateState: hooks.plateState, face: '#1a1220',
      label: id => { const skill = view.state.skills.get(id); return skill ? skillSummary(skill) : id; }, press: view.do.open })];
}
/** The same skills as a list: what can be learnt now, the road level by level, and the trades that come later. */
function listParts(view: SkillPageView, { x, y, w, h }: Box): { readonly part: SkillPart; readonly marks: ReadonlyMap<string, number> } {
  const rw = w - 28, paint = penPaint(view), learn = learnParts(view, 0, 0, rw, { most: 3, button: true }), head = learn.h + 8, road = roadParts(view, 0, head + ROW.head, rw), later = view.lanes.filter(lane => lane.later); let at = head + ROW.head + road.h;
  const parts: SkillPart[] = [...learn.parts, { kind: 'spot', key: 'skills.list.head', x: 0, y: head, w: rw, h: ROW.head, paint: place => paint(place, pen => pen.heading(2, 6, rw - 4, 'The whole road', `${skillPoints(view.state.spent)} spent`)) }, ...road.parts];
  if (later.length > 0) { const top = at, tall = ROW.head + later.length * 20; parts.push({ kind: 'spot', key: 'skills.later', x: 0, y: top, w: rw, h: tall, label: `Later: ${later.map(lane => `${lane.name}, ${lane.later!.ranks} ranks`).join(', ')}`, paint: place => paint(place, pen => { pen.heading(2, 6, rw - 4, 'Trades that come later');
    later.forEach((lane, index) => { pen.text(2, ROW.head + index * 20 + 3, lane.name, { colour: view.g.text }); pen.text(rw - 2, ROW.head + index * 20 + 3, `${lane.later!.ranks} ranks`, { colour: view.g.muted, align: 'right' }); }); }) }); at += tall + 6; }
  return { marks: road.marks, part: { kind: 'area', key: 'skills.list', x, y, w, h, label: `The skills of ${view.look.name}`, scroll: 'y', bar: 'rail', page: { w: rw, h: at }, parts } };
}

/** What the chosen skill is, what it gives now and next, and where it leads. `room`: what the page has for it. */
function skillParts(view: SkillPageView, w: number, room: number, tight: boolean): { readonly parts: readonly SkillPart[]; readonly h: number } {
  const skill = view.chosen; if (!skill) return { parts: [], h: 0 };
  const { g } = view, paint = penPaint(view), parts: SkillPart[] = [], tx = 104, { node } = skill, title = penWrap(node.name, w - tx, 'title'), words = penWrap(node.description, w), cards = valueCards(view, skill), value = view.value(skill.id), later = skill.state === 'later', waits = skill.state === 'before' && skill.needs !== null, root = skill.kind === 'root';
  const cost = penChoice(w - tx - 22 - penWidth(waits ? `Needs ${skill.needs!.name}` : `Level ${skill.level}`) - 8, 'body', `${skillPoints(node.pointCost)}${skill.max > 1 ? ' a rank' : ''}`, skillPoints(node.pointCost), ''), kind = skill.max > 1 ? `${skillKindWord(skill)}, rank ${skill.rank} of ${skill.max}` : skillKindWord(skill);
  const gear = skill.gear > 0 ? `${skill.gear === 1 ? 'rank' : 'ranks'} from what you wear` : null, spell = view.spell(skill), priority = view.priority(skill), buttons = tight || w < 600 ? 36 : 56;
  // The lines below the cards: the last rank, and what comes after this skill.
  const lines: { readonly head: string; readonly text: string; readonly ink: string }[] = [], opens = skillsOpenedBy(view.state, skill).map(next => next.node.name);
  if (value && skill.max > 1 && skill.rank < skill.max) lines.push({ head: `At rank ${skill.max}:`, text: `${value.at(rankWithGear(view, skill, skill.max))} ${value.what}`, ink: g.good });
  lines.push(opens.length > 0 ? { head: 'Opens', text: opens.join(', '), ink: g.text } : { head: '', text: later ? `${skillWaitWords(skill.id)}.` : root ? 'Every branch begins here.' : skill.kind === 'cap' ? 'This branch ends here.' : skillLeadsLater(view.state, skill) ? 'More comes later.' : 'Nothing more behind it.', ink: g.muted });
  const written = lines.map(line => ({ ...line, rows: line.head && penWidth(line.head, 'bold') + 8 + penWidth(line.text) > w ? penWrap(line.text, w) : null })), linesHigh = written.reduce((sum, line) => sum + (line.rows ? 20 + line.rows.length * 18 : 20), 0);
  const top = Math.max(100, 16 + title.length * 22 + 46), above = top + words.length * 20 + 8 + (gear ? 24 : 0), below = 8 + linesHigh + (spell || priority ? buttons + 8 : 0); let y = above;

  parts.push({ kind: 'spot', key: 'skills.info.text', x: 0, y: 0, w, h: above, label: [node.name, kind, gear ? `${skill.gear} ${gear}` : '', later ? 'Comes later' : waits ? `Needs ${skill.needs!.name}` : `Level ${skill.level}`, node.description].filter(Boolean).join('. '), paint: at => paint(at, pen => {
    pen.px(context => paintSkillPlate(context, view.skillIcons?.[skill.id], 48, 46, { ...skill, kind: root ? 'root' : 'major' }, view.track, { below: false, seal: false }));
    let line = title.length > 1 ? 8 : 16; for (const text of title) { pen.text(tx, line, text, { face: 'title', colour: g.text }); line += 22; } pen.text(tx, line + 2, kind, { colour: g.muted, room: w - tx }); line += 22;
    if (!root) { const open = !later && !waits && skill.level <= view.state.level; pen.icon(tx - 2, line - 4, open ? 'check' : later ? 'hourglass' : 'lock', open ? g.good : g.warn); pen.text(tx + 22, line + 2, later ? 'Comes later' : waits ? `Needs ${skill.needs!.name}` : `Level ${skill.level}`, { colour: g.text, room: w - tx - 22 }); if (!later && skill.rank < skill.max && cost) pen.text(w, line + 2, cost, { colour: g.muted, align: 'right' }); }
    words.forEach((text, index) => pen.text(0, top + index * 20 + 3, text, { colour: g.text }));
    if (gear) { const from = top + words.length * 20 + 4; pen.px(context => { paintArtBox(context, 0, from, 28, 17, '#10163c', '#2470bd', '#8fd4ff'); drawArtText(context, `+${skill.gear}`, 14, from + 5, { colour: '#ffffff', align: 'center' }); }); pen.text(38, from + 3, gear, { colour: g.text, room: w - 38 }); } }) });
  // The picture of a spell can be carried to the bar.
  if (spell) parts.push({ kind: 'spot', key: 'skills.spell', x: 8, y: 6, w: 80, h: 80, label: `Drag ${spell.name} to your bar`, carry: view.do.carry(spell.spell) });
  const free = room - above - below;
  if (cards) {
    const side = tight ? Math.floor((w - 30) / 4) * 2 : 156, gap = tight ? w - side * 2 : 26, rows = Math.max(penWrap(cards.now.what, side - 22).length, penWrap(cards.next.what, side - 22).length), least = (tight ? 62 : 84) + rows * 17, h = tight ? least : Math.max(least, Math.min(w > 600 ? 140 : 154, free)), cy = y, card = (options: typeof cards.now) => tight ? { ...options, bars: undefined } : options, link = view.road?.link ?? view.look.link, lane = skill.lane ?? '', full = skill.rank >= skill.max;
    if (tight) parts.push({ kind: 'spot', key: 'skills.links', x: side, y: cy, w: gap, h, paint: at => paint(at, pen => pen.icon(gap / 2 - 10, h / 2 - 10, 'right', g.accent)) });
    else parts.push({ kind: 'spot', key: 'skills.links', x: 0, y: cy, w, h, paint: at => paint(at, pen => { const middle = Math.round(h / 2); paintLinkPiece(pen, link, skill.rank > 0 ? 'lit' : 'cold', lane, side - 4, middle, gap + 10); paintLinkPiece(pen, link, full ? 'lit' : skill.fits || skill.planned > 0 ? 'next' : 'cold', lane, w - side - gap - 6, middle, gap + 10); }) }, scenePart(view, 'skills.scene', side + gap, cy, w - 2 * (side + gap), h, w - 2 * (side + gap) > 256));
    parts.push({ kind: 'spot', key: 'skills.now.card', x: 0, y: cy, w: side, h, label: `Now ${cards.now.value} ${cards.now.what}`, paint: at => paint(at, pen => paintValueCard(pen, side, h, card(cards.now))) },
      { kind: 'spot', key: 'skills.next', x: w - side, y: cy, w: side, h, label: `${cards.next.head} ${cards.next.value} ${cards.next.what}`, paint: at => paint(at, pen => paintValueCard(pen, side, h, card(cards.next))) }); y += h + 8;
  } else { const h = Math.max(90, Math.min(136, free)); parts.push(scenePart(view, 'skills.scene', 0, y, w, h, true)); y += h + 8; }
  const from = y; parts.push({ kind: 'spot', key: 'skills.lines', x: 0, y: from, w, h: linesHigh, label: lines.map(({ head, text }) => `${head} ${text}`.trim()).join('. '), paint: at => paint(at, pen => { let line = 0; for (const { head, text, ink, rows } of written) { const left = head ? pen.text(0, line + 3, head, { face: 'bold', colour: head === 'Opens' ? g.accent : g.muted }) + 8 : 0; if (!rows) { pen.text(left, line + 3, text, { colour: ink }); line += 20; continue; } line += 20; for (const row of rows) { pen.text(0, line + 1, row, { colour: ink }); line += 18; } } }) }); y += linesHigh;
  if (spell || priority) { y += 8; const half = spell && priority ? Math.floor((w - 8) / 4) * 2 : w; if (spell) parts.push(barButton(view, skill, spell, 0, y, half, buttons));
    if (priority) parts.push({ kind: 'button', key: 'skills.priority', x: w - half, y, w: half, h: buttons, size: buttons > 40 ? 'lg' : 'sm', text: priority === 'first' ? 'Gear: first' : penChoice(half - 60, 'bold', 'Prioritize gear', 'Use gear'), icon: priority === 'first' ? 'check' : 'up', label: priority === 'first' ? `Worn things raise ${node.name} first` : `Let worn things raise ${node.name} first`, means: meaning(view), press: () => view.do.prioritize(skill.id) }); y += buttons; }
  return { parts, h: y };
}
/** The planned points and what can be done with them. While the player is asked about all points, the answers stand here. */
function planParts(view: SkillPageView, { x, y, w, h }: Box): readonly SkillPart[] {
  const paint = penPaint(view), { state, g } = view, big = h > 70, bh = big ? 80 : 40, size = big ? 'lg' as const : 'sm' as const, top = y + Math.round((h - bh) / 4) * 2;
  if (view.asking) { const half = Math.floor((w - 28) / 4) * 2; return [{ kind: 'spot', key: 'skills.plan', x, y, w, h, label: 'Take all points back?', paint: at => paint(at, pen => pen.card(0, 0, w, h, 'plank')) },
    { kind: 'button', key: 'skills.reset.no', x: x + 10, y: top, w: half, h: bh, size, tone: 'neutral', text: penChoice(half - 24, 'bold', 'Keep them', 'Keep'), press: () => view.do.askBack(false) }, { kind: 'button', key: 'skills.reset.yes', x: x + w - 10 - half, y: top, w: half, h: bh, size, text: 'Take back', icon: 'turn', tone: 'danger', disabled: !view.affordable || view.busy, means: meaning(view), press: view.do.takeBack }]; }
  const rows = planRows(view), narrow = w < 480, undo = narrow ? bh : big ? 124 : 104, learn = narrow && !big ? 100 : big ? 150 : 112, back = bh, free = w - undo - learn - back - 34, words = [`${state.used} of ${state.points}`, 'planned'] as const, lines = free >= 72, icons = rows.slice(0, Math.max(0, Math.floor((free - 78) / 48)));
  return [{ kind: 'spot', key: 'skills.plan', x, y, w, h, label: `${state.used} of ${skillPoints(state.points)} planned${rows.length > 0 ? `: ${rows.map(({ skill, count }) => `${skill.node.name}, ${count} planned`).join(', ')}` : ''}`, paint: at => paint(at, pen => { pen.card(0, 0, w, h, 'plank'); let left = 10; const mid = h / 2;
    for (const { skill, count } of icons) { paintSkillBox(pen, view, skill.id, left, mid - 18, 38, `+${count}`); left += 48; }
    if (lines) { pen.text(left, mid - 13, words[0], { face: 'bold', colour: g.text }); pen.text(left, mid + 5, words[1], { colour: g.muted }); } else pen.text(left, mid - 5, `${state.used}/${state.points}`, { face: 'bold', colour: g.text }); }) },
    ...learnButtons(view, x + w - undo - learn - back - 22, top, bh, { undo, learn, gap: 6 }),
    { kind: 'button', key: 'skills.reset', x: x + w - back - 10, y: top, w: back, h: bh, text: '', icon: 'turn', size, tone: 'neutral', label: `Take all points back, ${state.respecCost > 0n ? uiCurrencyLabel(state.respecCost) : 'the first time is free'}`, disabled: state.spent === 0 || view.busy, press: () => view.do.askBack(true) }];
}
/** Words that go before the state of the skill: a question, or what the server refused. */
function urgent(view: SkillPageView, w: number): Parameters<typeof wordsStrip>[6] | null {
  const { state } = view;
  if (view.asking) return { state: 'needs', icon: 'turn', title: 'Take all back?', text: `${state.spent === 1 ? 'The one point' : `All ${skillPoints(state.spent)}`} of ${view.look.name} ${state.spent === 1 ? 'comes' : 'come'} back to you, to place again. It costs ${state.respecCost > 0n ? uiCurrencyLabel(state.respecCost) : 'nothing this time'}${view.affordable ? '' : ', too much for your purse'}.` };
  if (!view.notice) return null;
  const cut = view.notice.indexOf('. '), title = cut < 0 ? view.notice : view.notice.slice(0, cut + 1), rest = cut < 0 ? '' : view.notice.slice(cut + 2);
  return penWidth(title, 'bold') <= w - 54 ? { state: 'needs', icon: 'warn', title, text: rest, label: view.notice } : { state: 'needs', icon: 'warn', title: 'Look here', text: view.notice, label: view.notice };
}

/** The page at its size. */
export function skillsPageParts(view: SkillPageView, page: UiGameBookPage, hooks: SkillsPageHooks): SkillsPageParts {
  const w = page.width * 2, h = page.height * 2, { single } = page, thick = single ? 64 : 48, row = single ? 64 : 32, lanes = !single && h < 260 ? 0 : single ? 60 : laneRows(view, w, 36) > 1 ? 60 : 36;
  const tabs = trackTabs(view, 0, 6, { w, h: thick }), line = 6 + thick, under = line + 6 + row + 8;
  // On a phone the tree gets what the chosen skill does not need.
  const land = single ? Math.max(200, Math.min(440, h - under - 714)) : h - under - (lanes ? lanes + 6 : 0), box: Box = { x: 0, y: under, w, h: land }, below = under + land + 8;
  let marks: ReadonlyMap<string, number> = new Map(); const left: SkillPart[] = [];
  if (view.query.trim()) left.push(foundPart(view, box.x, box.y, box.w, box.h)); else if (view.listed || !view.road) { const list = listParts(view, box); left.push(list.part); marks = list.marks; } else left.push(...treeParts(view, box, hooks));
  left.push(...tabs.parts, tabLine(view, tabs.parts, 0, line, w), ...levelRow(view, { x: 0, y: line + 6, w, h: row }, view.road !== null), ...(lanes ? laneCards(view, 0, single ? below : h - lanes, w, lanes) : []));

  const top = single ? below + lanes + 12 : 0, plan = single ? 96 : 56, right: SkillPart[] = [...planParts(view, { x: 0, y: h - plan, w, h: plan })]; let end = h - plan - 8;
  const skill = view.chosen, action = skill ? skillStatus(view.state, skill).action : undefined, first = urgent(view, w), tight = w < 480 || !single && h < 440;
  if (skill && action && single && !view.asking) { right.push(actionPart(view, skill, action, 0, end - 80, w, 80)); end -= 88; }
  if (skill && action && tight && !single && !first) { right.push(actionPart(view, skill, action, 0, end - 36, w, 36)); end -= 36; }
  else if (first) { const within = single || view.asking ? undefined : action, strip = wordsStrip(view, 'skills.notice', 0, 0, w, skill, first, within), at = end - strip.h; right.push(...wordsStrip(view, 'skills.notice', 0, at, w, skill, first, within).parts); end = at; }
  else { const button = single || !action ? 'none' as const : 'inside' as const, strip = statusParts(view, 0, 0, w, { button }), at = end - strip.h; right.push(...statusParts(view, 0, at, w, { button }).parts); end = at; }
  end -= 8;
  const room = end - top, fits = skillParts(view, w, room, tight), over = fits.h > room, shown = over ? skillParts(view, w - 14, room, tight) : fits;
  right.unshift({ kind: 'area', key: 'skills.info', x: 0, y: top, w, h: room, label: skill?.node.name ?? 'No skill chosen', scroll: 'y', bar: over ? 'thin' : 'none', barInk: THUMB, page: { w: over ? w - 14 : w, h: Math.max(room, shown.h) }, parts: shown.parts });
  return { left, right, marks };
}
