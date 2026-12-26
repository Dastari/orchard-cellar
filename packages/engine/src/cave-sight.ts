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
    const luma = r * .2126 + g * .7152 + b * .0722;
    // The cool grey floor reflects less red than white. Leave a little
    // headroom for the warm torch colour after multiplying by that floor.
    const minimum = Math.ceil(floor * (1 + .12 * Math.max(0, Math.min(1, (r - b) / 80))));
    if (face) face[i / 4] = Math.max(face[i / 4]!, minimum);
    if (luma >= minimum) continue;
    // Stretch the light at its original hue. When a channel is already
    // saturated, fill the remaining gap from the other channels.
    const tint = Math.max(0, Math.min(1, (peak - 36) / 44));
    const gain = Math.min(255 / Math.max(1, peak), 1 + tint * (minimum - luma) / Math.max(1, luma));
    const raised = luma * gain;
    const fill = Math.max(0, (minimum - raised) / (255 - raised));
    for (let j = i; j < i + 3; j++) {
      const value = pixels[j]! * gain;
      pixels[j] = Math.ceil(value + fill * (255 - value));
    }
  }
}
