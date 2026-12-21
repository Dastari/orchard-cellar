import { requireWebGL } from './failure.js';
import { multiplyMatrix, type Matrix } from './canvas-matrix.js';

/** Styles only strokes, gradients and text need. Immutable, so saving Canvas
 * state copies one reference. */
export interface VectorStyle {
  readonly strokeStyle: string | CanvasGradient | CanvasPattern; readonly lineWidth: number;
  readonly lineCap: CanvasLineCap; readonly lineJoin: CanvasLineJoin; readonly miterLimit: number;
  readonly lineDash: readonly number[]; readonly lineDashOffset: number;
  readonly font: string; readonly textAlign: CanvasTextAlign; readonly textBaseline: CanvasTextBaseline;
  /** Gradient or pattern fill; a colour string stays on the quad path. */
  readonly paint: CanvasGradient | CanvasPattern | null;
}
export const DEFAULT_VECTOR_STYLE: VectorStyle = { strokeStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10,
  lineDash: [], lineDashOffset: 0, font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', paint: null };
export type PathMethod = 'moveTo' | 'lineTo' | 'arc' | 'ellipse' | 'quadraticCurveTo' | 'bezierCurveTo' | 'rect' | 'closePath';
interface PathCommand { readonly method: PathMethod; readonly args: readonly unknown[]; readonly matrix: Matrix }
export interface PaintBounds { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Records path commands with their transform and a conservative pixel box. */
export class RecordedPath {
  readonly commands: PathCommand[] = [];
  private left = Infinity; private top = Infinity; private right = -Infinity; private bottom = -Infinity;
  add(method: PathMethod, args: readonly unknown[], matrix: Matrix): void {
    this.commands.push({ method, args, matrix });
    const n = args as readonly number[];
    if (method === 'arc') this.box(matrix, n[0]! - n[2]!, n[1]! - n[2]!, n[0]! + n[2]!, n[1]! + n[2]!);
    else if (method === 'ellipse') { const r = Math.max(n[2]!, n[3]!); this.box(matrix, n[0]! - r, n[1]! - r, n[0]! + r, n[1]! + r); }
    else if (method === 'rect') this.box(matrix, n[0]!, n[1]!, n[0]! + n[2]!, n[1]! + n[3]!);
    // Curves stay inside the hull of their control points.
    else for (let i = 0; i + 1 < n.length; i += 2) this.box(matrix, n[i]!, n[i + 1]!, n[i]!, n[i + 1]!);
  }
  box(m: Matrix, x0: number, y0: number, x1: number, y1: number): void {
    for (let corner = 0; corner < 4; corner++) {
      const x = corner & 1 ? x1 : x0, y = corner & 2 ? y1 : y0;
      const px = m[0] * x + m[2] * y + m[4], py = m[1] * x + m[3] * y + m[5];
      this.left = Math.min(this.left, px); this.right = Math.max(this.right, px);
      this.top = Math.min(this.top, py); this.bottom = Math.max(this.bottom, py);
    }
  }
  /** Whole pixels touched inside the target, or null when nothing is. */
  bounds(margin: number, width: number, height: number, clip: readonly [number, number, number, number] | null): PaintBounds | null {
    const x = Math.max(0, clip?.[0] ?? 0, Math.floor(this.left - margin)), y = Math.max(0, clip?.[1] ?? 0, Math.floor(this.top - margin));
    const right = Math.min(width, clip?.[2] ?? width, Math.ceil(this.right + margin)), bottom = Math.min(height, clip?.[3] ?? height, Math.ceil(this.bottom + margin));
    return right > x && bottom > y ? { x: Math.floor(x), y: Math.floor(y), width: Math.ceil(right) - Math.floor(x), height: Math.ceil(bottom) - Math.floor(y) } : null;
  }
  replay(context: CanvasRenderingContext2D, x: number, y: number): void {
    context.beginPath();
    for (const { method, args, matrix } of this.commands) {
      setVectorTransform(context, matrix, x, y);
      (context[method] as (...args: unknown[]) => void)(...args);
    }
  }
}
export function setVectorTransform(context: CanvasRenderingContext2D, matrix: Matrix, x: number, y: number): void {
  const m = multiplyMatrix([1, 0, 0, 1, -x, -y], matrix);
  context.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
}

/** Reusable CPU scratch for the few arcs, strokes, gradients and labels in the
 * world pass. Each paint touches only its own small box and is uploaded once. */
export class VectorSurface {
  private canvasValue: HTMLCanvasElement | null = null;
  private contextValue: CanvasRenderingContext2D | null = null;
  paints = 0;
  get canvas(): HTMLCanvasElement { return this.canvasValue ??= document.createElement('canvas'); }
  /** Kept in CPU memory: every paint is read back by one texture upload. */
  get context(): CanvasRenderingContext2D {
    return this.contextValue ??= requireWebGL(this.canvas.getContext('2d', { willReadFrequently: true }), 'webgl_vector_surface_unavailable');
  }
  get bytes(): number { return this.canvasValue === null ? 0 : this.canvasValue.width * this.canvasValue.height * 4; }
  paint(bounds: PaintBounds, style: VectorStyle, fill: string, draw: (context: CanvasRenderingContext2D) => void): HTMLCanvasElement {
    const { canvas, context } = this;
    // Powers of two bound reallocation while boxes change size every frame.
    const width = 2 ** Math.ceil(Math.log2(Math.max(32, bounds.width))), height = 2 ** Math.ceil(Math.log2(Math.max(32, bounds.height)));
    if (canvas.width < width) canvas.width = width;
    if (canvas.height < height) canvas.height = height;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = 'source-over'; context.globalAlpha = 1; context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = style.paint ?? fill; context.strokeStyle = style.strokeStyle;
    context.lineWidth = style.lineWidth; context.lineCap = style.lineCap; context.lineJoin = style.lineJoin; context.miterLimit = style.miterLimit;
    context.setLineDash([...style.lineDash]); context.lineDashOffset = style.lineDashOffset;
    context.font = style.font; context.textAlign = style.textAlign; context.textBaseline = style.textBaseline;
    draw(context); this.paints++;
    return canvas;
  }
  dispose(): void {
    if (this.canvasValue !== null) this.canvasValue.width = this.canvasValue.height = 0;
    this.canvasValue = null; this.contextValue = null;
  }
}
