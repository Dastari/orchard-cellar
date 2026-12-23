import { WebGLWorldPassError } from './failure.js';
import { imageDimensions } from './textures.js';
import { canvasDensity } from '../world-detail.js';
import { multiplyMatrix, type Matrix } from './canvas-matrix.js';
import { DEFAULT_VECTOR_STYLE, RecordedPath, setVectorTransform, VectorSurface, type PaintBounds, type PathMethod, type VectorStyle } from './vector-surface.js';
import { canvasFilter, type CanvasFilter } from './canvas-filter.js';
export { multiplyMatrix, type Matrix } from './canvas-matrix.js';

export interface CanvasState {
  matrix: Matrix; alpha: number; composite: GlobalCompositeOperation;
  smooth: boolean; fill: string; clip: readonly [number, number, number, number] | null;
  filter: CanvasFilter | null; filterText: string; vector: VectorStyle;
}
export interface CanvasSink {
  readonly canvas: HTMLCanvasElement;
  image(image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, state: CanvasState): void;
  fill(x: number, y: number, width: number, height: number, color: readonly number[], state: CanvasState): void;
  clear(x: number, y: number, width: number, height: number, state: CanvasState): void;
  /** Places freshly painted vector pixels at their target box. */
  vector(image: HTMLCanvasElement, bounds: PaintBounds, state: CanvasState): void;
  valid(): void;
}
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const COMPOSITES: ReadonlySet<string> = new Set(['source-over', 'source-atop', 'multiply', 'lighter', 'color-dodge']);
const initialState = (): CanvasState => ({ matrix: IDENTITY, alpha: 1, composite: 'source-over', smooth: false, fill: '#000000', clip: null,
  filter: null, filterText: 'none', vector: DEFAULT_VECTOR_STYLE });

const colors = new Map<string, readonly number[]>();
export function canvasColor(value: string): readonly number[] {
  let color = colors.get(value);
  if (color === undefined) {
    color = parseColor(value);
    if (colors.size >= 512) colors.clear();
    colors.set(value, color);
  }
  return color;
}
function parseColor(value: string): readonly number[] {
  const hex = /^#([\da-f]{3,8})$/i.exec(value);
  if (hex) {
    let digits = hex[1]!;
    if (digits.length === 3 || digits.length === 4) digits = [...digits].map((c) => c + c).join('');
    if (digits.length === 6 || digits.length === 8) return [0, 2, 4, 6].map((i) => i < digits.length ? parseInt(digits.slice(i, i + 2), 16) / 255 : 1);
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(value);
  if (rgb) return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255, Number(rgb[4] ?? 1)];
  if (value === 'transparent') return [0, 0, 0, 0];
  if (value === 'black') return [0, 0, 0, 1];
  if (value === 'white') return [1, 1, 1, 1];
  throw new WebGLWorldPassError(`webgl_unsupported_color:${value}`);
}
function matrixFrom(args: readonly unknown[]): Matrix {
  if (args.length === 1 && typeof args[0] === 'object' && args[0] !== null) {
    const m = args[0] as DOMMatrix2DInit; return [m.a ?? 1, m.b ?? 0, m.c ?? 0, m.d ?? 1, m.e ?? 0, m.f ?? 0];
  }
  if (args.length !== 6 || !args.every((v) => typeof v === 'number' && Number.isFinite(v))) throw new WebGLWorldPassError('webgl_invalid_transform');
  return args as unknown as Matrix;
}

/** Anything the painter has never needed fails explicitly, so the client can
 * redraw the whole frame with Canvas. */
class UnsupportedCanvas {}
Object.setPrototypeOf(UnsupportedCanvas.prototype, new Proxy(Object.create(null) as object, {
  get: (_target, key) => typeof key === 'symbol' ? undefined
    : () => { throw new WebGLWorldPassError(`webgl_unsupported_canvas:${key}`); },
  set: (_target, key) => { throw new WebGLWorldPassError(`webgl_unsupported_canvas_property:${String(key)}`); },
}));

/** Canvas 2D state machine over quads. A plain class keeps the thousands of
 * per-frame calls monomorphic. */
class QuadCanvas extends UnsupportedCanvas {
  #state = initialState();
  readonly #stack: CanvasState[] = [];
  #path = new RecordedPath();
  readonly #sink: CanvasSink;
  readonly #surface: VectorSurface;
  constructor(sink: CanvasSink, surface: VectorSurface) { super(); this.#sink = sink; this.#surface = surface; }
  get canvas(): HTMLCanvasElement { return this.#sink.canvas; }
  /** Frame boundary: abandoned scopes must not leak into the next frame. */
  static reset(context: QuadCanvas): void { context.#state = initialState(); context.#stack.length = 0; context.#path = new RecordedPath(); }
  static state(context: QuadCanvas): CanvasState { return context.#state; }

  save(): void {
    const s = this.#state;
    this.#stack.push({ matrix: s.matrix, alpha: s.alpha, composite: s.composite, smooth: s.smooth, fill: s.fill, clip: s.clip,
      filter: s.filter, filterText: s.filterText, vector: s.vector });
  }
  restore(): void { this.#state = this.#stack.pop() ?? this.#state; }
  setTransform(...args: unknown[]): void { this.#state.matrix = args.length === 0 ? IDENTITY : matrixFrom(args); }
  resetTransform(): void { this.#state.matrix = IDENTITY; }
  /** Pixel snapping asks for this per draw and reads only the affine members;
   * a real DOMMatrix costs far more than the quad it positions. */
  getTransform(): DOMMatrix { const m = this.#state.matrix; return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] } as DOMMatrix; }
  transform(...args: number[]): void { this.#state.matrix = multiplyMatrix(this.#state.matrix, matrixFrom(args)); }
  translate(x: number, y: number): void {
    const m = this.#state.matrix;
    this.#state.matrix = [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }
  scale(x: number, y: number): void { const m = this.#state.matrix; this.#state.matrix = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]]; }
  rotate(angle: number): void { const c = Math.cos(angle), s = Math.sin(angle); this.#state.matrix = multiplyMatrix(this.#state.matrix, [c, s, -s, c, 0, 0]); }

  get globalAlpha(): number { return this.#state.alpha; }
  set globalAlpha(value: number) { if (typeof value === 'number' && value >= 0 && value <= 1) this.#state.alpha = value; }
  get globalCompositeOperation(): GlobalCompositeOperation { return this.#state.composite; }
  set globalCompositeOperation(value: GlobalCompositeOperation) {
    if (!COMPOSITES.has(value)) throw new WebGLWorldPassError(`webgl_unsupported_composite:${String(value)}`);
    // The world backing is opaque, where source-atop equals source-over.
    this.#state.composite = value === 'source-atop' ? 'source-over' : value;
  }
  get imageSmoothingEnabled(): boolean { return this.#state.smooth; }
  set imageSmoothingEnabled(value: boolean) { this.#state.smooth = Boolean(value); }
  get imageSmoothingQuality(): ImageSmoothingQuality { return 'low'; }
  set imageSmoothingQuality(_value: ImageSmoothingQuality) { /* nearest/linear selection is explicit */ }
  get filter(): string { return this.#state.filterText; }
  set filter(value: string) { this.#state.filter = canvasFilter(value); this.#state.filterText = value; }
  get fillStyle(): string | CanvasGradient | CanvasPattern { return this.#state.vector.paint ?? this.#state.fill; }
  set fillStyle(value: string | CanvasGradient | CanvasPattern) {
    if (typeof value === 'string') { this.#state.fill = value; if (this.#state.vector.paint !== null) this.#style({ paint: null }); }
    else this.#style({ paint: value });
  }
  get strokeStyle(): string | CanvasGradient | CanvasPattern { return this.#state.vector.strokeStyle; }
  set strokeStyle(value: string | CanvasGradient | CanvasPattern) { this.#style({ strokeStyle: value }); }
  get lineWidth(): number { return this.#state.vector.lineWidth; }
  set lineWidth(value: number) { if (value > 0 && Number.isFinite(value)) this.#style({ lineWidth: value }); }
  get lineCap(): CanvasLineCap { return this.#state.vector.lineCap; }
  set lineCap(value: CanvasLineCap) { this.#style({ lineCap: value }); }
  get lineJoin(): CanvasLineJoin { return this.#state.vector.lineJoin; }
  set lineJoin(value: CanvasLineJoin) { this.#style({ lineJoin: value }); }
  get miterLimit(): number { return this.#state.vector.miterLimit; }
  set miterLimit(value: number) { this.#style({ miterLimit: value }); }
  get lineDashOffset(): number { return this.#state.vector.lineDashOffset; }
  set lineDashOffset(value: number) { this.#style({ lineDashOffset: value }); }
  getLineDash(): number[] { return [...this.#state.vector.lineDash]; }
  setLineDash(value: readonly number[]): void { this.#style({ lineDash: [...value] }); }
  get font(): string { return this.#state.vector.font; }
  set font(value: string) { this.#style({ font: value }); }
  get textAlign(): CanvasTextAlign { return this.#state.vector.textAlign; }
  set textAlign(value: CanvasTextAlign) { this.#style({ textAlign: value }); }
  get textBaseline(): CanvasTextBaseline { return this.#state.vector.textBaseline; }
  set textBaseline(value: CanvasTextBaseline) { this.#style({ textBaseline: value }); }
  #style(change: Partial<VectorStyle>): void { this.#state.vector = { ...this.#state.vector, ...change }; }

  drawImage(image: CanvasImageSource, a: number, b: number, c?: number, d?: number, e?: number, f?: number, g?: number, h?: number): void {
    if (h !== undefined) { this.#sink.image(image, a, b, c!, d!, e!, f!, g!, h, this.#state); return; }
    if (e !== undefined || (c === undefined) !== (d === undefined)) throw new WebGLWorldPassError('webgl_draw_image_arguments');
    const size = imageDimensions(image), density = canvasDensity(image), width = size.width / density, height = size.height / density;
    this.#sink.image(image, 0, 0, width, height, a, b, c ?? width, d ?? height, this.#state);
  }
  fillRect(x: number, y: number, width: number, height: number): void {
    if (this.#state.vector.paint === null) { this.#sink.fill(x, y, width, height, canvasColor(this.#state.fill), this.#state); return; }
    const path = new RecordedPath(); path.box(this.#state.matrix, x, y, x + width, y + height);
    this.#paint(path, 1, (context, bounds) => { setVectorTransform(context, this.#state.matrix, bounds.x, bounds.y); context.fillRect(x, y, width, height); });
  }
  clearRect(x: number, y: number, width: number, height: number): void { this.#sink.clear(x, y, width, height, this.#state); }
  strokeRect(x: number, y: number, width: number, height: number): void {
    const path = new RecordedPath(); path.box(this.#state.matrix, x, y, x + width, y + height);
    this.#paint(path, this.#strokeMargin(), (context, bounds) => { setVectorTransform(context, this.#state.matrix, bounds.x, bounds.y); context.strokeRect(x, y, width, height); });
  }
  beginPath(): void { if (this.#path.commands.length !== 0) this.#path = new RecordedPath(); }
  #segment(method: PathMethod, args: readonly unknown[]): void { this.#path.add(method, args, this.#state.matrix); }
  moveTo(...args: number[]): void { this.#segment('moveTo', args); }
  lineTo(...args: number[]): void { this.#segment('lineTo', args); }
  arc(...args: unknown[]): void { this.#segment('arc', args); }
  ellipse(...args: unknown[]): void { this.#segment('ellipse', args); }
  quadraticCurveTo(...args: number[]): void { this.#segment('quadraticCurveTo', args); }
  bezierCurveTo(...args: number[]): void { this.#segment('bezierCurveTo', args); }
  rect(...args: number[]): void { this.#segment('rect', args); }
  closePath(): void { this.#segment('closePath', []); }
  /** Miter joins may reach further than half a line; the limit bounds them. */
  #strokeMargin(): number {
    const m = this.#state.matrix, style = this.#state.vector;
    return style.lineWidth * Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) * (style.lineJoin === 'miter' ? 2 : 1) + 1;
  }
  stroke(...args: unknown[]): void {
    if (args.length) throw new WebGLWorldPassError('webgl_unsupported_path_object');
    const path = this.#path;
    this.#paint(path, this.#strokeMargin(), (context, bounds) => {
      path.replay(context, bounds.x, bounds.y); setVectorTransform(context, this.#state.matrix, bounds.x, bounds.y); context.stroke();
    });
  }
  fill(rule?: CanvasFillRule): void {
    if (typeof rule === 'object') throw new WebGLWorldPassError('webgl_unsupported_path_object');
    const path = this.#path;
    this.#paint(path, 1, (context, bounds) => {
      path.replay(context, bounds.x, bounds.y); setVectorTransform(context, this.#state.matrix, bounds.x, bounds.y); context.fill(rule ?? 'nonzero');
    });
  }
  #paint(path: RecordedPath, margin: number, draw: (context: CanvasRenderingContext2D, bounds: PaintBounds) => void): void {
    const canvas = this.#sink.canvas, bounds = path.bounds(margin, canvas.width, canvas.height, this.#state.clip);
    if (bounds === null) return;
    this.#sink.vector(this.#surface.paint(bounds, this.#state.vector, this.#state.fill, (context) => draw(context, bounds)), bounds, this.#state);
  }
  #text(method: 'fillText' | 'strokeText', text: string, x: number, y: number, maxWidth?: number): void {
    const metrics = this.measureText(text), path = new RecordedPath();
    path.box(this.#state.matrix, x - metrics.actualBoundingBoxLeft, y - metrics.actualBoundingBoxAscent,
      x + metrics.actualBoundingBoxRight, y + metrics.actualBoundingBoxDescent);
    this.#paint(path, this.#strokeMargin() + 1, (context, bounds) => {
      setVectorTransform(context, this.#state.matrix, bounds.x, bounds.y); context[method](text, x, y, ...(maxWidth === undefined ? [] : [maxWidth]));
    });
  }
  fillText(text: string, x: number, y: number, maxWidth?: number): void { this.#text('fillText', text, x, y, maxWidth); }
  strokeText(text: string, x: number, y: number, maxWidth?: number): void { this.#text('strokeText', text, x, y, maxWidth); }
  measureText(text: string): TextMetrics {
    const context = this.#surface.context, style = this.#state.vector;
    context.font = style.font; context.textAlign = style.textAlign; context.textBaseline = style.textBaseline;
    return context.measureText(text);
  }
  createRadialGradient(...args: [number, number, number, number, number, number]): CanvasGradient { return this.#surface.context.createRadialGradient(...args); }
  createLinearGradient(...args: [number, number, number, number]): CanvasGradient { return this.#surface.context.createLinearGradient(...args); }
  clip(...args: unknown[]): void {
    const [command] = this.#path.commands;
    if (args.some((arg) => typeof arg === 'object') || command === undefined || this.#path.commands.length !== 1 || command.method !== 'rect') {
      throw new WebGLWorldPassError('webgl_unsupported_clip_path');
    }
    const m = command.matrix, [x, y, w, h] = command.args as readonly [number, number, number, number];
    if (m[1] !== 0 || m[2] !== 0) throw new WebGLWorldPassError('webgl_unsupported_rotated_clip');
    let left = Math.min(x * m[0] + m[4], (x + w) * m[0] + m[4]), top = Math.min(y * m[3] + m[5], (y + h) * m[3] + m[5]);
    let right = left + Math.abs(w * m[0]), bottom = top + Math.abs(h * m[3]);
    const outer = this.#state.clip;
    if (outer) { left = Math.max(left, outer[0]); top = Math.max(top, outer[1]); right = Math.min(right, outer[2]); bottom = Math.min(bottom, outer[3]); }
    this.#state.clip = [left, top, Math.max(left, right), Math.max(top, bottom)];
  }
  isContextLost(): boolean { try { this.#sink.valid(); return false; } catch { return true; } }
}

/** The painter keeps one context identity, but no hidden Canvas world backing
 * exists behind it. */
export class WebGLCanvasAdapter {
  readonly context: CanvasRenderingContext2D;
  readonly surface = new VectorSurface();
  private readonly quads: QuadCanvas;
  constructor(sink: CanvasSink) {
    this.quads = new QuadCanvas(sink, this.surface);
    this.context = this.quads as unknown as CanvasRenderingContext2D;
  }
  reset(): void { QuadCanvas.reset(this.quads); }
  snapshot(): CanvasState { return QuadCanvas.state(this.quads); }
  dispose(): void { this.reset(); this.surface.dispose(); }
}
