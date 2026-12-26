import { drawPixelText, measurePixelText, wrapPixelText, type PixelUi } from '@orchard/ui';

/** What a private scene does with the picture of its one player: it goes dark, takes another colour, comes nearer or shakes.
 * It is laid over the finished picture of the world and under everything one reads or presses. By then both painters of the
 * world have put the same picture on the same canvas, so it looks the same with either of them. Every number is a level from
 * 0 to 1, and with all of them at 0 nothing is drawn: a picture that nobody holds dark is never dark. */
export type SceneCoverWay = 'fade' | 'iris' | 'wipe';
export type SceneTone = 'cold' | 'sepia' | 'faded';
export interface SceneCover { readonly way: SceneCoverWay; readonly colour: 'black' | 'white'; readonly level: number; /** What an iris closes round, in the pixels of the canvas. */ readonly at?: ScenePoint; /** It goes away the way it came, not back. */ readonly leaves?: boolean }
export interface ScenePoint { readonly x: number; readonly y: number }
export interface SceneScreen {
  readonly cover?: SceneCover;
  readonly tone?: { readonly kind: SceneTone; readonly level: number };
  /** The rim of the picture sinks into the dark. */ readonly edges?: number;
  readonly blur?: number;
  /** Two black bars, above and below. */ readonly bars?: number;
  /** One soft light over all. Never more than one in a moment. */ readonly flash?: number;
  /** How hard the ground trembles, and since when, in seconds. */ readonly shake?: { readonly level: number; readonly time: number };
  /** How much nearer, from 1 to 2, and what stays in its place on the way there. */ readonly near?: { readonly times: number; readonly at: ScenePoint };
}
export const SCENE_BLACK = '#0a0810', SCENE_WHITE = '#fbf4e4';
/** The share of the height that one bar takes. */
export const SCENE_BAR = .115;
const clamp = (value: number): number => Math.max(0, Math.min(1, value));
/** Slow at both ends. */
export const sceneEase = (part: number): number => { const at = clamp(part); return at * at * (3 - 2 * at); };

/** With less movement in the settings nothing trembles, comes nearer, closes or flashes: what covers the picture fades. */
export function calmSceneScreen(state: SceneScreen): SceneScreen {
  const { cover } = state, calm = { ...state }; delete calm.shake; delete calm.near; delete calm.flash;
  return { ...calm, ...(cover === undefined ? {} : { cover: { way: 'fade', colour: cover.colour, level: cover.level } }) };
}
/** Where a place of the picture is seen now, for words that belong to somebody in it. */
export function sceneScreenPoint(state: SceneScreen, width: number, height: number, pixel: number, { x, y }: ScenePoint): ScenePoint {
  const { times, dx, dy } = lens(state, width, height, pixel); return { x: x * times + dx, y: y * times + dy };
}
function lens({ shake, near }: SceneScreen, width: number, height: number, pixel: number): { readonly times: number; readonly dx: number; readonly dy: number } {
  const far = shake === undefined ? 0 : 2.5 * pixel * clamp(shake.level), spare = far * 2 / Math.min(width, height), times = Math.max(1, Math.min(2, near?.times ?? 1)) * (1 + spare), at = near?.at ?? { x: width / 2, y: height / 2 };
  // Two slow swings that never meet, not a rattle: about three and five times in a second.
  const time = shake?.time ?? 0, sx = far * Math.sin(time * 19) * .7, sy = far * Math.sin(time * 31 + 1), hold = (value: number, size: number) => Math.round(Math.max(size - size * times, Math.min(0, value)));
  return { times, dx: hold(at.x - at.x * times + sx, width), dy: hold(at.y - at.y * times + sy, height) };
}

/** Lays the state over what is on the canvas. `pixel` is how large one pixel of the art is on it. */
export class SceneScreenPainter {
  #copy: HTMLCanvasElement | null = null; #small: HTMLCanvasElement | null = null;
  constructor(readonly make: () => HTMLCanvasElement = () => document.createElement('canvas')) {}
  dispose(): void { for (const canvas of [this.#copy, this.#small]) if (canvas) canvas.width = canvas.height = 0; this.#copy = this.#small = null; }
  #room(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D { if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; } return canvas.getContext('2d')!; }

  /** `bounds` is the part of the canvas that shows the world: all of it in the game, the stage in Studio. In the pixels of the canvas. */
  draw(context: CanvasRenderingContext2D, bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, pixel: number, state: SceneScreen): void {
    const { width, height } = bounds; if (width < 1 || height < 1) return;
    context.save(); context.setTransform(1, 0, 0, 1, bounds.x, bounds.y); context.globalAlpha = 1; context.globalCompositeOperation = 'source-over'; context.beginPath(); context.rect(0, 0, width, height); context.clip();
    if (state.shake || state.near) this.#lens(context, bounds, pixel, state);
    if (state.blur) this.#blur(context, bounds, clamp(state.blur));
    if (state.tone) tone(context, width, height, state.tone.kind, clamp(state.tone.level));
    if (state.edges) edges(context, width, height, clamp(state.edges));
    if (state.flash) flash(context, width, height, clamp(state.flash));
    if (state.bars) { const tall = Math.round(height * SCENE_BAR * sceneEase(state.bars)); context.fillStyle = SCENE_BLACK; context.fillRect(0, 0, width, tall); context.fillRect(0, height - tall, width, tall); }
    if (state.cover) cover(context, width, height, pixel, state.cover);
    context.restore();
  }
  #taken(context: CanvasRenderingContext2D, { x, y, width, height }: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): HTMLCanvasElement {
    const canvas = this.#copy ??= this.make(), copy = this.#room(canvas, Math.ceil(width), Math.ceil(height)); copy.imageSmoothingEnabled = false; copy.globalCompositeOperation = 'copy'; copy.drawImage(context.canvas, x, y, width, height, 0, 0, width, height); return canvas;
  }
  #lens(context: CanvasRenderingContext2D, bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, pixel: number, state: SceneScreen): void {
    const { width, height } = bounds, { times, dx, dy } = lens(state, width, height, pixel); if (times === 1 && dx === 0 && dy === 0) return;
    const copy = this.#taken(context, bounds); context.imageSmoothingEnabled = false; context.drawImage(copy, 0, 0, width, height, dx, dy, width * times, height * times);
  }
  /** Small and large again, softly. It costs little and needs nothing that a browser may lack. */
  #blur(context: CanvasRenderingContext2D, bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, level: number): void {
    const { width, height } = bounds, copy = this.#taken(context, bounds), canvas = this.#small ??= this.make(), less = 1 + 7 * level, w = Math.max(2, Math.round(width / less)), h = Math.max(2, Math.round(height / less)), small = this.#room(canvas, w, h);
    small.imageSmoothingEnabled = true; small.imageSmoothingQuality = 'high'; small.globalCompositeOperation = 'copy'; small.drawImage(copy, 0, 0, width, height, 0, 0, w, h);
    context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high'; context.globalAlpha = Math.min(1, level * 4); context.drawImage(canvas, 0, 0, w, h, 0, 0, width, height); context.globalAlpha = 1;
  }
}

/** Colours are changed by what is laid over them. No tone hides what stands there. */
const TONES: Readonly<Record<SceneTone, readonly (readonly [blend: GlobalCompositeOperation, colour: string, share: number])[]>> = {
  cold: [['saturation', '#808080', .45], ['soft-light', '#3f7fd8', .8], ['multiply', '#b9cdf2', .55]],
  sepia: [['color', '#a07c58', .82], ['soft-light', '#e8c79a', .3]],
  faded: [['saturation', '#808080', .78], ['soft-light', '#f2ead8', .75]],
};
function tone(context: CanvasRenderingContext2D, width: number, height: number, kind: SceneTone, level: number): void {
  for (const [blend, colour, share] of TONES[kind]) { context.globalCompositeOperation = blend; context.globalAlpha = share * level; context.fillStyle = colour; context.fillRect(0, 0, width, height); }
  context.globalCompositeOperation = 'source-over'; context.globalAlpha = 1;
}
/** The light first falls on what stands there, and only then on the eyes: a night stays a night. */
function flash(context: CanvasRenderingContext2D, width: number, height: number, level: number): void {
  for (const [blend, colour, share] of [['color-dodge', '#b8ac98', 1], ['source-over', SCENE_WHITE, .38]] as const) { context.globalCompositeOperation = blend; context.globalAlpha = share * level; context.fillStyle = colour; context.fillRect(0, 0, width, height); }
  context.globalCompositeOperation = 'source-over'; context.globalAlpha = 1;
}
function edges(context: CanvasRenderingContext2D, width: number, height: number, level: number): void {
  // Round the middle, as wide as the picture is: a circle that is pressed flat.
  context.save(); context.translate(width / 2, height / 2); context.scale(width / 2, height / 2); const dark = context.createRadialGradient(0, 0, .45, 0, 0, 1.38);
  for (const [at, part] of [[0, 0], [.35, .22], [.7, .7], [1, .94]] as const) dark.addColorStop(at, `rgba(10,8,16,${part * level})`);
  context.fillStyle = dark; context.fillRect(-1, -1, 2, 2); context.restore();
}
function cover(context: CanvasRenderingContext2D, width: number, height: number, pixel: number, { way, colour, level, at, leaves }: SceneCover): void {
  const part = clamp(level); if (part === 0) return; context.fillStyle = colour === 'black' ? SCENE_BLACK : SCENE_WHITE;
  if (part === 1) { context.fillRect(0, 0, width, height); return; }
  if (way === 'fade') { context.globalAlpha = sceneEase(part); context.fillRect(0, 0, width, height); context.globalAlpha = 1; return; }
  if (way === 'wipe') {
    // It comes from the left and goes on to the right. Its rim is as soft as a curtain of dusk, in steps as large as the art.
    const steps = 12, step = Math.max(1, Math.round(pixel * 4)), soft = steps * step, on = sceneEase(part), head = Math.round((width + soft) * on), solid = head - soft;
    context.save(); if (leaves) { context.translate(width, 0); context.scale(-1, 1); }
    if (solid > 0) context.fillRect(0, 0, solid, height); for (let index = 0; index < steps; index += 1) { context.globalAlpha = 1 - (index + .5) / steps; context.fillRect(solid + index * step, 0, step, height); } context.restore(); return;
  }
  // The round of an iris has the steps of the art.
  const { x, y } = at ?? { x: width / 2, y: height / 2 }, far = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)), size = Math.max(1, Math.round(pixel)), radius = far * (1 - sceneEase(part)) / size;
  const top = Math.floor(-y / size), bottom = Math.ceil((height - y) / size);
  for (let line = top; line < bottom; line += 1) {
    const half = Math.abs(line + .5) < radius ? Math.round(Math.sqrt(radius * radius - (line + .5) ** 2)) * size : 0, up = Math.round(y) + line * size, left = Math.round(x) - half, right = Math.round(x) + half;
    if (half === 0) context.fillRect(0, up, width, size); else { if (left > 0) context.fillRect(0, up, left, size); if (right < width) context.fillRect(right, up, width - right, size); }
  }
}

/** Words in the middle of the dark, such as how much time has passed. In the measures of the interface, over everything that covers the picture. */
export function drawSceneWords(context: CanvasRenderingContext2D, ui: PixelUi, width: number, height: number, words: string, level: number, on: 'black' | 'white' = 'black', lineWidth = 420): void {
  const part = clamp(level); if (part === 0 || words === '') return; const scale = width > 460 ? 3 : 2, lines = wrapPixelText(words, Math.min(width * .8, lineWidth), scale, 'title').slice(0, 3), tall = 13 * scale, top = Math.round((height - lines.length * tall) / 2), ink = on === 'black' ? '#f6e7c4' : '#3a2416';
  context.save(); context.globalAlpha = sceneEase(part);
  lines.forEach((line, index) => { drawPixelText(context, ui, line, Math.round((width - measurePixelText(line, scale, 'title')) / 2), top + index * tall, { font: 'title', scale, color: ink }); });
  // A short line under the words with a small leaf of light in its middle, as on the title page.
  const middle = Math.round(width / 2), foot = top + lines.length * tall + 6, long = Math.round(46 * sceneEase(part)); context.fillStyle = on === 'black' ? '#c8953f' : '#a8701c';
  context.fillRect(middle - long, foot, long - 6, 1); context.fillRect(middle + 7, foot, long - 6, 1); for (const [half, at] of [[0, -2], [1, -1], [2, 0], [1, 1], [0, 2]] as const) context.fillRect(middle - half, foot + at, half * 2 + 1, 1);
  context.restore();
}
