import type { RgbColor } from './lighting.js';
import type { PreparedCaster, ReceiverCoverageBounds, ReceiverCoverageChannels } from './receiver-coverage.js';

/** A moving body's ground shadow at native pixel resolution. RGB holds the
 * multiply factor that turns the already-lit ground into its shadowed value;
 * alpha is zero wherever the actor casts nothing. Offsets are whole pixels
 * from the rounded anchor, so the shape never re-samples while an actor walks. */
export interface ActorShadowStamp {
  anchorX: number; anchorY: number;
  offsetX: number; offsetY: number;
  width: number; height: number;
  /** Pooled storage; only the first width * height * 4 bytes are current. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** Changes whenever the current bytes change; drawers re-upload on change. */
  revision: number;
  /** True when no pixel darkens the ground, so upload and draw can be skipped. */
  empty?: boolean;
  /** Primary caster owner for stable pool matching across viewport entries/exits. */
  owner?: string | number;
  signature: unknown[];
}
export interface ActorShadowSky { readonly diffuse: RgbColor; readonly sun: RgbColor; readonly moon: RgbColor }
interface Box { left: number; top: number; right: number; bottom: number; items: PreparedCaster[] }
interface ContactParams {
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
}

const CONTACT_LOSS = 0.18;
let stampRevision = 0;

function casterBox(item: PreparedCaster, receiverHeight: number): Box | null {
  const { caster } = item;
  const x = Math.round(caster.worldX), y = Math.round(caster.worldY);
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const sun = item.sun, moon = item.moon;
  if (sun !== null) {
    left = Math.min(left, x + sun.left); top = Math.min(top, y + sun.top);
    right = Math.max(right, x + sun.left + sun.width); bottom = Math.max(bottom, y + sun.top + sun.height);
  }
  if (moon !== null) {
    left = Math.min(left, x + moon.left); top = Math.min(top, y + moon.top);
    right = Math.max(right, x + moon.left + moon.width); bottom = Math.max(bottom, y + moon.top + moon.height);
  }
  if (caster.contact && receiverHeight === caster.baseHeightSubunits) {
    const f = caster.footprint;
    const radiusX = (f.right - f.left) / 2 + 1, radiusY = (f.bottom - f.top) / 2 + 1;
    const centerX = x + (f.left + f.right) / 2, centerY = y + (f.top + f.bottom) / 2;
    left = Math.min(left, Math.floor(centerX - radiusX)); right = Math.max(right, Math.ceil(centerX + radiusX));
    top = Math.min(top, Math.floor(centerY - radiusY)); bottom = Math.max(bottom, Math.ceil(centerY + radiusY));
  }
  return left < right && top < bottom ? { left, top, right, bottom, items: [item] } : null;
}

/** Overlapping bodies share one stamp, so their shadows merge by maximum
 * coverage exactly like the static field instead of multiplying twice. */
function cluster(boxes: Box[]): Box[] {
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      if (a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom) continue;
      a.left = Math.min(a.left, b.left); a.top = Math.min(a.top, b.top);
      a.right = Math.max(a.right, b.right); a.bottom = Math.max(a.bottom, b.bottom);
      for (let k = 0; k < b.items.length; k++) a.items.push(b.items[k]!);
      boxes.splice(j, 1); merged = true; break;
    }
  }
  return boxes;
}

function sameSignature(stamp: ActorShadowStamp | undefined, signature: readonly unknown[]): boolean {
  if (stamp === undefined || stamp.signature.length !== signature.length) return false;
  for (let i = 0; i < signature.length; i++) if (!Object.is(stamp.signature[i], signature[i])) return false;
  return true;
}

function mixHash(hash: number, value: number): number {
  return Math.imul(hash ^ value, 16_777_619) >>> 0;
}

/** Resolve moving shadows against the retained static field. Each pixel is
 * the ratio between the maximum-light resolve with and without the actor, so
 * local light still fills an actor shadow and a body already inside a tree's
 * shadow does not darken it twice. `pool` is reused and returned trimmed. */
export function buildActorShadowStamps(input: {
  readonly casters: readonly PreparedCaster[];
  readonly receiverHeight: number;
  readonly bounds: ReceiverCoverageBounds;
  readonly coverage: ReceiverCoverageChannels;
  /** Plane local RGB, four bytes per coverage cell. */
  readonly local: Uint8ClampedArray;
  readonly sky: ActorShadowSky;
  /** See `moonBlueUnderLamps`; the ground under the stamp is lit with it. */
  readonly moonBlue?: Uint8Array | null;
  /** Anything else that changes the output bytes (field and RGB revisions). */
  readonly context: readonly unknown[];
  readonly pool: ActorShadowStamp[];
  /** When true, context encodes only the scene's standard field/local metadata,
   * enabling localized neighborhood hashing and translation-invariant open reuse. */
  readonly localizedContext?: boolean;
}): ActorShadowStamp[] {
  const { casters, receiverHeight, bounds, coverage, local, sky, pool, localizedContext = false, moonBlue = null } = input;
  const boxes: Box[] = [];
  const boundsLeft = bounds.left, boundsTop = bounds.top, boundsWidth = bounds.width, boundsHeight = bounds.height, step = bounds.step;
  const invStep = 1 / step;
  const planeLeft = Math.floor(boundsLeft), planeTop = Math.floor(boundsTop);
  const planeRight = Math.ceil(boundsLeft + boundsWidth * step), planeBottom = Math.ceil(boundsTop + boundsHeight * step);
  for (let i = 0; i < casters.length; i++) {
    const box = casterBox(casters[i]!, receiverHeight);
    if (box === null) continue;
    box.left = Math.max(box.left, planeLeft); box.top = Math.max(box.top, planeTop);
    box.right = Math.min(box.right, planeRight); box.bottom = Math.min(box.bottom, planeBottom);
    if (box.left < box.right && box.top < box.bottom) boxes.push(box);
  }
  const clusters = cluster(boxes);
  const diffR = sky.diffuse.r, diffG = sky.diffuse.g, diffB = sky.diffuse.b;
  const sunR = sky.sun.r, sunG = sky.sun.g, sunB = sky.sun.b;
  const moonR = sky.moon.r, moonG = sky.moon.g, moonB = sky.moon.b;
  const skySunActive = sunR > 0 || sunG > 0 || sunB > 0;
  const skyMoonActive = moonR > 0 || moonG > 0 || moonB > 0;
  const covSun = coverage.sun, covMoon = coverage.moon, covContact = coverage.contact;

  // Match pooled stamps by primary owner so an actor entering/leaving the plane
  // does not shift indices and invalidate every subsequent actor's surface.
  const previousCount = pool.length;
  const available: (ActorShadowStamp | undefined)[] = previousCount > 0 ? pool.slice() : [];
  const nextPool: ActorShadowStamp[] = new Array(clusters.length);

  for (let index = 0; index < clusters.length; index++) {
    const box = clusters[index]!, first = box.items[0]!.caster;
    const owner = first.owner;
    const anchorX = Math.round(first.worldX), anchorY = Math.round(first.worldY);
    const width = box.right - box.left, height = box.bottom - box.top;

    // Inspect the tiny coverage/local cell rectangle that bilinear sampling can
    // touch for this cluster. In open daylight all cells are zero, making the
    // stamp translation-invariant and eliminating redundant uploads and sampling.
    const fxMin = Math.max(0, Math.min(boundsWidth - 1, (box.left + 0.5 - boundsLeft) * invStep - 0.5));
    const fxMax = Math.max(0, Math.min(boundsWidth - 1, (box.right - 0.5 - boundsLeft) * invStep - 0.5));
    const fyMin = Math.max(0, Math.min(boundsHeight - 1, (box.top + 0.5 - boundsTop) * invStep - 0.5));
    const fyMax = Math.max(0, Math.min(boundsHeight - 1, (box.bottom - 0.5 - boundsTop) * invStep - 0.5));
    const cx0 = Math.floor(fxMin), cx1 = Math.min(boundsWidth - 1, Math.floor(fxMax) + 1);
    const cy0 = Math.floor(fyMin), cy1 = Math.min(boundsHeight - 1, Math.floor(fyMax) + 1);
    const minDiffR = diffR * (1 - CONTACT_LOSS);
    const minDiffG = diffG * (1 - CONTACT_LOSS);
    const minDiffB = diffB * (1 - CONTACT_LOSS);
    let hasStaticSun = false, hasStaticMoon = false, hasStaticContact = false, hasLocalLight = false;
    let localHashA = 2_166_136_261, localHashB = 0x9e37_79b9;
    let staticHashA = 2_166_136_261, staticHashB = 0x85eb_ca6b;
    for (let cy = cy0; cy <= cy1; cy++) {
      const row = cy * boundsWidth;
      const relY = cy - cy0;
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = row + cx;
        const relCell = (relY << 8) | (cx - cx0);
        const s = skySunActive ? covSun[cell]! : 0;
        const m = skyMoonActive ? covMoon[cell]! : 0;
        const c = covContact[cell]!;
        if (s !== 0) hasStaticSun = true;
        if (m !== 0) hasStaticMoon = true;
        if (c !== 0) hasStaticContact = true;
        const sc = s | (m << 8) | (c << 16);
        if (sc !== 0) {
          staticHashA = mixHash(staticHashA, (relCell << 1) ^ sc);
          staticHashB = Math.imul(staticHashB ^ (sc + relCell * 31), 0x27d4_eb2d) >>> 0;
        }
        const lo = cell * 4;
        const lr = local[lo]!, lg = local[lo + 1]!, lb = local[lo + 2]!;
        if ((lr | lg | lb) !== 0) {
          if (lr > minDiffR || lg > minDiffG || lb > minDiffB) hasLocalLight = true;
          const lrgb = lr | (lg << 8) | (lb << 16);
          localHashA = mixHash(localHashA, (relCell << 1) ^ lrgb);
          localHashB = Math.imul(localHashB ^ (lrgb + relCell * 31), 0x27d4_eb2d) >>> 0;
        }
      }
    }
    const hasStatic = hasStaticSun || hasStaticMoon || hasStaticContact;
    const uniformEmpty = !hasStatic && !hasLocalLight;

    const signature: unknown[] = [];
    if (uniformEmpty && localizedContext) {
      // Pure open-ground stamp: depends only on relative caster geometry, box
      // dimensions and sky RGB, not world translation or distant local flicker.
      signature.push(0, width, height, diffR, diffG, diffB, sunR, sunG, sunB, moonR, moonG, moonB);
    } else if (localizedContext) {
      // Relative phase to the sampled cell origin (cx0, cy0) stays invariant
      // across 64px camera window snaps when the underlying world cells match.
      const phaseX = box.left - (boundsLeft + cx0 * step);
      const phaseY = box.top - (boundsTop + cy0 * step);
      const edgeFlags = (cx0 === 0 ? 1 : 0) | (cx1 === boundsWidth - 1 ? 2 : 0)
        | (cy0 === 0 ? 4 : 0) | (cy1 === boundsHeight - 1 ? 8 : 0);
      signature.push(
        1, phaseX, phaseY, edgeFlags, width, height, step,
        diffR, diffG, diffB, sunR, sunG, sunB, moonR, moonG, moonB,
        hasStatic ? staticHashA : 0, hasStatic ? staticHashB : 0,
        hasLocalLight ? localHashA : 0, hasLocalLight ? localHashB : 0,
      );
    } else {
      signature.push(box.left, box.top, box.right, box.bottom, ...input.context);
    }
    for (let i = 0; i < box.items.length; i++) {
      const item = box.items[i]!, c = item.caster, f = c.footprint;
      const rx = Math.round(c.worldX), ry = Math.round(c.worldY);
      if (localizedContext) {
        signature.push(item.sun, item.moon, rx - box.left, ry - box.top, c.contact, c.baseHeightSubunits === receiverHeight,
          f.left, f.top, f.right, f.bottom);
      } else {
        signature.push(item.sun, item.moon, rx, ry, c.contact, c.baseHeightSubunits,
          f.left, f.top, f.right, f.bottom);
      }
    }

    let matchedSlot = -1;
    if (index < available.length && available[index] !== undefined && available[index]!.owner === owner) {
      matchedSlot = index;
    } else {
      for (let slot = 0; slot < available.length; slot++) {
        const candidate = available[slot];
        if (candidate !== undefined && candidate.owner === owner) { matchedSlot = slot; break; }
      }
    }
    let stamp: ActorShadowStamp | undefined;
    if (matchedSlot >= 0) {
      stamp = available[matchedSlot];
      available[matchedSlot] = undefined;
    } else {
      // Recycle any remaining pooled stamp slot (preferring same index if free).
      if (index < available.length && available[index] !== undefined) {
        stamp = available[index];
        available[index] = undefined;
      } else {
        for (let slot = 0; slot < available.length; slot++) {
          if (available[slot] !== undefined) {
            stamp = available[slot];
            available[slot] = undefined;
            break;
          }
        }
      }
    }
    const reuse = sameSignature(stamp, signature);
    if (stamp === undefined) {
      stamp = { anchorX: 0, anchorY: 0, offsetX: 0, offsetY: 0, width: 0, height: 0,
        pixels: new Uint8ClampedArray(width * height * 4), revision: 0, empty: false, owner, signature: [] };
    }
    // The drawn anchor follows the actor's interpolated feet, independently of
    // whether its pixel content needs to change.
    stamp.anchorX = first.worldX; stamp.anchorY = first.worldY;
    stamp.offsetX = box.left - anchorX; stamp.offsetY = box.top - anchorY;
    stamp.owner = owner;
    nextPool[index] = stamp;
    if (reuse) continue;

    if (stamp.pixels.length < width * height * 4) stamp.pixels = new Uint8ClampedArray(width * height * 4);
    stamp.width = width; stamp.height = height; stamp.signature = signature; stamp.revision = ++stampRevision;
    const pixels = stamp.pixels;
    const items = box.items;
    const itemCount = items.length;
    const contactParams: ContactParams[] = new Array(itemCount);
    for (let i = 0; i < itemCount; i++) {
      const c = items[i]!.caster, f = c.footprint;
      const rx = Math.round(c.worldX), ry = Math.round(c.worldY);
      contactParams[i] = {
        active: c.contact && receiverHeight === c.baseHeightSubunits,
        x: rx, y: ry,
        cx: rx + (f.left + f.right) / 2,
        cy: ry + (f.top + f.bottom) / 2,
        rx: Math.max(1, (f.right - f.left) / 2 + 1),
        ry: Math.max(1, (f.bottom - f.top) / 2 + 1),
      };
    }

    let anyDarkens = false;
    if (uniformEmpty) {
      const litR = Math.max(diffR, sunR, moonR);
      const litG = Math.max(diffG, sunG, moonG);
      const litB = Math.max(diffB, sunB, moonB);
      const single = itemCount === 1;
      const sItem = items[0]!, sSun = sItem.sun, sMoon = sItem.moon, sCp = contactParams[0]!;
      const sSunW = sSun !== null ? sSun.width : 0, sSunH = sSun !== null ? sSun.height : 0;
      const sSunOx = sSun !== null ? sCp.x + sSun.left : 0, sSunOy = sSun !== null ? sCp.y + sSun.top : 0;
      const sMoonW = sMoon !== null ? sMoon.width : 0, sMoonH = sMoon !== null ? sMoon.height : 0;
      const sMoonOx = sMoon !== null ? sCp.x + sMoon.left : 0, sMoonOy = sMoon !== null ? sCp.y + sMoon.top : 0;
      for (let py = 0; py < height; py++) {
        const worldY = box.top + py;
        const sampleY = worldY + 0.5;
        const outRow = py * width * 4;
        const sSunMy = worldY - sSunOy, sMoonMy = worldY - sMoonOy;
        const sSunRow = sSun !== null && sSunMy >= 0 && sSunMy < sSunH ? sSunMy * sSunW : -1;
        const sMoonRow = sMoon !== null && sMoonMy >= 0 && sMoonMy < sMoonH ? sMoonMy * sMoonW : -1;
        const sNy = sCp.active ? (sampleY - sCp.cy) / sCp.ry : 2;
        const sNy2 = sNy * sNy;
        for (let px = 0; px < width; px++) {
          const worldX = box.left + px, out = outRow + px * 4;
          let sunA = 0, moonA = 0, contactA = 0;
          if (single) {
            if (sSunRow >= 0) {
              const mx = worldX - sSunOx;
              if (mx >= 0 && mx < sSunW) sunA = sSun!.coverage[sSunRow + mx]!;
            }
            if (sMoonRow >= 0) {
              const mx = worldX - sMoonOx;
              if (mx >= 0 && mx < sMoonW) moonA = sMoon!.coverage[sMoonRow + mx]!;
            }
            if (sNy2 < 1) {
              const nx = (worldX + 0.5 - sCp.cx) / sCp.rx;
              if (nx * nx + sNy2 < 1) {
                const distance = Math.hypot(nx, sNy);
                if (distance < 1) contactA = Math.min(1, (1 - distance) / 0.4) * 255;
              }
            }
          } else {
            for (let i = 0; i < itemCount; i++) {
              const item = items[i]!, cp = contactParams[i]!;
              const sun = item.sun, moon = item.moon;
              if (sun !== null) {
                const mx = worldX - cp.x - sun.left, my = worldY - cp.y - sun.top;
                if (mx >= 0 && my >= 0 && mx < sun.width && my < sun.height) {
                  const v = sun.coverage[my * sun.width + mx]!;
                  if (v > sunA) sunA = v;
                }
              }
              if (moon !== null) {
                const mx = worldX - cp.x - moon.left, my = worldY - cp.y - moon.top;
                if (mx >= 0 && my >= 0 && mx < moon.width && my < moon.height) {
                  const v = moon.coverage[my * moon.width + mx]!;
                  if (v > moonA) moonA = v;
                }
              }
              if (cp.active) {
                const ny = (sampleY - cp.cy) / cp.ry;
                if (ny * ny < 1) {
                  const nx = (worldX + 0.5 - cp.cx) / cp.rx;
                  if (nx * nx + ny * ny < 1) {
                    const distance = Math.hypot(nx, ny);
                    if (distance < 1) {
                      const v = Math.min(1, (1 - distance) / 0.4) * 255;
                      if (v > contactA) contactA = v;
                    }
                  }
                }
              }
            }
          }
          pixels[out + 3] = 0;
          if (sunA === 0 && moonA === 0 && contactA === 0) continue;
          const shadowT = 1 - contactA / 255 * CONTACT_LOSS;
          const shadowSun = (1 - sunA / 255) * shadowT;
          const shadowMoon = (1 - moonA / 255) * shadowT;
          const shR = Math.max(diffR * shadowT, sunR * shadowSun, moonR * shadowMoon);
          const shG = Math.max(diffG * shadowT, sunG * shadowSun, moonG * shadowMoon);
          const shB = Math.max(diffB * shadowT, sunB * shadowSun, moonB * shadowMoon);
          const fR = litR <= 0 ? 255 : Math.round(Math.min(1, shR / litR) * 255);
          const fG = litG <= 0 ? 255 : Math.round(Math.min(1, shG / litG) * 255);
          const fB = litB <= 0 ? 255 : Math.round(Math.min(1, shB / litB) * 255);
          pixels[out] = fR; pixels[out + 1] = fG; pixels[out + 2] = fB;
          if (fR < 255 || fG < 255 || fB < 255) { pixels[out + 3] = 255; anyDarkens = true; }
        }
      }
    } else {
      const maxBx = boundsWidth - 1, maxBy = boundsHeight - 1;
      const single = itemCount === 1;
      const sItem = items[0]!, sSun = sItem.sun, sMoon = sItem.moon, sCp = contactParams[0]!;
      const sSunW = sSun !== null ? sSun.width : 0, sSunH = sSun !== null ? sSun.height : 0;
      const sSunOx = sSun !== null ? sCp.x + sSun.left : 0, sSunOy = sSun !== null ? sCp.y + sSun.top : 0;
      const sMoonW = sMoon !== null ? sMoon.width : 0, sMoonH = sMoon !== null ? sMoon.height : 0;
      const sMoonOx = sMoon !== null ? sCp.x + sMoon.left : 0, sMoonOy = sMoon !== null ? sCp.y + sMoon.top : 0;
      for (let py = 0; py < height; py++) {
        const worldY = box.top + py;
        const sampleY = worldY + 0.5;
        const fyRaw = (sampleY - boundsTop) * invStep - 0.5;
        const fy = fyRaw <= 0 ? 0 : fyRaw >= maxBy ? maxBy : fyRaw;
        const y0 = fy | 0, y1 = y0 < maxBy ? y0 + 1 : maxBy;
        const ty = fy - y0, ity = 1 - ty;
        const row0 = y0 * boundsWidth, row1 = y1 * boundsWidth;
        const outRow = py * width * 4;
        const sSunMy = worldY - sSunOy, sMoonMy = worldY - sMoonOy;
        const sSunRow = sSun !== null && sSunMy >= 0 && sSunMy < sSunH ? sSunMy * sSunW : -1;
        const sMoonRow = sMoon !== null && sMoonMy >= 0 && sMoonMy < sMoonH ? sMoonMy * sMoonW : -1;
        const sNy = sCp.active ? (sampleY - sCp.cy) / sCp.ry : 2;
        const sNy2 = sNy * sNy;
        for (let px = 0; px < width; px++) {
          const worldX = box.left + px, out = outRow + px * 4;
          let sunA = 0, moonA = 0, contactA = 0;
          if (single) {
            if (sSunRow >= 0) {
              const mx = worldX - sSunOx;
              if (mx >= 0 && mx < sSunW) sunA = sSun!.coverage[sSunRow + mx]!;
            }
            if (sMoonRow >= 0) {
              const mx = worldX - sMoonOx;
              if (mx >= 0 && mx < sMoonW) moonA = sMoon!.coverage[sMoonRow + mx]!;
            }
            if (sNy2 < 1) {
              const nx = (worldX + 0.5 - sCp.cx) / sCp.rx;
              if (nx * nx + sNy2 < 1) {
                const distance = Math.hypot(nx, sNy);
                if (distance < 1) contactA = Math.min(1, (1 - distance) / 0.4) * 255;
              }
            }
          } else {
            for (let i = 0; i < itemCount; i++) {
              const item = items[i]!, cp = contactParams[i]!;
              const sun = item.sun, moon = item.moon;
              if (sun !== null) {
                const mx = worldX - cp.x - sun.left, my = worldY - cp.y - sun.top;
                if (mx >= 0 && my >= 0 && mx < sun.width && my < sun.height) {
                  const v = sun.coverage[my * sun.width + mx]!;
                  if (v > sunA) sunA = v;
                }
              }
              if (moon !== null) {
                const mx = worldX - cp.x - moon.left, my = worldY - cp.y - moon.top;
                if (mx >= 0 && my >= 0 && mx < moon.width && my < moon.height) {
                  const v = moon.coverage[my * moon.width + mx]!;
                  if (v > moonA) moonA = v;
                }
              }
              if (cp.active) {
                const ny = (sampleY - cp.cy) / cp.ry;
                if (ny * ny < 1) {
                  const nx = (worldX + 0.5 - cp.cx) / cp.rx;
                  if (nx * nx + ny * ny < 1) {
                    const distance = Math.hypot(nx, ny);
                    if (distance < 1) {
                      const v = Math.min(1, (1 - distance) / 0.4) * 255;
                      if (v > contactA) contactA = v;
                    }
                  }
                }
              }
            }
          }
          pixels[out + 3] = 0;
          if (sunA === 0 && moonA === 0 && contactA === 0) continue;
          const fxRaw = (worldX + 0.5 - boundsLeft) * invStep - 0.5;
          const fx = fxRaw <= 0 ? 0 : fxRaw >= maxBx ? maxBx : fxRaw;
          const x0 = fx | 0, x1 = x0 < maxBx ? x0 + 1 : maxBx;
          const tx = fx - x0, itx = 1 - tx;
          const i00 = row0 + x0, i01 = row0 + x1, i10 = row1 + x0, i11 = row1 + x1;
          const sunS = hasStaticSun
            ? (covSun[i00]! * itx + covSun[i01]! * tx) * ity + (covSun[i10]! * itx + covSun[i11]! * tx) * ty
            : 0;
          const moonS = hasStaticMoon
            ? (covMoon[i00]! * itx + covMoon[i01]! * tx) * ity + (covMoon[i10]! * itx + covMoon[i11]! * tx) * ty
            : 0;
          const contactS = hasStaticContact
            ? (covContact[i00]! * itx + covContact[i01]! * tx) * ity + (covContact[i10]! * itx + covContact[i11]! * tx) * ty
            : 0;
          let localR = 0, localG = 0, localB = 0;
          if (hasLocalLight) {
            const l00 = i00 * 4, l01 = i01 * 4, l10 = i10 * 4, l11 = i11 * 4;
            localR = (local[l00]! * itx + local[l01]! * tx) * ity + (local[l10]! * itx + local[l11]! * tx) * ty;
            localG = (local[l00 + 1]! * itx + local[l01 + 1]! * tx) * ity + (local[l10 + 1]! * itx + local[l11 + 1]! * tx) * ty;
            localB = (local[l00 + 2]! * itx + local[l01 + 2]! * tx) * ity + (local[l10 + 2]! * itx + local[l11 + 2]! * tx) * ty;
          }
          const litT = 1 - contactS / 255 * CONTACT_LOSS;
          const shadowT = 1 - Math.max(contactS, contactA) / 255 * CONTACT_LOSS;
          const litSun = (1 - sunS / 255) * litT;
          const shadowSun = (1 - Math.max(sunS, sunA) / 255) * shadowT;
          const litMoon = (1 - moonS / 255) * litT;
          const shadowMoon = (1 - Math.max(moonS, moonA) / 255) * shadowT;
          const litR = Math.max(diffR * litT, sunR * litSun, moonR * litMoon, localR);
          const shR = Math.max(diffR * shadowT, sunR * shadowSun, moonR * shadowMoon, localR);
          const fR = litR <= 0 ? 255 : Math.round(Math.min(1, shR / litR) * 255);
          const litG = Math.max(diffG * litT, sunG * litSun, moonG * litMoon, localG);
          const shG = Math.max(diffG * shadowT, sunG * shadowSun, moonG * shadowMoon, localG);
          const fG = litG <= 0 ? 255 : Math.round(Math.min(1, shG / litG) * 255);
          const cap = moonBlue === null || !hasLocalLight ? 255 : moonBlue[Math.round(localR)]!;
          const litB = Math.max(Math.min(cap, Math.max(diffB * litT, sunB * litSun, moonB * litMoon)), localB);
          const shB = Math.max(Math.min(cap, Math.max(diffB * shadowT, sunB * shadowSun, moonB * shadowMoon)), localB);
          const fB = litB <= 0 ? 255 : Math.round(Math.min(1, shB / litB) * 255);
          pixels[out] = fR; pixels[out + 1] = fG; pixels[out + 2] = fB;
          if (fR < 255 || fG < 255 || fB < 255) { pixels[out + 3] = 255; anyDarkens = true; }
        }
      }
    }
    stamp.empty = !anyDarkens;
  }

  for (let i = 0; i < nextPool.length; i++) pool[i] = nextPool[i]!;
  pool.length = nextPool.length;
  return pool;
}
