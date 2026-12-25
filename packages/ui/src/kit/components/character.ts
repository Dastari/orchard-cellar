import type { ContentRegistry, Direction, PlayerAppearanceSelection, SkillTrack } from '@orchard/sim';
import { EQUIPMENT_SLOTS } from '@orchard/sim/inventory-layout';
import { BOOTSTRAP_PROGRESSION } from '@orchard/sim/progression';
import { SKILL_NODE_DEFINITIONS, availableSkillPoints, skillExperienceForLevel, skillLevelForExperience } from '@orchard/sim/skill-trees';
import { ATTRIBUTE_IDS } from '@orchard/sim/stats';
import type { LoadedAsset } from '../../assets.js';
import type { CharacterEffect, CharacterEquipmentItem, CharacterScreenModel } from '../../character-screen.js';
import type { UiRect } from '../../geometry.js';
import { measurePixelText } from '../../pixel-ui.js';
import type { UiElement } from '../runtime/element.js';
import { uiBookHost, type BookLeaves, type UiBookHostElement } from './book/host.js';
import { bookMirror } from './book/mirror.js';
import { BOOK_BAD, BOOK_GOOD, BOOK_PAPER, bookText, paintEffectTile, paintLeader, paintPointsMark, pointsMarkWidth } from './book/paint.js';
import { bookButton, bookHeading, bookPlace, bookScroll, bookScrollWidth, bookSpot } from './book/parts.js';
import { lastsShort, lastsWords } from './book/words.js';
import { uiGameBookPage, type UiGameBookNavigation, type UiGameBookPage } from './character-book.js';
import { uiSlot, type UiSlotOptions } from './inventory.js';
import { LooksFigures } from './looks/figure.js';
import { paintUiBar, paintUiKitIcon, paintUiRowWash } from './parts.js';
import { paintArtBox, paintSkillPicture } from './skills/plate.js';
import type { SkillPart } from './skills/stage.js';

export interface UiCharacterOptions extends UiGameBookNavigation {
  readonly model: CharacterScreenModel; readonly page?: UiGameBookPage;
  /** Item pictures for the worn things. */
  readonly artwork?: UiSlotOptions['artwork'];
  /** The look to show while the player is choosing one on the Looks page; without it the one of the model. */
  readonly shown?: () => PlayerAppearanceSelection;
  /** Turns to the tree of a profession. */
  readonly onOpenSkills?: (track: SkillTrack) => void;
  readonly renderPortrait?: (context: CanvasRenderingContext2D, appearance: PlayerAppearanceSelection, facing: Direction, bounds: UiRect) => void;
  /** Icon only, in the slot's icon well: the kit slot draws the count and wear bar. */
  readonly renderEquipment?: (context: CanvasRenderingContext2D, bounds: UiRect, item: CharacterEquipmentItem) => void;
  /** Pictures of the skills by their id, for the professions. */
  readonly skillIcons?: () => Readonly<Record<string, LoadedAsset>> | undefined;
  readonly renderEffect?: (context: CanvasRenderingContext2D, bounds: UiRect, effect: CharacterEffect) => void;
  /** The live content registry, so equipment wear bars read authored (published or Studio) durability. */
  readonly contentRegistry?: () => ContentRegistry | undefined;
}
export interface UiCharacterElement extends UiElement {
  updateCharacter(model: CharacterScreenModel): void; focusCharacter(): void; setPage(page: UiGameBookPage): void;
  /** The look being chosen has changed. */
  refreshAppearance(): void;
}
/** The professions in the order of the Skills page: the name of each, and what somebody is called who is best at it. */
const TRACKS = [['combat', 'Combat', 'Fighter'], ['magic', 'Magic', 'Mage'], ['farming', 'Farming', 'Farmer'], ['explorer', 'Journeyman', 'Explorer'], ['industry', 'Industry', 'Engineer']] as const;
const ATTRIBUTE_NAMES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intellect', wis: 'Wisdom', cha: 'Charisma' } as const;
type SlotId = (typeof EQUIPMENT_SLOTS)[number]['id'];
/** Beside the mirror, from top to bottom. */
const SLOTS: readonly [readonly (SlotId | null)[], readonly (SlotId | null)[]] = [['head', 'neck', 'cloak', 'body', 'backpack', 'main_hand'], ['hands', 'legs', 'feet', 'watch', null, 'off_hand']];
const BARS = [['Health', 'heat'], ['Mana', 'water'], ['Vigour', 'work']] as const;
/** Two columns, or one where a name would not fit beside its value. */
const attributeRows = (width: number): number => width < 180 ? 6 : 3;
const rootOf = (track: string): string => SKILL_NODE_DEFINITIONS.find(node => node.track === track && node.root)?.id ?? '';

interface Profession { readonly track: SkillTrack; readonly name: string; readonly title: string; readonly level: number; readonly share: number; readonly points: number; readonly full: boolean }
function professionsOf(model: CharacterScreenModel): readonly Profession[] {
  return TRACKS.map(([track, name, title]) => {
    const row = model.tracks.find(entry => entry.track === track), xp = row?.experience ?? 0n, level = skillLevelForExperience(xp, model.progression), from = skillExperienceForLevel(level, model.progression), to = skillExperienceForLevel(level + 1, model.progression);
    const full = level >= (model.progression ?? BOOTSTRAP_PROGRESSION).levelCap, counted = row !== undefined && (row.spentPoints !== undefined || row.bonusPoints !== undefined);
    return { track, name, title, level, full, share: full ? 1 : Number(xp - from) / Math.max(1, Number(to - from)), points: counted ? availableSkillPoints(xp, row.spentPoints ?? 0, row.bonusPoints ?? 0, model.progression) : 0 };
  });
}

/** Character chapter of the player's book: the player in the mirror between the worn things on the left leaf; on the right one health, mana
 * and vigour, the attributes, the professions, each of which leads to its tree, and the effects with their time. */
export function uiCharacter(options: UiCharacterOptions): UiCharacterElement {
  let { model } = options, page = options.page ?? uiGameBookPage(640, 400), turned = 0, key = '';
  const figures = new LooksFigures(), looks = (): PlayerAppearanceSelection => options.shown?.() ?? model.appearance;

  const turn = (steps: number): void => { turned = (turned + steps + 4) % 4; host.show(); };
  const figure = (high: number, slot: number, side: number, foot: { readonly h: number; readonly gap: number } | null): SkillPart[] => {
    const { width: W } = page, top = professionsOf(model).reduce((best, entry) => entry.level > best.level ? entry : best), mirror = { x: side, y: 0, width: W - 2 * side, height: foot ? high - foot.h - foot.gap : high };
    const caption = `Level ${top.level} ${top.title}`, parts: SkillPart[] = [bookMirror('character.mirror', `${model.displayName}, ${caption}`, mirror, { figures, name: model.displayName, caption, looks: looks(), wears: model.equipment, turned, renderPortrait: options.renderPortrait })];
    SLOTS.forEach((column, right) => { const gap = (high - column.length * slot) / (column.length - 1), edge = foot ? 0 : 6; column.forEach((id, index) => { if (id) parts.push(wornSlot(id, { x: right ? W - 28 - edge : edge, y: Math.round(index * (slot + gap)), width: 28, height: slot })); }); });
    // Under the mirror on a spread; on a phone the arrows stand in it, where a finger finds them.
    if (foot) parts.push(bookButton('character.turn.left', '', { x: side, y: high - foot.h, width: 28, height: foot.h }, () => turn(-1), { label: 'Turn left', icon: 'left' }),
      bookButton('character.looks', 'Change looks', { x: side + 32, y: high - foot.h, width: W - 2 * side - 64, height: foot.h }, () => options.onNavigate?.('look')),
      bookButton('character.turn.right', '', { x: W - side - 28, y: high - foot.h, width: 28, height: foot.h }, () => turn(1), { label: 'Turn right', icon: 'right' }));
    else parts.push(bookButton('character.turn.left', '', { x: side + 8, y: high - 40, width: 36, height: 32 }, () => turn(-1), { label: 'Turn left', icon: 'left' }), bookButton('character.turn.right', '', { x: W - side - 44, y: high - 40, width: 36, height: 32 }, () => turn(1), { label: 'Turn right', icon: 'right' }));
    return parts;
  };
  const wornSlot = (id: SlotId, r: UiRect): SkillPart => { const { index, label } = EQUIPMENT_SLOTS.find(entry => entry.id === id)!, item = () => model.equipment.find(entry => entry.slot === index) ?? null;
    return { kind: 'widget', key: `character.equipment.slot.${index}`, ...bookPlace(r), make: () => uiSlot({ id: `character.equipment.slot.${index}`, label, binding: { container: 'equipment', index }, artwork: options.artwork, contentRegistry: options.contentRegistry, stack: item, placeholder: id,
      ...(options.renderEquipment ? { renderContent: (context: CanvasRenderingContext2D, bounds: UiRect) => { const worn = item(); if (worn) options.renderEquipment!(context, bounds, worn); } } : {}) }) }; };

  /** Three bars beside each other, or below each other where there is no room for that. */
  const vitals = (x: number, y: number, w: number, rows: boolean): readonly SkillPart[] => BARS.map(([name, kind], index) => {
    const [current, most] = index === 0 ? [model.health, model.maxHealth] : index === 1 ? [model.mana, model.maxMana] : [model.vigour, model.maxVigour], now = Math.max(0, Math.ceil(current / 100)), max = Math.max(1, Math.ceil(most / 100)), cell = rows ? w : Math.floor((w - 16) / 3), words = `${now}/${max}`;
    return bookSpot(`character.${name.toLowerCase()}`, `${name} ${words}`, rows ? { x, y: y + index * 13, width: w, height: 12 } : { x: x + index * (cell + 8), y, width: cell, height: 17 }, (context, art) => {
      if (rows) { bookText(context, art, name, 0, 1); paintUiBar(context, art, { x: 44, y: 2, width: w - 90, height: 5 }, now / max, kind); bookText(context, art, words, w, 1, { color: BOOK_PAPER.muted, align: 'right' }); return; }
      const wide = bookText(context, art, words, cell, 0, { color: BOOK_PAPER.muted, align: 'right' }); bookText(context, art, name, 0, 0, { font: 'bold', room: cell - wide - 3 }); paintUiBar(context, art, { x: 0, y: 11, width: cell, height: 5 }, now / max, kind); }); });
  const attributes = (x: number, y: number, w: number, step: number): readonly SkillPart[] => { const rows = attributeRows(w), cell = rows > 3 ? w : Math.floor((w - 14) / 2);
    return [bookHeading('character.attributes', x, y, w, 'Attributes', { icon: 'list' }), ...ATTRIBUTE_IDS.map((id, index) => {
      const base = model.baseAttributes[id], value = model.resolvedAttributes[id], delta = value - base, name = ATTRIBUTE_NAMES[id];
      return bookSpot(`character.attribute.${id}`, delta ? `${name} ${value}: ${base} base, ${delta > 0 ? '+' : ''}${delta} from equipment` : `${name} ${value}`, { x: x + Math.floor(index / rows) * (cell + 14), y: y + 14 + index % rows * step, width: cell, height: 10 }, (context, art) => {
        let right = cell - bookText(context, art, String(value), cell, 0, { font: 'bold', align: 'right' }) - 3; if (delta) right -= bookText(context, art, delta > 0 ? `+${delta}` : String(delta), right, 0, { color: delta > 0 ? BOOK_GOOD : BOOK_BAD, align: 'right' }) + 3;
        paintLeader(context, bookText(context, art, name, 0, 0, { room: right - 3 }) + 3, right - 1, 6); }); })]; };
  /** What stands behind the bar in the widest row, so that all bars end at one place. */
  const behindBars = (): number => Math.max(...professionsOf(model).map(({ level, points }) => measurePixelText(`Level ${level}`, 1, 'body') + 5 + (points > 0 ? pointsMarkWidth(points) + 3 : 0)));
  const professions = (x: number, y: number, w: number, step: number): readonly SkillPart[] => [bookHeading('character.professions', x, y, w, 'Professions', { icon: 'tools' }), ...professionsOf(model).map(({ track, name, level, share, points, full }, index) => {
    const words = `Level ${level}${full ? ', full' : ''}`, picture = step > 30 ? 28 : Math.min(18, step - 1);
    return bookSpot(`character.profession.${track}`, `${name}, level ${level}${full ? ', full' : ''}${points > 0 ? `, ${points} ${points === 1 ? 'point' : 'points'} to spend` : ''}`, { x, y: y + 13 + index * step, width: w, height: step }, (context, art, state) => {
      const left = picture + 6, right = w - 10, middle = step / 2; paintUiRowWash(context, { x: 0, y: 0, width: w, height: step }, state);
      context.save(); context.translate(0, middle - picture / 2); context.scale(.5, .5); paintArtBox(context, 0, 0, picture * 2, picture * 2, '#140a12', '#140a12', '#140a12'); paintSkillPicture(context, options.skillIcons?.()?.[rootOf(track)], 2, 2, picture * 2 - 4); context.restore();
      paintUiKitIcon(context, art, 'right', w - 9, Math.floor(middle) - 5, state.hovered || state.focused ? BOOK_PAPER.accent : BOOK_PAPER.muted);
      if (step >= 18) { const top = Math.round(middle - 9); let at = right; bookText(context, art, name, left, top, { font: 'bold' }); at -= bookText(context, art, words, at, top, { color: BOOK_PAPER.muted, align: 'right' }) + 6; if (points > 0) paintPointsMark(context, art, at, top - 1, points, `${points} to spend`); paintUiBar(context, art, { x: left, y: top + 12, width: right - left, height: 5 }, share, 'power'); return; }
      bookText(context, art, name, left, middle - 4.5, { font: 'bold' }); let at = right; if (points > 0) at -= paintPointsMark(context, art, at, middle - 5.5, points) + 3; bookText(context, art, `Level ${level}`, at, middle - 4.5, { color: BOOK_PAPER.muted, align: 'right' });
      const from = left + measurePixelText('Journeyman', 1, 'bold') + 5, long = right - behindBars() - from; if (long > 12) paintUiBar(context, art, { x: from, y: middle - 2.5, width: long, height: 5 }, share, 'power');
    }, { press: () => options.onOpenSkills?.(track), group: 'character.professions' }); })];
  /** `names`: a picture, the name and the time; else only the picture and the time. */
  const effects = (x: number, y: number, w: number, names: boolean): { readonly parts: readonly SkillPart[]; readonly high: number } => {
    const heading = bookHeading('character.effects', x, y, w, 'Effects', { icon: 'clock' }), { effects: all } = model; if (all.length === 0) return { high: 25, parts: [heading, bookSpot('character.effects.none', 'None right now', { x, y: y + 13, width: w, height: 12 }, (context, art) => { bookText(context, art, 'None right now', 0, 2, { color: BOOK_PAPER.muted }); })] };
    const columns = names ? 2 : Math.max(1, Math.floor(w / 40)), cell = names ? Math.floor((w - 8) / 2) : 40, step = names ? 21 : 20;
    return { high: 13 + Math.ceil(all.length / columns) * step - (step - 18), parts: [heading, ...all.map((effect, index) => bookSpot(`character.effect.${effect.kind}`, `${effect.name}, ${lastsWords(effect.seconds)}`, { x: x + index % columns * (cell + (names ? 8 : 0)), y: y + 13 + Math.floor(index / columns) * step, width: cell, height: 18 }, (context, art) => {
      const { seconds } = model.effects.find(({ kind }) => kind === effect.kind) ?? effect; paintEffectTile(context, 0, 0, effect.harmful !== true, bounds => { options.renderEffect?.(context, bounds, effect); });
      if (names) { bookText(context, art, effect.name, 22, 0, { room: cell - 22 }); bookText(context, art, lastsWords(seconds), 22, 10, { color: BOOK_PAPER.muted }); } else bookText(context, art, lastsShort(seconds), 20, 5, { color: BOOK_PAPER.muted, room: cell - 20 }); }))] };
  };

  /** The facts below each other: as the drawing has them where there is room, closer together in a low window. */
  const facts = (y: number, w: number, kind: 'wide' | 'low' | 'phone', step: number): { readonly parts: readonly SkillPart[]; readonly high: number } => {
    const low = kind === 'low', phone = kind === 'phone', line = low ? 11 : phone ? 14 : 12, parts: SkillPart[] = [...vitals(0, y, w, low)]; let at = y + (low ? 39 : phone ? 28 : 22);
    parts.push(...attributes(0, at, w, line)); at += 14 + attributeRows(w) * line + (low ? 1 : phone ? 10 : 4); parts.push(...professions(0, at, w, step)); at += 13 + 5 * step + (low ? 0 : phone ? 10 : 4);
    const last = effects(0, at, w, !low); return { parts: [...parts, ...last.parts], high: at + last.high };
  };
  const leaves = (): BookLeaves => {
    const { width: W, height: H, single } = page;
    if (single) {
      // The person gives way first, then the lines of the professions, and what still has no room scrolls.
      const step = H >= 600 ? 38 : 32, high = Math.max(198, Math.min(250, H - 12 - facts(0, W, 'phone', step).high)), build = (w: number) => facts(high + 12, w, 'phone', step), whole: UiRect = { x: 0, y: 0, width: W, height: H }, total = build(W).high;
      return { left: [bookScroll('character.page', 'Character', whole, total, [...figure(high, 31, 48, null), ...build(bookScrollWidth(whole, total)).parts])], right: [] };
    }
    const wide = H >= 236, build = (w: number) => facts(0, w, wide ? 'wide' : 'low', wide ? 20 : 13), leaf: UiRect = { x: 0, y: 0, width: W, height: H }, total = build(W).high, high = Math.max(192, H), side = Math.min(32, Math.floor(W * .16));
    const left = figure(high, 31, side, { h: 20, gap: 6 });
    return { left: high > H ? [bookScroll('character.figure', 'What you wear', leaf, high, left)] : left, right: [bookScroll('character.content', 'Attributes, professions and effects', leaf, total, build(bookScrollWidth(leaf, total)).parts)] };
  };
  const host: UiBookHostElement = uiBookHost({ id: 'game.character', kind: 'character-screen', active: 'character', page, leaves, first: () => host.part('character.turn.right'), face: options.face, points: options.points, onKey: options.onKey, onNavigate: options.onNavigate, onClose: options.onClose });

  const updateCharacter = (next: CharacterScreenModel): void => {
    if (next.playerId !== model.playerId) turned = 0; model = next;
    // Every frame brings a new model. The page is laid out again only when it would say something else.
    const { displayName, baseAttributes, resolvedAttributes, health, maxHealth, mana, maxMana, vigour, maxVigour, tracks, effects, equipment } = next;
    const written = JSON.stringify([displayName, looks(), baseAttributes, resolvedAttributes, [health, maxHealth, mana, maxMana, vigour, maxVigour].map(value => Math.ceil(value / 100)), tracks.map(row => [row.track, String(row.experience), row.spentPoints, row.bonusPoints]), effects.map(effect => [effect.kind, effect.name, lastsWords(effect.seconds)]), equipment.map(item => [item.slot, item.itemKind, item.quantity, item.durability, item.lit])]);
    if (written !== key) { key = written; host.show(); }
  };
  updateCharacter(model);
  return Object.assign(host, { updateCharacter, focusCharacter: () => { host.focusPage(); }, setPage: (next: UiGameBookPage) => { page = next; host.setBookPage(next); }, refreshAppearance: () => { host.show(); } });
}
