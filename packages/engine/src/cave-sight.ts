import type { PointLight } from './lighting.js';

/** A minimum level of sight, applied after all real lights, including cached
 * ones. Never replace a bright lamp or add a blue channel to its warm pool.
 * Dim light keeps its hue until it fades into the neutral light of the dark. */
export function caveSight(pixels: Uint8ClampedArray, width: number, height: number, cx: number, cy: number,
  radius: number, sight: PointLight, face?: Uint8Array | null): void {
  const left = Math.max(0, Math.floor(cx - radius)), top = Math.max(0, Math.floor(cy - radius));
  const right = Math.min(width, Math.ceil(cx + radius)), bottom = Math.min(height, Math.ceil(cy + radius));
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const d = Math.sqrt((x + .5 - cx) ** 2 + (y + .5 - cy) ** 2) / radius;
    if (d >= 1) continue;
    const floor = Math.round(sight.color.r * Math.min(1, (1 - d) * 1.5));
    const i = (y * width + x) * 4, r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
    const peak = Math.max(r, g, b);
    if (peak >= floor) continue;
    const tint = Math.max(0, Math.min(1, (peak - 36) / 44));
    const lift = floor - peak;
    const channel = (value: number) => value + lift * (1 - tint + tint * value / Math.max(1, peak));
    pixels[i] = channel(r);
    pixels[i + 1] = channel(g);
    pixels[i + 2] = channel(b);
    if (face) face[i / 4] = Math.max(face[i / 4]!, Math.round(pixels[i]! * .2126 + pixels[i + 1]! * .7152 + pixels[i + 2]! * .0722));
  }
}
