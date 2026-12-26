import type { CelestialSource } from './celestial-lighting.js';
import { LightingNumericKey } from './lighting-numeric-key.js';

export interface DirectionalCaster {
  readonly owner: string | number;
  readonly worldX: number;
  readonly worldY: number;
  readonly baseHeightSubunits: number;
  readonly heightSubunits: number;
  readonly footprint: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
  /** Frame-local clean body coverage. The foot is measured in that frame. */
  readonly silhouette?: { readonly width: number; readonly height: number; readonly opaque: Uint8Array; readonly anchorX: number; readonly anchorY: number };
  readonly contact: boolean;
}
export interface DirectionalShadowMask {
  readonly left: number; readonly top: number;
  readonly width: number; readonly height: number;
  readonly coverage: Uint8Array;
  /** Summed coverage supports constant-cost area sampling at any texel size. */
  readonly integral: Uint32Array;
}
export const directionalMaskBytes = (mask: DirectionalShadowMask | null): number => mask === null ? 0 : mask.coverage.byteLength + mask.integral.byteLength;
export const MAX_DIRECTIONAL_SHADOW_PIXELS = 192;
type Point = readonly [number, number];

/** Baked-shadow padding may extend below the visible trunk/feet. Ground the
 * caster on clean body coverage while leaving the artwork's draw anchor intact. */
export function groundedSpriteCaster(input: {
  readonly owner: string | number; readonly worldX: number; readonly worldY: number;
  readonly baseHeightSubunits: number; readonly pixelsPerHeightSubunit: number;
  readonly anchor: readonly [number, number];
  readonly mask: { readonly width: number; readonly height: number; readonly opaque: Uint8Array };
  readonly footprint: DirectionalCaster['footprint']; readonly contact: boolean;
}): DirectionalCaster | null {
  const last = input.mask.opaque.lastIndexOf(1);
  if (last < 0) return null;
  const bottom = Math.floor(last / input.mask.width) + 1;
  return { owner: input.owner, worldX: input.worldX, worldY: input.worldY + bottom - input.anchor[1],
    baseHeightSubunits: input.baseHeightSubunits, heightSubunits: Math.max(1, Math.round(bottom / input.pixelsPerHeightSubunit)),
    footprint: input.footprint, contact: input.contact,
    silhouette: { ...input.mask, anchorX: input.anchor[0], anchorY: bottom } };
}

/** Quantize geometry, not just its cache key, so identical keys are identical. */
export function directionalGeometryKey(source: CelestialSource): number | null {
  if (source.intensity <= 0 || source.altitude <= 0) return null;
  const heading = Math.round(Math.atan2(source.direction[1], source.direction[0]) * 180 / Math.PI);
  const altitude = Math.max(1, Math.round(source.altitude * 180 / Math.PI));
  return (heading + 180) * 181 + altitude;
}
export function directionalGeometry(source: CelestialSource) {
  const key = directionalGeometryKey(source);
  if (key === null) return null;
  const heading = Math.floor(key / 181) - 180, altitude = key % 181;
  const angle = heading * Math.PI / 180;
  return { key, x: -Math.cos(angle), y: -Math.sin(angle), tangent: Math.tan(altitude * Math.PI / 180) };
}

function fillPolygon(mask: DirectionalShadowMask, polygon: readonly Point[]): void {
  const minY = Math.max(mask.top, Math.floor(Math.min(...polygon.map((p) => p[1]))));
  const maxY = Math.min(mask.top + mask.height - 1, Math.ceil(Math.max(...polygon.map((p) => p[1]))));
  for (let y = minY; y <= maxY; y++) {
    const intersections: number[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]!, b = polygon[(i + 1) % polygon.length]!;
      if ((a[1] <= y + 0.5 && b[1] > y + 0.5) || (b[1] <= y + 0.5 && a[1] > y + 0.5)) {
        intersections.push(a[0] + (y + 0.5 - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
    }
    intersections.sort((a, b) => a - b);
    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const start = Math.max(mask.left, Math.ceil(intersections[i]! - 0.5));
      const end = Math.min(mask.left + mask.width - 1, Math.floor(intersections[i + 1]! - 0.5));
      if (end >= start) mask.coverage.fill(255, (y - mask.top) * mask.width + start - mask.left, (y - mask.top) * mask.width + end - mask.left + 1);
    }
  }
}

/** Convex volume footprint swept between its base and top projection. */
function convexHull(points: readonly Point[]): Point[] {
  const ordered = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (list: readonly Point[]) => {
    const result: Point[] = [];
    for (const point of list) {
      while (result.length > 1 && cross(result[result.length - 2]!, result[result.length - 1]!, point) <= 0) result.pop();
      result.push(point);
    }
    result.pop(); return result;
  };
  return [...half(ordered), ...half(ordered.reverse())];
}

/** Project onto one logical receiver height. Higher caps cannot receive a
 * lower caster's shadow. Camera and screen projection never enter this math. */
export function projectDirectionalCaster(caster: DirectionalCaster, source: CelestialSource, receiverHeightSubunits: number, pixelsPerHeightSubunit: number): DirectionalShadowMask | null {
  const geometry = directionalGeometry(source);
  const topHeight = caster.baseHeightSubunits + caster.heightSubunits;
  if (geometry === null || caster.heightSubunits <= 0 || receiverHeightSubunits >= topHeight) return null;
  const offset = (height: number) => Math.min(MAX_DIRECTIONAL_SHADOW_PIXELS, Math.max(0, height - receiverHeightSubunits) * pixelsPerHeightSubunit / geometry.tangent);
  const project = (x: number, y: number, height: number): Point => [x + geometry.x * offset(height), y + geometry.y * offset(height)];
  const polygons: Point[][] = [];
  const body = caster.silhouette;
  if (body === undefined) {
    const f = caster.footprint;
    const corners: Point[] = [[f.left, f.top], [f.right, f.top], [f.right, f.bottom], [f.left, f.bottom]];
    polygons.push(convexHull(corners.flatMap(([x, y]) => [project(x, y, Math.max(receiverHeightSubunits, caster.baseHeightSubunits)), project(x, y, topHeight)])));
  } else {
    // A billboard body is a vertical ribbon with a one-pixel ground thickness.
    // Swept row spans preserve transparent gaps and avoid stretched pixel holes.
    const bodyHeight = Math.max(1, body.anchorY);
    for (let y = 0; y < Math.min(body.height, body.anchorY); y++) {
      const high = caster.baseHeightSubunits + (body.anchorY - y) / bodyHeight * caster.heightSubunits;
      const low = Math.max(receiverHeightSubunits, caster.baseHeightSubunits + (body.anchorY - y - 1) / bodyHeight * caster.heightSubunits);
      if (high <= receiverHeightSubunits) continue;
      for (let x = 0; x < body.width;) {
        if (!body.opaque[y * body.width + x]) { x++; continue; }
        const start = x;
        while (x < body.width && body.opaque[y * body.width + x]) x++;
        const left = start - body.anchorX, right = x - body.anchorX;
        polygons.push(convexHull([
          project(left, -0.5, high), project(right, -0.5, high),
          project(left, 0.5, high), project(right, 0.5, high),
          project(left, -0.5, low), project(right, -0.5, low),
          project(left, 0.5, low), project(right, 0.5, low),
        ]));
      }
    }
  }
  if (polygons.length === 0) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const polygon of polygons) for (const [x, y] of polygon) {
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  left = Math.floor(left) - 2; top = Math.floor(top) - 2;
  const width = Math.max(1, Math.ceil(right) + 2 - left), height = Math.max(1, Math.ceil(bottom) + 2 - top);
  if (width * height > 1024 * 1024) throw new Error('directional_caster_mask_too_large');
  const mask = { left, top, width, height, coverage: new Uint8Array(width * height), integral: new Uint32Array((width + 1) * (height + 1)) };
  for (const polygon of polygons) fillPolygon(mask, polygon);
  const firm = mask.coverage.slice(), horizontal = new Uint8Array(width * height);
  // Small separable tent filter, built once with the geometry. Keep the origin
  // firm and gradually soften toward the tip; no per-frame Canvas blur pass.
  const weights = [1, 2, 3, 2, 1];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -2; k <= 2; k++) if (x + k >= 0 && x + k < width) sum += firm[y * width + x + k]! * weights[k + 2]!;
    horizontal[y * width + x] = Math.round(sum / 9);
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -2; k <= 2; k++) if (y + k >= 0 && y + k < height) sum += horizontal[(y + k) * width + x]! * weights[k + 2]!;
    const blend = Math.min(1, Math.max(0, (Math.hypot(left + x + 0.5, top + y + 0.5) - 2) / 8));
    const index = y * width + x;
    mask.coverage[index] = Math.round(firm[index]! * (1 - blend) + sum / 9 * blend);
  }
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += mask.coverage[y * width + x]!;
      mask.integral[(y + 1) * (width + 1) + x + 1] = row + mask.integral[y * (width + 1) + x + 1]!;
    }
  }
  return mask;
}

/** A castle or a dense town shows several hundred outlines at once, each on every level of its ground. What the last
 * sweeps asked for may take this many budgets; older shapes make room as soon as one budget is full. The gate of the
 * castle in the low sun of a winter afternoon needs 49 to 54 MB, on a large screen. */
export const ACTIVE_MASK_BUDGETS = 7;
/** Two sweeps over a crowded view: its casters, for sun and moon, on every level. */
const RECENT_GETS = 16_384;
const MAX_KNOWN_OUTLINES = 4096;

/** Geometry cache is independent of camera, source intensity, and world foot.
 * Moving instances reuse the same local mask and translate it at sampling. */
export class DirectionalShadowCache {
  private readonly entries = new Map<number, { readonly signature: readonly number[]; readonly mask: DirectionalShadowMask | null; used: number }[]>();
  private readonly signature = new LightingNumericKey();
  private entryCount = 0;
  private identities = new WeakMap<object, number>();
  private identitySequence = 0;
  /** Pieces of a wall and storeys of a house are many pictures with few outlines: equal ones share an identity. */
  private readonly outlines = new Map<number, { readonly body: NonNullable<DirectionalCaster['silhouette']>; readonly id: number }[]>();
  private outlineCount = 0;
  private gets = 0;
  private bytesValue = 0;
  builds = 0;
  constructor(readonly budgetBytes = 8 * 1024 * 1024) {}
  get bytes(): number { return this.bytesValue; }
  private outline(body: NonNullable<DirectionalCaster['silhouette']>): number {
    const known = this.identities.get(body.opaque); if (known !== undefined) return known;
    let hash = body.width; for (let i = 0; i < body.opaque.length; i++) hash = Math.imul(hash ^ body.opaque[i]!, 16777619) >>> 0;
    if (this.outlineCount >= MAX_KNOWN_OUTLINES) { this.outlines.clear(); this.outlineCount = 0; }
    const bucket = this.outlines.get(hash);
    const same = bucket?.find((other) => other.body.width === body.width && other.body.opaque.length === body.opaque.length
      && other.body.opaque.every((value, i) => value === body.opaque[i]));
    const id = same?.id ?? ++this.identitySequence;
    if (same === undefined) { this.outlineCount++; if (bucket === undefined) this.outlines.set(hash, [{ body, id }]); else bucket.push({ body, id }); }
    this.identities.set(body.opaque, id);
    return id;
  }
  get(caster: DirectionalCaster, source: CelestialSource, height: number, pixelsPerHeightSubunit: number): DirectionalShadowMask | null {
    const geometry = directionalGeometryKey(source);
    if (geometry === null) return null;
    const body = caster.silhouette;
    this.gets++;
    const key = this.signature.reset().add(body === undefined ? 0 : this.outline(body)).add(body?.width ?? 0).add(body?.height ?? 0)
      .add(body?.anchorX ?? 0).add(body?.anchorY ?? 0).add(caster.heightSubunits)
      .add(height - caster.baseHeightSubunits).add(pixelsPerHeightSubunit).add(geometry);
    // Only a caster without a drawn body is projected from its footprint.
    if (body === undefined) { const f = caster.footprint; key.add(f.left).add(f.top).add(f.right).add(f.bottom); }
    const bucket = this.entries.get(key.hash);
    if (bucket !== undefined) for (const entry of bucket) if (key.matches(entry.signature)) {
      this.entries.delete(key.hash); this.entries.set(key.hash, bucket); entry.used = this.gets; return entry.mask;
    }
    const mask = projectDirectionalCaster(caster, source, height, pixelsPerHeightSubunit);
    const bytes = directionalMaskBytes(mask);
    if (bytes > this.budgetBytes) throw new Error('directional_shadow_budget_exceeded');
    while (this.bytesValue + bytes > this.budgetBytes || this.entryCount >= 4096) {
      const key = this.entries.keys().next().value;
      if (key === undefined) break;
      const recent = this.gets - Math.max(...this.entries.get(key)!.map(({ used }) => used)) < RECENT_GETS;
      if (recent && this.entryCount < 4096 && this.bytesValue + bytes <= this.budgetBytes * ACTIVE_MASK_BUDGETS) break;
      for (const entry of this.entries.get(key)!) { this.bytesValue -= directionalMaskBytes(entry.mask); this.entryCount--; }
      this.entries.delete(key);
    }
    const entry = { signature: key.copy(), mask, used: this.gets };
    const current = this.entries.get(key.hash);
    if (current === undefined) this.entries.set(key.hash, [entry]); else current.push(entry);
    this.entryCount++; this.bytesValue += bytes; this.builds++;
    return mask;
  }
  reset(): void { this.entries.clear(); this.entryCount = 0; this.identities = new WeakMap(); this.outlines.clear(); this.outlineCount = 0; this.gets = 0; this.identitySequence = 0; this.bytesValue = 0; this.builds = 0; }
}

function maskIntegralAt(sums: Uint32Array, width: number, height: number, stride: number, px: number, py: number): number {
  const cx = px <= 0 ? 0 : px >= width ? width : px;
  const cy = py <= 0 ? 0 : py >= height ? height : py;
  const x0 = cx | 0, y0 = cy | 0;
  const fx = cx - x0, fy = cy - y0;
  const row0 = y0 * stride;
  if (fx === 0 && fy === 0) return sums[row0 + x0]!;
  const x1 = x0 < width ? x0 + 1 : width;
  if (fy === 0) return sums[row0 + x0]! * (1 - fx) + sums[row0 + x1]! * fx;
  const y1 = y0 < height ? y0 + 1 : height;
  const row1 = y1 * stride;
  if (fx === 0) return sums[row0 + x0]! * (1 - fy) + sums[row1 + x0]! * fy;
  const ifx = 1 - fx;
  return (sums[row0 + x0]! * ifx + sums[row0 + x1]! * fx) * (1 - fy)
    + (sums[row1 + x0]! * ifx + sums[row1 + x1]! * fx) * fy;
}

export function sampleDirectionalMask(mask: DirectionalShadowMask | null, caster: DirectionalCaster, x: number, y: number, sampleSize = 1): number {
  if (mask === null) return 0;
  const localX = x - caster.worldX - mask.left, localY = y - caster.worldY - mask.top;
  const half = sampleSize / 2;
  const width = mask.width, height = mask.height;
  const rx0 = localX - half, ry0 = localY - half, rx1 = localX + half, ry1 = localY + half;
  if (rx1 <= 0 || ry1 <= 0 || rx0 >= width || ry0 >= height) return 0;
  // Bilinear evaluation of the prefix integral is the exact area integral of
  // piecewise-constant mask pixels, including fractional caster translation.
  const sums = mask.integral, stride = width + 1;
  const area = maskIntegralAt(sums, width, height, stride, rx1, ry1)
    - maskIntegralAt(sums, width, height, stride, rx0, ry1)
    - maskIntegralAt(sums, width, height, stride, rx1, ry0)
    + maskIntegralAt(sums, width, height, stride, rx0, ry0);
  return Math.max(0, Math.min(1, area / (sampleSize * sampleSize * 255)));
}
