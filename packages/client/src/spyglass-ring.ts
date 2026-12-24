import { SPYGLASS, spyglassFacing } from '@orchard/sim/spyglass';

/** The picture through the glass, as shown on the wiki page Roadmap/Instruments: a brass ring, and dark all round it. */
const DARK = '#0e0a12', LINE = [18, 8, 16];
/** The thickness of the ring, in pixels of the drawing. */
export const SPYGLASS_RING = 17;
/** One pixel of the drawing in pixels of the screen. */
export const spyglassPixel = (zoom: number): number => Math.max(1, Math.round(zoom / 2));

/** The radius of the round on the screen: all that the glass shows, or as much as fits. */
export function spyglassRadius(width: number, height: number, zoom: number): number {
  const pixel = spyglassPixel(zoom), fits = Math.min(width, height) / 2 - (SPYGLASS_RING + 1) * pixel;
  return Math.max(24, Math.floor(Math.min(SPYGLASS.radius * 16 * zoom, fits) / pixel) * pixel);
}
/** Colour and cover of the drawing at a point from the middle, everything in pixels of the drawing. */
export function spyglassInk(x: number, y: number, radius: number): readonly [number, number, number, number] {
  const away = Math.hypot(x, y), light = -(x + y * 1.2) / Math.max(1, away);
  const solid = (c: readonly number[]) => [c[0]!, c[1]!, c[2]!, 255] as const;
  if (away >= radius + 17) return [14, 10, 18, 255];
  if (away >= radius + 15) return solid(LINE);
  if (away >= radius + 10) return solid(light > .5 ? [242, 203, 94] : light > -.4 ? [212, 156, 54] : [107, 61, 28]);
  if (away >= radius + 3) return solid(light > .5 ? [162, 106, 36] : light > -.6 ? [107, 61, 28] : [58, 28, 24]);
  if (away >= radius) return solid(LINE);
  if (away > radius - 7) return [0, 0, 0, 115];
  if (away > radius - 18) return [0, 0, 0, 51];
  return away > radius - 26 && away < radius - 22 && light > 1.47 ? [236, 236, 236, 128] : [0, 0, 0, 0];
}

/** Draws the ring once for each size and keeps it. */
export class SpyglassRing {
  private ring: { readonly radius: number; readonly canvas: HTMLCanvasElement } | null = null;
  /** `unit`: how many pixels of the screen one unit of the context has. */
  draw(context: CanvasRenderingContext2D, width: number, height: number, zoom: number, unit: number): void {
    const pixel = spyglassPixel(zoom), radius = Math.floor(spyglassRadius(width, height, zoom) / pixel), half = radius + SPYGLASS_RING + 1;
    const canvas = this.painted(radius, half), side = half * 2 * pixel, left = Math.round((width - side) / 2), top = Math.round((height - side) / 2);
    context.save();
    context.scale(1 / unit, 1 / unit);
    context.fillStyle = DARK;
    if (top > 0) { context.fillRect(0, 0, width, top); context.fillRect(0, top + side, width, height - top - side); }
    if (left > 0) { context.fillRect(0, 0, left, height); context.fillRect(left + side, 0, width - left - side, height); }
    context.imageSmoothingEnabled = false;
    if (canvas !== null) context.drawImage(canvas, left, top, side, side);
    context.restore();
  }
  private painted(radius: number, half: number): HTMLCanvasElement | null {
    if (this.ring?.radius === radius) return this.ring.canvas;
    const canvas = document.createElement('canvas'), side = canvas.width = canvas.height = half * 2, context = canvas.getContext('2d');
    if (context === null) return null;
    const image = context.createImageData(side, side);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) image.data.set(spyglassInk(x + .5 - half, y + .5 - half, radius), (y * side + x) * 4);
    context.putImageData(image, 0, 0);
    this.ring = { radius, canvas };
    return canvas;
  }
}

/** Everything near is dark, but one still feels one's own body. */
export function drawSpyglassHealth(context: CanvasRenderingContext2D, x: number, y: number, health: number, most: number): void {
  const width = 80, share = most <= 0 ? 0 : Math.max(0, Math.min(1, health / most));
  context.save();
  for (const [colour, inset] of [['#120810', 0], ['#9a6434', 1], ['#2a191c', 2]] as const) {
    context.fillStyle = colour; context.fillRect(x + inset, y + inset, width - inset * 2, 10 - inset * 2);
  }
  context.fillStyle = '#e43b44'; context.fillRect(x + 3, y + 3, Math.round((width - 6) * share), 4);
  context.fillStyle = '#f6757a'; context.fillRect(x + 3, y + 3, Math.round((width - 6) * share), 1);
  context.restore();
}

/** Along the tube in half pixels of the world: from, to, half its thickness, and its colours from the top down. */
const BRASS = ['#f2cb5e', '#d49c36', '#6b3d1c'] as const, LEATHER = ['#9a5a34', '#7a4228', '#4a2618'] as const;
const TUBE = [[0, 8, 2, BRASS], [8, 13, 3, BRASS], [13, 24, 4, LEATHER], [12, 15, 4, BRASS], [23, 27, 5, BRASS]] as const;
/** The glass at the eye of somebody who looks. (x, y) are the feet on the screen, `scale` screen pixels for one of the world. */
export function drawRaisedSpyglass(context: CanvasRenderingContext2D, x: number, y: number, scale: number, way: number): void {
  const facing = spyglassFacing(way), unit = scale / 2;
  const cell = (colour: string, left: number, top: number, width: number, height: number): void => {
    const x0 = Math.round(x + left * unit), y0 = Math.round(y + top * unit);
    context.fillStyle = colour;
    context.fillRect(x0, y0, Math.round(x + (left + width) * unit) - x0, Math.round(y + (top + height) * unit) - y0);
  };
  context.save();
  if (facing === 'down') {
    // From the front there is only the big lens.
    for (const [colour, rows] of [['#120810', [3, 5, 6, 6, 6, 6, 5, 3]], ['#d49c36', [0, 3, 5, 5, 5, 5, 3, 0]], ['#2c5a74', [0, 0, 3, 3, 3, 3, 0, 0]]] as const) {
      rows.forEach((half, row) => { if (half > 0) cell(colour, 2 - half, -40 + row, half * 2, 1); });
    }
    cell('#c9e6ee', 0, -38, 2, 1);
  } else {
    const part = (colour: string, from: number, to: number, low: number, high: number): void => {
      if (facing === 'up') cell(colour, 7 + low, -39 - to * .72, high - low, (to - from) * .72);
      else cell(colour, facing === 'left' ? -9 - to : 9 + from, -38 + low, to - from, high - low);
    };
    for (const [from, to, half] of TUBE) part('#120810', from - 1, to + 1, -half - 1, half + 1);
    for (const [from, to, half, colours] of TUBE) {
      part(colours[1], from, to, -half, half); part(colours[0], from, to, -half, -half + 1); part(colours[2], from, to, half - 1, half);
    }
  }
  context.restore();
}
