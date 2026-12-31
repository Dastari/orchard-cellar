/**
 * The interface is laid out in logical pixels, but only the screen's own pixels can be painted. At most window sizes,
 * browser zooms and display scales one logical pixel is not a whole number of them (2 x 1.2 = 2.4), and then an edge
 * falls inside a screen pixel. A canvas answers that in two ugly ways: a picture is read one row or column past its
 * frame, so a line of its neighbour on the sheet shows under it, and two fills that touch both cover half of the pixel
 * between them, so the ground shines through as a seam.
 *
 * While `whole` is on for a canvas, every picture, fill, frame line and clip box is moved to the nearest screen pixel
 * first. Pieces that share an edge share it afterwards too, because the same edge always goes to the same pixel.
 * Letters place themselves (see `pixel-ui.ts`) and use the canvas as it is.
 */
type Context = CanvasRenderingContext2D;
type Matrix = Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>;

/** The nudge settles exact halves on one side, so float noise cannot pull a shared edge apart. */
const near = (value: number): number => Math.floor(value + .5001);

/** One axis: where it starts on the screen and how long it is there. What is too thin to reach a next pixel stays that
 * thin, inside the pixel it lies in, and only tints it. */
function span(from: number, length: number): readonly [start: number, length: number] {
  if (length < 0) { const [start, size] = span(from + length, -length); return [start + size, -size]; }
  const start = near(from), size = near(from + length) - start;
  return size > 0 || length === 0 ? [start, size] : [Math.floor(from + length / 2 + 1e-4), length];
}

interface MutableMatrix { a: number; b: number; c: number; d: number; e: number; f: number }

class WholePixels {
  depth = 0;
  /** Letters and pictures that place themselves. */
  free = 0;
  readonly draw: Context['drawImage'];
  private matrix: MutableMatrix | null = null;
  private readonly stack: (MutableMatrix | null)[] = [];
  constructor(private readonly context: Context) {
    const own = context as unknown as Record<string, unknown>;
    const native = <K extends keyof Context>(name: K): Context[K] => (context[name] as unknown as (...args: unknown[]) => unknown).bind(context) as unknown as Context[K];
    const save = typeof context.save === 'function' ? native('save') : undefined;
    const restore = typeof context.restore === 'function' ? native('restore') : undefined;
    const translate = typeof context.translate === 'function' ? native('translate') : undefined;
    const scale = typeof context.scale === 'function' ? native('scale') : undefined;
    const setTransform = typeof context.setTransform === 'function' ? native('setTransform') : undefined;
    const resetTransform = typeof context.resetTransform === 'function' ? native('resetTransform') : undefined;
    const reset = typeof context.reset === 'function' ? native('reset') : undefined;
    if (save) own['save'] = (): void => {
      if (this.depth > 0) this.stack.push({ ...this.now() });
      save();
    };
    if (restore) own['restore'] = (): void => {
      restore();
      this.matrix = this.depth > 0 && this.stack.length > 0 ? this.stack.pop()! : null;
    };
    if (translate) own['translate'] = (x: number, y: number): void => {
      translate(x, y);
      const m = this.matrix;
      if (m !== null) { m.e += m.a * x + m.c * y; m.f += m.b * x + m.d * y; }
    };
    if (scale) own['scale'] = (x: number, y: number): void => {
      scale(x, y);
      const m = this.matrix;
      if (m !== null) { m.a *= x; m.b *= x; m.c *= y; m.d *= y; }
    };
    if (setTransform) own['setTransform'] = (...args: unknown[]): void => {
      (setTransform as (...a: unknown[]) => void)(...args);
      if (args.length === 6) {
        const [a, b, c, d, e, f] = args as number[];
        this.matrix = { a: a!, b: b!, c: c!, d: d!, e: e!, f: f! };
      } else if (args.length === 1 && typeof args[0] === 'object' && args[0] !== null) {
        const m = args[0] as { a?: number; b?: number; c?: number; d?: number; e?: number; f?: number };
        this.matrix = { a: m.a ?? 1, b: m.b ?? 0, c: m.c ?? 0, d: m.d ?? 1, e: m.e ?? 0, f: m.f ?? 0 };
      } else {
        this.matrix = null;
      }
    };
    if (resetTransform) {
      own['resetTransform'] = (): void => {
        resetTransform();
        this.matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      };
    }
    if (reset) {
      own['reset'] = (): void => {
        reset();
        this.matrix = null;
        this.stack.length = 0;
      };
    }
    for (const name of ['rotate', 'transform'] as const) {
      if (typeof context[name] !== 'function') continue;
      const run = native(name) as unknown as (...args: unknown[]) => unknown;
      own[name] = (...args: unknown[]) => { this.matrix = null; return run(...args); };
    }
    const fillRect = native('fillRect'), rect = native('rect'), strokeRect = native('strokeRect'), clearRect = native('clearRect');
    const drawImage = this.draw = native('drawImage');
    const place = <A extends unknown[]>(run: (x: number, y: number, width: number, height: number, ...rest: A) => void) =>
      (x: number, y: number, width: number, height: number, ...rest: A): void => {
        const m = this.active(); if (m === null) { run(x, y, width, height, ...rest); return; }
        const [left, wide] = span(x * m.a + m.e, width * m.a), [top, high] = span(y * m.d + m.f, height * m.d);
        run((left - m.e) / m.a, (top - m.f) / m.d, wide / m.a, high / m.d, ...rest);
      };
    own['fillRect'] = place(fillRect); own['clearRect'] = place(clearRect); own['rect'] = place(rect);
    own['strokeRect'] = (x: number, y: number, width: number, height: number): void => {
      const m = this.active(), line = context.lineWidth;
      // A line of a whole number of pixels stands on the grid when the box it is drawn around does.
      if (m === null || m.a !== m.d || width < 0 || height < 0) { strokeRect(x, y, width, height); return; }
      const thick = Math.max(1, Math.round(line * m.a)), left = near((x - line / 2) * m.a + m.e), top = near((y - line / 2) * m.d + m.f);
      const right = near((x + width + line / 2) * m.a + m.e), bottom = near((y + height + line / 2) * m.d + m.f);
      context.lineWidth = thick / m.a;
      strokeRect((left + thick / 2 - m.e) / m.a, (top + thick / 2 - m.f) / m.d, Math.max(0, right - left - thick) / m.a, Math.max(0, bottom - top - thick) / m.d);
      context.lineWidth = line;
    };
    own['drawImage'] = (
      image: CanvasImageSource,
      a0: number, a1: number, a2?: number, a3?: number,
      a4?: number, a5?: number, a6?: number, a7?: number,
    ): void => {
      const m = this.active();
      const run = drawImage as unknown as (
        img: CanvasImageSource,
        b0: number, b1: number, b2?: number, b3?: number,
        b4?: number, b5?: number, b6?: number, b7?: number,
      ) => void;
      if (a7 !== undefined) {
        if (m === null) { run(image, a0, a1, a2, a3, a4, a5, a6, a7); return; }
        const dx = a4! * m.a + m.e, dw = a6! * m.a;
        let left: number, wide: number;
        if (dw >= 0) {
          left = near(dx); wide = near(dx + dw) - left;
          if (!(wide > 0 || dw === 0)) { left = Math.floor(dx + dw / 2 + 1e-4); wide = dw; }
        } else {
          const s = near(dx + dw), l = near(dx) - s;
          if (l > 0) { left = s + l; wide = -l; } else { left = Math.floor(dx + dw / 2 + 1e-4) - dw; wide = dw; }
        }
        const dy = a5! * m.d + m.f, dh = a7 * m.d;
        let top: number, high: number;
        if (dh >= 0) {
          top = near(dy); high = near(dy + dh) - top;
          if (!(high > 0 || dh === 0)) { top = Math.floor(dy + dh / 2 + 1e-4); high = dh; }
        } else {
          const s = near(dy + dh), l = near(dy) - s;
          if (l > 0) { top = s + l; high = -l; } else { top = Math.floor(dy + dh / 2 + 1e-4) - dh; high = dh; }
        }
        run(image, a0, a1, a2, a3, (left - m.e) / m.a, (top - m.f) / m.d, wide / m.a, high / m.d);
        return;
      }
      if (m === null) {
        if (a3 !== undefined) run(image, a0, a1, a2, a3);
        else run(image, a0, a1);
        return;
      }
      const size = a3 !== undefined ? null : image as unknown as { readonly width: number; readonly height: number };
      const width = size === null ? a2! : size.width, height = size === null ? a3! : size.height;
      const [left, wide] = span(a0 * m.a + m.e, width * m.a), [top, high] = span(a1 * m.d + m.f, height * m.d);
      run(image, (left - m.e) / m.a, (top - m.f) / m.d, wide / m.a, high / m.d);
    };
  }
  enter(): void {
    if (this.depth === 0) { this.matrix = null; this.stack.length = 0; }
    this.depth += 1;
  }
  leave(): void {
    if (this.depth > 0) this.depth -= 1;
    if (this.depth === 0) { this.matrix = null; this.stack.length = 0; }
  }
  /** The transform as it is now, read from the canvas only when not yet tracked. */
  now(): Matrix {
    if (this.matrix === null) {
      const m = this.context.getTransform();
      this.matrix = { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
    }
    return this.matrix;
  }
  /** The transform, when edges can be moved: on, and neither turned nor mirrored. */
  private active(): Matrix | null {
    if (this.depth === 0 || this.free > 0) return null;
    const m = this.now();
    return m.b === 0 && m.c === 0 && m.a > 0 && m.d > 0 ? m : null;
  }
}

const canvases = new WeakMap<object, WholePixels>();
function pixelsOf(context: Context): WholePixels | null {
  const known = canvases.get(context);
  if (known !== undefined) return known;
  // A stand-in that only writes calls down has no pixels.
  if (Object.hasOwn(context, 'fillRect') || (['getTransform', 'fillRect', 'clearRect', 'rect', 'strokeRect', 'drawImage'] as const).some(name => typeof context[name] !== 'function')) return null;
  const made = new WholePixels(context); canvases.set(context, made); return made;
}
/** Starts painting on whole screen pixels; every call needs its `endWholePixels`. */
export function beginWholePixels(context: Context): void { pixelsOf(context)?.enter(); }
export function endWholePixels(context: Context): void { canvases.get(context)?.leave(); }
/** Whether the interface is painting here now. */
export function onWholePixels(context: object): boolean { return (canvases.get(context)?.depth ?? 0) > 0; }
const PLAIN: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
/** The transform of a canvas, for something that places itself on the screen's pixels. */
export function screenMatrix(context: Context): Matrix {
  const pixels = canvases.get(context);
  if (pixels !== undefined && pixels.depth > 0) return pixels.now();
  return typeof context.getTransform === 'function' ? context.getTransform() ?? PLAIN : PLAIN;
}
/** Paints with every edge on a whole screen pixel. */
export function withWholePixels<T>(context: Context, paint: () => T): T {
  beginWholePixels(context);
  try { return paint(); } finally { endWholePixels(context); }
}
/** Paints something that places itself on the screen, letters above all. */
export function withFreePixels<T>(context: Context, paint: () => T): T {
  const pixels = canvases.get(context);
  if (pixels === undefined) return paint();
  pixels.free += 1;
  try { return paint(); } finally { pixels.free -= 1; }
}
