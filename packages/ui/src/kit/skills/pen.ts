import { drawOutlinedPixelText, drawPixelText, fitPixelText, measurePixelText, wrapPixelText } from '../../pixel-ui.js';
import type { UiKitArt } from '../components/art.js';
import { paintUiSkin } from '../components/art.js';
import { paintUiBar, paintUiHeading, paintUiKitIcon, paintUiStrip, type UiBarKind, type UiKitIconName } from '../components/parts.js';
import { UI_GROUNDS, UI_STATUS_TONES, type UiGround, type UiGroundInks, type UiStatusState } from '../skin/grounds.js';
import { artTextWidth, drawArtText } from './raster.js';

/** Writes and draws in the px of the approved drawings (half a logical pixel), so every measure of the window reads as it does
 * there, while letters, cards and bars are the kit's own. The context stays in logical pixels with the part's corner at 0, 0. */
export type SkillFace = 'body' | 'bold' | 'title' | 'small';
export interface SkillTextOptions { readonly face?: SkillFace; readonly colour: string; readonly align?: 'left' | 'center' | 'right'; readonly rim?: string; /** Shortens the text to this width. */ readonly room?: number }

export const penWidth = (text: string, face: SkillFace = 'body'): number => face === 'small' ? artTextWidth(text) : measurePixelText(text, 1, face) * 2;
export const penWrap = (text: string, width: number, face: Exclude<SkillFace, 'small'> = 'body'): readonly string[] => wrapPixelText(text, width / 2, 1, face);
/** The first of some wordings that fits, else the last one. */
export const penChoice = (width: number, face: SkillFace, ...words: readonly string[]): string => words.find(word => penWidth(word, face) <= width) ?? words.at(-1)!;

export class SkillPen {
  readonly g: UiGroundInks;
  constructor(readonly context: CanvasRenderingContext2D, readonly art: UiKitArt, readonly ground: UiGround) { this.g = UI_GROUNDS[ground]; }
  /** `y` is the top of the capitals. Returns the width. */
  text(x: number, y: number, text: string, options: SkillTextOptions): number {
    const { face = 'body', colour, align = 'left', rim } = options;
    if (face === 'small') { this.px(() => drawArtText(this.context, text, x, y, { colour, align, ...(rim ? { rim } : {}) })); return artTextWidth(text); }
    const shown = options.room === undefined ? text : fitPixelText(text, options.room / 2, 1, face), width = measurePixelText(shown, 1, face);
    const left = align === 'center' ? x / 2 - width / 2 : align === 'right' ? x / 2 - width : x / 2, top = y / 2 - (face === 'title' ? .75 : 1.25);
    if (rim) drawOutlinedPixelText(this.context, this.art.pixel, shown, left, top, { font: face, color: colour, outlineColor: rim });
    else drawPixelText(this.context, this.art.pixel, shown, left, top, { font: face, color: colour });
    return width * 2;
  }
  /** Runs a paint whose context is in art px. */
  px(paint: (context: CanvasRenderingContext2D) => void): void { this.context.save(); this.context.scale(.5, .5); try { paint(this.context); } finally { this.context.restore(); } }
  fill(x: number, y: number, width: number, height: number, colour: string): void { this.context.fillStyle = colour; this.context.fillRect(x / 2, y / 2, width / 2, height / 2); }
  skin(key: string, x: number, y: number, width: number, height: number): void { paintUiSkin(this.context, this.art.skin.kit, key, { x: x / 2, y: y / 2, width: width / 2, height: height / 2 }); }
  card(x: number, y: number, width: number, height: number, kind: 'sunk' | 'plank' = 'sunk'): void { this.skin(`card.${kind}.${this.ground}`, x, y, width, height); }
  icon(x: number, y: number, name: UiKitIconName, ink: string): void { paintUiKitIcon(this.context, this.art, name, Math.round(x / 2), Math.round(y / 2), ink); }
  bar(x: number, y: number, width: number, value: number, kind: UiBarKind): void { paintUiBar(this.context, this.art, { x: x / 2, y: y / 2, width: width / 2, height: 4 }, value, kind); }
  heading(x: number, y: number, width: number, title: string, right?: string): void { paintUiHeading(this.context, this.art, this.g, x / 2, Math.round(y / 2) - 1, width / 2, title, right ? { right } : {}); }
  divider(x: number, y: number, width: number): void { this.fill(x, y, width, 1, this.g.line); this.fill(x, y + 1, width, 1, this.g.lineLight); }
  strip(x: number, y: number, width: number, height: number, state: UiStatusState, icon: UiKitIconName, title: string, lines: readonly string[]): void {
    const tone = UI_STATUS_TONES[state]; paintUiStrip(this.context, this.art, { x: x / 2, y: y / 2, width: width / 2, height: height / 2 }, state, this.g.dark, icon);
    let top = y + Math.round((height - 12 - lines.length * 18) / 2) + 1; this.text(x + 42, top, title, { face: 'bold', colour: this.g.dark ? tone.bright : tone.deep }); top += 18;
    for (const line of lines) { this.text(x + 42, top, line, { colour: this.g.text }); top += 18; }
  }
}
