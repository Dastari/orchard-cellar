import { drawArt } from '../../../art-density.js';
import type { LoadedAsset } from '../../../assets.js';
import type { UiRect } from '../../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../../pixel-ui.js';
import { selectAtlasFrame } from '../../../sprite.js';
import { UI_GROUNDS } from '../../skin/grounds.js';
import type { UiKitArt } from '../art.js';

/** What the pages of the player's book paint alike. All measures are logical pixels. */
type Context = CanvasRenderingContext2D;
export const BOOK_PAPER = UI_GROUNDS.paper;
/** The inks of a gain and of a loss on paper. */
export const BOOK_GOOD = '#22593e', BOOK_BAD = '#9e2835';
export interface BookTextOptions { readonly font?: 'body' | 'bold' | 'header'; readonly color?: string; readonly align?: 'left' | 'right' | 'center'; /** Shortens the text to this width. */ readonly room?: number }
/** Writes one line and returns its width. */
export function bookText(context: Context, art: UiKitArt, words: string, x: number, y: number, { font = 'body', color = BOOK_PAPER.text, align = 'left', room }: BookTextOptions = {}): number {
  const shown = room === undefined ? words : fitPixelText(words, Math.max(0, room), 1, font), width = measurePixelText(shown, 1, font);
  drawPixelText(context, art.pixel, shown, align === 'right' ? x - width : align === 'center' ? Math.round((x - width / 2) * 2) / 2 : x, y, { font, color });
  return width;
}
const pointsWords = (points: number): string => points > 99 ? '99+' : String(points);
export const pointsMarkWidth = (points: number, words = pointsWords(points)): number => Math.max(9, measurePixelText(words, 1, 'body') + 5);
/** The green mark for points that wait, with its right edge at `right`. Returns its width. */
export function paintPointsMark(context: Context, art: UiKitArt, right: number, y: number, points: number, words = pointsWords(points)): number {
  const width = pointsMarkWidth(points, words), x = right - width;
  // Letters such as the p of "to spend" hang below the line: the mark is taller for them.
  const height = /[gjpqy]/u.test(words) ? 12 : 10;
  context.fillStyle = '#0a2028'; context.fillRect(x, y, width, height); context.fillStyle = '#1f7a45'; context.fillRect(x + 1, y + 1, width - 2, height - 2); context.fillStyle = '#a8e56c'; context.fillRect(x + 1, y + 1, width - 2, .5);
  bookText(context, art, words, x + width / 2, y + (height > 10 ? 1 : 1.5), { color: '#ffffff', align: 'center' }); return width;
}
/** A line of dots between a name and its value. */
export function paintLeader(context: Context, from: number, to: number, y: number): void { context.fillStyle = '#c08a5c'; for (let x = from; x < to; x += 3) context.fillRect(x, y, 1, 1); }
/** The dark tile an effect stands in, with its golden or red rim. */
export function paintEffectTile(context: Context, x: number, y: number, good: boolean, picture: (bounds: UiRect) => void): void {
  for (const [inset, ink] of [[0, '#120810'], [.5, good ? '#ffe08a' : '#ff9a86'], [1, good ? '#c98a2c' : '#a82838'], [1.5, '#241420']] as const) { context.fillStyle = ink; context.fillRect(x + inset, y + inset, 18 - inset * 2, 18 - inset * 2); }
  context.save(); context.beginPath(); context.rect(x + 1.5, y + 1.5, 15, 15); context.clip(); picture({ x: x + 1, y: y + 1, width: 16, height: 16 }); context.restore();
}
/** A little flag: red while a quest is followed, pale while it is not. */
export function paintQuestFlag(context: Context, x: number, y: number, followed: boolean): void {
  const cloth = followed ? ['#7c1a2a', '#d83c3c', '#ff9a86'] as const : ['#b08a62', '#d9b98c', '#ecd5ad'] as const;
  for (const [ink, left, top, width, height] of [[followed ? '#5a2c1c' : '#a8805a', 1, 0, 1.5, 13], [cloth[0], 2.5, .5, 8, 7], [cloth[1], 2.5, 1, 7.5, 6], [cloth[2], 2.5, 1, 7.5, 1], [cloth[0], 9, 3, 1.5, 2]] as const) { context.fillStyle = ink; context.fillRect(x + left, y + top, width, height); }
}
/** Bronze, silver and gold: the rim, the face and the light of each. */
const METALS = [['#5a2412', '#c0703a', '#f0a86a'], ['#3a3a50', '#a8aec4', '#f0f4ff'], ['#6a3a08', '#f0b030', '#fff0a0']] as const;
export type BookMedal = 0 | 1 | 2;
/** The metal of milestone number `index` of `count`: the first third is bronze, the last one gold. */
export const medalOf = (index: number, count: number): BookMedal => Math.max(0, Math.min(2, Math.floor(index / Math.max(1, count) * 3))) as BookMedal;
/** A medal on its ribbon, 14 wide and 17 high. Null: not won yet. */
export function paintMedal(context: Context, x: number, y: number, medal: BookMedal | null): void {
  const [edge, face, light] = medal === null ? ['#a8805a', '#ddc095', '#ecd5ad'] as const : METALS[medal], [shade, cloth] = medal === null ? ['#c9a878', '#d6b788'] as const : ['#7c1a2a', '#d83c3c'] as const;
  context.fillStyle = shade; context.fillRect(x + 3, y, 4, 7); context.fillRect(x + 7, y, 4, 7); context.fillStyle = cloth; context.fillRect(x + 3.5, y, 2.5, 7); context.fillRect(x + 8, y, 2.5, 7);
  for (const [radius, ink] of [[5.5, edge], [4.5, face]] as const) { context.fillStyle = ink; for (let row = -radius; row < radius; row += .5) { const half = Math.round(Math.sqrt(radius * radius - (row + .25) ** 2) * 2) / 2; context.fillRect(x + 7 - half, y + 11 + row, half * 2, .5); } }
  context.fillStyle = light; context.fillRect(x + 4.5, y + 8, 3, 1); context.fillRect(x + 4, y + 9, 1, 2); context.fillStyle = edge; context.fillRect(x + 6.5, y + 9.5, 1, 3); context.fillRect(x + 5.5, y + 10.5, 3, 1);
}
/** One small diamond for every milestone, those that are won in their metal. Returns the width of the row. */
export function paintMedalPips(context: Context, right: number, y: number, won: number, count: number): number {
  for (let index = 0; index < count; index += 1) { const x = right - (count - index) * 6 + 1, tones = index < won ? METALS[medalOf(index, count)] : ['#b08a62', '#e2c698'] as const;
    for (const [radius, ink] of [[2.5, tones[0]], [1.5, tones[1]]] as const) { context.fillStyle = ink; for (let row = -radius; row < radius; row += .5) { const half = radius - Math.abs(row + .25) + .25; context.fillRect(x + 2.5 - half, y + 2.5 + row, half * 2, .5); } } }
  return count * 6;
}
/** A picture of any size in a well: whole, never stretched, never larger than it was drawn. */
export function paintFittedArt(context: Context, asset: LoadedAsset | undefined, { x, y, width, height }: UiRect): void {
  const frame = asset && (selectAtlasFrame(asset.metadata, 'base') ?? selectAtlasFrame(asset.metadata, Object.keys(asset.metadata.animations)[0] ?? 'base')); if (!asset || !frame) return;
  const size = Math.min(1, width / frame.width, height / frame.height), w = frame.width * size, h = frame.height * size;
  drawArt(context, asset.image, frame.x, frame.y, frame.width, frame.height, x + (width - w) / 2, y + (height - h) / 2, w, h);
}
