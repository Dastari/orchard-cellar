import type { DirectionalCaster, DirectionalShadowMask } from './directional-shadows.js';

export interface PreparedCaster {
  caster: DirectionalCaster;
  sun: DirectionalShadowMask | null;
  moon: DirectionalShadowMask | null;
}
export interface ReceiverCoverageBounds {
  readonly left: number; readonly top: number; readonly width: number;
  readonly height: number; readonly receiverHeight: number; readonly step: number;
}
export interface ReceiverCoverageChannels {
  readonly sun: Uint8Array; readonly moon: Uint8Array; readonly contact: Uint8Array;
}
/** A part of the plane in texels, right and bottom not included. */
export interface ReceiverCoverageRect { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }
export function createReceiverCoverage(size: number): ReceiverCoverageChannels {
  return { sun: new Uint8Array(size), moon: new Uint8Array(size), contact: new Uint8Array(size) };
}
export function contactCoverage(caster: DirectionalCaster, x: number, y: number, height: number): number {
  if (!caster.contact || height !== caster.baseHeightSubunits) return 0;
  const f = caster.footprint;
  const centerX = caster.worldX + (f.left + f.right) / 2, centerY = caster.worldY + (f.top + f.bottom) / 2;
  const distance = Math.hypot((x - centerX) / Math.max(1, (f.right - f.left) / 2 + 1), (y - centerY) / Math.max(1, (f.bottom - f.top) / 2 + 1));
  return Math.max(0, Math.min(1, (1 - distance) / 0.4));
}
function evalIntegralRow(sums: Uint32Array, row0: number, row1: number, fy: number, ify: number, maskWidth: number, px: number): number {
  const cx = px <= 0 ? 0 : px >= maskWidth ? maskWidth : px;
  const x0 = cx | 0;
  const fx = cx - x0;
  if (fx === 0) {
    return fy === 0 ? sums[row0 + x0]! : sums[row0 + x0]! * ify + sums[row1 + x0]! * fy;
  }
  const x1 = x0 < maskWidth ? x0 + 1 : maskWidth;
  const ifx = 1 - fx;
  const topVal = sums[row0 + x0]! * ifx + sums[row0 + x1]! * fx;
  if (fy === 0) return topVal;
  return topVal * ify + (sums[row1 + x0]! * ifx + sums[row1 + x1]! * fx) * fy;
}
function blitMask(target: Uint8Array, caster: DirectionalCaster, mask: DirectionalShadowMask | null, bounds: ReceiverCoverageBounds, clip: ReceiverCoverageRect): void {
  if (mask === null) return;
  const { left, top, width, step } = bounds;
  const maskWidth = mask.width, maskHeight = mask.height;
  const originX = left - caster.worldX - mask.left;
  const originY = top - caster.worldY - mask.top;
  const minX = Math.max(clip.x0, Math.floor(-originX / step));
  const minY = Math.max(clip.y0, Math.floor(-originY / step));
  const maxX = Math.min(clip.x1, Math.ceil((maskWidth - originX) / step));
  const maxY = Math.min(clip.y1, Math.ceil((maskHeight - originY) / step));
  if (minX >= maxX || minY >= maxY) return;
  const sums = mask.integral, stride = maskWidth + 1;
  const denom = step * step * 255;
  if (Number.isInteger(originX) && Number.isInteger(originY) && Number.isInteger(step)) {
    for (let y = minY; y < maxY; y++) {
      const py0 = originY + y * step;
      const py1 = py0 + step;
      const cy0 = py0 <= 0 ? 0 : py0 >= maskHeight ? maskHeight : py0;
      const cy1 = py1 <= 0 ? 0 : py1 >= maskHeight ? maskHeight : py1;
      const row0 = cy0 * stride, row1 = cy1 * stride;
      const dstRow = y * width;
      for (let x = minX; x < maxX; x++) {
        const px0 = originX + x * step;
        const px1 = px0 + step;
        const cx0 = px0 <= 0 ? 0 : px0 >= maskWidth ? maskWidth : px0;
        const cx1 = px1 <= 0 ? 0 : px1 >= maskWidth ? maskWidth : px1;
        const area = sums[row1 + cx1]! - sums[row1 + cx0]! - sums[row0 + cx1]! + sums[row0 + cx0]!;
        if (area <= 0) continue;
        const raw = area / denom;
        const value = raw >= 1 ? 255 : Math.round(raw * 255);
        const index = dstRow + x;
        if (value > target[index]!) target[index] = value;
      }
    }
    return;
  }
  for (let y = minY; y < maxY; y++) {
    const py0 = originY + y * step;
    const py1 = py0 + step;
    const cy0 = py0 <= 0 ? 0 : py0 >= maskHeight ? maskHeight : py0;
    const cy1 = py1 <= 0 ? 0 : py1 >= maskHeight ? maskHeight : py1;
    const y0a = cy0 | 0, y1a = y0a < maskHeight ? y0a + 1 : maskHeight, fya = cy0 - y0a, ifya = 1 - fya;
    const y0b = cy1 | 0, y1b = y0b < maskHeight ? y0b + 1 : maskHeight, fyb = cy1 - y0b, ifyb = 1 - fyb;
    const r0a = y0a * stride, r1a = y1a * stride, r0b = y0b * stride, r1b = y1b * stride;
    const dstRow = y * width;
    let leftTop = evalIntegralRow(sums, r0a, r1a, fya, ifya, maskWidth, originX + minX * step);
    let leftBot = evalIntegralRow(sums, r0b, r1b, fyb, ifyb, maskWidth, originX + minX * step);
    for (let x = minX; x < maxX; x++) {
      const px1 = originX + (x + 1) * step;
      const rightTop = evalIntegralRow(sums, r0a, r1a, fya, ifya, maskWidth, px1);
      const rightBot = evalIntegralRow(sums, r0b, r1b, fyb, ifyb, maskWidth, px1);
      const area = rightBot - leftBot - rightTop + leftTop;
      leftTop = rightTop;
      leftBot = rightBot;
      if (area <= 0) continue;
      const raw = area / denom;
      const value = raw >= 1 ? 255 : Math.round(raw * 255);
      const index = dstRow + x;
      if (value > target[index]!) target[index] = value;
    }
  }
}
/** Blit only the supplied cohort; moving updates never touch the static arrays. Each texel comes out the same with any `clip` that has it. */
export function blitReceiverCoverage(target: ReceiverCoverageChannels, items: readonly PreparedCaster[], bounds: ReceiverCoverageBounds,
  clip: ReceiverCoverageRect = { x0: 0, y0: 0, x1: bounds.width, y1: bounds.height }): void {
  const { left, top, width, receiverHeight, step } = bounds;
  const sun = target.sun, moon = target.moon, contact = target.contact;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const caster = item.caster;
    if (item.sun !== null) blitMask(sun, caster, item.sun, bounds, clip);
    if (item.moon !== null) blitMask(moon, caster, item.moon, bounds, clip);
    if (!caster.contact || receiverHeight !== caster.baseHeightSubunits) continue;
    const f = caster.footprint;
    const minX = Math.max(clip.x0, Math.floor((caster.worldX + f.left - 1 - left) / step));
    const maxX = Math.min(clip.x1, Math.ceil((caster.worldX + f.right + 1 - left) / step));
    const minY = Math.max(clip.y0, Math.floor((caster.worldY + f.top - 1 - top) / step));
    const maxY = Math.min(clip.y1, Math.ceil((caster.worldY + f.bottom + 1 - top) / step));
    if (minX >= maxX || minY >= maxY) continue;
    const centerX = caster.worldX + (f.left + f.right) / 2;
    const centerY = caster.worldY + (f.top + f.bottom) / 2;
    const rx = Math.max(1, (f.right - f.left) / 2 + 1);
    const ry = Math.max(1, (f.bottom - f.top) / 2 + 1);
    for (let y = minY; y < maxY; y++) {
      const ny = (top + (y + 0.5) * step - centerY) / ry;
      const ny2 = ny * ny;
      if (ny2 >= 1) continue;
      const dstRow = y * width;
      for (let x = minX; x < maxX; x++) {
        const nx = (left + (x + 0.5) * step - centerX) / rx;
        if (nx * nx + ny2 >= 1) continue;
        const distance = Math.hypot(nx, ny);
        if (distance >= 1) continue;
        const raw = (1 - distance) / 0.4;
        const value = raw >= 1 ? 255 : Math.round(raw * 255);
        const index = dstRow + x;
        if (value > contact[index]!) contact[index] = value;
      }
    }
  }
}
