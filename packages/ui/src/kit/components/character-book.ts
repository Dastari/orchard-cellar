import { drawArt } from '../../art-density.js';
import { containsPoint, type UiRect } from '../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import type { LoadedAsset } from '../../assets.js';
import { selectAtlasFrame } from '../../sprite.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed } from '../layout/box.js';
import { paintUiSkin } from './art.js';
import { uiFlex } from './layout.js';
import { uiTextLines } from './text.js';
import { paintUiHeadingRule, paintUiRowWash } from './parts.js';
import { uiBookWindow, uiBookWindowSize, type UiBookMark, type UiBookPage, type UiBookWindowElement } from './book-window.js';

/** Book inks: dark plum body and muted brown. */
const INK = '#3f2832', MUTED = '#7a4632';

/** A chapter's page heading in the reading font, with a carved rule beneath. */
export function uiPageHeading(title: string, caption?: string, options: { readonly rule?: boolean } = {}): UiElement {
  return new UiElement({ kind: 'page-heading', label: title, style: { height: uiFixed(caption ? 30 : 20), shrink: 0, alignSelf: 'stretch' },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect;
      const width = measurePixelText(title, 1, art.pixel.headerFont);
      drawPixelText(context, art.pixel, title, r.x + Math.floor((r.width - width) / 2), r.y, { font: 'header', color: INK });
      if (caption) { const w = measurePixelText(caption, 1, art.pixel.font); drawPixelText(context, art.pixel, caption, r.x + Math.floor((r.width - w) / 2), r.y + 17, { color: MUTED }); }
      if (options.rule !== false) { paintUiHeadingRule(context, r.x + 8, r.y + r.height - 3, r.width - 16); }
    } });
}
/** Selectable page line: optional item icon, text, right-hand note, current-row highlight. */
export function uiPageRow(options: { readonly id?: string; readonly label: string; readonly note?: string | (() => string); readonly icon?: () => { readonly asset: LoadedAsset; readonly animation?: string } | undefined; readonly glyph?: string;
  readonly selected?: boolean | (() => boolean); readonly muted?: boolean; readonly onPress?: () => void }): UiElement {
  let pressed = false;
  const selected = () => typeof options.selected === 'function' ? options.selected() : options.selected ?? false;
  return new UiElement({ id: options.id, kind: 'page-row', label: options.label, focusable: Boolean(options.onPress), pointerMode: options.onPress ? 'capture' : 'passthrough', props: { selected: selected() },
    style: { height: uiFixed(16), shrink: 0, alignSelf: 'stretch' },
    // A live selection keeps the row's selected prop current for assistive text and hosts.
    onArrange(element) { const current = selected(); if (element.props['selected'] !== current) element.setProps({ selected: current }, false); },
    onPointer(event, element) {
      if (!options.onPress) return false;
      if (event.type === 'down' && event.button === 0) { pressed = true; event.capture(); return true; }
      if (event.type === 'up' && pressed) { pressed = false; event.release(); if (containsPoint(element.clip, event.point)) options.onPress(); return true; }
      if (event.type === 'cancel') { pressed = false; event.release(); return true; }
      return pressed;
    },
    onKey(event) { if (options.onPress && (event.key === 'Enter' || event.key === ' ')) { options.onPress(); return true; } return false; },
    paint(element, { context, art, hovered, focused }) {
      if (!art) return; const r = element.rect;
      const current = selected(); if (element.props['selected'] !== current) element.setProps({ selected: current }, false);
      paintUiRowWash(context, r, { selected: current, hovered, focused });
      let x = r.x + 4;
      const icon = options.icon?.();
      if (icon) { const frame = selectAtlasFrame(icon.asset.metadata, icon.animation ?? 'base', 0) ?? selectAtlasFrame(icon.asset.metadata, 'base', 0); if (frame) { const f = Math.min(1, 16 / frame.width, 16 / frame.height); drawArt(context, icon.asset.image, frame.x, frame.y, frame.width, frame.height, x, r.y + Math.floor((16 - frame.height * f) / 2), Math.round(frame.width * f), Math.round(frame.height * f)); } x += 18; }
      else if (options.glyph) { paintUiSkin(context, art.skin.icon, options.glyph, { x, y: r.y, width: 16, height: 16 }); x += 18; }
      const note = (typeof options.note === 'function' ? options.note() : options.note) ?? '', noteWidth = note ? measurePixelText(note, 1, art.pixel.font) + 4 : 0;
      if (r.height >= 32 && !note && !icon && !options.glyph) {
        const lines = uiTextLines(options.label, r.width - 4, 'body', true, 3, true);
        const y = r.y + Math.floor((r.height - lines.length * 10) / 2) + 1;
        lines.forEach((line, index) => drawPixelText(context, art.pixel, line, x, y + index * 10, { color: options.muted ? MUTED : INK }));
        return;
      }
      drawPixelText(context, art.pixel, fitPixelText(options.label, r.x + r.width - x - noteWidth - 2, 1, art.pixel.font), x, r.y + 4, { color: options.muted ? MUTED : INK });
      if (note) drawPixelText(context, art.pixel, note, r.x + r.width - noteWidth + 2, r.y + 4, { color: MUTED });
    } });
}

/** The player's book: one set of chapter tabs shared by the character, looks, skills, quests and records hosts. */
export type UiGameBookChapter = 'character' | 'look' | 'skills' | 'quests' | 'statistics' | 'standing';
export const UI_GAME_BOOK_CHAPTERS: readonly { readonly id: UiGameBookChapter; readonly label: string; readonly icon: string; readonly hotkey?: string }[] = [
  { id: 'character', label: 'Character', icon: 'chapter.character', hotkey: 'P' },
  { id: 'look', label: 'Looks', icon: 'chapter.character' },
  { id: 'skills', label: 'Skills', icon: 'chapter.skills', hotkey: 'K' },
  { id: 'quests', label: 'Quests', icon: 'chapter.quests', hotkey: 'L' },
  { id: 'statistics', label: 'Records', icon: 'chapter.statistics' },
  { id: 'standing', label: 'Standing', icon: 'chapter.character' },
];
export interface UiGameBookPage extends UiBookPage { readonly single: boolean }
/** The one size of the player's book. Its tabs are pages of one book, so every page takes its size and its place from here and from
 * `uiGameBookRect`, and turning a page moves nothing: two leaves of 280 by 248 on a wide screen, narrower and lower ones where they do
 * not fit, and a single page on a phone held upright. */
export function uiGameBookPage(viewportWidth: number, viewportHeight: number): UiGameBookPage {
  if (viewportWidth < 480 && viewportHeight > viewportWidth) return { width: Math.max(200, viewportWidth - 64), height: Math.max(96, Math.min(660, viewportHeight - 72)), single: true };
  // The spread is two leaves, the gutter and 32px of cover; 16px more keeps it off the edge of the screen.
  return { width: Math.max(96, Math.min(280, Math.floor((viewportWidth - 72) / 2))), height: Math.max(96, Math.min(248, viewportHeight - 72)), single: false };
}
/** Where the player's book lies, its tabs included: in the middle of the screen. */
export function uiGameBookRect(viewportWidth: number, viewportHeight: number): UiRect {
  const { width, height } = uiBookWindowSize(uiGameBookPage(viewportWidth, viewportHeight));
  return { x: Math.max(0, Math.floor((viewportWidth - width) / 2)), y: Math.max(0, Math.floor((viewportHeight - height) / 2)), width, height };
}
/** Leaf size of the guide, which is another book: a 200 by 248 spread on wide screens, 160-wide leaves on phones,
 * shrinking to fit whatever height is left (tabs 24, cover 32, margins 16). */
export function uiGuideBookPage(viewportWidth: number, viewportHeight: number): { readonly width: number; readonly height: number } {
  const width = viewportWidth >= 480 ? 200 : Math.max(96, Math.min(160, Math.floor((viewportWidth - 72) / 2)));
  const tall = viewportWidth < 480 ? 300 : 248;
  return { width, height: Math.max(96, Math.min(tall, viewportHeight - 72)) };
}
/** What every page of the book gets from the game. */
export interface UiGameBookNavigation {
  readonly onKey?: (key: string, repeat: boolean) => boolean;
  /** The player's own face, on the tab of the Looks page. */
  readonly face?: UiBookMark;
  /** Skill points that wait to be spent, on the tab of the Skills page. */
  readonly points?: () => number;
  readonly onNavigate?: (chapter: UiGameBookChapter) => void; readonly onClose?: () => void;
}
export interface UiGameBookOptions extends Omit<UiGameBookNavigation, 'onKey'> {
  readonly id: string; readonly active: UiGameBookChapter;
  readonly left: UiElement; readonly right: UiElement;
  readonly page: UiBookPage; readonly first?: (height: number) => number;
}
const houseHeart: UiBookMark = (context, { x, y }) => {
  const colors: Record<string, string> = { o: '#3f2832', r: '#b54636', l: '#f39b5f', w: '#ffe6ab', s: '#c28a57', h: '#d5363d' };
  const rows = [
    '.......oo.......',
    '......ollo..oo..',
    '.....olrrlo.oso.',
    '....olrrrrlooso.',
    '...olrrrrrrloso.',
    '..olrrrrrrrrloo.',
    '.olrrrrrrrrrrlo.',
    'oooooooooooooooo',
    '..oswwwwwwwwso..',
    '..oswoowwoowso..',
    '..osohhoohhoso..',
    '..osohhhhhhoso..',
    '..oswohhhhowso..',
    '..oswwohhowwso..',
    '..ossssoosssso..',
    '..oooooooooooo..',
  ];
  rows.forEach((line, j) => [...line].forEach((pixel, i) => {
    if (pixel !== '.') { context.fillStyle = colors[pixel]!; context.fillRect(x + 1 + i, y + 1 + j, 1, 1); }
  }));
  return true;
};
/** One open spread of the player's book. Other chapters are tabs that ask the host to navigate. */
export function uiGameBook(options: UiGameBookOptions): UiBookWindowElement {
  const chapters = UI_GAME_BOOK_CHAPTERS.map(chapter => ({ ...chapter, ...(chapter.id === 'standing' ? { mark: houseHeart } : {}), ...(chapter.id === 'look' && options.face ? { mark: options.face } : {}), ...(chapter.id === 'skills' && options.points ? { points: options.points } : {}),
    left: () => chapter.id === options.active ? options.left : uiFlex({}, []), right: () => chapter.id === options.active ? options.right : uiFlex({}, []) }));
  return uiBookWindow({ id: options.id, chapters, active: options.active, page: options.page, first: options.first,
    onChapter: id => { if (id !== options.active) options.onNavigate?.(id as UiGameBookChapter); }, onClose: options.onClose });
}
