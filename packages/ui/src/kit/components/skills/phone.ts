import { uiCurrencyLabel } from '../currency.js';
import { UI_FRAME_SPECS } from '../../skin/frame-styles.js';
import { paintUiFrameStyle, uiWindowRibbon } from '../window.js';
import { skillPicture } from './art.js';
import { actionPart, backWords, barButton, learnButtons, paintValueCard, planRows, scenePart, statusParts, valueCards } from './bench.js';
import type { PageBox } from './desk.js';
import { penWidth, penWrap } from './pen.js';
import { paintArtBox, paintSkillPips, paintSkillPlate, skillPipsWidth } from './plate.js';
import { artTextWidth, drawArtText } from './raster.js';
import { learnParts, penPaint, roadParts, ROW } from './rows.js';
import type { SkillPart } from './stage.js';
import { skillKindWord, skillPoints, skillStatus, skillsOpenedBy } from './state.js';
import { laneChips, trackTabs } from './tabs.js';
import { paintSkillBox, skillSummary, wrapSmall, type SkillPageView } from './view.js';

/** The skills on a phone: no tree, a list made for one thumb, the chosen skill on a sheet, and the plan always under the thumb. Art px. */
const BAR = 68;
/** Name, level, progress and points in one line. `over`: on the painted land. */
function levelLine(view: SkillPageView, x: number, y: number, w: number, over: boolean): SkillPart {
  const paint = penPaint(view), { state, look, g } = view, text = state.points > 0 ? skillPoints(state.points) : 'No points', tag = penWidth(text, 'bold') + 18;
  return { kind: 'spot', key: 'skills.level', x, y, w, h: 28, label: `${look.name}, level ${state.level}, ${text}`, paint: at => paint(at, pen => { const rim = over ? { rim: '#120a12' } : {}; let left = pen.text(0, 6, look.name, { face: 'title', colour: over ? '#fff4dc' : g.text, room: w - tag - 60, ...rim }) + 8;
    left += pen.text(left, 6, String(state.level), { face: 'title', colour: over ? '#ffd268' : g.accent, ...rim }) + 12; if (w - tag - 12 - left > 24) pen.bar(left, 9, w - tag - 12 - left, state.progress, 'power');
    pen.px(context => { const fresh = state.points > 0; paintArtBox(context, w - tag, 0, tag, 24, fresh ? '#0a2028' : '#17131c', fresh ? '#1f7a45' : '#504b5c', fresh ? '#a8e56c' : '#8d86a0'); }); pen.text(w - tag / 2, 7, text, { face: 'bold', colour: '#ffffff', align: 'center' }); }) };
}
const closeButton = (view: SkillPageView, x: number, y: number): SkillPart => ({ kind: 'button', key: 'game.skills.close', x, y, w: 44, h: 44, text: '', icon: 'cross', size: 'lg', label: 'Close', press: view.do.close });
/** Planned points: always at the bottom, under the thumb. */
function planBar(view: SkillPageView, x: number, y: number, w: number): readonly SkillPart[] {
  const paint = penPaint(view), { state, g } = view, rows = planRows(view), undo = w < 340 ? 44 : 104, learn = 108, free = w - undo - learn - 24, icons = rows.slice(0, free >= 180 ? 2 : free >= 118 ? 1 : 0), notice = view.notice ? wrapSmall(view.notice, free - 4, artTextWidth).slice(0, 4) : null;
  return [{ kind: 'spot', key: 'skills.plan', x, y, w, h: 60, label: view.notice ?? `${state.used} of ${skillPoints(state.points)} planned`, paint: at => paint(at, pen => { pen.card(0, 0, w, 60, 'plank');
    if (notice) { pen.px(context => notice.forEach((line, index) => drawArtText(context, line, 10, 31 - notice.length * 6 + index * 13, { colour: g.warn }))); return; }
    let left = 8; for (const { skill, count } of icons) { paintSkillBox(pen, view, skill.id, left, 11, 38, `+${count}`); left += 46; } pen.text(left + 2, 16, `${state.used} of ${state.points}`, { face: 'bold', colour: g.text }); pen.text(left + 2, 34, 'planned', { colour: g.muted }); }) },
    ...learnButtons(view, x + w - undo - learn - 16, y + 8, 44, { undo, learn, gap: 8 })];
}
/** All points back: asks once more in the same place. */
function backParts(view: SkillPageView, x: number, y: number, w: number): { readonly parts: readonly SkillPart[]; readonly h: number } {
  if (view.state.spent === 0) return { parts: [], h: 0 };
  if (!view.asking) return { h: 52, parts: [{ kind: 'button', key: 'skills.reset', x, y: y + 4, w, h: 44, text: view.state.respecCost > 0n ? `All points back, ${uiCurrencyLabel(view.state.respecCost)}` : 'All points back, free', icon: 'turn', size: 'lg', label: `${backWords(view)}${view.affordable ? '' : ', too much for your purse'}`, disabled: view.busy || !view.affordable, press: () => view.do.askBack(true) }] };
  const half = Math.floor((w - 8) / 4) * 2; return { h: 52, parts: [{ kind: 'button', key: 'skills.reset.no', x, y: y + 4, w: half, h: 44, text: 'Keep them', size: 'lg', press: () => view.do.askBack(false) }, { kind: 'button', key: 'skills.reset.yes', x: x + half + 8, y: y + 4, w: half, h: 44, text: 'Take all back', icon: 'turn', tone: 'danger', size: 'lg', disabled: !view.affordable, means: `${view.track}:${view.state.spent}:${view.state.respecCost}`, press: view.do.takeBack }] };
}
/** The scrolling page: what can be learnt, then the road. */
function listPart(view: SkillPageView, x: number, y: number, w: number, h: number, most: number): { readonly part: SkillPart; readonly marks: ReadonlyMap<string, number> } {
  const paint = penPaint(view), lw = w - 6, marks = new Map<string, number>(), parts: SkillPart[] = [], later = view.lane?.later; let at: number;
  if (later) { const lines = penWrap(`This trade is not open yet. It will hold ${later.ranks} ranks to learn, and your points will count for it too.`, lw - 24), tall = 44 + lines.length * 18; at = tall + 8;
    parts.push({ kind: 'spot', key: 'skills.later', x: 0, y: 0, w: lw, h: tall, label: `${view.lane!.name}: later`, paint: place => paint(place, pen => { pen.card(0, 0, lw, tall); pen.heading(12, 12, lw - 24, view.lane!.name, 'later'); lines.forEach((line, index) => pen.text(12, 36 + index * 18, line, { colour: view.g.text })); }) });
  } else {
    const learn = learnParts(view, 0, 0, lw, { most, button: true }); at = learn.h + 8;
    const head = at; parts.push(...learn.parts, { kind: 'spot', key: 'skills.list.head', x: 0, y: head, w: lw, h: ROW.head, paint: place => paint(place, pen => pen.heading(2, 6, lw - 4, 'The road', `${skillPoints(view.state.spent)} spent`)) }); at += ROW.head;
    const road = roadParts(view, 0, at, lw); for (const [id, place] of road.marks) marks.set(id, place); parts.push(...road.parts); at += road.h;
  }
  const back = backParts(view, 0, at, lw); parts.push(...back.parts); at += back.h + 8;
  return { marks, part: { kind: 'area', key: 'skills.list', x, y, w, h, label: `The skills of ${view.look.name}`, scroll: 'y', bar: 'thin', barInk: view.g.dark ? '#c89a5a' : '#8a5434', page: { w: lw, h: at }, parts } };
}
/** Two cards side by side with an arrow between them, or the words of a skill without a number. */
function comparePart(view: SkillPageView, key: string, x: number, y: number, w: number): { readonly part: SkillPart | null; readonly h: number } {
  const skill = view.chosen, cards = skill && valueCards(view, skill); if (!cards) return { part: null, h: 0 };
  const cw = Math.floor((w - 26) / 4) * 2, lines = Math.max(penWrap(cards.now.what, cw - 22).length, penWrap(cards.next.what, cw - 22).length), h = 62 + lines * 17, now = { ...cards.now, bars: undefined }, next = { ...cards.next, bars: undefined }, paint = penPaint(view);
  return { h, part: { kind: 'spot', key, x, y, w, h, label: `Now ${now.value}, ${next.head.toLowerCase()} ${next.value} ${next.what}`, paint: at => paint(at, pen => { paintValueCard(pen, cw, h, now); pen.icon(cw + (w - cw * 2 - 20) / 2, h / 2 - 10, 'right', pen.g.accent); pen.context.save(); pen.context.translate((w - cw) / 2, 0); paintValueCard(pen, cw, h, next); pen.context.restore(); }) } };
}
/** The sign on the top edge of a frame. */
export function titlePart(view: SkillPageView, key: string, text: string, w: number): SkillPart {
  const frame = view.look.frame, { title } = UI_FRAME_SPECS[frame], width = Math.min(w / 2 - 8, Math.max(title.min, Math.ceil(penWidth(text, 'title') / 2) + title.pad * 2));
  return { kind: 'widget', key: `${key}.${frame}`, x: Math.round((w / 2 - width) / 2) * 2, y: 0, w: width * 2, h: title.height * 2, props: { text }, make: () => uiWindowRibbon(text, { frame }) };
}
/** The chosen skill over the list. The plan below it can still be learnt, so its bar is a part of the sheet. */
function sheetParts(view: SkillPageView, box: PageBox, bottom: number, bar: readonly SkillPart[]): readonly SkillPart[] {
  const skill = view.chosen; if (!skill || !view.sheet) return [];
  const spec = UI_FRAME_SPECS[view.look.frame], paint = penPaint(view), { g } = view, x = Math.max(14, spec.inset.left * 2 + 4 - 14), w = box.w - x * 2, parts: SkillPart[] = []; let y = 6;
  const roomy = box.h > 520; if (roomy) { parts.push(scenePart(view, 'skills.scene', x, y, w, 128, true)); y += 136; }
  const headTop = y, pips = skillPipsWidth(skill), text = skill.max > 1 ? `${skillKindWord(skill)}, rank ${skill.rank} of ${skill.max}` : skillKindWord(skill);
  parts.push({ kind: 'spot', key: 'skills.sheet.head', x, y: headTop, w, h: 60, label: skillSummary(skill), paint: at => paint(at, pen => { pen.px(context => { paintSkillPlate(context, view.skillIcons?.[skill.id], 30, 36, { ...skill, kind: 'major' }, view.track, { small: true, below: false }); if (skill.kind !== 'root') paintSkillPips(context, w - pips, 30, skill); }); pen.text(66, 31, text, { colour: g.muted, room: w - 66 - pips - 8 }); }) }); y += 66;
  const words = penWrap(skill.node.description, w), from = y; parts.push({ kind: 'spot', key: 'skills.sheet.text', x, y: from, w, h: words.length * 18, paint: at => paint(at, pen => words.forEach((line, index) => pen.text(0, index * 18 + 3, line, { colour: g.text }))) }); y += words.length * 18 + 6;
  if (skill.gear > 0) { const gear = `+${skill.gear} rank${skill.gear === 1 ? '' : 's'} from what you wear`; parts.push({ kind: 'spot', key: 'skills.sheet.gear', x, y, w, h: 20, label: gear, paint: at => paint(at, pen => pen.text(0, 3, gear, { colour: g.good })) }); y += 22; }
  const compare = comparePart(view, 'skills.next', x, y, w); if (compare.part) { parts.push(compare.part); y += compare.h + 8; }
  const status = statusParts(view, x, y, w, { button: 'none' }); parts.push(...status.parts); y += status.h + 8;
  const opens = skillsOpenedBy(view.state, skill).slice(0, 4);
  if (opens.length > 0) { const top = y, cw = Math.floor((w - 8) / 4) * 2; parts.push({ kind: 'spot', key: 'skills.opens', x, y: top, w, h: 24, paint: at => paint(at, pen => pen.heading(0, 4, w, 'Opens')) }); y += 26;
    opens.forEach((next, index) => { const lines = penWrap(next.node.name, cw - 56, 'bold'); parts.push({ kind: 'spot', key: `skills.opens.${next.id}`, x: x + index % 2 * (cw + 8), y: y + Math.floor(index / 2) * 52, w: cw, h: 46, label: `Show ${next.node.name}`, group: 'skills.opens', press: () => view.do.open(next.id), paint: (at, { focused }) => paint(at, pen => { pen.card(0, 0, cw, 46, 'plank'); paintSkillBox(pen, view, next.id, 6, 5, 36); lines.slice(0, 2).forEach((line, row) => pen.text(48, (lines.length > 1 ? 8 : 17) + row * 16, line, { face: 'bold', colour: g.text })); if (focused) pen.fill(4, 42, cw - 8, 2, '#ffffff'); }) }); }); y += Math.ceil(opens.length / 2) * 52; }
  const action = skillStatus(view.state, skill).action; if (action) { parts.push(actionPart(view, skill, action, x, y, w, 48)); y += 54; }
  const spell = view.spell(skill); if (spell) { parts.push(barButton(view, skill, spell, x, y, w, 44)); y += 50; }
  const priority = view.priority(skill); if (priority) { parts.push({ kind: 'button', key: 'skills.priority', x, y, w, h: 44, size: 'lg', text: priority === 'first' ? 'Gear: first' : 'Prioritize gear', icon: priority === 'first' ? 'check' : 'up', means: `${view.track}:${skill.id}:${priority}`, press: () => view.do.prioritize(skill.id) }); y += 50; }
  const head = (spec.head + spec.inset.top) * 2 + 2, tall = Math.min(bottom - 24, y + 6 + head), top = Math.round((bottom - tall) / 2) * 2, out = 14, name = skill.node.name;
  return [{ kind: 'area', key: 'skills.sheet', x: 0, y: 0, w: box.w, h: box.h, modal: true, props: { singlePointer: true, touchScroll: true }, dismiss: view.do.closeSheet, label: name, parts: [
    { kind: 'spot', key: 'skills.sheet.veil', x: 0, y: 0, w: box.w, h: bottom, label: 'Back to the list', press: view.do.closeSheet, paint: at => paint(at, pen => { pen.context.save(); pen.context.globalAlpha = .62; pen.fill(0, 0, box.w, bottom, '#07060e'); pen.context.restore(); }) },
    { kind: 'area', key: 'skills.sheet.frame', x: 0, y: top, w: box.w, h: tall, label: name, solid: true, props: { ground: view.ground }, parts: [
      { kind: 'spot', key: 'skills.sheet.body', x: 0, y: 0, w: box.w, h: tall, paint: ({ context, art }) => { if (art) paintUiFrameStyle(context, art, view.look.frame, { x: -out / 2, y: 0, width: box.w / 2 + out, height: tall / 2 + 40 }); } },
      titlePart(view, 'skills.sheet.title', name, box.w),
      { kind: 'area', key: 'skills.sheet.page', x: 0, y: head, w: box.w, h: tall - head, scroll: 'y', bar: 'thin', barInk: g.dark ? '#c89a5a' : '#8a5434', page: { w: box.w, h: y + 6 }, parts },
      { kind: 'button', key: 'skills.sheet.close', x: box.w - x - 48, y: head + 12, w: 44, h: 44, text: '', icon: 'down', size: 'lg', label: 'Back to the list', press: view.do.closeSheet }] }, ...bar] }];
}
/** The painted land behind the head of the page. */
function landPart(view: SkillPageView, w: number, h: number, column: boolean): SkillPart {
  const paint = penPaint(view); return { kind: 'spot', key: 'skills.land', x: 0, y: 0, w, h, paint: at => paint(at, pen => { pen.fill(0, 0, w, h, '#1a1220'); const picture = view.road && skillPicture(`road-${view.road.id}`), from = view.track === 'magic' ? 480 : 40, top = view.track === 'magic' ? 20 : 70;
    if (picture) pen.px(context => { if (column) context.drawImage(picture, 100, 0, Math.min(1000, w), 410, 0, 0, w, Math.max(h, 410)); else { const cut = Math.min(w, 1196 - from); context.drawImage(picture, from, Math.min(top, 410 - h), cut, h, 0, 0, w, h); } });
    pen.context.save(); pen.context.globalAlpha = .24; pen.fill(0, 0, w, h, '#0a0810'); pen.context.restore(); }) };
}
const framePart = (view: SkillPageView, x: number, y: number, w: number, h: number, box: PageBox): SkillPart => ({ kind: 'spot', key: 'skills.frame', x: 0, y: 0, w: box.w, h: box.h, paint: ({ context, art }) => { if (art) paintUiFrameStyle(context, art, view.look.frame, { x: x / 2, y: y / 2, width: w / 2, height: h / 2 }); } });
const many = (view: SkillPageView) => view.lane !== null;

/** Held upright. `box` is the whole window; `bleed`: it fills the screen, so the frame's sides run out of the picture. */
export function uprightParts(view: SkillPageView, box: PageBox, bleed: boolean): { readonly parts: readonly SkillPart[]; readonly marks: ReadonlyMap<string, number> } {
  const spec = UI_FRAME_SPECS[view.look.frame], head = box.h >= 560 ? 104 : 60, out = bleed ? 14 : 0, x = Math.max(14, spec.inset.left * 2 + 4 - out), w = box.w - x * 2, paint = penPaint(view), parts: SkillPart[] = [landPart(view, box.w, Math.min(130, head + 40), false)];
  parts.push(framePart(view, -out, head - 12, box.w + out * 2, box.h - head + 12 + (bleed ? 40 : 0), box), levelLine(view, x, head - 42, w - 54, true), closeButton(view, box.w - x - 44, head - 54));
  let y = head - 12 + (spec.head + spec.inset.top) * 2 + 8; const tabs = trackTabs(view, x, y, { w, h: 50 }); parts.push(...tabs.parts, { kind: 'spot', key: 'skills.tabs.line', x, y: y + 50, w, h: 2, paint: at => paint(at, pen => { pen.fill(0, 0, w, 1, pen.g.dark ? '#0d060c' : '#4a2620'); const on = tabs.parts.find(part => part.key === `skills.track.${view.track}`); if (on) pen.fill(on.x - x + 1, 0, on.w - 2, 1, pen.g.face); }) }); y += 58;
  if (many(view)) { const chips = laneChips(view); parts.push({ kind: 'area', key: 'skills.lanes', x, y, w: box.w - x, h: 44, scroll: 'x', bar: 'none', pan: true, page: { w: chips.w + x, h: 44 }, parts: chips.parts }); y += 50; }
  const edge = bleed ? 0 : (spec.inset.bottom) * 2, any = view.plan.length > 0 || view.notice !== null, bar = box.h - edge - (any ? BAR + 14 : 0), list = listPart(view, x, y, w + 4, bar - y, 3);
  parts.push(list.part); const plan: readonly SkillPart[] = any ? [{ kind: 'spot', key: 'skills.bar.ground', x: bleed ? 0 : spec.inset.left * 2, y: bar, w: bleed ? box.w : box.w - (spec.inset.left + spec.inset.right) * 2, h: BAR + 14, paint: at => paint(at, pen => { pen.fill(0, 0, box.w, BAR + 14, pen.g.face); pen.context.save(); pen.context.globalAlpha = pen.g.dark ? .3 : .12; pen.fill(0, 0, box.w, BAR + 14, '#000000'); pen.context.restore(); pen.fill(0, 0, box.w, 2, pen.g.dark ? '#0d060c' : '#4a2620'); }) }, ...planBar(view, bleed ? 8 : x, bar + 8, bleed ? box.w - 16 : w)] : [], sheet = sheetParts(view, box, any ? bar : box.h, plan);
  return { parts: [...parts, ...(sheet.length > 0 ? sheet : plan)], marks: list.marks };
}
/** Held sideways: the list under the left thumb, the chosen skill under the right one. */
export function sidewaysParts(view: SkillPageView, box: PageBox): { readonly parts: readonly SkillPart[]; readonly marks: ReadonlyMap<string, number> } {
  const spec = UI_FRAME_SPECS[view.look.frame], side = box.w >= 780 ? 26 : 0, x = side + spec.inset.left * 2 + 2, w = box.w - x - side - spec.inset.right * 2 - 2, gap = 22, lw = Math.floor((w - gap) * (w > 700 ? .52 : .5) / 2) * 2, rx = x + lw + gap, rw = w - lw - gap, paint = penPaint(view), { g } = view, skill = view.chosen;
  const parts: SkillPart[] = [...(side > 0 ? [landPart(view, box.w, box.h, true)] : []), framePart(view, side, -(spec.head * 2 + 4), box.w - side * 2, box.h + spec.head * 2 + 24, box)]; let y = spec.inset.top * 2 - 6;
  const tabs = trackTabs(view, x, y, { w: lw + 4, h: 48 }); parts.push(...tabs.parts, levelLine(view, rx, y + 10, rw - 54, false), closeButton(view, rx + rw - 44, y)); y += 54;
  let top = y; if (many(view)) { const chips = laneChips(view); parts.push({ kind: 'area', key: 'skills.lanes', x, y, w: lw + 4, h: 44, scroll: 'x', bar: 'none', pan: true, page: { w: chips.w, h: 44 }, parts: chips.parts }); top += 48; }
  const list = listPart(view, x, top, lw + 4, box.h - top - 4, 2); parts.push(list.part);
  if (skill) { const any = view.plan.length > 0 || view.notice !== null, foot = box.h - 8 - (any ? BAR : 0), inner: SkillPart[] = [], tx = 92, words = penWrap(skill.node.description, rw - tx - 6), pips = skillPipsWidth(skill), title = penWrap(skill.node.name, rw - tx - pips - 14, 'title'), tall = Math.max(88, 10 + title.length * 20 + words.length * 18);
    inner.push({ kind: 'spot', key: 'skills.sheet.head', x: 0, y: 0, w: rw, h: tall, label: skillSummary(skill), paint: place => paint(place, pen => { pen.px(context => { paintSkillPlate(context, view.skillIcons?.[skill.id], 43, 43, { ...skill, kind: skill.kind === 'root' ? 'root' : 'major' }, view.track, { below: false, seal: false }); if (skill.kind !== 'root') paintSkillPips(context, rw - 6 - pips, 4, skill); });
      title.forEach((line, index) => pen.text(tx, 4 + index * 20, line, { face: 'title', colour: g.text })); words.forEach((line, index) => pen.text(tx, 8 + title.length * 20 + index * 18, line, { colour: g.text })); }) }); let at = tall + 2;
    const compare = comparePart(view, 'skills.next', 0, at, rw - 6); if (compare.part) { inner.push(compare.part); at += compare.h + 8; }
    const action = skillStatus(view.state, skill).action, priority = view.priority(skill), status = statusParts(view, 0, at, rw - 6, { button: 'none' }), spell = view.spell(skill), room = foot - y - (action || spell ? 50 : 0), half = action && spell ? Math.floor((rw - 8) / 4) * 2 : rw;
    // The strip repeats what the button below says, so it only takes a place that is free.
    if (!action || at + status.h <= room) { inner.push(...status.parts); at += status.h + 6; }
    if (priority) { inner.push({ kind: 'button', key: 'skills.priority', x: 0, y: at, w: rw - 6, h: 44, size: 'lg', text: priority === 'first' ? 'Gear: first' : 'Prioritize gear', icon: priority === 'first' ? 'check' : 'up', means: `${view.track}:${skill.id}:${priority}`, press: () => view.do.prioritize(skill.id) }); at += 48; }
    parts.push({ kind: 'area', key: 'skills.sheet.page', x: rx, y, w: rw + 2, h: room, scroll: 'y', bar: 'thin', barInk: g.dark ? '#c89a5a' : '#8a5434', page: { w: rw - 6, h: at }, parts: inner });
    if (action) parts.push(actionPart(view, skill, action, rx, foot - 46, half, 44)); if (spell) parts.push(barButton(view, skill, spell, rx + rw - half, foot - 46, half, 44));
    if (any) parts.push(...planBar(view, rx, box.h - BAR, rw)); }
  return { parts, marks: list.marks };
}
