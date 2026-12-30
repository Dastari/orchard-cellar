import type { UiRect } from '@orchard/ui/studio';

export interface BackdropKey {
  readonly tileX: number;
  readonly tileY: number;
  readonly share: number;
  readonly width: number;
  readonly height: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly document: unknown;
  readonly terrainIdentity: unknown;
  readonly terrain: unknown;
  readonly liveMarkers: unknown;
  readonly visualVersion: number;
  readonly art: unknown;
}

function sameKey(a: BackdropKey | null, b: BackdropKey): boolean {
  return a !== null
    && a.tileX === b.tileX && a.tileY === b.tileY && a.share === b.share
    && a.width === b.width && a.height === b.height
    && a.scaleX === b.scaleX && a.scaleY === b.scaleY
    && a.document === b.document && a.terrainIdentity === b.terrainIdentity
    && a.terrain === b.terrain && a.liveMarkers === b.liveMarkers
    && a.visualVersion === b.visualVersion && a.art === b.art;
}

/** Retains the dimmed static map backdrop behind content pages so hovering,
 * typing and scrolling blit one cached bitmap instead of redrawing the live island. */
export class BackdropCache {
  #canvas: HTMLCanvasElement | null = null;
  #key: BackdropKey | null = null;

  constructor(
    private readonly createCanvas: () => HTMLCanvasElement | null = () =>
      typeof document === 'undefined' ? null : document.createElement('canvas'),
  ) {}

  draw(
    context: CanvasRenderingContext2D,
    bounds: UiRect,
    key: Omit<BackdropKey, 'width' | 'height' | 'scaleX' | 'scaleY'>,
    render: (target: CanvasRenderingContext2D, localBounds: UiRect) => void,
  ): void {
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const transform = typeof context.getTransform === 'function' ? context.getTransform() : null;
    const scaleX = transform && transform.a > 0 ? transform.a : 1;
    const scaleY = transform && transform.d > 0 ? transform.d : 1;
    const pixelW = Math.max(1, Math.round(bounds.width * scaleX));
    const pixelH = Math.max(1, Math.round(bounds.height * scaleY));
    const fullKey: BackdropKey = {
      ...key, width: bounds.width, height: bounds.height, scaleX, scaleY,
    };

    if (!sameKey(this.#key, fullKey) || this.#canvas === null || this.#canvas.width !== pixelW || this.#canvas.height !== pixelH) {
      const canvas = this.#canvas ?? this.createCanvas();
      if (canvas === null) {
        render(context, bounds);
        return;
      }
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;
      const off = canvas.getContext('2d');
      if (off === null) {
        render(context, bounds);
        return;
      }
      off.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      off.imageSmoothingEnabled = false;
      off.clearRect(0, 0, bounds.width, bounds.height);
      render(off, { x: 0, y: 0, width: bounds.width, height: bounds.height });
      this.#canvas = canvas;
      this.#key = fullKey;
    }

    const smoothing = context.imageSmoothingEnabled;
    context.imageSmoothingEnabled = false;
    context.drawImage(this.#canvas, bounds.x, bounds.y, bounds.width, bounds.height);
    context.imageSmoothingEnabled = smoothing;
  }

  clear(): void {
    this.#key = null;
  }

  dispose(): void {
    if (this.#canvas !== null) {
      this.#canvas.width = 0;
      this.#canvas.height = 0;
      this.#canvas = null;
    }
    this.#key = null;
  }
}
