import type { UiKitIconName } from '../parts.js';
import type { UiStatusState } from '../../skin/grounds.js';
import { skillPicture } from './art.js';
import { SkillPen, penWidth, penWrap } from './pen.js';
import { rasterAlong, skillLinkPainter, type SkillLinkState } from './plate.js';
import { ArtRaster, keptArt } from './raster.js';
import { skillSceneOf, type SkillLinkKind } from './roads.js';
import { penPaint } from './rows.js';
import type { SkillPart } from './stage.js';
import { skillPoints, skillStatus, type SkillView } from './state.js';
import { rankWithGear, skillWords, type SkillPageView, type SkillSpell } from './view.js';

/** What stands beside the tree: what a skill gives now and next, a small picture of it at work, what can be done, and the plan's buttons. */
/** What a button means: the chosen skill as it stands. A press that began before something changed does nothing. */
export const meaning = (view: SkillPageView): string => `${view.track}:${view.chosen?.id}:${view.chosen?.rank}:${view.chosen?.node.description}:${view.plan.map(step => `${step.id}${step.rank}`).join()}:${view.state.points}:${view.model.balanceBronze}`;
export function planRows(view: SkillPageView): readonly { readonly skill: SkillView; readonly count: number }[] {
  const counts = new Map<string, number>(); for (const step of view.plan) counts.set(step.id, (counts.get(step.id) ?? 0) + 1);
  return [...counts].flatMap(([id, count]) => { const skill = view.state.skills.get(id); return skill ? [{ skill, count }] : []; });
}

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

/** One side of the comparison: its rank, its value and what the value is of. */
export function paintValueCard(pen: SkillPen, w: number, h: number, options: { readonly head: string; readonly right?: string; readonly value: string; readonly what: string; readonly ink: string; readonly bars?: { readonly count: number; readonly full: number; readonly fresh: number } }): void {
  const { g } = pen, lines = penWrap(options.what, w - 22), foot = options.bars ? 24 : 10; pen.card(0, 0, w, h); pen.heading(10, 8, w - 20, options.head, options.right);
  const top = 32, y = top + Math.max(0, Math.round((h - foot - top - 22 - lines.length * 17) / 2)); pen.text(12, y, options.value, { face: penWidth(options.value, 'title') > w - 22 ? 'bold' : 'title', colour: options.ink, room: w - 22 });
  lines.forEach((line, index) => pen.text(12, y + 24 + index * 17, line, { colour: g.muted }));
  if (options.bars) { const { count, full, fresh } = options.bars, bar = Math.floor((w - 24 - (count - 1) * 3) / count); for (let index = 0; index < count; index += 1) pen.bar(12 + index * (bar + 3), h - 18, bar, index < full ? 1 : 0, index >= fresh ? 'work' : 'power'); }
}
/** Before the first rank, in the measure of what comes: 0, 0% or 0 tiles, so that it reads as one line with the thing below. */
export const nothingYet = (coming: string): string => { const found = /^\+?\d+(?:\.\d+)?(.*)$/u.exec(coming); return found ? `0${found[1]!.replace(/^ tile$/u, ' tiles')}` : 'not learnt yet'; };
export function valueCards(view: SkillPageView, skill: SkillView): { readonly now: Parameters<typeof paintValueCard>[3]; readonly next: Parameters<typeof paintValueCard>[3] } | null {
  const value = view.value(skill.id); if (!value || !skillWords(view, skill)) return null;
  const { g } = view, full = skill.rank >= skill.max, next = Math.min(skill.max, skill.rank + Math.max(1, skill.planned)), at = (rank: number) => rankWithGear(view, skill, rank), bars = (filled: number) => skill.max > 1 ? { bars: { count: skill.max, full: filled, fresh: skill.rank } } : {};
  const before = value.at(at(skill.rank)), now = before === 'none' ? nothingYet(value.at(at(next))) : before;
  return { now: { head: 'Now', ...(skill.rank > 0 ? { right: `rank ${at(skill.rank)}` } : {}), value: now, what: value.what, ink: skill.rank > 0 ? g.text : g.muted, ...bars(skill.rank) },
    next: { head: full ? 'In full' : 'Next', right: `rank ${at(full ? skill.rank : next)}`, value: value.at(at(full ? skill.rank : next)), what: value.what, ink: full ? g.accent : g.good, ...bars(full ? skill.rank : next) } };
}

/** Puts the spell of a skill on the hotbar, or takes it off again. */
export function barButton(view: SkillPageView, skill: SkillView, spell: SkillSpell, x: number, y: number, w: number, h: number): SkillPart {
  const on = spell.slot >= 0; return { kind: 'button', key: 'skills.bar', x, y, w, h, text: on ? 'Take off bar' : 'Put on bar', icon: on ? 'cross' : 'down', size: h > 36 ? 'lg' : 'sm', label: on ? `Take ${spell.name} off your bar, slot ${spell.slot + 1}` : `Put ${spell.name} on your bar`, means: `${spell.spell}:${spell.slot}`, press: () => view.do.bar(skill.id) };
}
/** Words for the strip. `label`: what a screen reader says instead. */
export interface SkillStripWords { readonly state: UiStatusState; readonly icon: UiKitIconName; readonly title: string; readonly text: string; readonly label?: string }
type SkillAction = ReturnType<typeof skillStatus>['action'];
/** A strip with a sign, a line and what belongs to it, and at most one button. */
export function wordsStrip(view: SkillPageView, key: string, x: number, y: number, w: number, skill: SkillView | null, { state, icon, title, text, label }: SkillStripWords, action: SkillAction): { readonly parts: readonly SkillPart[]; readonly h: number } {
  const aw = action && skill ? Math.max(120, penWidth(action.label, 'bold') + 54) : 0, lines = text ? penWrap(text, w - 54 - (aw ? aw + 14 : 0)) : [], h = Math.max(aw ? 44 : 0, 26 + lines.length * 18), paint = penPaint(view);
  const parts: SkillPart[] = [{ kind: 'spot', key, x, y, w, h, label: label ?? `${title}. ${text}`, paint: at => paint(at, pen => pen.strip(0, 0, w, h, state, icon, title, lines)) }];
  if (action && skill) parts.push(actionPart(view, skill, action, x + w - aw - 8, y + Math.round((h - 32) / 4) * 2, aw, 32));
  return { parts, h };
}
/** The strip that says what can be done now, with its one button. */
export function statusParts(view: SkillPageView, x: number, y: number, w: number, options: { readonly button: 'inside' | 'none' }): { readonly parts: readonly SkillPart[]; readonly h: number } {
  const skill = view.chosen; if (!skill) return { parts: [], h: 0 };
  const status = skillStatus(view.state, skill); return wordsStrip(view, 'skills.status', x, y, w, skill, status, options.button === 'inside' ? status.action : undefined);
}
export function actionPart(view: SkillPageView, skill: SkillView, action: NonNullable<ReturnType<typeof skillStatus>['action']>, x: number, y: number, w: number, h: number): SkillPart {
  return { kind: 'button', key: 'skills.add', x, y, w, h, text: action.label, icon: action.icon, size: h > 36 ? 'lg' : 'sm', ...(action.kind === 'add' && view.plan.length === 0 ? { tone: 'success' as const } : {}), disabled: action.kind === 'add' && view.busy, label: action.kind === 'add' ? `${action.label} to ${skill.node.name}` : `Show ${skill.needs?.name ?? 'it'}`, means: `${action.kind}:${meaning(view)}`,
    press: () => action.kind === 'add' ? view.do.add(skill.id) : skill.needs && view.do.choose(skill.needs.id, true) };
}
export function learnButtons(view: SkillPageView, x: number, y: number, h: number, widths: { readonly undo: number; readonly learn: number; readonly gap: number }): readonly SkillPart[] {
  const any = view.plan.length > 0, size = h > 36 ? 'lg' as const : 'sm' as const;
  return [{ kind: 'button', key: 'skills.undo', x, y, w: widths.undo, h, text: widths.undo < 80 ? '' : 'Undo', icon: 'left', size, disabled: !any || view.busy, label: 'Take back the last planned point', tone: 'neutral', press: view.do.undo, means: meaning(view) },
    { kind: 'button', key: 'skills.learn', x: x + widths.undo + widths.gap, y, w: widths.learn, h, text: view.busy ? 'Learning' : 'Learn', ...(view.busy ? {} : { icon: 'check' as const }), size, tone: 'success', disabled: !any || view.busy, label: any ? `Learn ${skillPoints(view.state.used)} planned` : 'Learn: nothing is planned', press: view.do.learn, means: meaning(view) }];
}
