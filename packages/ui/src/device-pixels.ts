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

class WholePixels {
  depth = 0;
  /** Letters and pictures that place themselves. */
  free = 0;
  readonly draw: Context['drawImage'];
  private matrix: Matrix | null = null;
  constructor(private readonly context: Context) {
    const own = context as unknown as Record<string, unknown>;
    const native = <K extends keyof Context>(name: K): Context[K] => (context[name] as unknown as (...args: unknown[]) => unknown).bind(context) as unknown as Context[K];
    for (const name of ['save', 'restore', 'scale', 'rotate', 'translate', 'transform', 'setTransform', 'resetTransform', 'reset'] as const) {
      if (typeof context[name] !== 'function') continue;
      const run = native(name) as unknown as (...args: unknown[]) => unknown;
      own[name] = name === 'save' ? run : (...args: unknown[]) => { this.matrix = null; return run(...args); };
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
    own['drawImage'] = (image: CanvasImageSource, ...at: number[]): void => {
      const m = this.active(), run = drawImage as (image: CanvasImageSource, ...at: number[]) => void;
      if (m === null) { run(image, ...at); return; }
      const from = at.length === 8 ? 4 : 0, size = at.length > 2 ? null : image as unknown as { readonly width: number; readonly height: number };
      const width = size === null ? at[from + 2]! : size.width, height = size === null ? at[from + 3]! : size.height;
      const [left, wide] = span(at[from]! * m.a + m.e, width * m.a), [top, high] = span(at[from + 1]! * m.d + m.f, height * m.d);
      run(image, ...at.slice(0, from), (left - m.e) / m.a, (top - m.f) / m.d, wide / m.a, high / m.d);
    };
  }
  enter(): void { this.depth += 1; this.matrix = null; }
  /** The transform as it is now, read from the canvas only when it changed. */
  now(): Matrix { return this.matrix ??= this.context.getTransform(); }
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
export function endWholePixels(context: Context): void { const pixels = canvases.get(context); if (pixels !== undefined && pixels.depth > 0) pixels.depth -= 1; }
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
