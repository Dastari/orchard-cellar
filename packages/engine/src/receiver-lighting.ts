import { renderOperationCounters } from '@orchard/ui';
import { buildActorShadowStamps, type ActorShadowStamp } from './actor-shadow-stamps.js';
import { maximumLight, type CelestialLighting, type CelestialSource } from './celestial-lighting.js';
import { ACTIVE_MASK_BUDGETS, directionalGeometryKey, directionalMaskBytes, DirectionalShadowCache, sampleDirectionalMask, type DirectionalCaster, type DirectionalShadowMask } from './directional-shadows.js';
import type { RgbColor } from './lighting.js';
import type { LightingReceiver, LightingReceiverClass, ReceiverLightContributions } from './lighting-types.js';
import { LightingIdentities, LightingNumericKey } from './lighting-numeric-key.js';
import { blitReceiverCoverage, contactCoverage, createReceiverCoverage, type PreparedCaster, type ReceiverCoverageBounds, type ReceiverCoverageChannels, type ReceiverCoverageRect } from './receiver-coverage.js';
import { casterChanges } from './static-casters.js';

const BLACK: RgbColor = { r: 0, g: 0, b: 0 };
const scale = (color: RgbColor, value: number): RgbColor => ({ r: Math.round(color.r * value), g: Math.round(color.g * value), b: Math.round(color.b * value) });
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const faceGate = (south: number, receiver: LightingReceiverClass) => receiver === 'south' ? clamp((south + 0.35) / 0.7) : 1;

const unseen = ({ illumination: { r, g, b } }: CelestialSource, sky: RgbColor): boolean => r <= sky.r && g <= sky.g && b <= sky.b;
const gone = (source: CelestialSource): CelestialSource => ({ ...source, altitude: 0, intensity: 0, illumination: BLACK });
/** Every receiver takes the brightest of sky, sun and moon in each colour, and all that weakens the sky weakens them too. So a sun or moon that is nowhere
 * brighter than the sky changes no pixel, and neither do its shadows: the moon of the day. Without it their shapes are not made; they took as much memory as those of the sun. */
export function withoutUnseen(sky: CelestialLighting): CelestialLighting {
  const sun = sky.sun.intensity > 0 && unseen(sky.sun, sky.diffuse), moon = sky.moon.intensity > 0 && unseen(sky.moon, sky.diffuse);
  return sun || moon ? { ...sky, sun: sun ? gone(sky.sun) : sky.sun, moon: moon ? gone(sky.moon) : sky.moon } : sky;
}
/** Each shadow gates only its own light. Local light can fill a moon shadow;
 * warm and cool face contributions remain RGB through the final max resolve. */
export function resolveReceiverLight(sky: CelestialLighting, receiver: LightingReceiverClass, sunVisibility: number, moonVisibility: number, local: RgbColor = BLACK, contact = 0): ReceiverLightContributions {
  const contactTransmission = 1 - clamp(contact) * 0.18;
  const diffuse = scale(sky.diffuse, contactTransmission);
  const sun = scale(sky.sun.illumination, clamp(sunVisibility) * faceGate(sky.sun.direction[1], receiver) * contactTransmission);
  const moon = scale(sky.moon.illumination, clamp(moonVisibility) * faceGate(sky.moon.direction[1], receiver) * contactTransmission);
  return { diffuse, sun, moon, local, combined: maximumLight(diffuse, sun, moon, local) };
}

export interface ReceiverLightRaster {
  readonly left: number; readonly top: number;
  readonly width: number; readonly height: number; readonly step: number;
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  /** Local RGB per cell, resampled only when the caller's local revision changes. */
  readonly local: Uint8ClampedArray<ArrayBuffer>;
  /** Changes only when RGB bytes are merged; uploaders retain ImageData. */
  revision: number;
  /** Scene-unique version of the local bytes, for consumers that derive from it. */
  localVersion: number;
}

/** Sun-angle changes are prepared across frames, then crossfaded in steps.
 * Omit it (review tools, tests) to adopt every new angle immediately. */
export interface GeometryTransition {
  /** Main-thread time spent per frame projecting the next angle's masks. */
  readonly budgetMs: number;
  /** The shortest fade. While the sun is on its way a fade lasts until its next degree is due. */
  readonly fadeMs: number;
  /** Each step is one static coverage blend and one RGB merge. */
  readonly fadeSteps: number;
  readonly clock: () => number;
}
export const GAMEPLAY_GEOMETRY_TRANSITION: GeometryTransition = { budgetMs: 1, fadeMs: 600, fadeSteps: 16, clock: () => performance.now() };

interface CoveragePlane extends ReceiverCoverageBounds {
  readonly signature: readonly number[];
  /** Pure static coverage for the displayed geometry. */
  target: ReceiverCoverageChannels;
  targetGeneration: number;
  /** The next angle's static coverage, blitted in the background. */
  next: ReceiverCoverageChannels | null;
  nextJob: number;
  /** Displayed static coverage: target, or from/blend during a geometry fade. */
  fixed: ReceiverCoverageChannels;
  from: ReceiverCoverageChannels | null;
  blend: ReceiverCoverageChannels | null;
  fadeId: number;
  shownStep: number;
  /** Scene-unique; changes exactly when the displayed bytes change. */
  fixedVersion: number;
  readonly spare: ReceiverCoverageChannels[];
  usedFrame: number;
  bytes: number;
  /** The last changes of the displayed bytes that touched only a part of them. */
  readonly changes: CoverageChange[];
  /** The plane of an earlier camera window most of this one was copied from. */
  origin: { readonly plane: CoveragePlane; readonly version: number; readonly ownVersion: number; readonly dx: number; readonly dy: number } | null;
}
interface CoverageChange { readonly before: number; readonly after: number; readonly rects: readonly ReceiverCoverageRect[] }
const CHANGES = 16;
/** Rows that are looked at together when a fade step is compared with the one before. */
const BAND = 8;
const CHANNELS = ['sun', 'moon', 'contact'] as const;
/** A sun or moon this close to where it was, in degrees, is on its way; anything else is another hour. */
const NEAR_ANGLE = 4;
function nearSource(a: number, b: number): boolean {
  if (a === b) return true;
  const low = a % 181, high = b % 181;
  if (a === 0 || b === 0) return Math.max(low, high) <= NEAR_ANGLE;
  const turn = Math.abs(Math.floor(a / 181) - Math.floor(b / 181));
  return Math.abs(low - high) <= NEAR_ANGLE && Math.min(turn, 360 - turn) <= NEAR_ANGLE;
}
const nearGeometry = (a: number, b: number): boolean => nearSource(Math.floor(a / 131072), Math.floor(b / 131072)) && nearSource(a % 131072, b % 131072);
/** The land around all shadows of a caster on one height. */
function shadowRect({ worldX: x, worldY: y, footprint: f, contact, baseHeightSubunits }: DirectionalCaster, sun: DirectionalShadowMask | null, moon: DirectionalShadowMask | null, height: number): ReceiverCoverageRect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (contact && height === baseHeightSubunits) { x0 = x + f.left - 1; y0 = y + f.top - 1; x1 = x + f.right + 1; y1 = y + f.bottom + 1; }
  if (sun !== null) { x0 = Math.min(x0, x + sun.left); y0 = Math.min(y0, y + sun.top); x1 = Math.max(x1, x + sun.left + sun.width); y1 = Math.max(y1, y + sun.top + sun.height); }
  if (moon !== null) { x0 = Math.min(x0, x + moon.left); y0 = Math.min(y0, y + moon.top); x1 = Math.max(x1, x + moon.left + moon.width); y1 = Math.max(y1, y + moon.top + moon.height); }
  return { x0, y0, x1, y1 };
}
/** One rectangle in place of two that touch each other. */
function join(rects: readonly ReceiverCoverageRect[]): readonly ReceiverCoverageRect[] {
  const joined: ReceiverCoverageRect[] = [];
  for (let rect of rects) {
    for (let i = joined.length - 1; i >= 0; i--) {
      const other = joined[i]!;
      if (other.x0 > rect.x1 || rect.x0 > other.x1 || other.y0 > rect.y1 || rect.y0 > other.y1) continue;
      rect = { x0: Math.min(rect.x0, other.x0), y0: Math.min(rect.y0, other.y0), x1: Math.max(rect.x1, other.x1), y1: Math.max(rect.y1, other.y1) };
      joined.splice(i, 1); i = joined.length;
    }
    joined.push(rect);
  }
  return joined;
}
/** What of a plane is not in a plane that lies dx, dy texels further left and up. */
function uncovered(width: number, height: number, dx: number, dy: number): readonly ReceiverCoverageRect[] {
  const x0 = Math.max(0, -dx), x1 = Math.min(width, width - dx), y0 = Math.max(0, -dy), y1 = Math.min(height, height - dy);
  return [{ x0: 0, y0: 0, x1: width, y1: y0 }, { x0: 0, y0: y1, x1: width, y1: height }, { x0: 0, y0, x1: x0, y1 }, { x0: x1, y0, x1: width, y1 }]
    .filter((rect) => rect.x0 < rect.x1 && rect.y0 < rect.y1);
}
/** Copies what two windows share, with this many values a texel. */
function carryOver(to: Uint8Array | Uint8ClampedArray, from: Uint8Array | Uint8ClampedArray, width: number, height: number, dx: number, dy: number, size: number): void {
  const x0 = Math.max(0, -dx), x1 = Math.min(width, width - dx), y1 = Math.min(height, height - dy);
  for (let y = Math.max(0, -dy); y < y1; y++) {
    const row = ((y + dy) * width + dx) * size;
    to.set(from.subarray(row + x0 * size, row + x1 * size), (y * width + x0) * size);
  }
}
/** Counts the levels that give way because the shadows of a view need more than they may take, and says so when it happens more than once a second:
 * then somebody has built higher or more crowded than the budget was measured for (wiki: Roadmap/Shadows on Phones). */
export class LevelsGivenWay {
  private since = -Infinity;
  private inSecond = 0;
  private said = -Infinity;
  constructor(private readonly clock: () => number = () => performance.now(),
    private readonly say: () => void = () => console.warn('Shadow levels give way more than once a second: this view needs more than the budget of its shadows')) {}
  note(): void {
    renderOperationCounters.shadowLevelsGivenWay++;
    const now = this.clock();
    if (now - this.since >= 1_000) { this.since = now; this.inSecond = 0; }
    if (++this.inSecond > 1 && now - this.said >= 60_000) { this.said = now; this.say(); }
  }
}
interface PreparedPlane {
  readonly fixed: PreparedCaster[]; readonly moving: PreparedCaster[];
  uprightRows?: Map<number, PreparedCaster[]> | null;
  omittedShadows?: boolean;
  movingRevision: number;
}

/** Local light for a plane: one colour per texel, or a direct bulk writer. */
export type LocalLightSource = ((x: number, y: number) => RgbColor) | {
  write(pixels: Uint8ClampedArray): void;
};

const ROW_HEIGHT = 32;
const EMPTY_ROW: readonly PreparedCaster[] = [];

// Upright receivers sample one pixel and have no contact term. Index the
// union of both projected masks with a pixel of padding for fractional feet.
// The rows retire with their prepared height on a sky angle or static swap.
function uprightRows(casters: readonly PreparedCaster[]): Map<number, PreparedCaster[]> | null {
  const rows = new Map<number, PreparedCaster[]>();
  for (const item of casters) {
    const { sun, moon, caster } = item;
    if (!sun && !moon) continue;
    const top = Math.min(sun?.top ?? Infinity, moon?.top ?? Infinity);
    const bottom = Math.max(sun ? sun.top + sun.height : -Infinity, moon ? moon.top + moon.height : -Infinity);
    const first = Math.floor((caster.worldY + top - 1) / ROW_HEIGHT);
    const last = Math.floor((caster.worldY + bottom + 1) / ROW_HEIGHT);
    // Fall back to the full scan for unusually large or invalid geometry.
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first >= 32) return null;
    for (let row = first; row <= last; row++) {
      const bucket = rows.get(row);
      if (bucket) bucket.push(item);
      else rows.set(row, [item]);
    }
  }
  return rows;
}

/** Kept bytes of shadow coverage and of resolved light, all levels and camera windows together. */
const COVERAGE_BUDGET = 8 * 1024 * 1024, RASTER_BUDGET = 16 * 1024 * 1024;
interface CachedRaster {
  readonly signature: readonly number[]; readonly raster: ReceiverLightRaster;
  plane: CoveragePlane | null; planeVersion: number; skyRevision: number;
  localRevision: string | number; usedFrame: number;
}
interface PendingGeometry {
  readonly id: number; readonly key: number; readonly sun: CelestialSource; readonly moon: CelestialSource;
  readonly heights: number[];
  /** The static casters it began with; what changed since is put right when it is shown. */
  readonly casters: readonly DirectionalCaster[];
  readonly prepared: Map<number, PreparedPlane>;
  readonly movingRevisionAtStart: number;
  height: number; cohort: number; index: number;
  /** Planes displayed when mask preparation finished; each gets a next target. */
  planes: CoveragePlane[] | null; plane: number; caster: number; cleared: boolean;
}
/** A 200-minute day takes about 33 seconds per degree. Still bound a pause or a suspended tab. */
const MOST_GLIDE = 40_000;
const EMPTY_CASTERS: readonly DirectionalCaster[] = [];

/** Retain static receiver planes independently of interpolated actor placement.
 * Moving bodies never enter the Canvas RGB planes: they are resolved as native
 * pixel stamps against the retained static field (see actor-shadow-stamps). */
export class CelestialReceiverScene {
  private staticCasters: readonly DirectionalCaster[] = EMPTY_CASTERS;
  private movingCasters: readonly DirectionalCaster[] = EMPTY_CASTERS;
  private staticIdentity: number | undefined;
  private skyValue: CelestialLighting | null = null;
  /** Sources whose quantized geometry is currently displayed. */
  private displaySun: CelestialSource | null = null;
  private displayMoon: CelestialSource | null = null;
  private geometryKey = -1;
  private pending: PendingGeometry | null = null;
  private fade: { readonly id: number; readonly startedAt: number; readonly lasts: number; step: number } | null = null;
  /** How long the sun or the moon takes for a degree, from its last two, and when it came to the last one. */
  private degree: { source: number; at: number; last: number; before: number } | null = null;
  private jobSequence = 0;
  private fadeSequence = 0;
  private frame = 0;
  private version = 0;
  private readonly single: PreparedCaster[] = [];
  private readonly sunTable = new Float64Array(768);
  private readonly moonTable = new Float64Array(768);
  private tableSkyRevision = -1;
  private prepared = new Map<number, PreparedPlane>();
  private readonly givenWay = new LevelsGivenWay();
  private preparedBytes = 0;
  private generation = 0;
  /** Any input change, including moving bodies: raw GPU fields. */
  private revision = 0;
  /** RGB sky changes; static coverage is versioned per plane. */
  private skyRevision = 0;
  private staticGeneration = 0;
  private movingRevision = 0;
  private localVersion = 0;
  private uprightDiffuse: RgbColor | null = null;
  private skyDiffuseR = 0;
  private skyDiffuseG = 0;
  private skyDiffuseB = 0;
  private sunActiveOmni = false;
  private moonActiveOmni = false;
  private skySignature: readonly number[] = [];
  private movingSignature: number[] = [];
  private readonly activeMasks = new Set<DirectionalShadowMask | null>();
  private readonly key = new LightingNumericKey();
  private readonly identities = new LightingIdentities();
  private readonly rasters = new Map<number, CachedRaster[]>();
  private rasterBytes = 0;
  private rasterCount = 0;
  private readonly coverageFields = new Map<number, CoveragePlane[]>();
  private readonly recycledCoverage: ReceiverCoverageChannels[] = [];
  private readonly recycledRasterArrays: Uint8ClampedArray<ArrayBuffer>[] = [];
  private coverageBytes = 0;
  private coverageCount = 0;
  /** Planes that may take the next step of a fade in this frame, so that not all levels do it together. */
  private turns = 0;
  private oldestStep = Infinity;
  private localScratch: Uint8ClampedArray<ArrayBuffer> = new Uint8ClampedArray(0);
  /** For each row of a raster the texels to resolve again. */
  private spanFrom = new Int32Array(0);
  private spanTo = new Int32Array(0);
  private readonly stampPools = new Map<number, { stamps: ActorShadowStamp[]; scene: number; fixed: number; local: number }>();
  readonly diagnostics = { stampLayouts: 0, staticCoverageBuilds: 0, rgbMerges: 0, numericKeyLookups: 0, skyRgbRevision: 0, staticCasters: 0,
    geometrySwaps: 0, geometryPreparedCasters: 0, geometryBlittedCasters: 0, geometryFadeSteps: 0, shadowsLeftOut: 0,
    /** Work in texels: coverage of static casters laid anew, fades blended, light resolved. */
    coverageTexels: 0, blendedTexels: 0, mergedTexels: 0 };
  constructor(readonly pixelsPerHeightSubunit: number, readonly cache = new DirectionalShadowCache(),
    private readonly observeKey?: (key: number) => void, private readonly transition?: GeometryTransition) {}
  private lookupKey(key: number): number { this.observeKey?.(key); this.diagnostics.numericKeyLookups++; return key; }
  prepare(sky: CelestialLighting, casters: readonly DirectionalCaster[]): void {
    this.prepareSplit(sky, casters, EMPTY_CASTERS);
  }
  prepareSplit(given: CelestialLighting, fixed: readonly DirectionalCaster[], moving: readonly DirectionalCaster[], staticIdentity?: number): void {
    const sky = withoutUnseen(given); this.frame++;
    const geometry = (directionalGeometryKey(sky.sun) ?? 0) * 131072 + (directionalGeometryKey(sky.moon) ?? 0);
    this.lookupKey(geometry);
    if (this.transition !== undefined) this.timeDegrees(geometry, this.transition.clock());
    const staticChanged = staticIdentity === undefined ? fixed !== this.staticCasters : staticIdentity !== this.staticIdentity;
    if (this.geometryKey === -1 || this.transition === undefined) {
      if (staticChanged || geometry !== this.geometryKey) this.adopt(sky, geometry);
    } else if (staticChanged && !(nearGeometry(this.geometryKey, geometry) && this.follow(fixed))) this.adopt(sky, geometry);
    if (geometry === this.geometryKey) this.pending = null;
    // An angle on its way is finished before the next one begins, or a slow scene would never get there.
    else if (this.pending === null || !nearGeometry(this.pending.key, geometry)) {
      this.pending = { id: ++this.jobSequence, key: geometry, sun: sky.sun, moon: sky.moon, heights: [...this.prepared.keys()], casters: fixed,
        prepared: new Map(), movingRevisionAtStart: this.movingRevision,
        height: 0, cohort: 0, index: 0, planes: null, plane: 0, caster: 0, cleared: false };
    }
    const key = this.key.reset().add(sky.diffuse.r).add(sky.diffuse.g).add(sky.diffuse.b)
      .add(sky.sun.illumination.r).add(sky.sun.illumination.g).add(sky.sun.illumination.b)
      .add(sky.moon.illumination.r).add(sky.moon.illumination.g).add(sky.moon.illumination.b);
    if (!key.matches(this.skySignature)) {
      this.skySignature = key.copy(); this.revision++; this.skyRevision++; this.diagnostics.skyRgbRevision++;
      // Visibility and face gates can only attenuate direct light. If neither
      // source can beat diffuse in any channel, shadows cannot change the
      // upright RGB maximum. Flat receivers still need contact transmission.
      const diffuse = scale(sky.diffuse, 1);
      this.skyDiffuseR = diffuse.r; this.skyDiffuseG = diffuse.g; this.skyDiffuseB = diffuse.b;
      const sun = sky.sun.illumination, moon = sky.moon.illumination;
      this.sunActiveOmni = Math.round(sun.r) > diffuse.r || Math.round(sun.g) > diffuse.g || Math.round(sun.b) > diffuse.b;
      this.moonActiveOmni = Math.round(moon.r) > diffuse.r || Math.round(moon.g) > diffuse.g || Math.round(moon.b) > diffuse.b;
      this.uprightDiffuse = !this.sunActiveOmni && !this.moonActiveOmni ? diffuse : null;
    }
    key.reset().add(moving.length);
    for (const caster of moving) {
      const f = caster.footprint, body = caster.silhouette;
      key.add(typeof caster.owner === 'number' ? 1 : 0).add(this.identities.get(caster.owner)).add(caster.worldX).add(caster.worldY).add(caster.baseHeightSubunits).add(caster.heightSubunits)
        .add(f.left).add(f.top).add(f.right).add(f.bottom).add(caster.contact ? 1 : 0)
        .add(this.identities.get(body?.opaque)).add(body?.width ?? 0).add(body?.height ?? 0).add(body?.anchorX ?? 0).add(body?.anchorY ?? 0);
    }
    if (!key.matches(this.movingSignature)) {
      key.copyInto(this.movingSignature); this.movingRevision++; this.generation++; this.revision++;
    }
    this.diagnostics.staticCasters = fixed.length;
    this.staticCasters = fixed; this.staticIdentity = staticIdentity; this.movingCasters = moving; this.skyValue = sky;
    if (this.pending !== null) this.advancePending();
    this.advanceFade();
    let shown = 0;
    this.oldestStep = Infinity;
    for (const bucket of this.coverageFields.values()) for (const plane of bucket) if (plane.usedFrame >= this.frame - 1) {
      shown++;
      // At low frame rates the first height can be due again on every draw.
      // Give the heights still showing an older step their turn first.
      if (plane.from !== null) this.oldestStep = Math.min(this.oldestStep, plane.fadeId === this.fade?.id ? plane.shownStep : -1);
    }
    this.turns = Math.max(1, Math.ceil(shown / 4));
  }
  /** Goes on with another set of static casters. Only where a shadow came, went or changed is the coverage laid anew; everything else is
   * already what a new start would give. False when a new start is the shorter way.
   * Behind: the change is in what is displayed already, and only the target of a fade has to catch up. */
  private follow(fixed: readonly DirectionalCaster[], behind = false): boolean {
    const before = this.staticCasters, { from, gone, come } = casterChanges(before, fixed);
    if (Math.max(gone.length, come.length) * 2 > fixed.length) return false;
    if (gone.length === 0 && come.length === 0 && from.every((at, i) => at === i)) return true;
    // A budget-limited plane may have omitted shadows. Re-evaluate that choice in the new caster order.
    for (const plane of this.prepared.values()) if (plane.omittedShadows) return false;
    const dirty = new Map<number, ReceiverCoverageRect[]>();
    for (const [height, plane] of this.prepared) {
      const old = plane.fixed;
      if (old.length !== before.length) return false;
      const rects: ReceiverCoverageRect[] = [], touched = ({ caster, sun, moon }: PreparedCaster): void => {
        const rect = shadowRect(caster, sun, moon, height);
        if (rect.x0 < rect.x1) rects.push(rect);
      };
      for (const at of gone) touched(old[at]!);
      const next = fixed.map((caster, i): PreparedCaster => {
        const known = old[from[i]!];
        if (known !== undefined) { known.caster = caster; return known; }
        const item = { caster, sun: this.cache.get(caster, this.displaySun!, height, this.pixelsPerHeightSubunit), moon: this.cache.get(caster, this.displayMoon!, height, this.pixelsPerHeightSubunit) };
        touched(item); return item;
      });
      old.length = 0; for (const item of next) old.push(item);
      delete plane.uprightRows; dirty.set(height, rects);
    }
    this.preparedBytes = this.activeMaskBytes();
    if (this.preparedBytes > this.cache.budgetBytes * ACTIVE_MASK_BUDGETS) return false;
    this.generation++; this.revision++;
    for (const bucket of this.coverageFields.values()) for (const plane of bucket) {
      if (plane.targetGeneration !== this.staticGeneration) continue;
      const rects = dirty.get(plane.receiverHeight), { left, top, width, height, step } = plane;
      // Out of view: worked out again if it is ever shown.
      if (rects === undefined || plane.usedFrame < this.frame - 1) {
        plane.targetGeneration = -1;
        for (const channels of [plane.from, plane.blend]) if (channels !== null) plane.spare.push(channels);
        plane.from = plane.blend = null; plane.fixed = plane.target;
        continue;
      }
      const parts = join(rects.map((rect) => ({ x0: Math.max(0, Math.floor((rect.x0 - left) / step)), y0: Math.max(0, Math.floor((rect.y0 - top) / step)),
        x1: Math.min(width, Math.ceil((rect.x1 - left) / step)), y1: Math.min(height, Math.ceil((rect.y1 - top) / step)) })).filter((rect) => rect.x0 < rect.x1 && rect.y0 < rect.y1));
      if (parts.length === 0) continue;
      this.lay(plane, plane.target, this.prepared.get(plane.receiverHeight)!.fixed, parts);
      if (plane.from !== null) {
        if (behind) continue;
        for (const shown of [plane.from, plane.blend]) if (shown !== null) for (const { x0, y0, x1, y1 } of parts) for (const channel of CHANNELS)
          for (let y = y0; y < y1; y++) shown[channel].set(plane.target[channel].subarray(y * width + x0, y * width + x1), y * width + x0);
      }
      this.changed(plane, parts);
    }
    return true;
  }
  /** Coverage of the static casters in some parts of a plane, from nothing. */
  private lay(plane: CoveragePlane, target: ReceiverCoverageChannels, casters: readonly PreparedCaster[], parts: readonly ReceiverCoverageRect[]): void {
    // With many small parts each looks only at the casters of its own rows.
    const rows = parts.length < 4 ? null : new Map<number, PreparedCaster[]>(), rowOf = (texelY: number): number => Math.floor((plane.top + texelY * plane.step) / ROW_HEIGHT);
    if (rows !== null) for (const item of casters) {
      const { y0, y1 } = shadowRect(item.caster, item.sun, item.moon, plane.receiverHeight);
      const last = Math.min(Math.floor(y1 / ROW_HEIGHT), rowOf(plane.height));
      for (let row = Math.max(Math.floor(y0 / ROW_HEIGHT), rowOf(0)); row <= last; row++) { const list = rows.get(row); if (list === undefined) rows.set(row, [item]); else list.push(item); }
    }
    for (const part of parts) {
      for (const channel of CHANNELS) for (let y = part.y0; y < part.y1; y++) target[channel].fill(0, y * plane.width + part.x0, y * plane.width + part.x1);
      // A caster of two rows is laid twice, which changes nothing: the darkest shadow counts.
      if (rows === null) blitReceiverCoverage(target, casters, plane, part);
      else for (let row = rowOf(part.y0), last = rowOf(part.y1); row <= last; row++) blitReceiverCoverage(target, rows.get(row) ?? EMPTY_ROW, plane, part);
      this.diagnostics.coverageTexels += (part.x1 - part.x0) * (part.y1 - part.y0);
    }
  }
  private changed(plane: CoveragePlane, rects: readonly ReceiverCoverageRect[]): void {
    const before = plane.fixedVersion;
    plane.fixedVersion = ++this.version;
    plane.changes.push({ before, after: plane.fixedVersion, rects });
    if (plane.changes.length > CHANGES) plane.changes.shift();
  }
  /** Immediate adoption for the first frame, large changes and unbudgeted callers. */
  private adopt(sky: CelestialLighting, geometry: number): void {
    this.prepared.clear(); this.preparedBytes = 0; this.activeMasks.clear(); this.coverageFields.clear(); this.coverageBytes = 0; this.coverageCount = 0;
    this.generation++; this.revision++; this.staticGeneration++;
    this.geometryKey = geometry; this.displaySun = sky.sun; this.displayMoon = sky.moon;
    this.pending = null; this.fade = null;
  }
  /** Spend at most the frame budget on the next angle: first its masks at
   * every receiver height in use, then each displayed plane's next static
   * coverage, one caster at a time. The swap itself copies nothing. */
  private advancePending(): void {
    const job = this.pending!, transition = this.transition!;
    const started = transition.clock();
    let first = true;
    const spend = (): boolean => {
      if (!first && transition.clock() - started >= transition.budgetMs) return false;
      first = false; return true;
    };
    while (job.height < job.heights.length) {
      const casters = job.cohort === 0 ? job.casters : this.movingCasters;
      const height = job.heights[job.height]!;
      let plane = job.prepared.get(height);
      if (plane === undefined) {
        plane = { fixed: [], moving: [], movingRevision: -1 };
        job.prepared.set(height, plane);
      }
      if (job.index >= casters.length) {
        if (job.cohort === 0) job.cohort = 1;
        else {
          if (job.movingRevisionAtStart === this.movingRevision) plane.movingRevision = this.movingRevision;
          job.cohort = 0; job.height++;
        }
        job.index = 0; continue;
      }
      if (!spend()) return;
      const caster = casters[job.index++]!;
      const sun = this.cache.get(caster, job.sun, height, this.pixelsPerHeightSubunit);
      const moon = this.cache.get(caster, job.moon, height, this.pixelsPerHeightSubunit);
      if (job.cohort === 0) plane.fixed.push({ caster, sun, moon });
      else if (job.movingRevisionAtStart === this.movingRevision) plane.moving.push({ caster, sun, moon });
      this.diagnostics.geometryPreparedCasters++;
      // A level that came into view meanwhile.
      if (job.height === job.heights.length - 1 && job.cohort === 1) for (const other of this.prepared.keys()) if (!job.heights.includes(other)) job.heights.push(other);
    }
    job.planes ??= this.livePlanes();
    while (job.plane < job.planes.length) {
      const plane = job.planes[job.plane]!;
      if (!job.cleared) {
        if (!spend()) return;
        plane.next ??= this.takeChannels(plane);
        const items = job.prepared.get(plane.receiverHeight)?.fixed, donor = items === undefined ? null : this.neighbour(plane, (other) => other.nextJob === job.id && other.next !== null);
        if (donor !== null) {
          this.inherit(plane, plane.next, donor.plane.next!, donor, items!);
          plane.nextJob = job.id; job.plane++; continue;
        }
        for (const channel of [plane.next.sun, plane.next.moon, plane.next.contact]) channel.fill(0);
        job.cleared = true;
      }
      if (job.caster < job.casters.length) {
        if (!spend()) return;
        const caster = job.casters[job.caster++]!;
        this.single[0] = { caster, sun: this.cache.get(caster, job.sun, plane.receiverHeight, this.pixelsPerHeightSubunit),
          moon: this.cache.get(caster, job.moon, plane.receiverHeight, this.pixelsPerHeightSubunit) };
        blitReceiverCoverage(plane.next!, this.single, plane);
        this.diagnostics.geometryBlittedCasters++;
        continue;
      }
      plane.nextJob = job.id; job.plane++; job.caster = 0; job.cleared = false;
      // The window may have moved on while the coverage was laid.
      if (job.plane === job.planes.length) for (const other of this.livePlanes()) if (other.nextJob !== job.id && !job.planes.includes(other)) job.planes.push(other);
    }
    // A shadow that moves on glides: the next angle waits until the last one is reached, and is reached when the one after it is due.
    if (this.fade === null || !nearGeometry(this.geometryKey, job.key)) this.swap(job);
  }
  /** Use the observed time between changes of heading so a slower game clock also slows the fade. */
  private timeDegrees(geometry: number, now: number): void {
    const heading = (key: number): number => Math.floor(key / 181), sun = Math.floor(geometry / 131072), source = heading(sun === 0 ? geometry % 131072 : sun), known = this.degree;
    if (known !== null && known.source === source) return;
    const turn = known === null ? 0 : Math.abs(known.source - source), step = Math.min(turn, 360 - turn) === 1;
    this.degree = { source, at: known === null ? 0 : now, last: step && known!.at > 0 ? now - known!.at : 0, before: step ? known!.last : 0 };
  }
  /** The longer of the last two may hold a pause of the game. */
  private glide(): number {
    const { fadeMs } = this.transition!, { last, before } = this.degree ?? { last: 0, before: 0 };
    return Math.max(fadeMs, Math.min(MOST_GLIDE, last > 0 && before > 0 ? Math.min(last, before) : last));
  }
  /** A plane of the same height whose window shares most of this one, texel on texel. */
  private neighbour(plane: CoveragePlane, fits: (other: CoveragePlane) => boolean): { readonly plane: CoveragePlane; readonly dx: number; readonly dy: number } | null {
    const { left, top, width, height, step, receiverHeight } = plane;
    let best: { plane: CoveragePlane; dx: number; dy: number } | null = null, most = width * height / 2;
    for (const bucket of this.coverageFields.values()) for (const other of bucket) {
      if (other === plane || other.receiverHeight !== receiverHeight || other.step !== step || other.width !== width || other.height !== height || !fits(other)) continue;
      const dx = (left - other.left) / step, dy = (top - other.top) / step, shared = Math.max(0, width - Math.abs(dx)) * Math.max(0, height - Math.abs(dy));
      if (Number.isInteger(dx) && Number.isInteger(dy) && shared > most) { best = { plane: other, dx, dy }; most = shared; }
    }
    return best;
  }
  private inherit(plane: CoveragePlane, target: ReceiverCoverageChannels, from: ReceiverCoverageChannels, { dx, dy }: { readonly dx: number; readonly dy: number }, casters: readonly PreparedCaster[]): void {
    for (const channel of CHANNELS) carryOver(target[channel], from[channel], plane.width, plane.height, dx, dy, 1);
    this.lay(plane, target, casters, uncovered(plane.width, plane.height, dx, dy));
  }
  private livePlanes(): CoveragePlane[] {
    const planes: CoveragePlane[] = [];
    for (const bucket of this.coverageFields.values()) for (const plane of bucket) if (plane.usedFrame >= this.frame - 1) planes.push(plane);
    return planes;
  }
  private swap(job: PendingGeometry): void {
    const transition = this.transition!;
    const fading = transition.fadeMs > 0 && transition.fadeSteps > 0;
    this.pending = null;
    const lasts = nearGeometry(this.geometryKey, job.key) ? this.glide() : transition.fadeMs;
    this.geometryKey = job.key; this.displaySun = job.sun; this.displayMoon = job.moon;
    const current = this.staticCasters;
    this.staticCasters = job.casters;
    this.prepared.clear(); this.preparedBytes = 0; this.activeMasks.clear();
    if (job.prepared.size > 0 && job.prepared.size <= 64) {
      const unique = this.activeMasks;
      let valid = true;
      for (const plane of job.prepared.values()) {
        if (plane.fixed.length !== this.staticCasters.length) { valid = false; break; }
        if (plane.movingRevision !== this.movingRevision) { plane.moving.length = 0; plane.movingRevision = -1; }
        for (const item of plane.fixed) { unique.add(item.sun); unique.add(item.moon); }
        for (const item of plane.moving) { unique.add(item.sun); unique.add(item.moon); }
      }
      if (valid) {
        let bytes = 0;
        for (const mask of unique) bytes += directionalMaskBytes(mask);
        if (bytes <= this.cache.budgetBytes * ACTIVE_MASK_BUDGETS) {
          this.prepared = job.prepared;
          this.preparedBytes = bytes;
        } else {
          unique.clear();
        }
      } else {
        unique.clear();
      }
    }
    const previousGeneration = this.staticGeneration++, fadeId = ++this.fadeSequence;
    for (const [hash, bucket] of this.coverageFields) for (let index = bucket.length - 1; index >= 0; index--) {
      const plane = bucket[index]!;
      if (!fading || plane.usedFrame < this.frame - 1 || plane.targetGeneration !== previousGeneration) {
        // Nothing on screen to fade from: rebuild lazily if ever revisited.
        bucket.splice(index, 1); this.coverageBytes -= plane.bytes; this.coverageCount--;
        if (bucket.length === 0) this.coverageFields.delete(hash);
        continue;
      }
      // Fade from exactly what is displayed, including a fade still in progress.
      const shown = plane.fixed;
      const ready = plane.nextJob === job.id ? plane.next : null;
      for (const channels of [plane.target, plane.from, plane.blend, plane.next]) {
        if (channels !== null && channels !== shown && channels !== ready && !plane.spare.includes(channels)) plane.spare.push(channels);
      }
      plane.from = shown; plane.blend = null; plane.next = null;
      if (ready !== null) { plane.target = ready; plane.targetGeneration = this.staticGeneration; }
      else { plane.target = this.takeChannels(plane); plane.targetGeneration = -1; }
      plane.fadeId = fadeId; plane.shownStep = 0; plane.fixed = shown;
    }
    this.generation++; this.revision++;
    this.fade = fading ? { id: fadeId, startedAt: transition.clock(), lasts, step: 0 } : null;
    if (current !== job.casters && !this.follow(current, true)) {
      this.prepared.clear(); this.preparedBytes = 0; this.activeMasks.clear();
      for (const bucket of this.coverageFields.values()) for (const plane of bucket) plane.targetGeneration = -1;
    }
    this.staticCasters = current;
    this.diagnostics.geometrySwaps++;
  }
  private advanceFade(): void {
    if (this.fade === null) return;
    const transition = this.transition!;
    const step = Math.min(transition.fadeSteps, Math.max(0, Math.floor((transition.clock() - this.fade.startedAt) / this.fade.lasts * transition.fadeSteps)));
    if (step === this.fade.step) return;
    this.fade.step = step;
    if (step >= transition.fadeSteps) this.fade = null;
    this.revision++; this.diagnostics.geometryFadeSteps++;
  }
  /** Buffers stay with their plane and are recycled across transitions. */
  private takeChannels(plane: CoveragePlane): ReceiverCoverageChannels {
    const spare = plane.spare.pop();
    if (spare !== undefined) return spare;
    const bytes = plane.width * plane.height * 3;
    plane.bytes += bytes; this.coverageBytes += bytes;
    return createReceiverCoverage(plane.width * plane.height);
  }
  /** Prepare pending geometry without committing a stale moving/static generation. */
  async prepareHeights(heights: readonly number[], yieldBatch: () => Promise<void> = () => new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(); };
    channel.port2.postMessage(null);
  })): Promise<boolean> {
    if (this.skyValue === null) throw new Error('celestial_scene_not_prepared');
    const generation = this.generation, sun = this.displaySun!, moon = this.displayMoon!;
    let start = performance.now(), count = 0;
    for (const height of new Set(heights)) {
      for (const cohort of [this.staticCasters, this.movingCasters]) for (const caster of cohort) {
        if (generation !== this.generation) return false;
        this.cache.get(caster, sun, height, this.pixelsPerHeightSubunit);
        this.cache.get(caster, moon, height, this.pixelsPerHeightSubunit);
        if (++count >= 8 || performance.now() - start >= 4) { await yieldBatch(); count = 0; start = performance.now(); }
      }
      if (generation !== this.generation) return false;
      this.atHeight(height);
    }
    return generation === this.generation;
  }
  private prepareCohort(target: PreparedCaster[], casters: readonly DirectionalCaster[], height: number): boolean {
    let masksChanged = target.length !== casters.length;
    for (let i = 0; i < casters.length; i++) {
      const caster = casters[i]!;
      const sun = this.cache.get(caster, this.displaySun!, height, this.pixelsPerHeightSubunit);
      const moon = this.cache.get(caster, this.displayMoon!, height, this.pixelsPerHeightSubunit);
      const item = target[i];
      if (item === undefined) { target.push({ caster, sun, moon }); masksChanged = true; }
      else { masksChanged ||= item.sun !== sun || item.moon !== moon; item.caster = caster; item.sun = sun; item.moon = moon; }
    }
    target.length = casters.length; return masksChanged;
  }
  private activeMaskBytes(): number {
    const unique = this.activeMasks; unique.clear();
    for (const current of this.prepared.values()) for (let cohortIndex = 0; cohortIndex < 2; cohortIndex++) {
      for (const item of cohortIndex === 0 ? current.fixed : current.moving) { unique.add(item.sun); unique.add(item.moon); }
    }
    let bytes = 0;
    for (const mask of unique) bytes += directionalMaskBytes(mask);
    return bytes;
  }
  /** One level alone needs more than all levels may take: the shadows of the lowest things stay away, as many as it
   * needs, and the light stays on. Things of one height go together in the order of their list, so nothing flickers. */
  private leaveOutLowest(plane: PreparedPlane, bytes: number): number {
    plane.omittedShadows = true;
    const uses = new Map<DirectionalShadowMask, number>(), items = [...plane.fixed, ...plane.moving];
    for (const { sun, moon } of items) for (const mask of [sun, moon]) if (mask !== null) uses.set(mask, (uses.get(mask) ?? 0) + 1);
    for (const item of items.sort((a, b) => a.caster.heightSubunits - b.caster.heightSubunits)) {
      if (bytes <= this.cache.budgetBytes * ACTIVE_MASK_BUDGETS) break;
      for (const mask of [item.sun, item.moon]) if (mask !== null) {
        const left = uses.get(mask)! - 1; uses.set(mask, left);
        if (left === 0) { bytes -= directionalMaskBytes(mask); this.activeMasks.delete(mask); }
      }
      item.sun = item.moon = null; this.diagnostics.shadowsLeftOut++;
    }
    return bytes;
  }
  private atHeight(height: number): PreparedPlane {
    if (this.skyValue === null) throw new Error('celestial_scene_not_prepared');
    let plane = this.prepared.get(height);
    let masksChanged = false;
    if (plane === undefined) {
      plane = { fixed: [], moving: [], movingRevision: -1 };
      this.prepareCohort(plane.fixed, this.staticCasters, height); masksChanged = true;
      if (this.prepared.size >= 64) { this.prepared.clear(); this.preparedBytes = 0; this.activeMasks.clear(); }
      this.prepared.set(height, plane); renderOperationCounters.preparedHeightRebuilds++;
    }
    if (plane.movingRevision !== this.movingRevision) {
      masksChanged = this.prepareCohort(plane.moving, this.movingCasters, height) || masksChanged; plane.movingRevision = this.movingRevision;
    }
    if (masksChanged) {
      // Count each mask once across active planes. The cache and plane budgets
      // remain independent, because active references survive cache eviction.
      let bytes = this.activeMaskBytes();
      // A low sun over many levels: the level prepared first gives way and is prepared again when it is needed.
      for (const other of this.prepared.keys()) {
        if (bytes <= this.cache.budgetBytes * ACTIVE_MASK_BUDGETS) break;
        if (other !== height) { this.givenWay.note(); this.prepared.delete(other); bytes = this.activeMaskBytes(); }
      }
      if (bytes > this.cache.budgetBytes * ACTIVE_MASK_BUDGETS) bytes = this.leaveOutLowest(plane, bytes);
      this.preparedBytes = bytes;
    }
    return plane;
  }
  sampleCombined(receiver: LightingReceiver, local: RgbColor): RgbColor {
    if (receiver.receiver !== 'flat' && this.uprightDiffuse !== null) {
      return maximumLight(this.uprightDiffuse, local);
    }
    return this.sample(receiver, local).combined;
  }
  /** Zero-intermediate-allocation combined RGB sampling for the hot upright
   * receiver path. Preserves exact owner exclusion, row indexing and rounding. */
  sampleCombinedAt(
    worldX: number,
    worldY: number,
    heightSubunits: number,
    receiver: LightingReceiverClass,
    owner: string | number | undefined,
    local: RgbColor,
  ): RgbColor {
    const sky = this.skyValue;
    if (sky === null) throw new Error('celestial_scene_not_prepared');
    if (receiver === 'flat') {
      return this.sample({ worldX, worldY, heightSubunits, receiver, owner }, local).combined;
    }
    const diffR = this.skyDiffuseR, diffG = this.skyDiffuseG, diffB = this.skyDiffuseB;
    if (this.uprightDiffuse !== null) {
      return { r: Math.max(diffR, local.r), g: Math.max(diffG, local.g), b: Math.max(diffB, local.b) };
    }
    const sunGate = receiver === 'south' ? clamp((sky.sun.direction[1] + 0.35) / 0.7) : 1;
    const moonGate = receiver === 'south' ? clamp((sky.moon.direction[1] + 0.35) / 0.7) : 1;
    const sunLight = sky.sun.illumination, moonLight = sky.moon.illumination;
    const needSun = this.sunActiveOmni && sunGate > 0
      && (Math.round(sunLight.r * sunGate) > diffR || Math.round(sunLight.g * sunGate) > diffG || Math.round(sunLight.b * sunGate) > diffB);
    const needMoon = this.moonActiveOmni && moonGate > 0
      && (Math.round(moonLight.r * moonGate) > diffR || Math.round(moonLight.g * moonGate) > diffG || Math.round(moonLight.b * moonGate) > diffB);
    if (!needSun && !needMoon) {
      return { r: Math.max(diffR, local.r), g: Math.max(diffG, local.g), b: Math.max(diffB, local.b) };
    }
    let sun = 0, moon = 0;
    const plane = this.atHeight(heightSubunits);
    let fixed: readonly PreparedCaster[] = plane.fixed;
    if (fixed.length >= 16) {
      if (plane.uprightRows === undefined) plane.uprightRows = uprightRows(fixed);
      if (plane.uprightRows) fixed = plane.uprightRows.get(Math.floor(worldY / ROW_HEIGHT)) ?? EMPTY_ROW;
    }
    if (needSun && !needMoon) {
      for (let i = 0; i < fixed.length; i++) {
        const item = fixed[i]!;
        if (item.caster.owner === owner || item.sun === null) continue;
        const v = sampleDirectionalMask(item.sun, item.caster, worldX, worldY);
        if (v > sun) { sun = v; if (sun >= 1) break; }
      }
      if (sun < 1) {
        const moving = plane.moving;
        for (let i = 0; i < moving.length; i++) {
          const item = moving[i]!;
          if (item.caster.owner === owner || item.sun === null) continue;
          const v = sampleDirectionalMask(item.sun, item.caster, worldX, worldY);
          if (v > sun) { sun = v; if (sun >= 1) break; }
        }
      }
      const weight = clamp(1 - sun) * sunGate;
      return {
        r: Math.max(diffR, Math.round(sunLight.r * weight), local.r),
        g: Math.max(diffG, Math.round(sunLight.g * weight), local.g),
        b: Math.max(diffB, Math.round(sunLight.b * weight), local.b),
      };
    }
    if (!needSun && needMoon) {
      for (let i = 0; i < fixed.length; i++) {
        const item = fixed[i]!;
        if (item.caster.owner === owner || item.moon === null) continue;
        const v = sampleDirectionalMask(item.moon, item.caster, worldX, worldY);
        if (v > moon) { moon = v; if (moon >= 1) break; }
      }
      if (moon < 1) {
        const moving = plane.moving;
        for (let i = 0; i < moving.length; i++) {
          const item = moving[i]!;
          if (item.caster.owner === owner || item.moon === null) continue;
          const v = sampleDirectionalMask(item.moon, item.caster, worldX, worldY);
          if (v > moon) { moon = v; if (moon >= 1) break; }
        }
      }
      const weight = clamp(1 - moon) * moonGate;
      return {
        r: Math.max(diffR, Math.round(moonLight.r * weight), local.r),
        g: Math.max(diffG, Math.round(moonLight.g * weight), local.g),
        b: Math.max(diffB, Math.round(moonLight.b * weight), local.b),
      };
    }
    for (let cohortIndex = 0; cohortIndex < 2; cohortIndex++) {
      const list = cohortIndex === 0 ? fixed : plane.moving;
      for (let i = 0; i < list.length; i++) {
        const item = list[i]!;
        if (item.caster.owner === owner) continue;
        if (sun < 1 && item.sun !== null) {
          const v = sampleDirectionalMask(item.sun, item.caster, worldX, worldY);
          if (v > sun) sun = v;
        }
        if (moon < 1 && item.moon !== null) {
          const v = sampleDirectionalMask(item.moon, item.caster, worldX, worldY);
          if (v > moon) moon = v;
        }
        if (sun >= 1 && moon >= 1) break;
      }
      if (sun >= 1 && moon >= 1) break;
    }
    const sunWeight = clamp(1 - sun) * sunGate;
    const moonWeight = clamp(1 - moon) * moonGate;
    return {
      r: Math.max(diffR, Math.round(sunLight.r * sunWeight), Math.round(moonLight.r * moonWeight), local.r),
      g: Math.max(diffG, Math.round(sunLight.g * sunWeight), Math.round(moonLight.g * moonWeight), local.g),
      b: Math.max(diffB, Math.round(sunLight.b * sunWeight), Math.round(moonLight.b * moonWeight), local.b),
    };
  }
  sample(receiver: LightingReceiver, local: RgbColor = BLACK): ReceiverLightContributions {
    if (this.skyValue === null) throw new Error('celestial_scene_not_prepared');
    let sun = 0, moon = 0, contact = 0;
    const plane = this.atHeight(receiver.heightSubunits);
    let fixed: readonly PreparedCaster[] = plane.fixed;
    if (receiver.receiver !== 'flat' && fixed.length >= 16) {
      if (plane.uprightRows === undefined) plane.uprightRows = uprightRows(fixed);
      if (plane.uprightRows) fixed = plane.uprightRows.get(Math.floor(receiver.worldY / ROW_HEIGHT)) ?? EMPTY_ROW;
    }
    // Exact owner exclusion and sample-before-max ordering remain authoritative.
    const flat = receiver.receiver === 'flat';
    for (let cohortIndex = 0; cohortIndex < 2; cohortIndex++) for (const item of cohortIndex === 0 ? fixed : plane.moving) {
      if (item.caster.owner === receiver.owner) continue;
      if (sun < 1 && item.sun !== null) sun = Math.max(sun, sampleDirectionalMask(item.sun, item.caster, receiver.worldX, receiver.worldY));
      if (moon < 1 && item.moon !== null) moon = Math.max(moon, sampleDirectionalMask(item.moon, item.caster, receiver.worldX, receiver.worldY));
      if (flat && contact < 1) contact = Math.max(contact, contactCoverage(item.caster, receiver.worldX, receiver.worldY, receiver.heightSubunits));
    }
    return resolveReceiverLight(this.skyValue, receiver.receiver, 1 - sun, 1 - moon, local, contact);
  }
  /** A frame may draw with every level it has asked for, and the next frame wants the same ones. A tall
   * mountain on a large screen needs more than the budget, so only levels out of use make room; a caller
   * that never starts a new frame is held at four budgets. */
  private evictable(bucket: readonly { readonly usedFrame: number }[], bytes: number, budget: number): boolean {
    return bytes > budget * 4 || bucket.every((entry) => entry.usedFrame < this.frame - 1);
  }
  private coverage(left: number, top: number, width: number, height: number, receiverHeight: number, step: number): CoveragePlane {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || step <= 0 || width * height > 4_194_304) throw new Error('invalid_receiver_raster_bounds');
    const key = this.key.reset().add(left).add(top).add(width).add(height).add(receiverHeight).add(step);
    let coverage = this.coverageFields.get(this.lookupKey(key.hash))?.find((entry) => key.matches(entry.signature));
    const prepared = this.atHeight(receiverHeight);
    if (coverage === undefined) {
      // Reserve room for a target, next target, fade origin and blend.
      const bytes = width * height * 3;
      if (bytes * 4 > COVERAGE_BUDGET) throw new Error('directional_coverage_budget_exceeded');
      for (const [hash, bucket] of this.coverageFields) {
        if (this.coverageBytes + bytes * 4 <= COVERAGE_BUDGET && this.coverageCount < 64) break;
        if (!this.evictable(bucket, this.coverageBytes, COVERAGE_BUDGET)) continue;
        for (const entry of bucket) {
          this.coverageBytes -= entry.bytes; this.coverageCount--;
          if (this.recycledCoverage.length < 4) this.recycledCoverage.push(entry.target);
        }
        this.coverageFields.delete(hash);
      }
      let target: ReceiverCoverageChannels | undefined;
      for (let i = this.recycledCoverage.length - 1; i >= 0; i--) {
        if (this.recycledCoverage[i]!.sun.length === width * height) {
          target = this.recycledCoverage.splice(i, 1)[0];
          break;
        }
      }
      target ??= createReceiverCoverage(width * height);
      coverage = { left, top, width, height, receiverHeight, step, signature: key.copy(), target, targetGeneration: -1,
        next: null, nextJob: -1, fixed: target, from: null, blend: null, fadeId: -1, shownStep: -1, fixedVersion: ++this.version,
        spare: [], usedFrame: this.frame, bytes, changes: [], origin: null };
      const bucket = this.coverageFields.get(key.hash);
      if (bucket === undefined) this.coverageFields.set(key.hash, [coverage]); else bucket.push(coverage);
      this.coverageCount++; this.coverageBytes += bytes;
    }
    coverage.usedFrame = this.frame;
    if (coverage.targetGeneration !== this.staticGeneration) {
      const donor = this.transition === undefined ? null : this.neighbour(coverage, (other) => other.targetGeneration === this.staticGeneration);
      coverage.targetGeneration = this.staticGeneration; coverage.origin = null;
      if (donor === null) {
        this.lay(coverage, coverage.target, prepared.fixed, [{ x0: 0, y0: 0, x1: width, y1: height }]);
        if (coverage.fixed === coverage.target) coverage.fixedVersion = ++this.version;
        renderOperationCounters.coverageFieldRebuilds++; this.diagnostics.staticCoverageBuilds++;
      } else {
        const other = donor.plane;
        this.inherit(coverage, coverage.target, other.target, donor, prepared.fixed);
        // A step of the window is work enough for one picture: fades go on in the next.
        this.turns = 0;
        if (coverage.fixed === coverage.target) {
          // A window opened in the middle of a fade takes part in it, at the step the other one shows.
          if (other.from !== null) {
            const shown = (channels: ReceiverCoverageChannels): ReceiverCoverageChannels => {
              const own = this.takeChannels(coverage);
              for (const channel of CHANNELS) { own[channel].set(coverage.target[channel]); carryOver(own[channel], channels[channel], width, height, donor.dx, donor.dy, 1); }
              return own;
            };
            coverage.from = coverage.fixed = shown(other.from);
            if (other.blend !== null && other.fixed === other.blend) coverage.fixed = coverage.blend = shown(other.blend);
            coverage.fadeId = other.fadeId; coverage.shownStep = other.shownStep;
          }
          coverage.fixedVersion = ++this.version;
          coverage.origin = { plane: other, version: other.fixedVersion, ownVersion: coverage.fixedVersion, dx: donor.dx, dy: donor.dy };
        }
      }
    }
    if (coverage.from !== null) {
      const ended = this.fade === null || coverage.fadeId !== this.fade.id;
      const waiting = this.turns <= 0 || (!ended && coverage.shownStep > this.oldestStep);
      if ((ended || coverage.shownStep !== this.fade!.step) && !waiting) this.turns--;
      if (waiting) return coverage;
      if (ended) {
        for (const channels of [coverage.from, coverage.blend]) if (channels !== null && channels !== coverage.target) coverage.spare.push(channels);
        const rects = this.differing(coverage, coverage.fixed, coverage.target);
        coverage.from = null; coverage.blend = null; coverage.fixed = coverage.target;
        this.changed(coverage, rects);
      } else if (coverage.shownStep !== this.fade!.step) {
        const step = this.fade!.step, fresh = coverage.blend === null, blend = coverage.blend ??= this.takeChannels(coverage);
        const t = step / this.transition!.fadeSteps, from = coverage.from, to = coverage.target, rects: ReceiverCoverageRect[] = [];
        for (let y0 = 0; y0 < height; y0 += BAND) {
          const y1 = Math.min(height, y0 + BAND);
          let x0 = width, x1 = 0;
          for (const channel of CHANNELS) {
            const a = from[channel], b = to[channel], out = blend[channel], shown = fresh ? a : out;
            for (let y = y0; y < y1; y++) for (let x = 0, i = y * width; x < width; x++, i++) {
              const start = a[i]!, end = b[i]!, value = start === end ? start : Math.round(start + (end - start) * t);
              if (value !== shown[i]!) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; }
              out[i] = value;
            }
          }
          if (x0 < x1) rects.push({ x0, y0, x1, y1 });
        }
        this.diagnostics.blendedTexels += width * height;
        coverage.fixed = blend; coverage.shownStep = step;
        this.changed(coverage, rects);
      }
    }
    return coverage;
  }
  private differing({ width, height }: CoveragePlane, a: ReceiverCoverageChannels, b: ReceiverCoverageChannels): readonly ReceiverCoverageRect[] {
    const rects: ReceiverCoverageRect[] = [];
    for (let y0 = 0; y0 < height; y0 += BAND) {
      const y1 = Math.min(height, y0 + BAND);
      let x0 = width, x1 = 0;
      for (const channel of CHANNELS) {
        const one = a[channel], other = b[channel];
        for (let y = y0; y < y1; y++) for (let x = 0, i = y * width; x < width; x++, i++) if (one[i] !== other[i]) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; }
      }
      if (x0 < x1) rects.push({ x0, y0, x1, y1 });
    }
    return rects;
  }
  private span(y: number, from: number, to: number): void {
    if (from < this.spanFrom[y]!) this.spanFrom[y] = from;
    if (to > this.spanTo[y]!) this.spanTo[y] = to;
  }
  /** What changed in a plane since the light on it was resolved, or null when that is not known. */
  private changesSince(plane: CoveragePlane, version: number): readonly ReceiverCoverageRect[] | null {
    const rects: ReceiverCoverageRect[] = [];
    let at = plane.fixedVersion;
    for (let i = plane.changes.length - 1; at !== version; i--) {
      const change = plane.changes[i];
      if (change === undefined || change.after !== at) return null;
      for (const rect of change.rects) rects.push(rect);
      at = change.before;
    }
    return rects;
  }
  /** Static-only RGB plane. Moving bodies are delivered by actorShadowStamps. */
  rasterizeCached(localRevision: string | number, left: number, top: number, width: number, height: number, receiverHeight: number, step = 1, local?: LocalLightSource): ReceiverLightRaster {
    if (this.skyValue === null) throw new Error('celestial_scene_not_prepared');
    const plane = this.coverage(left, top, width, height, receiverHeight, step);
    const key = this.key.reset().add(left).add(top).add(width).add(height).add(receiverHeight).add(step);
    const hash = this.lookupKey(key.hash);
    let entry = this.rasters.get(hash)?.find((entry) => key.matches(entry.signature));
    if (entry !== undefined) entry.usedFrame = this.frame;
    if (entry !== undefined && entry.plane === plane && entry.planeVersion === plane.fixedVersion
      && entry.skyRevision === this.skyRevision && entry.localRevision === localRevision) return entry.raster;
    if (entry === undefined) {
      const signature = key.copy();
      const bytes = width * height * 8;
      if (bytes > RASTER_BUDGET) throw new Error('receiver_raster_budget_exceeded');
      for (const [hash, bucket] of this.rasters) {
        if (this.rasterBytes + bytes <= RASTER_BUDGET && this.rasterCount < 64) break;
        if (!this.evictable(bucket, this.rasterBytes, RASTER_BUDGET)) continue;
        for (const old of bucket) {
          this.rasterBytes -= old.raster.pixels.byteLength + old.raster.local.byteLength; this.rasterCount--;
          if (this.recycledRasterArrays.length < 8) {
            this.recycledRasterArrays.push(old.raster.pixels, old.raster.local);
          }
        }
        this.rasters.delete(hash);
      }
      const needed = width * height * 4;
      const takeRasterArray = (): Uint8ClampedArray<ArrayBuffer> => {
        for (let i = this.recycledRasterArrays.length - 1; i >= 0; i--) {
          if (this.recycledRasterArrays[i]!.length === needed) return this.recycledRasterArrays.splice(i, 1)[0]!;
        }
        return new Uint8ClampedArray(needed);
      };
      entry = { signature, raster: { left, top, width, height, step, pixels: takeRasterArray(),
        local: takeRasterArray(), revision: 0, localVersion: 0 },
        plane: null, planeVersion: -1, skyRevision: -1, localRevision: Number.NaN, usedFrame: this.frame };
      const bucket = this.rasters.get(hash);
      if (bucket === undefined) this.rasters.set(hash, [entry]); else bucket.push(entry);
      this.rasterBytes += bytes; this.rasterCount++;
    }
    if (this.transition === undefined) {
      if (entry.localRevision !== localRevision) this.sampleLocal(entry.raster, local);
      this.merge(entry.raster, plane.fixed);
    } else this.refresh(entry, plane, localRevision, local);
    entry.plane = plane; entry.planeVersion = plane.fixedVersion; entry.skyRevision = this.skyRevision; entry.localRevision = localRevision;
    return entry.raster;
  }
  /** Resolves the light again where something under it changed: the coverage, the lamps, or the window. */
  private refresh(entry: CachedRaster, plane: CoveragePlane, localRevision: string | number, local?: LocalLightSource): void {
    const { raster } = entry, { width, height } = raster, fresh = entry.plane === null;
    if (this.spanFrom.length < height) { this.spanFrom = new Int32Array(height); this.spanTo = new Int32Array(height); }
    this.spanFrom.fill(width); this.spanTo.fill(0);
    const rects = entry.plane === plane && entry.skyRevision === this.skyRevision ? this.changesSince(plane, entry.planeVersion) : null;
    let known = rects !== null, copied = false;
    if (rects !== null) for (const { x0, y0, x1, y1 } of rects) for (let y = y0; y < y1; y++) this.span(y, x0, x1);
    else {
      // A window that is new, or was left and is back again: most of it is in the one shown before.
      const origin = plane.origin, near = origin === null || origin.ownVersion !== plane.fixedVersion || origin.version !== origin.plane.fixedVersion ? null : this.rasterOf(origin.plane);
      const late = near === null || near.raster === raster ? null : this.changesSince(origin!.plane, near.planeVersion);
      if (near !== null && late !== null) {
        carryOver(raster.pixels, near.raster.pixels, width, height, origin!.dx, origin!.dy, 4); carryOver(raster.local, near.raster.local, width, height, origin!.dx, origin!.dy, 4);
        for (const { x0, y0, x1, y1 } of uncovered(width, height, origin!.dx, origin!.dy)) for (let y = y0; y < y1; y++) this.span(y, x0, x1);
        // What changed there after its light was resolved.
        for (const { x0, y0, x1, y1 } of late) for (let y = Math.max(0, y0 - origin!.dy), end = Math.min(height, y1 - origin!.dy), from = Math.max(0, x0 - origin!.dx), to = Math.min(width, x1 - origin!.dx); y < end && from < to; y++) this.span(y, from, to);
        known = copied = true;
      }
    }
    plane.origin = null;
    if (fresh || copied || entry.localRevision !== localRevision) {
      if (this.localScratch.length !== raster.local.length) this.localScratch = new Uint8ClampedArray(raster.local.length);
      const shown = raster.local, next = this.localScratch;
      this.fillLocal(next, raster, local);
      const a = new Uint32Array(shown.buffer, shown.byteOffset, width * height), b = new Uint32Array(next.buffer, next.byteOffset, width * height);
      let changed = fresh || copied;
      for (let y = 0; y < height; y++) {
        const row = y * width;
        let x0 = 0, x1 = width;
        while (x0 < width && a[row + x0] === b[row + x0]) x0++;
        if (x0 === width) continue;
        while (a[row + x1 - 1] === b[row + x1 - 1]) x1--;
        this.span(y, x0, x1); a.set(b.subarray(row + x0, row + x1), row + x0); changed = true;
      }
      if (changed) raster.localVersion = ++this.localVersion;
    }
    if (!known) { this.spanFrom.fill(0); this.spanTo.fill(width); }
    this.merge(raster, plane.fixed, true);
  }
  private rasterOf(plane: CoveragePlane): CachedRaster | null {
    for (const bucket of this.rasters.values()) for (const entry of bucket) if (entry.plane === plane && entry.skyRevision === this.skyRevision) return entry;
    return null;
  }
  rasterize(left: number, top: number, width: number, height: number, receiverHeight: number, step = 1, local?: LocalLightSource): ReceiverLightRaster {
    // NaN is deliberately unequal to its previous value: callers without a
    // local revision always refresh RGB while retaining the same backing array.
    return this.rasterizeCached(Number.NaN, left, top, width, height, receiverHeight, step, local);
  }
  /** Moving shadows for a plane returned by rasterizeCached in this frame. */
  actorShadowStamps(raster: ReceiverLightRaster, receiverHeight: number): readonly ActorShadowStamp[] {
    if (this.skyValue === null) throw new Error('celestial_scene_not_prepared');
    const plane = this.coverage(raster.left, raster.top, raster.width, raster.height, receiverHeight, raster.step);
    // A stationary crowd needs neither new bounding boxes nor another
    // quadratic overlap pass. Scene revision includes exact moving feet,
    // sky and geometry. Plane versions distinguish camera windows/eviction.
    let entry = this.stampPools.get(receiverHeight);
    if (entry === undefined) {
      if (this.stampPools.size >= 64) this.stampPools.clear();
      entry = { stamps: [], scene: -1, fixed: -1, local: -1 };
      this.stampPools.set(receiverHeight, entry);
    }
    const pool = entry.stamps;
    if (entry.scene === this.revision && entry.fixed === plane.fixedVersion && entry.local === raster.localVersion) return pool;
    const prepared = this.atHeight(receiverHeight);
    if (prepared.moving.length === 0) { pool.length = 0; return pool; }
    this.diagnostics.stampLayouts++;
    const sky = this.skyValue;
    buildActorShadowStamps({ casters: prepared.moving, receiverHeight, bounds: plane, coverage: plane.fixed, local: raster.local,
      sky: { diffuse: sky.diffuse, sun: sky.sun.illumination, moon: sky.moon.illumination },
      context: [raster.left, raster.top, raster.width, raster.height, raster.step, this.skyRevision, plane.fixedVersion, raster.localVersion],
      localizedContext: true, pool });
    entry.scene = this.revision; entry.fixed = plane.fixedVersion; entry.local = raster.localVersion;
    return pool;
  }
  private sampleLocal(raster: ReceiverLightRaster, local?: LocalLightSource): void {
    this.fillLocal(raster.local, raster, local);
    raster.localVersion = ++this.localVersion;
  }
  private fillLocal(pixels: Uint8ClampedArray, { left, top, width, height, step }: ReceiverLightRaster, local?: LocalLightSource): void {
    if (typeof local === 'object') local.write(pixels);
    else for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const point = local?.(left + (x + 0.5) * step, top + (y + 0.5) * step) ?? BLACK, index = (y * width + x) * 4;
      pixels[index] = point.r; pixels[index + 1] = point.g; pixels[index + 2] = point.b; pixels[index + 3] = 255;
    }
  }
  /** With spans only the texels noted for each row. */
  private merge(raster: ReceiverLightRaster, coverage: ReceiverCoverageChannels, spans = false): void {
    const { width, height, pixels, local } = raster, { sun, moon, contact } = coverage;
    const sky = this.skyValue!, sunLight = sky.sun.illumination, moonLight = sky.moon.illumination;
    // Without contact, transmission is exactly 1: per-byte tables reproduce
    // the general expression bit for bit at a fraction of the cost.
    const sunTable = this.sunTable, moonTable = this.moonTable;
    if (this.tableSkyRevision !== this.skyRevision) {
      for (let value = 0; value < 256; value++) {
        const weight = 1 - value / 255;
        sunTable[value * 3] = Math.round(sunLight.r * weight); sunTable[value * 3 + 1] = Math.round(sunLight.g * weight); sunTable[value * 3 + 2] = Math.round(sunLight.b * weight);
        moonTable[value * 3] = Math.round(moonLight.r * weight); moonTable[value * 3 + 1] = Math.round(moonLight.g * weight); moonTable[value * 3 + 2] = Math.round(moonLight.b * weight);
      }
      this.tableSkyRevision = this.skyRevision;
    }
    const diffuseR = this.skyDiffuseR, diffuseG = this.skyDiffuseG, diffuseB = this.skyDiffuseB;
    const hasMoon = this.moonActiveOmni;
    const hasSun = this.sunActiveOmni;
    let resolved = 0;
    for (let y = 0; y < height; y++) {
      const first = y * width + (spans ? this.spanFrom[y]! : 0);
      const end = y * width + (spans ? this.spanTo[y]! : width);
      if (first >= end) continue;
      resolved += end - first;
      for (let index = first; index < end; index++) {
        const out = index * 4;
        const c = contact[index]!;
        if (c === 0) {
          if (hasSun && !hasMoon) {
            const s = sun[index]! * 3;
            const sr = sunTable[s]!, sg = sunTable[s + 1]!, sb = sunTable[s + 2]!;
            const lr = local[out]!, lg = local[out + 1]!, lb = local[out + 2]!;
            pixels[out] = diffuseR >= sr ? (diffuseR >= lr ? diffuseR : lr) : (sr >= lr ? sr : lr);
            pixels[out + 1] = diffuseG >= sg ? (diffuseG >= lg ? diffuseG : lg) : (sg >= lg ? sg : lg);
            pixels[out + 2] = diffuseB >= sb ? (diffuseB >= lb ? diffuseB : lb) : (sb >= lb ? sb : lb);
          } else if (!hasSun && hasMoon) {
            const m = moon[index]! * 3;
            const mr = moonTable[m]!, mg = moonTable[m + 1]!, mb = moonTable[m + 2]!;
            const lr = local[out]!, lg = local[out + 1]!, lb = local[out + 2]!;
            pixels[out] = diffuseR >= mr ? (diffuseR >= lr ? diffuseR : lr) : (mr >= lr ? mr : lr);
            pixels[out + 1] = diffuseG >= mg ? (diffuseG >= lg ? diffuseG : lg) : (mg >= lg ? mg : lg);
            pixels[out + 2] = diffuseB >= mb ? (diffuseB >= lb ? diffuseB : lb) : (mb >= lb ? mb : lb);
          } else if (!hasSun && !hasMoon) {
            const lr = local[out]!, lg = local[out + 1]!, lb = local[out + 2]!;
            pixels[out] = diffuseR >= lr ? diffuseR : lr;
            pixels[out + 1] = diffuseG >= lg ? diffuseG : lg;
            pixels[out + 2] = diffuseB >= lb ? diffuseB : lb;
          } else {
            const s = sun[index]! * 3, m = moon[index]! * 3;
            pixels[out] = Math.max(diffuseR, sunTable[s]!, moonTable[m]!, local[out]!);
            pixels[out + 1] = Math.max(diffuseG, sunTable[s + 1]!, moonTable[m + 1]!, local[out + 1]!);
            pixels[out + 2] = Math.max(diffuseB, sunTable[s + 2]!, moonTable[m + 2]!, local[out + 2]!);
          }
          pixels[out + 3] = 255;
          continue;
        }
        const transmission = 1 - c / 255 * 0.18;
        const sunWeight = (1 - sun[index]! / 255) * transmission;
        const moonWeight = (1 - moon[index]! / 255) * transmission;
        pixels[out] = Math.max(Math.round(sky.diffuse.r * transmission), Math.round(sunLight.r * sunWeight), Math.round(moonLight.r * moonWeight), local[out]!);
        pixels[out + 1] = Math.max(Math.round(sky.diffuse.g * transmission), Math.round(sunLight.g * sunWeight), Math.round(moonLight.g * moonWeight), local[out + 1]!);
        pixels[out + 2] = Math.max(Math.round(sky.diffuse.b * transmission), Math.round(sunLight.b * sunWeight), Math.round(moonLight.b * moonWeight), local[out + 2]!);
        pixels[out + 3] = 255;
      }
    }
    if (resolved === 0) return;
    raster.revision++; this.diagnostics.rgbMerges++; this.diagnostics.mergedTexels += resolved;
  }
  /** Read-only diagnostic seam: callers must never mutate retained arrays. */
  coverageSnapshot(): readonly { readonly static: ReceiverCoverageChannels }[] {
    return [...this.coverageFields.values()].flatMap((bucket) => bucket.map((plane) => ({ static: plane.fixed })));
  }
  get retainedMaskBytes(): number { return this.cache.bytes + this.preparedBytes; }
  get retainedRasterBytes(): number { return this.rasterBytes + this.localScratch.byteLength + this.spanFrom.byteLength + this.spanTo.byteLength; }
  get retainedCoverageBytes(): number { return this.coverageBytes; }
  reset(): void {
    this.spanFrom = new Int32Array(0); this.spanTo = new Int32Array(0);
    this.generation++; this.revision++; this.skyRevision++; this.staticGeneration++;
    this.prepared.clear(); this.preparedBytes = 0; this.rasters.clear(); this.rasterBytes = 0; this.rasterCount = 0;
    this.coverageFields.clear(); this.coverageBytes = 0; this.coverageCount = 0; this.skySignature = []; this.movingSignature = [];
    this.recycledCoverage.length = 0; this.recycledRasterArrays.length = 0; this.localScratch = new Uint8ClampedArray(0);
    this.staticCasters = EMPTY_CASTERS; this.movingCasters = EMPTY_CASTERS; this.staticIdentity = undefined; this.skyValue = null; this.uprightDiffuse = null; this.geometryKey = -1;
    this.tableSkyRevision = -1; this.skyDiffuseR = this.skyDiffuseG = this.skyDiffuseB = 0; this.sunActiveOmni = this.moonActiveOmni = false;
    this.displaySun = null; this.displayMoon = null; this.pending = null; this.fade = null; this.degree = null; this.stampPools.clear();
    this.cache.reset(); this.identities.reset(); this.activeMasks.clear();
    for (const key of Object.keys(this.diagnostics) as (keyof typeof this.diagnostics)[]) this.diagnostics[key] = 0;
  }
}
