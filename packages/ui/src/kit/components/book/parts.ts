import type { UiRect } from '../../../geometry.js';
import type { UiKitArt } from '../art.js';
import { paintUiHeading, paintUiTab, paintUiTabLine, type UiKitIconName } from '../parts.js';
import type { UiTone } from '../../tokens.js';
import type { SkillPart, SkillPartState, SpotPart } from '../skills/stage.js';
import { BOOK_PAPER } from './paint.js';

/** Parts of a page of the book. Their places are logical pixels; the stage counts in halves of them. */
export const bookPlace = ({ x, y, width, height }: UiRect): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } => ({ x: x * 2, y: y * 2, w: width * 2, h: height * 2 });
export interface BookSpotOptions { readonly press?: () => void; readonly props?: Readonly<Record<string, unknown>>; readonly means?: string; readonly group?: string }
/** Something the page paints itself. The paint has its corner at 0, 0. */
export function bookSpot(key: string, label: string, r: UiRect, paint?: (context: CanvasRenderingContext2D, art: UiKitArt, state: SkillPartState) => void, options: BookSpotOptions = {}): SpotPart {
  return { kind: 'spot', key, label, ...bookPlace(r), ...options, ...(paint ? { paint: ({ context, art }, state) => { if (art) paint(context, art, state); } } : {}) };
}
export interface BookButtonOptions { readonly label?: string; readonly icon?: UiKitIconName; readonly tone?: UiTone; readonly disabled?: boolean; readonly means?: string }
export function bookButton(key: string, text: string, r: UiRect, press: () => void, options: BookButtonOptions = {}): SkillPart {
  return { kind: 'button', key, text, label: text, tone: 'neutral', ...bookPlace(r), size: r.height > 30 ? 'lg' : 'sm', press, ...options };
}
export const bookHeading = (key: string, x: number, y: number, width: number, title: string, options: { readonly right?: string; readonly icon?: UiKitIconName } = {}): SkillPart =>
  bookSpot(key, options.right ? `${title}: ${options.right}` : title, { x, y, width, height: 12 }, (context, art) => { paintUiHeading(context, art, BOOK_PAPER, 0, 0, width, title, options); });
export interface BookTab<Id extends string = string> { readonly id: Id; readonly label: string; readonly say?: string }
/** Folder tabs on a page, on the line they stand on. */
export function bookTabs<Id extends string>(key: string, r: UiRect, tabs: readonly BookTab<Id>[], current: Id | undefined, pick: (id: Id) => void): readonly SkillPart[] {
  const step = r.width / Math.max(1, tabs.length);
  return [bookSpot(`${key}.line`, '', r, context => { paintUiTabLine(context, { x: 0, y: 0, width: r.width, height: r.height }, BOOK_PAPER); }), ...tabs.map(({ id, label, say }, index) => {
    const width = Math.round(step) - 2;
    return bookSpot(`${key}.${id}`, say ?? label, { x: Math.round(r.x + index * step), y: r.y, width, height: r.height },
      (context, art, state) => { paintUiTab(context, art, { x: 0, y: 0, width, height: r.height }, { label }, id === current, BOOK_PAPER, state); }, { press: () => pick(id), props: { selected: id === current } });
  })];
}
/** The parts as they are when they fit, else in a part of the page that scrolls. `right`: how far they may reach. */
export function bookScroll(key: string, label: string, r: UiRect, high: number, parts: readonly SkillPart[]): SkillPart {
  const { x, y, w, h } = bookPlace(r);
  return { kind: 'area', key, label, x, y, w, h, scroll: 'y', bar: 'thin', barInk: '#8a5434', page: { w: w - (high > r.height ? 8 : 0), h: Math.max(high, r.height) * 2 }, parts };
}
/** How wide the parts of a scrolling page may be. */
export const bookScrollWidth = (r: UiRect, high: number): number => r.width - (high > r.height ? 7 : 0);
