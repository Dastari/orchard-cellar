import type { PointLight } from './lighting.js';
import { markCanvasRevision, webglWorldBackend } from './webgl/hooks.js';

/**
 * Light worked out beforehand for a whole place, one colour for each texel of the lightmap. Lamps of the world never add up:
 * the brightest one wins. A planned room is lit like its picture, where the light of many small lamps does add up, so its
 * lamps arrive as one field. Torches and spells still compete with it as with any other light.
 */
export const LIGHT_FIELD_TEXEL = 4;
export interface LightField {
  readonly id: number;
  /** World pixels of its first texel, whole texels from the corner of the world. */
  readonly left: number; readonly top: number;
  readonly width: number; readonly height: number;
  /** Red, green, blue and 255 for each texel. */
  readonly pixels: Uint8ClampedArray;
  /** How far the light goes above full, as a share of 255 for each colour; null when it nowhere does. */
  readonly over: Uint8ClampedArray | null;
}
/** Close to a lamp things are a little brighter than drawn, up to this much. */
const BRIGHTEST = [1.25, 1.2, 1.25] as const;
let fields = 0;
export function lightField(left: number, top: number, width: number, height: number, light: (x: number, y: number) => readonly [number, number, number]): LightField {
  const pixels = new Uint8ClampedArray(width * height * 4), over = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const colour = light(left + (i + .5) * LIGHT_FIELD_TEXEL, top + (j + .5) * LIGHT_FIELD_TEXEL), at = (j * width + i) * 4;
    for (let channel = 0; channel < 3; channel++) {
      pixels[at + channel] = colour[channel]! * 255; over[at + channel] = (Math.min(BRIGHTEST[channel]!, colour[channel]!) - 1) * 255;
    }
    pixels[at + 3] = over[at + 3] = 255;
  }
  return { id: ++fields, left, top, width, height, pixels, over: over.some((value, i) => i % 4 !== 3 && value > 0) ? over : null };
}
/** Lays a field into a window of the lightmap that starts at `originX, originY` texels; the brighter value stays. It shines on every side of a thing. */
export function mergeLightField({ left, top, width: wide, height: high, pixels: from }: LightField, originX: number, originY: number, width: number, height: number,
  pixels: Uint8ClampedArray, faceLuma: Uint8Array | null, faceRgb: Uint8ClampedArray | null): void {
  const dx = originX - left / LIGHT_FIELD_TEXEL, dy = originY - top / LIGHT_FIELD_TEXEL;
  for (let y = Math.max(0, -dy); y < Math.min(height, high - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(width, wide - dx); x++) {
    const at = (y * width + x) * 4, source = ((y + dy) * wide + x + dx) * 4;
    for (let channel = 0; channel < 3; channel++) {
      const value = from[source + channel]!;
      if (value > pixels[at + channel]!) pixels[at + channel] = value;
      if (faceRgb !== null && value > faceRgb[at + channel]!) faceRgb[at + channel] = value;
    }
    if (faceLuma !== null) faceLuma[y * width + x] = Math.max(faceLuma[y * width + x]!, Math.round(from[source]! * .2126 + from[source + 1]! * .7152 + from[source + 2]! * .0722));
  }
}
const surfaces = new WeakMap<Uint8ClampedArray, HTMLCanvasElement>();
function surfaceOf({ width, height }: LightField, pixels: Uint8ClampedArray, value: (byte: number) => number = byte => byte): HTMLCanvasElement | null {
  let canvas = surfaces.get(pixels);
  if (canvas === undefined) {
    canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    if (context === null) return null;
    const image = context.createImageData(width, height);
    for (let i = 0; i < pixels.length; i++) image.data[i] = i % 4 === 3 ? 255 : value(pixels[i]!);
    context.putImageData(image, 0, 0); markCanvasRevision(canvas); surfaces.set(pixels, canvas);
  }
  return canvas;
}
/** The field as a picture, one pixel for each texel. */
export const lightFieldSurface = (field: LightField): HTMLCanvasElement | null => surfaceOf(field, field.pixels);

/**
 * The part of the light above full, laid over the finished world: multiplying by a lightmap can only darken. A canvas divides by
 * one minus the picture ('color-dodge'), the graphics card multiplies by one plus it, so each gets the numbers that come out the same.
 */
export function shineLightFields(context: CanvasRenderingContext2D, lights: readonly PointLight[], cameraX: number, cameraY: number, scale: number): void {
  for (const { field } of lights) {
    if (field === undefined || field.over === null) continue;
    const picture = webglWorldBackend(context) === undefined ? surfaceOf(field, field.over, byte => 255 - 255 / (1 + byte / 255)) : surfaceOf(field, field.over);
    if (picture === null) continue;
    context.save();
    context.globalCompositeOperation = 'color-dodge'; context.globalAlpha = 1; context.imageSmoothingEnabled = true;
    context.drawImage(picture, (field.left - cameraX) * scale, (field.top - cameraY) * scale, field.width * LIGHT_FIELD_TEXEL * scale, field.height * LIGHT_FIELD_TEXEL * scale);
    context.restore();
  }
}
