import { uiCurrencyLabel } from '../currency.js';
import { skillPicture } from './art.js';
import { SkillPen, penChoice, penWidth, penWrap } from './pen.js';
import { paintArtBox, paintSkillPlate, rasterAlong, skillLinkPainter, type SkillLinkState } from './plate.js';
import { ArtRaster, artTextWidth, drawArtText, keptArt } from './raster.js';
import { skillSceneOf, type SkillLinkKind } from './roads.js';
import { penPaint } from './rows.js';
import type { SkillPart } from './stage.js';
import { skillKindWord, skillPoints, skillLeadsLater, skillStatus, skillsOpenedBy, skillWaitWords, type SkillView } from './state.js';
import { paintSkillBox, rankWithGear, skillWords, wrapSmall, type SkillPageView, type SkillSpell } from './view.js';

/** The panel below the road: what the chosen skill is, what it gives now and next with a small picture of it at work, and the plan. */
const INFO = 306, PLAN = 268, SIDE = 152, GAP = 28;
/** What a button means: the chosen skill as it stands. A press that began before something changed does nothing. */
export const meaning = (view: SkillPageView): string => `${view.track}:${view.chosen?.id}:${view.chosen?.rank}:${view.chosen?.node.description}:${view.plan.map(step => `${step.id}${step.rank}`).join()}:${view.state.points}:${view.model.balanceBronze}`;
export const costWords = (skill: SkillView): string => `${skillPoints(skill.node.pointCost)}${skill.max > 1 ? ' a rank' : ''}`;
export function planRows(view: SkillPageView): readonly { readonly skill: SkillView; readonly count: number }[] {
  const counts = new Map<string, number>(); for (const step of view.plan) counts.set(step.id, (counts.get(step.id) ?? 0) + 1);
  return [...counts].flatMap(([id, count]) => { const skill = view.state.skills.get(id); return skill ? [{ skill, count }] : []; });
}
export const backWords = (view: SkillPageView): string => view.state.respecCost > 0n ? `All back for ${uiCurrencyLabel(view.state.respecCost)}` : 'All back: the first time is free';

/** A little picture of the skill at work, in the rim of the track. */
export function scenePart(view: SkillPageView, key: string, x: number, y: number, w: number, h: number, wide = false): SkillPart {
  const scene = view.chosen ? skillSceneOf(view.chosen.node) : 'leap', [pw, ph] = wide ? [348, 110] : [242, 136], name = `scene-${scene}${wide ? '-wide' : ''}`, paint = penPaint(view);
  return { kind: 'spot', key, x, y, w, h, paint: at => paint(at, pen => { pen.fill(6, 6, w - 12, h - 16, '#1a0f18'); const picture = skillPicture(name), iw = w - 14, ih = h - 18;
    // The picture keeps its pixels: what does not fit is cut off at the sides and at the sky.
    if (picture) { const sw = Math.min(pw, iw), sh = Math.min(ph, ih); pen.px(context => { if (iw > pw || ih > ph) { const scale = Math.max(iw / pw, ih / ph), cw = iw / scale, ch = ih / scale; context.drawImage(picture, (pw - cw) / 2, ph - ch, cw, ch, 7, 7, iw, ih); } else context.drawImage(picture, Math.round((pw - sw) / 2), ph - sh, sw, sh, 7, 7, sw, sh); }); }
    pen.skin(`well.${view.look.well}`, 0, 0, w, h); }) };
}
/** A short straight piece of the track's own link, between the cards. */
export function paintLinkPiece(pen: SkillPen, kind: SkillLinkKind, state: SkillLinkState, lane: string, x: number, y: number, width: number): void {
  pen.px(context => context.drawImage(keptArt(`piece:${kind}:${state}:${lane}:${width}`, () => { const raster = new ArtRaster(width, 24); rasterAlong(raster, [[0, 12], [width, 12]], 11, skillLinkPainter(kind, state, lane)); return raster.toCanvas(); }), x, y - 12));
}
const linkOf = (view: SkillPageView): SkillLinkKind => view.road?.link ?? view.look.link;

/** One side of the comparison: its rank, its value and what the value is of. */
export function paintValueCard(pen: SkillPen, w: number, h: number, options: { readonly head: string; readonly right?: string; readonly value: string; readonly what: string; readonly ink: string; readonly bars?: { readonly count: number; readonly full: number; readonly fresh: number } }): void {
  const { g } = pen, lines = penWrap(options.what, w - 22), foot = options.bars ? 24 : 10; pen.card(0, 0, w, h); pen.heading(10, 8, w - 20, options.head, options.right);
  const top = 32, y = top + Math.max(0, Math.round((h - foot - top - 22 - lines.length * 17) / 2)); pen.text(12, y, options.value, { face: penWidth(options.value, 'title') > w - 22 ? 'bold' : 'title', colour: options.ink, room: w - 22 });
  lines.forEach((line, index) => pen.text(12, y + 24 + index * 17, line, { colour: g.muted }));
  if (options.bars) { const { count, full, fresh } = options.bars, bar = Math.floor((w - 24 - (count - 1) * 3) / count); for (let index = 0; index < count; index += 1) pen.bar(12 + index * (bar + 3), h - 18, bar, index < full ? 1 : 0, index >= fresh ? 'work' : 'power'); }
}
export function valueCards(view: SkillPageView, skill: SkillView): { readonly now: Parameters<typeof paintValueCard>[3]; readonly next: Parameters<typeof paintValueCard>[3] } | null {
  const value = view.value(skill.id); if (!value || !skillWords(view, skill)) return null;
  const { g } = view, full = skill.rank >= skill.max, next = Math.min(skill.max, skill.rank + Math.max(1, skill.planned)), at = (rank: number) => rankWithGear(view, skill, rank), bars = (filled: number) => skill.max > 1 ? { bars: { count: skill.max, full: filled, fresh: skill.rank } } : {};
  return { now: { head: 'Now', ...(skill.rank > 0 ? { right: `rank ${at(skill.rank)}` } : {}), value: value.at(at(skill.rank)), what: value.what, ink: skill.rank > 0 ? g.text : g.muted, ...bars(skill.rank) },
    next: { head: full ? 'In full' : 'Next', right: `rank ${at(full ? skill.rank : next)}`, value: value.at(at(full ? skill.rank : next)), what: value.what, ink: full ? g.accent : g.good, ...bars(full ? skill.rank : next) } };
}

/** Puts the spell of a skill on the hotbar, or takes it off again. */
export function barButton(view: SkillPageView, skill: SkillView, spell: SkillSpell, x: number, y: number, w: number, h: number): SkillPart {
  const on = spell.slot >= 0; return { kind: 'button', key: 'skills.bar', x, y, w, h, text: on ? 'Take off bar' : 'Put on bar', icon: on ? 'cross' : 'down', size: h > 36 ? 'lg' : 'sm', label: on ? `Take ${spell.name} off your bar, slot ${spell.slot + 1}` : `Put ${spell.name} on your bar`, means: `${spell.spell}:${spell.slot}`, press: () => view.do.bar(skill.id) };
}
function infoPart(view: SkillPageView, x: number, y: number, h: number): SkillPart {
  const skill = view.chosen, paint = penPaint(view), { g } = view; if (!skill) return { kind: 'area', key: 'skills.info', x, y, w: INFO, h, parts: [], paint: at => paint(at, pen => pen.card(0, 0, INFO, h)) };
  const { node } = skill, later = skill.state === 'later', tw = INFO - 112, title = penWrap(node.name, tw, 'title'), waits = skill.state === 'before' && skill.needs !== null, words = skillWords(view, skill), value = view.value(skill.id);
  const kind = 12 + title.length * 20 + 2, need = kind + 20, lines = words || skill.kind === 'root' ? penWrap(node.description, INFO - 24) : [], opens = skillsOpenedBy(view.state, skill), body = Math.max(need + 20, 98), gear = body + lines.length * 18, priority = view.priority(skill), spell = view.spell(skill);
  // With a spell its button takes the place of the last rank, so the line below stays in sight.
  const extra = skill.gear > 0 || !spell && skill.max > 1 && skill.rank < skill.max && value ? 20 : 0, prefer = spell ? 32 : priority ? 34 : 0, end = gear + extra + prefer, foot = Math.max(h - 24, end + (spell ? 2 : 6)), page = foot + 24;
  const row = gear + extra + (spell ? 0 : 4), half = spell && priority ? (INFO - 32) / 2 : INFO - 24;
  const parts: SkillPart[] = spell ? [barButton(view, skill, spell, 12, row, half, 32), { kind: 'spot', key: 'skills.spell', x: 12, y: 10, w: 80, h: 80, label: `Drag ${spell.name} to your bar`, carry: view.do.carry(spell.spell) }] : [];
  if (priority) parts.push({ kind: 'button', key: 'skills.priority', x: INFO - 12 - half, y: row, w: half, h: 32, text: priority === 'first' ? 'Gear: first' : spell ? 'Use gear' : 'Prioritize gear', icon: priority === 'first' ? 'check' : 'up', label: priority === 'first' ? `Worn things raise ${node.name} first` : `Let worn things raise ${node.name} first`, means: meaning(view), press: () => view.do.prioritize(skill.id) });
  const texts: SkillPart = { kind: 'spot', key: 'skills.info.text', x: 0, y: 0, w: INFO, h: page, label: [node.name, skillKindWord(skill), skill.max > 1 ? `rank ${skill.rank} of ${skill.max}` : '', skill.gear > 0 ? `${skill.gear} ranks from what you wear` : '', later ? 'Comes later' : waits ? `Needs ${skill.needs!.name}` : `Level ${skill.level}`, node.description].filter(Boolean).join('. '),
    paint: at => paint(at, pen => {
      pen.px(context => paintSkillPlate(context, view.skillIcons?.[skill.id], 52, 50, { ...skill, kind: skill.kind === 'root' ? 'root' : 'major' }, view.track, { below: false, seal: false }));
      title.forEach((line, index) => pen.text(102, 12 + index * 20, line, { face: 'title', colour: g.text }));
      pen.text(102, kind, skill.max > 1 ? `${skillKindWord(skill)}, rank ${skill.rank} of ${skill.max}` : skillKindWord(skill), { colour: g.muted, room: tw });
      if (skill.kind !== 'root') { const open = !later && !waits && skill.level <= view.state.level, text = later ? 'Comes later' : waits ? skill.needs!.name : `Level ${skill.level}`; pen.icon(100, need - 5, open ? 'check' : later ? 'hourglass' : 'lock', open ? g.good : g.warn); const width = pen.text(124, need, text, { colour: g.text, room: INFO - 136 });
        const room = INFO - 12 - 124 - width - 6, cost = penChoice(room, 'body', costWords(skill), skillPoints(skill.node.pointCost)); if (!later && skill.rank < skill.max && penWidth(cost) <= room) pen.text(INFO - 12, need, cost, { colour: g.muted, align: 'right' }); }
      lines.forEach((line, index) => pen.text(12, body + index * 18, line, { colour: g.text }));
      if (skill.gear > 0) { pen.px(context => { paintArtBox(context, 12, gear + 1, 28, 17, '#10163c', '#2470bd', '#8fd4ff'); drawArtText(context, `+${skill.gear}`, 26, gear + 6, { colour: '#ffffff', align: 'center' }); }); pen.text(50, gear + 4, 'ranks from what you wear', { colour: g.text, room: INFO - 62 }); }
      else if (extra > 0 && value) { const head = `At rank ${skill.max}:`, from = 18 + penWidth(head), text = value.at(rankWithGear(view, skill, skill.max)); pen.text(12, gear + 4, head, { colour: g.muted }); pen.text(from, gear + 4, penChoice(INFO - 12 - from, 'bold', `${text} ${value.what}`, text), { face: 'bold', colour: g.good, room: INFO - 12 - from }); }
      pen.divider(12, foot - 5, INFO - 24);
      if (opens.length > 0) { const from = 20 + pen.text(12, foot + 5, 'Opens', { face: 'bold', colour: g.accent }), names = opens.map(next => next.node.name); pen.text(from, foot + 5, penChoice(INFO - 12 - from, 'body', names.join(', '), `${names[0]} and ${names.length - 1} more`), { colour: g.text, room: INFO - 12 - from }); }
      else pen.text(12, foot + 5, later ? skillWaitWords(skill.id) : skill.kind === 'root' ? 'Every branch begins here.' : skill.kind === 'cap' ? 'This branch ends here.' : skillLeadsLater(view.state, skill) ? 'More comes later.' : 'Nothing more behind it.', { colour: g.muted });
    }) };
  return { kind: 'area', key: 'skills.info', x, y, w: INFO, h, page: { w: INFO, h: Math.max(h, page) }, scroll: 'y', bar: 'thin', barInk: g.dark ? '#c89a5a' : '#8a5434', parts: [texts, ...parts], paint: at => paint(at, pen => pen.card(0, 0, INFO, h)) };
}
/** The strip that says what can be done now, with its one button. */
export function statusParts(view: SkillPageView, x: number, y: number, w: number, options: { readonly button: 'inside' | 'none' }): { readonly parts: readonly SkillPart[]; readonly h: number } {
  const skill = view.chosen; if (!skill) return { parts: [], h: 0 };
  const status = skillStatus(view.state, skill), action = options.button === 'inside' ? status.action : undefined, aw = action ? Math.max(120, penWidth(action.label, 'bold') + 54) : 0, lines = penWrap(status.text, w - 54 - (aw ? aw + 14 : 0)), h = 26 + lines.length * 18, paint = penPaint(view);
  const parts: SkillPart[] = [{ kind: 'spot', key: 'skills.status', x, y, w, h, label: `${status.title}. ${status.text}`, paint: at => paint(at, pen => pen.strip(0, 0, w, h, status.state, status.icon, status.title, lines)) }];
  if (action) parts.push(actionPart(view, skill, action, x + w - aw - 8, y + Math.round((h - 32) / 4) * 2, aw, 32));
  return { parts, h };
}
export function actionPart(view: SkillPageView, skill: SkillView, action: NonNullable<ReturnType<typeof skillStatus>['action']>, x: number, y: number, w: number, h: number): SkillPart {
  return { kind: 'button', key: 'skills.add', x, y, w, h, text: action.label, icon: action.icon, size: h > 36 ? 'lg' : 'sm', ...(action.kind === 'add' && view.plan.length === 0 ? { tone: 'success' as const } : {}), disabled: action.kind === 'add' && view.busy, label: action.kind === 'add' ? `${action.label} to ${skill.node.name}` : `Show ${skill.needs?.name ?? 'it'}`, means: `${action.kind}:${meaning(view)}`,
    press: () => action.kind === 'add' ? view.do.add(skill.id) : skill.needs && view.do.choose(skill.needs.id, true) };
}
function middleParts(view: SkillPageView, x: number, y: number, w: number, h: number): readonly SkillPart[] {
  const skill = view.chosen; if (!skill) return [];
  const strip = statusParts(view, x, y, w, { button: 'inside' }), top = y + strip.h + 8, tall = h - strip.h - 8, paint = penPaint(view), cards = valueCards(view, skill), lane = skill.lane ?? '', kind = linkOf(view); if (tall < 60) return strip.parts;
  if (!cards) { const scene = Math.min(256, w - 240), left = x + scene + GAP, wide = w - scene - GAP, lines = penWrap(skill.node.description, wide - 24), full = skill.rank >= skill.max;
    return [...strip.parts, { kind: 'spot', key: 'skills.links', x: x + scene - 6, y: top, w: GAP + 12, h: tall, paint: at => paint(at, pen => paintLinkPiece(pen, kind, skill.rank > 0 || skill.kind === 'root' ? 'lit' : skill.fits ? 'next' : 'cold', lane, 0, Math.round(tall / 2), GAP + 12)) }, scenePart(view, 'skills.scene', x, top, scene, tall),
      { kind: 'spot', key: 'skills.next', x: left, y: top, w: wide, h: tall, paint: at => paint(at, pen => { pen.card(0, 0, wide, tall); pen.heading(10, 8, wide - 20, skill.kind === 'root' ? 'The start' : full ? 'In full' : skill.state === 'later' ? 'Later' : 'Next', skill.max > 1 && skill.state !== 'later' ? `rank ${full ? skill.rank : skill.rank + Math.max(1, skill.planned)}` : undefined);
        const from = 30 + Math.max(0, Math.round((tall - 40 - lines.length * 18) / 2)); lines.forEach((line, index) => pen.text(12, from + index * 18, line, { colour: view.g.text })); }) }]; }
  const sx = x + SIDE + GAP, sw = w - 2 * (SIDE + GAP), full = skill.rank >= skill.max, reach = SIDE - 4;
  return [...strip.parts, { kind: 'spot', key: 'skills.links', x, y: top, w, h: tall, paint: at => paint(at, pen => { const middle = Math.round(tall / 2); paintLinkPiece(pen, kind, skill.rank > 0 ? 'lit' : 'cold', lane, reach, middle, GAP + 10); paintLinkPiece(pen, kind, full ? 'lit' : skill.fits || skill.planned > 0 ? 'next' : 'cold', lane, w - SIDE - GAP - 6, middle, GAP + 10); }) },
    { kind: 'spot', key: 'skills.now.card', x, y: top, w: SIDE, h: tall, label: `Now ${cards.now.value} ${cards.now.what}`, paint: at => paint(at, pen => paintValueCard(pen, SIDE, tall, cards.now)) },
    scenePart(view, 'skills.scene', sx, top, sw, tall),
    { kind: 'spot', key: 'skills.next', x: x + w - SIDE, y: top, w: SIDE, h: tall, label: `${cards.next.head} ${cards.next.value} ${cards.next.what}`, paint: at => paint(at, pen => paintValueCard(pen, SIDE, tall, cards.next)) }];
}
export function learnButtons(view: SkillPageView, x: number, y: number, h: number, widths: { readonly undo: number; readonly learn: number; readonly gap: number }): readonly SkillPart[] {
  const any = view.plan.length > 0, size = h > 36 ? 'lg' as const : 'sm' as const;
  return [{ kind: 'button', key: 'skills.undo', x, y, w: widths.undo, h, text: widths.undo < 80 ? '' : 'Undo', icon: 'left', size, disabled: !any || view.busy, label: 'Take back the last planned point', press: view.do.undo, means: meaning(view) },
    { kind: 'button', key: 'skills.learn', x: x + widths.undo + widths.gap, y, w: widths.learn, h, text: view.busy ? 'Learning' : 'Learn', ...(view.busy ? {} : { icon: 'check' as const }), size, tone: 'success', disabled: !any || view.busy, label: any ? `Learn ${skillPoints(view.state.used)} planned` : 'Learn: nothing is planned', press: view.do.learn, means: meaning(view) }];
}
function planPart(view: SkillPageView, x: number, y: number, h: number): readonly SkillPart[] {
  const paint = penPaint(view), { g, state } = view, foot = h - 38, rows = planRows(view), back = view.asking, small = (text: string) => wrapSmall(text, PLAN - 24, artTextWidth);
  const note = view.notice ? small(view.notice) : back ? [] : [backWords(view)], noteTop = foot - 4 - note.length * 13, noted = noteTop > 76;
  const card: SkillPart = { kind: 'spot', key: 'skills.plan', x, y, w: PLAN, h, label: view.notice ?? (back ? 'Take all points back?' : `${state.used} of ${skillPoints(state.points)} planned`), paint: at => paint(at, pen => { pen.card(0, 0, PLAN, h);
    pen.heading(10, 8, PLAN - 20, back ? 'Take all back?' : 'Planned', back ? undefined : state.points > 0 ? `${state.used} of ${skillPoints(state.points)}` : 'no points');
    if (back) penWrap(`All ${skillPoints(state.spent)} of ${view.look.name} come back to you, to place again. It costs ${state.respecCost > 0n ? uiCurrencyLabel(state.respecCost) : 'nothing this time'}.`, PLAN - 24).forEach((line, index) => pen.text(12, 34 + index * 18, line, { colour: g.text }));
    if (noted) pen.px(context => note.forEach((line, index) => drawArtText(context, line, PLAN - 12, noteTop + index * 13, { colour: view.notice ? g.warn : g.muted, align: 'right' }))); }) };
  if (back) return [card, { kind: 'button', key: 'skills.reset.no', x: x + 10, y: y + foot, w: 100, h: 32, text: 'Keep', press: () => view.do.askBack(false) }, { kind: 'button', key: 'skills.reset.yes', x: x + 116, y: y + foot, w: 142, h: 32, text: 'Take back', icon: 'turn', tone: 'danger', disabled: !view.affordable, means: meaning(view), press: view.do.takeBack }];
  const items = rows.length + 1, room = (noted ? noteTop : foot) - 32, list: SkillPart = { kind: 'area', key: 'skills.plan.rows', x: x + 10, y: y + 30, w: PLAN - 16, h: room, scroll: 'y', bar: 'thin', barInk: g.dark ? '#c89a5a' : '#8a5434', page: { w: PLAN - 16, h: items * 40 }, parts: Array.from({ length: items }, (_, index): SkillPart => { const row = rows[index];
    const left = state.left, empty = left > 0 ? `${skillPoints(left)} to place` : state.points > 0 ? 'All points placed' : 'No points to place';
    return { kind: 'spot', key: row ? `skills.plan.${row.skill.id}` : 'skills.plan.empty', x: 0, y: index * 40, w: PLAN - 24, h: 36, label: row ? `${row.skill.node.name}, ${row.count} planned` : empty, paint: at => paint(at, pen => {
      if (row) { paintSkillBox(pen, view, row.skill.id, 0, 0, 36); pen.text(44, 5, row.skill.node.name, { face: 'bold', colour: g.text, room: PLAN - 72 }); pen.text(44, 22, row.skill.rank > 0 ? `Rank ${row.skill.rank} to ${row.skill.rank + row.count}` : row.count > 1 ? `New, rank ${row.count}` : 'New', { colour: g.good }); return; }
      pen.px(context => paintArtBox(context, 0, 0, 36, 36, g.dark ? '#0d0810' : '#8a5434', g.dark ? '#141018' : '#e8cfa0', g.dark ? '#141018' : '#e8cfa0')); pen.icon(8, 8, left > 0 ? 'plus' : 'check', g.muted); pen.text(44, 13, empty, { colour: g.muted }); }) }; }) };
  const [undo, learn] = learnButtons(view, x + 6, y + foot, 32, { undo: 100, learn: 104, gap: 4 });
  return [card, list, undo!, learn!, { kind: 'button', key: 'skills.reset', x: x + 218, y: y + foot, w: 44, h: 32, text: '', icon: 'turn', label: `${backWords(view)}${view.affordable ? '' : ', too much for your purse'}`, disabled: state.spent === 0 || view.busy || !view.affordable, press: () => view.do.askBack(true) }];
}
export function benchParts(view: SkillPageView, x: number, y: number, w: number, h: number): readonly SkillPart[] {
  return [infoPart(view, x, y, h), ...middleParts(view, x + INFO + 10, y, w - INFO - PLAN - 20, h), ...planPart(view, x + w - PLAN, y, h)];
}
