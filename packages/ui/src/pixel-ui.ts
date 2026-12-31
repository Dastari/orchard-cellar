import { loadGeneratedAsset, type LoadedAsset } from './assets.js';
import { selectAtlasFrame, type AtlasFrame } from './sprite.js';
import { drawNineSlice } from './nine-slice.js';
import { artDetailVersion, artSurfaceDensity } from './art-density.js';
import { drawHearthLine, hearthMetrics, hearthPens, hearthWidth, type HearthFace } from './hearth-font.js';
import { screenMatrix } from './device-pixels.js';

/** `body` for reading, `small` for a name over a head, `bold` for buttons and headings, `title` for ribbons. `header` is the same large face in the
 * taller line box that page headings keep. */
export type PixelTextFont = 'body' | 'small' | 'bold' | 'title' | 'header';
/** The kit's older callers name a font by its loaded asset. */
export type PixelTextFontRef = PixelTextFont | Pick<LoadedAsset, 'font'>;

export interface PixelUi {
  readonly font: LoadedAsset;
  readonly headerFont: LoadedAsset;
  readonly panel: LoadedAsset;
}

export interface PixelTextOptions {
  readonly align?: CanvasTextAlign;
  readonly scale?: number;
  readonly color?: string;
  readonly font?: PixelTextFont;
}

export type PixelTextOverflow = 'ellipsis' | 'clip';

export interface PixelTextRectOptions extends PixelTextOptions {
  readonly verticalAlign?: 'top' | 'center' | 'bottom';
  readonly overflow?: PixelTextOverflow;
  readonly paddingX?: number;
  readonly paddingY?: number;
}

export interface PixelTextRectLayout {
  readonly text: string;
  readonly content: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly x: number;
  readonly y: number;
  readonly renderedWidth: number;
  readonly overflowed: boolean;
}

/** The space a line of text takes in a layout, in logical pixels. Letters are drawn centred in it. */
interface FontMetrics {
  readonly glyphHeight: number;
  readonly cellHeight: number;
}

export async function loadPixelUi(): Promise<PixelUi> {
  const [font, headerFont, panel] = await Promise.all([
    loadGeneratedAsset('font_5x7', 'summer'),
    loadGeneratedAsset('font_8x12', 'summer'),
    loadGeneratedAsset('ui_panel_9slice', 'summer'),
  ]);
  return { font, headerFont, panel };
}

function baseFrame(asset: LoadedAsset): AtlasFrame | null {
  return selectAtlasFrame(asset.metadata, 'base');
}

function fontOf(font: PixelTextFontRef | undefined): PixelTextFont {
  if (typeof font === 'string') return font;
  return (font?.font?.glyphSize[1] ?? 7) > 8 ? 'header' : 'body';
}

export function fontMetrics(font?: PixelTextFontRef): FontMetrics {
  const face = fontOf(font);
  return face === 'header' ? { glyphHeight: 12, cellHeight: 13 } : face === 'small' ? { glyphHeight: 5, cellHeight: 6 } : { glyphHeight: 7, cellHeight: 8 };
}

/** Which letters suit the screen. Hearth is drawn at two letter pixels to a logical pixel. Where that would be too small
 * to read (a phone at interface scale 1) letters are a third larger, and a screen without room for either gets the small
 * face made for it. Text is laid out with the same choice, so a surface sets it before it measures. */
interface TextDensity { readonly screen: number; readonly size: number; readonly coarse: boolean }
function densityFor(uiScale: number, dpr: number): TextDensity {
  const screen = uiScale * dpr;
  if (screen < 1.5) return { screen, size: 1, coarse: true };
  // at four thirds the smaller letters are as large as the larger ones at 1
  return { screen, size: uiScale >= 4 / 3 - .005 && Math.abs(screen / 3 - Math.round(screen / 3)) > .01 ? 1 / 2 : 2 / 3, coarse: false };
}
let density = densityFor(2, 1), revision = 0, shown: readonly [uiScale: number, dpr: number] = [2, 1];
/** Says how large the surface about to be laid out or painted is shown: whoever owns a canvas calls it before drawing. */
export function setPixelTextDensity(uiScale: number, dpr = 1): void {
  const next = densityFor(uiScale, dpr);
  if (next.size !== density.size || next.coarse !== density.coarse) revision += 1;
  density = next; shown = [uiScale, dpr];
}
/** The interface scale and the device pixels of the surface that is laid out now. */
export function pixelTextSurface(): { readonly uiScale: number; readonly dpr: number } { return { uiScale: shown[0], dpr: shown[1] }; }
/** Runs a layout or a paint of something shown `zoom` times as large as the rest of its surface. */
export function withPixelTextZoom<T>(zoom: number, run: () => T): T {
  if (zoom === 1) return run();
  const outer = density; density = densityFor(shown[0] * zoom, shown[1]);
  try { return run(); } finally { density = outer; }
}
/** Which letters are in use now; text measures the same as long as this stays the same. */
export function pixelTextKey(): number { return density.size + (density.coarse ? 8 : 0); }
/** Changes when text starts to measure differently, so retained layouts know to measure again. */
export function pixelTextRevision(): number { return revision; }

function hearthFace(font: PixelTextFont): HearthFace {
  const large = font === 'header' || font === 'title';
  if (density.coarse) return large ? 'text' : 'tiny';
  return large ? 'title' : font === 'bold' ? 'bold' : font === 'small' ? 'tiny' : 'text';
}

/** Exact width in logical pixels. Use it to place text beside text; `measurePixelText` is the room a line needs. */
export function pixelTextAdvance(text: string, scale = 1, font?: PixelTextFontRef): number {
  return hearthWidth(text, hearthFace(fontOf(font))) * density.size * scale;
}

/** Where each letter starts, from 0, and last where the line ends. For carets, selections and finding a letter. */
export function pixelTextPens(text: string, scale = 1, font?: PixelTextFontRef): number[] {
  return hearthPens(text, hearthFace(fontOf(font))).map(pen => pen * density.size * scale);
}

export function panelSlice(asset?: Pick<LoadedAsset, 'slice'>): readonly [number, number, number, number] {
  return asset?.slice ?? [4, 4, 4, 4];
}

/** Whole logical pixels a line of text needs. */
export function measurePixelText(text: string, scale = 1, font?: PixelTextFontRef): number {
  return Math.ceil(pixelTextAdvance(text, scale, font) - .001);
}

/** Returns an ellipsized string whose bitmap glyphs fit the supplied width.
 * If even `...` cannot fit, the suffix is reduced to two dots, one dot, then
 * an empty label. The result therefore never exceeds its render contract. */
export function fitPixelText(
  text: string,
  maximumWidth: number,
  scale = 1,
  font?: PixelTextFontRef,
  suffix = '...',
): string {
  const available = Math.max(0, Math.floor(maximumWidth));
  if (measurePixelText(text, scale, font) <= available) return text;
  let fittedSuffix = suffix;
  while (fittedSuffix.length > 0 && measurePixelText(fittedSuffix, scale, font) > available) {
    fittedSuffix = fittedSuffix.slice(0, -1);
  }
  if (fittedSuffix.length === 0) return '';
  let prefix = text;
  while (prefix.length > 0
    && measurePixelText(`${prefix.trimEnd()}${fittedSuffix}`, scale, font) > available) {
    prefix = prefix.slice(0, -1);
  }
  return `${prefix.trimEnd()}${fittedSuffix}`;
}

/** Breaks text at spaces so that no line needs more than `maximumWidth`. Only a word too long for a line is split. */
export function wrapPixelText(text: string, maximumWidth: number, scale = 1, font?: PixelTextFontRef): string[] {
  const available = Math.max(0, maximumWidth);
  return text.split('\n').flatMap(paragraph => {
    const characters = Array.from(paragraph), pens = pixelTextPens(paragraph, scale, font), lines: string[] = [];
    const width = (from: number, to: number) => Math.ceil(pens[to]! - pens[from]! - .001);
    let start = 0;
    while (width(start, characters.length) > available) {
      let end = start + 1, space = -1;
      while (end < characters.length && width(start, end + 1) <= available) { if (characters[end] === ' ') space = end; end += 1; }
      if (characters[end] === ' ') space = end;
      if (space > start) end = space;
      lines.push(characters.slice(start, end).join('').trimEnd());
      start = end;
      while (characters[start] === ' ') start += 1;
      if (start >= characters.length) return lines;
    }
    lines.push(characters.slice(start).join(''));
    return lines;
  });
}

/** Measures one line inside a bounded face. Drawing and hit geometry can share
 * this result, and callers may add outlines without losing the same clipping. */
export function layoutPixelTextInRect(
  _ui: PixelUi,
  text: string,
  bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  options: PixelTextRectOptions = {},
): PixelTextRectLayout {
  const paddingX = Math.max(0, options.paddingX ?? 0);
  const paddingY = Math.max(0, options.paddingY ?? 0);
  const content = {
    x: bounds.x + paddingX,
    y: bounds.y + paddingY,
    width: Math.max(0, bounds.width - paddingX * 2),
    height: Math.max(0, bounds.height - paddingY * 2),
  };
  const font = options.font ?? 'body';
  const scale = options.scale ?? 1;
  const measured = measurePixelText(text, scale, font);
  const overflowed = measured > content.width;
  const fitted = overflowed && (options.overflow ?? 'ellipsis') === 'ellipsis'
    ? fitPixelText(text, content.width, scale, font)
    : text;
  const renderedWidth = measurePixelText(fitted, scale, font);
  const glyphHeight = fontMetrics(font).glyphHeight * scale;
  const align = options.align ?? 'left';
  const x = align === 'center'
    ? content.x + content.width / 2
    : align === 'right' || align === 'end'
      ? content.x + content.width
      : content.x;
  const verticalAlign = options.verticalAlign ?? 'top';
  const y = verticalAlign === 'center'
    ? content.y + Math.floor((content.height - glyphHeight) / 2)
    : verticalAlign === 'bottom'
      ? content.y + content.height - glyphHeight
      : content.y;
  return { text: fitted, content, x, y, renderedWidth, overflowed };
}

/** Draws one bitmap line and hard-clips it to the assigned content face. */
export function drawPixelTextInRect(
  context: CanvasRenderingContext2D,
  ui: PixelUi,
  text: string,
  bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  options: PixelTextRectOptions = {},
): PixelTextRectLayout {
  const layout = layoutPixelTextInRect(ui, text, bounds, options);
  if (layout.content.width <= 0 || layout.content.height <= 0) return layout;
  context.save();
  context.beginPath();
  context.rect(layout.content.x, layout.content.y, layout.content.width, layout.content.height);
  context.clip();
  drawPixelText(context, ui, layout.text, layout.x, layout.y, options);
  context.restore();
  return layout;
}

/** Letters are white until a colour is chosen; old callers that chose none meant the dark ink of the wooden frames. */
const DEFAULT_INK = '#3f2832';

function paintLine(context: CanvasRenderingContext2D, text: string, x: number, y: number, options: PixelTextOptions, rim?: string): void {
  const font = options.font ?? 'body', scale = options.scale ?? 1, face = hearthFace(font), size = density.size * scale;
  let left = x;
  if (options.align === 'center') left -= pixelTextAdvance(text, scale, font) / 2;
  else if (options.align === 'right' || options.align === 'end') left -= pixelTextAdvance(text, scale, font);
  const transform = typeof context.getTransform === 'function' ? screenMatrix(context) : undefined;
  const zoom = transform === undefined ? density.screen : Math.hypot(transform.a, transform.b) || density.screen;
  const onScreen = (value: number) => Math.round(value * zoom) / zoom;
  // The capitals stand in the middle of the space the layout keeps for them.
  const top = onScreen(Math.round(y) + (fontMetrics(font).glyphHeight * scale - hearthMetrics(face).cap * size) / 2);
  if (rim !== undefined) drawHearthLine(context, text, onScreen(left), top, size, face, rim, size * zoom, true);
  drawHearthLine(context, text, onScreen(left), top, size, face, options.color ?? DEFAULT_INK, size * zoom);
}

export function drawPixelText(
  context: CanvasRenderingContext2D,
  _ui: PixelUi,
  text: string,
  x: number,
  y: number,
  options: PixelTextOptions = {},
): void {
  paintLine(context, text, x, y, options);
}

/** Text with a rim one letter pixel wide on every side. */
export function drawOutlinedPixelText(
  context: CanvasRenderingContext2D,
  _ui: PixelUi,
  text: string,
  x: number,
  y: number,
  options: PixelTextOptions & { readonly outlineColor?: string } = {},
): void {
  paintLine(context, text, x, y, options, options.outlineColor ?? '#f8ead0');
}

/** Finished panels by size. A large one is laid from hundreds of small tiles, and the panel with the measurements (F3)
 * is there in every frame of what it measures. */
const panels = new WeakMap<object, Map<string, HTMLCanvasElement>>();
const MOST_PANELS = 8;
function finishedPanel(image: CanvasImageSource, density: number, width: number, height: number, paint: (context: CanvasRenderingContext2D) => void): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return null;
  let known = panels.get(image as object);
  if (known === undefined) panels.set(image as object, known = new Map());
  const key = `${width}:${height}:${density}:${artDetailVersion()}`, before = known.get(key);
  if (before !== undefined) return before;
  const canvas = document.createElement('canvas'); canvas.width = width * density; canvas.height = height * density;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.imageSmoothingEnabled = false; context.scale(density, density); paint(context);
  if (known.size >= MOST_PANELS) known.clear();
  known.set(key, canvas);
  return canvas;
}

export function drawPixelPanel(
  context: CanvasRenderingContext2D,
  ui: PixelUi,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const { image } = ui.panel, frame = baseFrame(ui.panel);
  if (frame === null) return;
  const paint = (into: CanvasRenderingContext2D, left: number, top: number): void => drawNineSlice(into, image, frame, { x: left, y: top, width, height }, panelSlice(ui.panel));
  const panel = finishedPanel(image, artSurfaceDensity(context, image), width, height, into => paint(into, 0, 0));
  if (panel === null) { paint(context, x, y); return; }
  const smoothing = context.imageSmoothingEnabled;
  context.imageSmoothingEnabled = false; context.drawImage(panel, x, y, width, height); context.imageSmoothingEnabled = smoothing;
}
