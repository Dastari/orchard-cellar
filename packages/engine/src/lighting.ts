import { caveSight } from './cave-sight.js';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import { mergeLightField, type LightField } from './light-field.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { daylightHoursAtTick } from '@orchard/sim/celestial-lighting';
import { authorityDayProgress, dayProgressAtClockTime, lunarIlluminationAtAuthorityTick } from '@orchard/sim/time';
import { TERRAIN_LEVEL_COUNT } from '@orchard/sim/terrain-elevation';
import {
  LIGHT_BANDS,
  QuantizedLightFlood,
  type LightFacing,
  type LightProfile,
} from './light-flood.js';
import { buildLightOcclusionPrefix, rasterizeLightOcclusion, type LightOcclusionMap, type LightTrunkOccluder } from './light-occlusion.js';
import type { TerrainArray } from './terrain-sampling.js';
import { terrainTileBounds } from './terrain-index.js';

/** A new animation frame anywhere on the map can replace the list. Local light
 * sees only blockers and receiver pixels within its padded window. Compare by
 * index because that is how rasterizeLightOcclusion numbers overlapping owners. */
function sameLocalOcclusion(a: LightOcclusionMap | null, b: LightOcclusionMap | null,
  x: number, y: number, width: number, height: number): boolean {
  if (a === b) return true;
  if (a === null || b === null || a.width !== b.width || a.height !== b.height || a.originX !== b.originX || a.originY !== b.originY
    || a.hardBlocked !== b.hardBlocked || a.frontFaces !== b.frontFaces || a.terrainOccluders !== b.terrainOccluders
    || (a.spriteOccluders !== b.spriteOccluders && (a.spriteOccluders.length || b.spriteOccluders.length))
    || (a.softObstacles !== b.softObstacles && (a.softObstacles.length || b.softObstacles.length))) return false;
  const left = x * 16, top = y * 16, right = left + width * 16, bottom = top + height * 16;
  const touches = (trunk: LightTrunkOccluder | undefined): boolean => {
    if (trunk === undefined || trunk.occludesLocalLight === false) return false;
    const { receiver, obstacle } = trunk;
    if (receiver !== null && receiver.left < right && receiver.top < bottom
      && receiver.left + receiver.width > left && receiver.top + receiver.height > top) return true;
    return obstacle.left < right * FIXED_UNITS_PER_PIXEL && obstacle.right >= left * FIXED_UNITS_PER_PIXEL
      && obstacle.top < bottom * FIXED_UNITS_PER_PIXEL && obstacle.bottom >= top * FIXED_UNITS_PER_PIXEL;
  };
  const old = a.trunkOccluders, next = b.trunkOccluders;
  for (let i = 0, count = Math.max(old.length, next.length); i < count; i++) {
    if (old[i] !== next[i] && (touches(old[i]) || touches(next[i]))) return false;
  }
  return true;
}

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface PointLight {
  readonly worldX: number;
  readonly worldY: number;
  /** Ground-plane Y used to decide whether this emitter is in front of or
   * behind south-facing top-down artwork. Defaults to the emitter's Y. */
  readonly receiverDirectionWorldY?: number;
  readonly radiusTiles: number;
  readonly color: RgbColor;
  readonly strengthPerMille?: number;
  readonly intensityPerMille?: number;
  readonly facing?: LightFacing;
  readonly profile?: LightProfile;
  /** The light without flame flicker (radius and strength), for Basic lighting's steady pools (BUG-061). Set by the
   * producers that apply flicker; absent, the light is already steady. */
  readonly steady?: { readonly radiusTiles: number; readonly strengthPerMille: number };
  /** Integer terrain plane sampled at the emitter's ground contact. Lights
   * share shadows only with geometry on that plane. */
  readonly elevationLayer?: number;
  /** Hangs in the air before whatever stands there and glows by itself, so nothing shades it: a door of light in front
   * of a cliff, whose lamp would otherwise sit inside the rock. */
  readonly open?: boolean;
  /** Minimum personal sight, independent of lamps and their shadows. */
  readonly sight?: boolean;
  /** Light worked out beforehand. It takes the place of colour and falloff; radius and position only say where it can be seen. */
  readonly field?: LightField;
}
/** The layer without anything in it, for lights that are `open`. */
const OPEN_LAYER = -32_768;

export const LIGHTING_MODELS = ['classic', 'unified'] as const;
export type LightingModel = (typeof LIGHTING_MODELS)[number];

/** Unified's directional correction belongs to upright artwork, not to
 * ground-plane decals. Keeping this semantic beside the lighting model makes
 * receiver intent explicit at painter-queue insertion sites. */
/** Which light a thing takes: the ground its own pixels lie on, the side turned to the viewer, or, for something as
 * small as an arrow, whatever falls on the place where it is. */
export type UnifiedLightReceiver = 'flat' | 'south' | 'omni';

export function unifiedDecorationLightReceiver(kind: string): UnifiedLightReceiver {
  if (kind === 'camp_pond' || kind === 'nature_fish_shadow' || kind === 'nature_lily_pad'
    || kind === 'fisher_dock') {
    return 'flat';
  }
  return 'south';
}

/** Classic is the default while seasonal rendering is being optimized. */
export function lightingModelFromStoredValue(value: string | null): LightingModel {
  return value === 'unified' ? 'unified' : 'classic';
}

interface RasterizedOcclusionLayer {
  readonly occlusion: Uint8Array;
  readonly trunkOwners: Uint16Array;
  readonly receiverOwners: Uint16Array;
  readonly relitReceiverOwners: Uint16Array;
  readonly trunkCellIndices: Uint32Array;
  readonly occlusionPrefix: Uint32Array;
  trunkCellCount: number;
  cleanEmpty: boolean;
}

interface QuantizedLight {
  readonly hash: number;
  readonly wx: number;
  readonly wy: number;
  readonly rdy: number;
  readonly radius: number;
  readonly strength: number;
  readonly intensity: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly facing: number;
  readonly profile: number;
  readonly elevation: number;
  readonly source: PointLight;
}

interface SteadyElevationCache {
  lights: QuantizedLight[];
  indices: number[];
  receiverPixels: Uint8ClampedArray;
  receiverFaceRgb: Uint8ClampedArray | null;
  southFacePixels: Uint8Array | null;
}

function lightProfileKey(light: PointLight): number {
  const profile = light.profile === 'flame' ? 1 : light.profile === 'pulse' ? 2 : light.profile === 'streetlamp' ? 3 : 0;
  return profile + (light.open ? 4 : 0) + (light.sight ? 8 : 0);
}

function quantizeLight(light: PointLight): QuantizedLight {
  const wx = Math.round(light.worldX * LIGHT_POSITION_SUBPIXELS_PER_WORLD_PIXEL);
  const wy = Math.round(light.worldY * LIGHT_POSITION_SUBPIXELS_PER_WORLD_PIXEL);
  const rdy = Math.round((light.receiverDirectionWorldY ?? light.worldY) * LIGHT_POSITION_SUBPIXELS_PER_WORLD_PIXEL);
  const radius = Math.round(light.radiusTiles * 100);
  const strength = light.strengthPerMille ?? 1000;
  const intensity = light.intensityPerMille ?? 1000;
  const r = light.color.r;
  const g = light.color.g;
  const b = light.color.b;
  const facing = light.facing === 'up' ? 1 : light.facing === 'right' ? 2 : light.facing === 'down' ? 3 : light.facing === 'left' ? 4 : 0;
  const profile = lightProfileKey(light);
  const elevation = light.elevationLayer ?? 0;
  let hash = 2_166_136_261;
  hash = mixLightHash(hash, wx);
  hash = mixLightHash(hash, wy);
  hash = mixLightHash(hash, rdy);
  hash = mixLightHash(hash, radius);
  hash = mixLightHash(hash, strength);
  hash = mixLightHash(hash, intensity);
  hash = mixLightHash(hash, r);
  hash = mixLightHash(hash, g);
  hash = mixLightHash(hash, b);
  hash = mixLightHash(hash, facing);
  hash = mixLightHash(hash, profile);
  hash = mixLightHash(hash, elevation);
  hash = mixLightHash(hash, light.field?.id ?? 0);
  return { hash, wx, wy, rdy, radius, strength, intensity, r, g, b, facing, profile, elevation, source: light };
}

function quantizedLightEquals(a: QuantizedLight, b: QuantizedLight): boolean {
  return a.hash === b.hash && a.wx === b.wx && a.wy === b.wy && a.rdy === b.rdy
    && a.radius === b.radius && a.strength === b.strength && a.intensity === b.intensity
    && a.r === b.r && a.g === b.g && a.b === b.b && a.facing === b.facing
    && a.profile === b.profile && a.elevation === b.elevation && a.source.field === b.source.field;
}

function quantizedLightListEquals(a: readonly QuantizedLight[], b: readonly QuantizedLight[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!quantizedLightEquals(a[i]!, b[i]!)) return false;
  }
  return true;
}

function stampFlameHaloDirect(
  haloPixels: Uint8ClampedArray,
  width: number,
  height: number,
  minTileX: number,
  minTileY: number,
  light: PointLight,
): void {
  if (light.profile !== 'flame') return;
  const initialStrength = Math.max(0, Math.min(1200, Math.round(light.strengthPerMille ?? 1000)));
  if (initialStrength === 0) return;
  const offsetX = light.facing === 'right' ? 1 : light.facing === 'left' ? -1 : 0;
  const offsetY = light.facing === 'down' ? 1 : light.facing === 'up' ? -1 : 0;
  const centerX = lightmapCoordinate(light.worldX, minTileX, LIGHT_TEXELS_PER_TILE) + offsetX;
  const centerY = lightmapCoordinate(light.worldY, minTileY, LIGHT_TEXELS_PER_TILE) + offsetY;
  const radius = 1.5;
  const peakAlpha = 24 * initialStrength / 1000;
  const minX = Math.max(0, Math.floor(centerX - radius));
  const minY = Math.max(0, Math.floor(centerY - radius));
  const maxX = Math.min(width - 1, Math.ceil(centerX + radius));
  const maxY = Math.min(height - 1, Math.ceil(centerY + radius));
  if (minX > maxX || minY > maxY) return;
  for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) {
    const distance = Math.hypot(x - centerX, y - centerY);
    if (distance >= radius) continue;
    const falloff = 1 - distance / radius;
    const alpha = Math.round(peakAlpha * falloff * falloff);
    if (alpha <= 0) continue;
    const offset = (y * width + x) * 4;
    if (alpha <= (haloPixels[offset + 3] ?? 0)) continue;
    haloPixels[offset] = light.color.r;
    haloPixels[offset + 1] = light.color.g;
    haloPixels[offset + 2] = light.color.b;
    haloPixels[offset + 3] = alpha;
  }
}

/** Quarter-tile spatial sampling keeps flood work bounded; 8-bit falloff,
 * fractional seeds and bilinear composition provide smooth visual movement. */
export const LIGHT_TEXELS_PER_TILE = 4;
/** Align prepared lightmap windows with the 64-pixel receiver plane snap so
 * walking reuses cached occlusion layers and steady light fields across 4 tiles. */
const LIGHT_WINDOW_SNAP_TILES = 4;
/** Lamps may stand on every step of a mountain in one view. */
const MAX_RECEIVER_LIGHT_LEVELS = TERRAIN_LEVEL_COUNT;
export const LIGHTMAP_TEXELS_PER_TILE = LIGHT_TEXELS_PER_TILE;
export const LIGHT_POSITION_SUBPIXELS_PER_WORLD_PIXEL = 4;

interface AmbientKeyframe {
  readonly progress: number;
  readonly color: RgbColor;
}

const NIGHTFALL_START = dayProgressAtClockTime(22, 30);
const FULL_NIGHT_START = dayProgressAtClockTime(23);
const PRE_DAWN_START = dayProgressAtClockTime(4, 30);
const NIGHT_END = dayProgressAtClockTime(5);

const AMBIENT_KEYFRAMES: readonly AmbientKeyframe[] = [
  { progress: 0, color: { r: 222, g: 174, b: 126 } }, // 06:00
  { progress: dayProgressAtClockTime(8), color: { r: 255, g: 255, b: 255 } },
  { progress: dayProgressAtClockTime(22), color: { r: 255, g: 255, b: 255 } },
  { progress: NIGHTFALL_START, color: { r: 166, g: 128, b: 157 } },
  { progress: FULL_NIGHT_START, color: { r: 89, g: 89, b: 105 } },
  { progress: PRE_DAWN_START, color: { r: 89, g: 89, b: 105 } },
  { progress: NIGHT_END, color: { r: 222, g: 174, b: 126 } },
  { progress: 1, color: { r: 222, g: 174, b: 126 } }, // next day's 06:00
];

export function lunarNightWeightAtProgress(dayProgress: number): number {
  const progress = Math.max(0, Math.min(1, dayProgress));
  if (progress <= NIGHTFALL_START) return 0;
  if (progress < FULL_NIGHT_START) {
    return (progress - NIGHTFALL_START) / (FULL_NIGHT_START - NIGHTFALL_START);
  }
  if (progress <= PRE_DAWN_START) return 1;
  if (progress < NIGHT_END) {
    return 1 - (progress - PRE_DAWN_START) / (NIGHT_END - PRE_DAWN_START);
  }
  return 0;
}

export const NEW_MOON_NIGHT_AMBIENT: RgbColor = { r: 20, g: 20, b: 32 };
export const FULL_MOON_NIGHT_AMBIENT: RgbColor = { r: 89, g: 89, b: 105 };

export const LANTERN_LIGHT: RgbColor = { r: 255, g: 217, b: 160 };
export const TORCH_LIGHT: RgbColor = { r: 255, g: 184, b: 104 };
export const CAMPFIRE_LIGHT: RgbColor = { r: 255, g: 205, b: 132 };
export const CAMPFIRE_LIGHT_RADIUS_TILES = 12;
export const TORCH_LIGHT_RADIUS_TILES = CAMPFIRE_LIGHT_RADIUS_TILES * 0.3;
export const LANTERN_LIGHT_RADIUS_TILES = CAMPFIRE_LIGHT_RADIUS_TILES * 0.75;

export function playerLightPosition(worldX: number, footY: number): readonly [number, number] {
  return [worldX, footY - 12];
}

function perceivedLight(color: RgbColor): number {
  return color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
}

/** Left, right and in front of a foot, in light texels of 4 world pixels (x, y): just outside a thing of one tile. */
const STANDING_LIGHT_POINTS = [-3.5, 1.5, 3.5, 1.5, 0, 3.5] as const;
/** How much of the light on the ground a standing thing takes, wherever the lamp is. */
const GROUND_GLOW = 0.65;
const towardsLightAround = (foot: number, around: number): number => Math.round(foot + (around - foot) * (around > foot ? 0.5 : 0.25));

function southFaceLightFactor(dx: number, dy: number): number {
  const distance = Math.hypot(dx, dy);
  if (distance < 0.25) return 1;
  const frontDot = dy / distance;
  const sideBand = 0.35;
  if (frontDot <= -sideBand) return 0;
  if (frontDot >= sideBand) return 1;
  return (frontDot + sideBand) / (sideBand * 2);
}

/** Pre-darkens only the authored alpha pixels of a south-facing sprite so the
 * later shared lightmap cannot illuminate its visible front from behind. The
 * compensation is deliberately applied at sprite resolution rather than to
 * quarter-tile light texels; that keeps adjacent ground and foreground actors
 * untouched and avoids a bilinear halo around irregular silhouettes. */
export function southFacingReceiverBrightness(
  footX: number,
  footY: number,
  ambient: RgbColor,
  lights: readonly PointLight[],
  receiverElevationLayer?: number,
): number {
  const ambientLevel = perceivedLight(ambient);
  let unrestricted = ambientLevel;
  let facingRestricted = ambientLevel;
  for (const light of lights) {
    if (receiverElevationLayer !== undefined
      && (light.elevationLayer ?? 0) !== receiverElevationLayer) continue;
    const dx = light.worldX - footX;
    const emitterDy = light.worldY - footY;
    const absoluteX = Math.abs(dx);
    const absoluteY = Math.abs(emitterDy);
    const octileDistance = Math.max(absoluteX, absoluteY) + Math.min(absoluteX, absoluteY) * 0.5;
    const strength = Math.max(
      0,
      (light.strengthPerMille ?? 1000) / 1000 - octileDistance / Math.max(1, light.radiusTiles * 16),
    );
    if (strength <= 0) continue;
    const contribution = perceivedLight(light.color) * strength * (light.intensityPerMille ?? 1000) / 1000;
    unrestricted = Math.max(unrestricted, contribution);
    const directionY = (light.receiverDirectionWorldY ?? light.worldY) - footY;
    facingRestricted = Math.max(
      facingRestricted,
      contribution * southFaceLightFactor(dx, directionY),
    );
  }
  return unrestricted <= 0 ? 1 : Math.max(0, Math.min(1, facingRestricted / unrestricted));
}

function lerp(left: number, right: number, amount: number): number {
  return Math.round(left + (right - left) * amount);
}

function mixLightHash(hash: number, value: number): number {
  return Math.imul(hash ^ value, 16_777_619) >>> 0;
}

export interface DaylightWindow {
  readonly sunrise: number;
  readonly sunset: number;
}

function seasonalAmbient(clockHours: number, { sunrise, sunset }: DaylightWindow): { readonly base: RgbColor; readonly lunarWeight: number } {
  const DAWN: RgbColor = { r: 222, g: 174, b: 126 };
  const DAY: RgbColor = { r: 255, g: 255, b: 255 };
  const DUSK: RgbColor = { r: 166, g: 128, b: 157 };
  const preDawn = sunrise - 0.5;
  const fullDay = sunrise + 1.5;
  const nightfall = sunset + 0.5;
  const fullNight = sunset + 1;
  const blend = (a: RgbColor, b: RgbColor, t: number): RgbColor => ({
    r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t),
  });
  if (clockHours >= fullNight || clockHours <= preDawn) return { base: FULL_MOON_NIGHT_AMBIENT, lunarWeight: 1 };
  if (clockHours < sunrise) {
    const t = (clockHours - preDawn) / (sunrise - preDawn);
    return { base: blend(FULL_MOON_NIGHT_AMBIENT, DAWN, t), lunarWeight: 1 - t };
  }
  if (clockHours < fullDay) {
    return { base: blend(DAWN, DAY, (clockHours - sunrise) / (fullDay - sunrise)), lunarWeight: 0 };
  }
  if (clockHours <= sunset) return { base: DAY, lunarWeight: 0 };
  if (clockHours < nightfall) {
    return { base: blend(DAY, DUSK, (clockHours - sunset) / (nightfall - sunset)), lunarWeight: 0 };
  }
  const t = (clockHours - nightfall) / (fullNight - nightfall);
  return { base: blend(DUSK, FULL_MOON_NIGHT_AMBIENT, t), lunarWeight: t };
}

export function ambientAtProgress(
  dayProgress: number,
  rainDarkening = 0,
  lunarIlluminationPerMille = 1000,
  daylight?: DaylightWindow,
): RgbColor {
  const progress = Math.max(0, Math.min(1, dayProgress));
  let base: RgbColor;
  let lunarWeight: number;
  if (daylight !== undefined) {
    const clockHours = (6 + progress * 24) % 24;
    ({ base, lunarWeight } = seasonalAmbient(clockHours, daylight));
  } else {
    let left = AMBIENT_KEYFRAMES[0] ?? { progress: 0, color: { r: 255, g: 255, b: 255 } };
    let right = AMBIENT_KEYFRAMES.at(-1) ?? left;
    for (let index = 1; index < AMBIENT_KEYFRAMES.length; index += 1) {
      const candidate = AMBIENT_KEYFRAMES[index];
      if (candidate === undefined || candidate.progress < progress) {
        if (candidate !== undefined) left = candidate;
        continue;
      }
      right = candidate;
      break;
    }
    const span = Math.max(0.0001, right.progress - left.progress);
    const amount = Math.max(0, Math.min(1, (progress - left.progress) / span));
    base = {
      r: lerp(left.color.r, right.color.r, amount),
      g: lerp(left.color.g, right.color.g, amount),
      b: lerp(left.color.b, right.color.b, amount),
    };
    lunarWeight = lunarNightWeightAtProgress(progress);
  }
  const moon = Math.max(0, Math.min(1000, lunarIlluminationPerMille)) / 1000;
  const lunarNight = {
    r: lerp(NEW_MOON_NIGHT_AMBIENT.r, FULL_MOON_NIGHT_AMBIENT.r, moon),
    g: lerp(NEW_MOON_NIGHT_AMBIENT.g, FULL_MOON_NIGHT_AMBIENT.g, moon),
    b: lerp(NEW_MOON_NIGHT_AMBIENT.b, FULL_MOON_NIGHT_AMBIENT.b, moon),
  };
  const weather = 1 - Math.max(0, Math.min(0.18, rainDarkening));
  return {
    r: Math.max(NEW_MOON_NIGHT_AMBIENT.r, Math.round(lerp(base.r, lunarNight.r, lunarWeight) * weather)),
    g: Math.max(NEW_MOON_NIGHT_AMBIENT.g, Math.round(lerp(base.g, lunarNight.g, lunarWeight) * weather)),
    b: Math.max(NEW_MOON_NIGHT_AMBIENT.b, Math.round(lerp(base.b, lunarNight.b, lunarWeight) * weather)),
  };
}

export function ambientAtTick(authorityTick: bigint, rainDarkening = 0): RgbColor {
  return ambientAtProgress(
    authorityDayProgress(authorityTick),
    rainDarkening,
    lunarIlluminationAtAuthorityTick(authorityTick),
    daylightHoursAtTick(authorityTick),
  );
}

export function fillLightmap(buffer: Uint8ClampedArray, ambient: RgbColor): void {
  for (let index = 0; index < buffer.length; index += 4) {
    buffer[index] = ambient.r;
    buffer[index + 1] = ambient.g;
    buffer[index + 2] = ambient.b;
    buffer[index + 3] = 255;
  }
}

/** Converts a world point to a texel index where texels sample evenly within
 * each tile. A value of one retains the original tile-centre coordinate rule. */
export function lightmapCoordinate(
  worldPixels: number,
  firstTile: number,
  texelsPerTile = 1,
): number {
  return (worldPixels / 16 - firstTile) * texelsPerTile - 0.5;
}

export function stampPointLight(
  buffer: Uint8ClampedArray,
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  radius: number,
  color: RgbColor,
): void {
  const safeRadius = Math.max(0.001, radius);
  const minX = Math.max(0, Math.floor(centerX - safeRadius));
  const minY = Math.max(0, Math.floor(centerY - safeRadius));
  const maxX = Math.min(width - 1, Math.ceil(centerX + safeRadius));
  const maxY = Math.min(height - 1, Math.ceil(centerY + safeRadius));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.hypot(x - centerX, y - centerY);
      if (distance > safeRadius) continue;
      const strength = 1 - distance / safeRadius;
      const band = Math.max(0, Math.min(LIGHT_BANDS, Math.round(strength * LIGHT_BANDS)));
      if (band === 0) continue;
      const offset = (y * width + x) * 4;
      buffer[offset] = Math.max(buffer[offset] ?? 0, Math.round(color.r * band / LIGHT_BANDS));
      buffer[offset + 1] = Math.max(buffer[offset + 1] ?? 0, Math.round(color.g * band / LIGHT_BANDS));
      buffer[offset + 2] = Math.max(buffer[offset + 2] ?? 0, Math.round(color.b * band / LIGHT_BANDS));
    }
  }
}

let surfaceRevision = 0;
export class TileLightmap {
  private surfaces: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; haloCanvas: HTMLCanvasElement; haloContext: CanvasRenderingContext2D } | null = null;
  private floodValue: QuantizedLightFlood | null = null;
  private get flood(): QuantizedLightFlood { return this.floodValue ??= new QuantizedLightFlood(); }
  private ensureSurfaces() {
    if (this.surfaces !== null) return this.surfaces;
    const canvas = document.createElement('canvas');
    const haloCanvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const haloContext = haloCanvas.getContext('2d');
    if (context === null || haloContext === null) throw new Error('Lightmap Canvas 2D unavailable');
    return this.surfaces = { canvas, context, haloCanvas, haloContext };
  }
  private get canvas(): HTMLCanvasElement { return this.ensureSurfaces().canvas; }
  private get context(): CanvasRenderingContext2D { return this.ensureSurfaces().context; }
  private get haloCanvas(): HTMLCanvasElement { return this.ensureSurfaces().haloCanvas; }
  private get haloContext(): CanvasRenderingContext2D { return this.ensureSurfaces().haloContext; }
  private image: ImageData | null = null;
  private haloImage: ImageData | null = null;
  private pixels = new Uint8ClampedArray(0);
  private lightPixels = new Uint8ClampedArray(0);
  private haloPixels = new Uint8ClampedArray(0);
  private readonly southFacePixelsByElevation = new Map<number, Uint8Array>();
  private readonly receiverPixelsByElevation = new Map<number, Uint8ClampedArray>();
  private readonly receiverFaceRgbByElevation = new Map<number, Uint8ClampedArray>();
  private readonly lastLightsByElevation = new Map<number, QuantizedLight[]>();
  private readonly steadyByElevation = new Map<number, SteadyElevationCache>();
  private readonly elevationReceiverRevisions = new Map<number, number>();
  private baseReceiverRevision = 0;
  private retainedReceiverFields = false;
  private readonly occlusionLayers = new Map<number, RasterizedOcclusionLayer>();
  private floodTexelsVisitedValue = 0;
  private floodMsValue = 0;
  private fieldRebuildsValue = 0;
  private receiverRevisionValue = 0;
  private occlusionRebuildsValue = 0;
  private occlusionCacheHitsValue = 0;
  private boundsResizeMsValue = 0;
  private rasterizeMsValue = 0;
  private mergeMsValue = 0;
  private uploadMsValue = 0;
  private receiverMsValue = 0;
  private compositeMsValue = 0;
  private lastMinTileX = Number.NaN;
  private lastMinTileY = Number.NaN;
  private lastLightSignature = Number.NaN;
  private lastActiveLightCount = 0;
  private lastAmbientSignature = Number.NaN;
  private lastOcclusionMap: LightOcclusionMap | null = null;
  private lastLightingModel: LightingModel = 'classic';
  private haloVisible = false;
  private pendingOverlay: RgbColor | null = null;
  private readonly spareLayers: RasterizedOcclusionLayer[] = [];
  private readonly activeLightsScratch: PointLight[] = [];
  private preparedMinTileX = 0;
  private preparedMinTileY = 0;
  private preparedTileWidth = 1;
  private preparedTileHeight = 1;
  private readonly lightmapFrameTimes = new Float32Array(60);
  private lightmapFrameCursor = 0;
  private lightmapFrameCount = 0;

  /** Drop all lighting-only backing stores without allocating replacements. */
  reset(): void {
    this.pendingOverlay = null; this.spareLayers.length = 0;
    this.receiverRevisionValue++;
    this.baseReceiverRevision = this.receiverRevisionValue;
    this.elevationReceiverRevisions.clear();
    this.lastLightsByElevation.clear();
    this.steadyByElevation.clear();
    if (this.surfaces !== null) {
      this.surfaces.canvas.width = this.surfaces.canvas.height = 0;
      this.surfaces.haloCanvas.width = this.surfaces.haloCanvas.height = 0;
    }
    this.surfaces = null; this.floodValue = null;
    this.image = null; this.haloImage = null;
    this.pixels = new Uint8ClampedArray(0); this.lightPixels = new Uint8ClampedArray(0); this.haloPixels = new Uint8ClampedArray(0);
    this.southFacePixelsByElevation.clear(); this.occlusionLayers.clear();
    this.receiverPixelsByElevation.clear(); this.receiverFaceRgbByElevation.clear(); this.retainedReceiverFields = false;
    this.lastOcclusionMap = null; this.haloVisible = false; this.lastActiveLightCount = 0;
    this.activeLightsScratch.length = 0;
    this.lastMinTileX = this.lastMinTileY = this.lastLightSignature = this.lastAmbientSignature = Number.NaN;
    this.floodTexelsVisitedValue = this.floodMsValue = this.fieldRebuildsValue = 0;
    this.occlusionRebuildsValue = this.occlusionCacheHitsValue = 0;
    this.boundsResizeMsValue = this.rasterizeMsValue = this.mergeMsValue = this.uploadMsValue = this.receiverMsValue = this.compositeMsValue = 0;
    this.lightmapFrameTimes.fill(0); this.lightmapFrameCursor = this.lightmapFrameCount = 0;
  }
  get retainedSurfaceBytes(): number {
    return this.surfaces === null ? 0 : this.surfaces.canvas.width * this.surfaces.canvas.height * 8;
  }

  get floodTexelsVisited(): number { return this.floodTexelsVisitedValue; }
  get floodMs(): number { return this.floodMsValue; }
  get fieldRebuilds(): number { return this.fieldRebuildsValue; }
  /** Monotonic identity of local receiver bytes, including reset and resizing. */
  get receiverRevision(): number { return this.receiverRevisionValue; }
  /** Per-elevation monotonic revision so unchanged elevation planes skip merges/uploads. */
  receiverRevisionForElevation(elevation: number): number {
    return this.elevationReceiverRevisions.get(elevation) ?? this.baseReceiverRevision;
  }
  get occlusionRebuilds(): number { return this.occlusionRebuildsValue; }
  get occlusionCacheHits(): number { return this.occlusionCacheHitsValue; }
  get boundsResizeMs(): number { return this.boundsResizeMsValue; }
  get rasterizeMs(): number { return this.rasterizeMsValue; }
  get mergeMs(): number { return this.mergeMsValue; }
  get uploadMs(): number { return this.uploadMsValue; }
  get receiverMs(): number { return this.receiverMsValue; }
  get compositeMs(): number { return this.compositeMsValue; }
  get averageMs(): number {
    let total = 0;
    for (let index = 0; index < this.lightmapFrameCount; index += 1) total += this.lightmapFrameTimes[index] ?? 0;
    return this.lightmapFrameCount === 0 ? 0 : total / this.lightmapFrameCount;
  }

  private lightSignature(lights: readonly PointLight[]): number {
    let hash = 2_166_136_261;
    hash = mixLightHash(hash, lights.length);
    for (const light of lights) {
      // Rebuild at quarter-world-pixel increments so the interpolated carried
      // light follows the rendered avatar rather than the 20 Hz authority step.
      hash = mixLightHash(hash, Math.round(light.worldX * LIGHT_POSITION_SUBPIXELS_PER_WORLD_PIXEL));
      hash = mixLightHash(hash, Math.round(light.worldY * LIGHT_POSITION_SUBPIXELS_PER_WORLD_PIXEL));
      hash = mixLightHash(hash, Math.round(
        (light.receiverDirectionWorldY ?? light.worldY) * LIGHT_POSITION_SUBPIXELS_PER_WORLD_PIXEL,
      ));
      hash = mixLightHash(hash, Math.round(light.radiusTiles * 100));
      hash = mixLightHash(hash, light.strengthPerMille ?? 1000);
      hash = mixLightHash(hash, light.intensityPerMille ?? 1000);
      hash = mixLightHash(hash, light.color.r);
      hash = mixLightHash(hash, light.color.g);
      hash = mixLightHash(hash, light.color.b);
      hash = mixLightHash(hash, light.facing === 'up' ? 1 : light.facing === 'right' ? 2 : light.facing === 'down' ? 3 : light.facing === 'left' ? 4 : 0);
      hash = mixLightHash(hash, lightProfileKey(light));
      hash = mixLightHash(hash, light.elevationLayer ?? 0);
      hash = mixLightHash(hash, light.field?.id ?? 0);
    }
    return hash;
  }

  prepare(
    terrain: TerrainArray,
    cameraX: number,
    cameraY: number,
    scale: number,
    viewportWidth: number,
    viewportHeight: number,
    ambient: RgbColor,
    lights: readonly PointLight[],
    occlusionMap: LightOcclusionMap | null = null,
    lightingModel: LightingModel = 'classic',
    retainReceiverFields = false,
  ): void {
    const boundsStartedAt = performance.now();
    this.floodMsValue = 0;
    this.boundsResizeMsValue = 0;
    this.rasterizeMsValue = 0;
    this.mergeMsValue = 0;
    this.uploadMsValue = 0;
    this.receiverMsValue = 0;
    this.compositeMsValue = 0;
    // Clamped to the terrain's own tiles (a chunk render window's, S4c).
    const bounds = terrainTileBounds(terrain);
    // Align with the 64-pixel receiver plane window (4 tiles) plus a scrolling
    // guard band so camera motion reuses occlusion and steady light fields for
    // 64 px of travel while maintaining constant buffer dimensions across the map.
    const snap = LIGHT_WINDOW_SNAP_TILES;
    const snapPixels = snap * 16;
    const originX = Math.floor(cameraX / 16), originY = Math.floor(cameraY / 16);
    const snapSpanX = (Math.ceil(viewportWidth / scale / snapPixels) + 3) * snap;
    const snapSpanY = (Math.ceil(viewportHeight / scale / snapPixels) + 3) * snap;
    const availX = Math.max(1, bounds.maxX - bounds.minX + 1);
    const availY = Math.max(1, bounds.maxY - bounds.minY + 1);
    const tileWidth = Math.min(availX, snapSpanX);
    const tileHeight = Math.min(availY, snapSpanY);
    const snappedMinX = Math.floor(originX / snap) * snap - snap;
    const snappedMinY = Math.floor(originY / snap) * snap - snap;
    const minTileX = Math.max(bounds.minX, Math.min(bounds.maxX - tileWidth + 1, snappedMinX));
    const minTileY = Math.max(bounds.minY, Math.min(bounds.maxY - tileHeight + 1, snappedMinY));
    const width = tileWidth * LIGHTMAP_TEXELS_PER_TILE;
    const height = tileHeight * LIGHTMAP_TEXELS_PER_TILE;
    this.resize(width, height);
    // Bound dynamic light work by the prepared window plus each light's exact
    // flood/halo reach so offscreen flickering or moving emitters cost zero work.
    const activeLights = this.activeLightsScratch;
    activeLights.length = 0;
    for (let i = 0; i < lights.length; i += 1) {
      const light = lights[i]!;
      const initialStrength = Math.max(0, Math.min(1200, Math.round(light.strengthPerMille ?? 1000)));
      if (initialStrength === 0) continue;
      const offsetX = light.facing === 'right' ? 1 : light.facing === 'left' ? -1 : 0;
      const offsetY = light.facing === 'down' ? 1 : light.facing === 'up' ? -1 : 0;
      const centerX = lightmapCoordinate(light.worldX, minTileX, LIGHT_TEXELS_PER_TILE) + offsetX;
      const centerY = lightmapCoordinate(light.worldY, minTileY, LIGHT_TEXELS_PER_TILE) + offsetY;
      const reach = Math.max(
        Math.ceil(light.radiusTiles * LIGHT_TEXELS_PER_TILE * initialStrength / 1000),
        light.profile === 'flame' ? 2 : 0,
      );
      if (centerX + reach < 0 || centerX - reach > width - 1 || centerY + reach < 0 || centerY - reach > height - 1) {
        continue;
      }
      activeLights.push(light);
    }
    const signature = this.lightSignature(activeLights);
    const occlusionWindowChanged = minTileX !== this.lastMinTileX || minTileY !== this.lastMinTileY
      || (occlusionMap !== this.lastOcclusionMap && (activeLights.length === 0
        || !sameLocalOcclusion(this.lastOcclusionMap, occlusionMap, minTileX, minTileY, tileWidth, tileHeight)));
    if (!occlusionWindowChanged) this.lastOcclusionMap = occlusionMap;
    if (occlusionWindowChanged) {
      // Rasterization overwrites all owner fields and the live prefix of indices.
      // On window crossings each lit elevation needs a full set of arrays again.
      const limit = activeLights.length === 0 ? 1 : MAX_RECEIVER_LIGHT_LEVELS;
      for (const layer of this.occlusionLayers.values()) {
        if (this.spareLayers.length >= limit) break;
        this.spareLayers.push(layer);
      }
      this.occlusionLayers.clear();
    }
    // An empty local field has identical samples at every world position.
    // A resize still invalidates the signature, and losing the last source
    // must clear any previous illumination before reusing this field.
    const rebuild = ((activeLights.length !== 0 || this.lastActiveLightCount !== 0) && occlusionWindowChanged)
      || signature !== this.lastLightSignature
      || lightingModel !== this.lastLightingModel || retainReceiverFields !== this.retainedReceiverFields;
    if (occlusionWindowChanged && !rebuild) {
      this.lastMinTileX = minTileX;
      this.lastMinTileY = minTileY;
      this.lastOcclusionMap = occlusionMap;
    }
    this.boundsResizeMsValue = performance.now() - boundsStartedAt;
    if (rebuild) {
      this.fieldRebuildsValue += 1;
      this.receiverRevisionValue++;
      const fullReset = occlusionWindowChanged
        || lightingModel !== this.lastLightingModel
        || retainReceiverFields !== this.retainedReceiverFields;
      if (fullReset) {
        this.baseReceiverRevision = this.receiverRevisionValue;
        this.elevationReceiverRevisions.clear();
        this.lastLightsByElevation.clear();
        this.steadyByElevation.clear();
      }
      if (!retainReceiverFields) this.lightPixels.fill(0);
      this.haloPixels.fill(0);
      if (!retainReceiverFields) {
        for (const facePixels of this.southFacePixelsByElevation.values()) facePixels.fill(0);
        this.receiverPixelsByElevation.clear(); this.receiverFaceRgbByElevation.clear();
      }
      this.floodTexelsVisitedValue = 0;
      const groupingStartedAt = performance.now();
      const lightsByElevation = new Map<number, QuantizedLight[]>();
      for (let i = 0; i < activeLights.length; i += 1) {
        const quantized = quantizeLight(activeLights[i]!);
        const group = lightsByElevation.get(quantized.elevation);
        if (group === undefined) lightsByElevation.set(quantized.elevation, [quantized]);
        else group.push(quantized);
      }
      if (retainReceiverFields && lightsByElevation.size > MAX_RECEIVER_LIGHT_LEVELS) throw new Error('receiver_light_level_budget_exceeded');
      if (retainReceiverFields) {
        for (const level of this.receiverPixelsByElevation.keys()) {
          if (!lightsByElevation.has(level)) {
            this.receiverPixelsByElevation.delete(level);
            this.receiverFaceRgbByElevation.delete(level);
            this.southFacePixelsByElevation.delete(level);
            this.lastLightsByElevation.delete(level);
            this.steadyByElevation.delete(level);
            this.elevationReceiverRevisions.set(level, this.receiverRevisionValue);
          }
        }
      } else {
        for (const level of this.lastLightsByElevation.keys()) {
          if (!lightsByElevation.has(level)) {
            this.lastLightsByElevation.delete(level);
            this.steadyByElevation.delete(level);
          }
        }
      }
      let floodMilliseconds = performance.now() - groupingStartedAt;
      let rasterizeMilliseconds = 0;
      let usedSteadyCache = false;
      const applyLight = (
        receiverPixels: Uint8ClampedArray,
        haloPixels: Uint8ClampedArray | null,
        light: PointLight,
        ground: RasterizedOcclusionLayer,
        southFacePixels: Uint8Array | null,
        receiverFaceRgb: Uint8ClampedArray | null,
      ) => {
        if (light.sight) return;
        if (light.field !== undefined) {
          mergeLightField(light.field, minTileX * LIGHT_TEXELS_PER_TILE, minTileY * LIGHT_TEXELS_PER_TILE, width, height, receiverPixels, southFacePixels, receiverFaceRgb);
          return;
        }
        const layer = light.open ? this.occlusionLayer(width, height, minTileX, minTileY, null, OPEN_LAYER) : ground;
        this.flood.apply(
          receiverPixels,
          haloPixels,
          width,
          height,
          {
            centerX: lightmapCoordinate(light.worldX, minTileX, LIGHT_TEXELS_PER_TILE),
            centerY: lightmapCoordinate(light.worldY, minTileY, LIGHT_TEXELS_PER_TILE),
            ...(light.receiverDirectionWorldY === undefined ? {} : {
              receiverDirectionCenterY: lightmapCoordinate(
                light.receiverDirectionWorldY, minTileY, LIGHT_TEXELS_PER_TILE,
              ),
            }),
            radius: light.radiusTiles * LIGHT_TEXELS_PER_TILE,
            color: light.color,
            ...(light.intensityPerMille === undefined ? {} : { intensityPerMille: light.intensityPerMille }),
            ...(light.strengthPerMille === undefined ? {} : { strengthPerMille: light.strengthPerMille }),
            ...(light.facing === undefined ? {} : { facing: light.facing }),
            ...(light.profile === undefined ? {} : { profile: light.profile }),
          },
          layer.occlusion,
          layer.occlusionPrefix,
          layer.trunkOwners,
          layer.receiverOwners,
          layer.trunkCellIndices,
          layer.trunkCellCount,
          layer.relitReceiverOwners,
          southFacePixels,
          receiverFaceRgb,
        );
        this.floodTexelsVisitedValue += this.flood.lastVisitedTexels;
      };
      for (const [elevation, elevationLights] of lightsByElevation) {
        const previousLights = fullReset ? undefined : this.lastLightsByElevation.get(elevation);
        const elevationUnchanged = retainReceiverFields
          && previousLights !== undefined
          && this.receiverPixelsByElevation.has(elevation)
          && quantizedLightListEquals(previousLights, elevationLights);
        if (elevationUnchanged) {
          usedSteadyCache = true;
          continue;
        }
        const receiverPixels = retainReceiverFields
          ? this.receiverLayer(this.receiverPixelsByElevation, elevation, width * height * 4)
          : this.lightPixels;
        const receiverFaceRgb = retainReceiverFields
          ? this.receiverLayer(this.receiverFaceRgbByElevation, elevation, width * height * 4)
          : null;
        const rasterStartedAt = performance.now();
        const layer = this.occlusionLayer(
          width, height, minTileX, minTileY, occlusionMap, elevation,
        );
        rasterizeMilliseconds += performance.now() - rasterStartedAt;
        const southFacePixels = lightingModel === 'unified'
          ? this.southFaceLayer(elevation, width * height)
          : null;
        const floodStartedAt = performance.now();
        let handled = false;
        if (retainReceiverFields && !fullReset && elevationLights.length >= 2) {
          const steady = this.steadyByElevation.get(elevation);
          if (steady !== undefined && steady.lights.length > 0 && steady.lights.length <= elevationLights.length) {
            // Fast path: steady lights stay in their exact indices across frames.
            let fastMatched = steady.indices.length === steady.lights.length;
            if (fastMatched) {
              for (let i = 0; i < steady.lights.length; i += 1) {
                const idx = steady.indices[i]!;
                if (idx >= elevationLights.length || !quantizedLightEquals(elevationLights[idx]!, steady.lights[i]!)) {
                  fastMatched = false;
                  break;
                }
              }
            }
            if (fastMatched) {
              receiverPixels.set(steady.receiverPixels);
              if (receiverFaceRgb !== null && steady.receiverFaceRgb !== null) receiverFaceRgb.set(steady.receiverFaceRgb);
              if (southFacePixels !== null && steady.southFacePixels !== null) southFacePixels.set(steady.southFacePixels);
              let steadyCursor = 0;
              for (let i = 0; i < elevationLights.length; i += 1) {
                if (steadyCursor < steady.indices.length && steady.indices[steadyCursor] === i) {
                  steadyCursor += 1;
                  continue;
                }
                applyLight(receiverPixels, null, elevationLights[i]!.source, layer, southFacePixels, receiverFaceRgb);
              }
              usedSteadyCache = true;
              handled = true;
            } else {
              const remaining = new Map<number, QuantizedLight[]>();
              for (const q of elevationLights) {
                const bucket = remaining.get(q.hash);
                if (bucket === undefined) remaining.set(q.hash, [q]);
                else bucket.push(q);
              }
              let allSteadyMatched = true;
              for (const cached of steady.lights) {
                const bucket = remaining.get(cached.hash);
                if (bucket === undefined) { allSteadyMatched = false; break; }
                const idx = bucket.findIndex(item => quantizedLightEquals(item, cached));
                if (idx < 0) { allSteadyMatched = false; break; }
                bucket.splice(idx, 1);
                if (bucket.length === 0) remaining.delete(cached.hash);
              }
              if (allSteadyMatched) {
                receiverPixels.set(steady.receiverPixels);
                if (receiverFaceRgb !== null && steady.receiverFaceRgb !== null) receiverFaceRgb.set(steady.receiverFaceRgb);
                if (southFacePixels !== null && steady.southFacePixels !== null) southFacePixels.set(steady.southFacePixels);
                for (const bucket of remaining.values()) {
                  for (const q of bucket) applyLight(receiverPixels, null, q.source, layer, southFacePixels, receiverFaceRgb);
                }
                usedSteadyCache = true;
                handled = true;
              }
            }
          }
          if (!handled && previousLights !== undefined && previousLights.length >= 2) {
            const prevBuckets = new Map<number, QuantizedLight[]>();
            for (const q of previousLights) {
              const bucket = prevBuckets.get(q.hash);
              if (bucket === undefined) prevBuckets.set(q.hash, [q]);
              else bucket.push(q);
            }
            const steadyLights: QuantizedLight[] = [];
            const steadyIndices: number[] = [];
            const dynamicLights: QuantizedLight[] = [];
            for (let i = 0; i < elevationLights.length; i += 1) {
              const q = elevationLights[i]!;
              const bucket = prevBuckets.get(q.hash);
              const idx = bucket === undefined ? -1 : bucket.findIndex(item => quantizedLightEquals(item, q));
              if (idx >= 0) {
                bucket!.splice(idx, 1);
                steadyLights.push(q);
                steadyIndices.push(i);
              } else {
                dynamicLights.push(q);
              }
            }
            if (steadyLights.length >= 1 && dynamicLights.length > 0) {
              receiverPixels.fill(0);
              receiverFaceRgb?.fill(0);
              southFacePixels?.fill(0);
              for (const q of steadyLights) applyLight(receiverPixels, null, q.source, layer, southFacePixels, receiverFaceRgb);
              let cacheEntry = this.steadyByElevation.get(elevation);
              if (cacheEntry === undefined
                || cacheEntry.receiverPixels.length !== receiverPixels.length
                || (receiverFaceRgb !== null) !== (cacheEntry.receiverFaceRgb !== null)
                || (southFacePixels !== null) !== (cacheEntry.southFacePixels !== null)) {
                cacheEntry = {
                  lights: steadyLights,
                  indices: steadyIndices,
                  receiverPixels: receiverPixels.slice(),
                  receiverFaceRgb: receiverFaceRgb === null ? null : receiverFaceRgb.slice(),
                  southFacePixels: southFacePixels === null ? null : southFacePixels.slice(),
                };
                this.steadyByElevation.set(elevation, cacheEntry);
              } else {
                cacheEntry.lights = steadyLights;
                cacheEntry.indices = steadyIndices;
                cacheEntry.receiverPixels.set(receiverPixels);
                if (receiverFaceRgb !== null && cacheEntry.receiverFaceRgb !== null) cacheEntry.receiverFaceRgb.set(receiverFaceRgb);
                if (southFacePixels !== null && cacheEntry.southFacePixels !== null) cacheEntry.southFacePixels.set(southFacePixels);
              }
              for (const q of dynamicLights) applyLight(receiverPixels, null, q.source, layer, southFacePixels, receiverFaceRgb);
              usedSteadyCache = true;
              handled = true;
            }
          }
        }
        if (!handled) {
          this.steadyByElevation.delete(elevation);
          if (retainReceiverFields) {
            receiverPixels.fill(0);
            receiverFaceRgb?.fill(0);
            southFacePixels?.fill(0);
          }
          for (const q of elevationLights) {
            applyLight(receiverPixels, usedSteadyCache ? null : this.haloPixels, q.source, layer, southFacePixels, receiverFaceRgb);
          }
        }
        for (const { source } of elevationLights) if (source.sight) {
          const x = (source.worldX / 16 - minTileX) * LIGHT_TEXELS_PER_TILE, y = (source.worldY / 16 - minTileY) * LIGHT_TEXELS_PER_TILE;
          const radius = source.radiusTiles * LIGHT_TEXELS_PER_TILE;
          caveSight(receiverPixels, width, height, x, y, radius, source, southFacePixels);
          if (receiverFaceRgb) caveSight(receiverFaceRgb, width, height, x, y, radius, source);
        }
        if (retainReceiverFields) this.elevationReceiverRevisions.set(elevation, this.receiverRevisionValue);
        this.lastLightsByElevation.set(elevation, elevationLights);
        floodMilliseconds += performance.now() - floodStartedAt;
      }
      if (usedSteadyCache) {
        // Re-stamp flame halos in exact original light order (each is a tiny 4x4 texel loop).
        this.haloPixels.fill(0);
        for (let i = 0; i < activeLights.length; i += 1) {
          const light = activeLights[i]!;
          if (light.profile === 'flame') stampFlameHaloDirect(this.haloPixels, width, height, minTileX, minTileY, light);
        }
      }
      // Keep at most one unused layer when the number of elevations drops.
      if (this.spareLayers.length > 1) this.spareLayers.length = 1;
      this.floodMsValue = floodMilliseconds;
      this.rasterizeMsValue = rasterizeMilliseconds;
      this.lastMinTileX = minTileX;
      this.lastMinTileY = minTileY;
      this.lastLightSignature = signature;
      this.lastActiveLightCount = activeLights.length;
      this.lastOcclusionMap = occlusionMap;
      this.lastLightingModel = lightingModel;
      this.retainedReceiverFields = retainReceiverFields;
      this.haloVisible = activeLights.some((light) => light.profile === 'flame' || light.profile === 'pulse');
      const uploadStartedAt = performance.now();
      if (!retainReceiverFields && this.haloVisible && this.haloImage !== null) this.haloContext.putImageData(this.haloImage, 0, 0);
      this.uploadMsValue = performance.now() - uploadStartedAt;
    }
    this.preparedMinTileX = minTileX;
    this.preparedMinTileY = minTileY;
    this.preparedTileWidth = tileWidth;
    this.preparedTileHeight = tileHeight;
    // Seasonal rendering consumes receiver RGB and draws its own flame glows.
    // Materialize the legacy multiply/halo only if a legacy consumer asks for it.
    const signatureRgb = ambient.r << 16 | ambient.g << 8 | ambient.b;
    if (rebuild || signatureRgb !== this.lastAmbientSignature) {
      if (retainReceiverFields) this.pendingOverlay = { ...ambient };
      else {
        this.pendingOverlay = null;
        this.prepareOverlay(ambient);
      }
      this.lastAmbientSignature = signatureRgb;
    }
  }

  private resolveOverlay(): void {
    const ambient = this.pendingOverlay;
    if (ambient === null) return;
    this.lightPixels.fill(0);
    for (const receiver of this.receiverPixelsByElevation.values()) {
      for (let i = 0; i < receiver.length; i += 4) {
        this.lightPixels[i] = Math.max(this.lightPixels[i]!, receiver[i]!);
        this.lightPixels[i + 1] = Math.max(this.lightPixels[i + 1]!, receiver[i + 1]!);
        this.lightPixels[i + 2] = Math.max(this.lightPixels[i + 2]!, receiver[i + 2]!);
      }
    }
    if (this.haloVisible && this.haloImage !== null) { this.haloContext.putImageData(this.haloImage, 0, 0); markCanvasRevision(this.haloCanvas, ++surfaceRevision); }
    this.prepareOverlay(ambient);
    this.pendingOverlay = null;
  }

  private prepareOverlay(ambient: RgbColor): void {
    if (this.image === null || this.haloImage === null) {
      return;
    }
    const mergeStartedAt = performance.now();
    fillLightmap(this.pixels, ambient);
    for (let offset = 0; offset < this.pixels.length; offset += 4) {
      this.pixels[offset] = Math.max(this.pixels[offset] ?? 0, this.lightPixels[offset] ?? 0);
      this.pixels[offset + 1] = Math.max(this.pixels[offset + 1] ?? 0, this.lightPixels[offset + 1] ?? 0);
      this.pixels[offset + 2] = Math.max(this.pixels[offset + 2] ?? 0, this.lightPixels[offset + 2] ?? 0);
    }
    this.mergeMsValue = performance.now() - mergeStartedAt;
    const uploadStartedAt = performance.now();
    this.context.putImageData(this.image, 0, 0); markCanvasRevision(this.canvas, ++surfaceRevision);
    this.uploadMsValue += performance.now() - uploadStartedAt;
  }

  composite(
    target: CanvasRenderingContext2D,
    cameraX: number,
    cameraY: number,
    scale: number,
  ): void {
    if (this.image === null || this.haloImage === null) {
      this.recordLightmapFrame();
      return;
    }
    this.resolveOverlay();
    const compositeStartedAt = performance.now();
    target.save();
    // Filter only the low-resolution light overlay. Terrain and sprites are
    // still drawn nearest-neighbour elsewhere, while bilinear sampling here
    // blends adjacent flood bands and prevents visible concentric stair steps.
    target.imageSmoothingEnabled = true;
    target.globalCompositeOperation = 'multiply';
    target.drawImage(
      this.canvas,
      Math.round((this.preparedMinTileX * 16 - cameraX) * scale),
      Math.round((this.preparedMinTileY * 16 - cameraY) * scale),
      this.preparedTileWidth * 16 * scale,
      this.preparedTileHeight * 16 * scale,
    );
    target.restore();
    if (this.haloVisible) {
      target.save();
      target.imageSmoothingEnabled = true;
      target.globalCompositeOperation = 'lighter';
      target.drawImage(
        this.haloCanvas,
        Math.round((this.preparedMinTileX * 16 - cameraX) * scale),
        Math.round((this.preparedMinTileY * 16 - cameraY) * scale),
        this.preparedTileWidth * 16 * scale,
        this.preparedTileHeight * 16 * scale,
      );
      target.restore();
    }
    target.imageSmoothingEnabled = false;
    this.compositeMsValue = performance.now() - compositeStartedAt;
    this.recordLightmapFrame();
  }

  draw(
    target: CanvasRenderingContext2D,
    terrain: TerrainArray,
    cameraX: number,
    cameraY: number,
    scale: number,
    viewportWidth: number,
    viewportHeight: number,
    ambient: RgbColor,
    lights: readonly PointLight[],
    occlusionMap: LightOcclusionMap | null = null,
    lightingModel: LightingModel = 'classic',
  ): void {
    this.prepare(
      terrain, cameraX, cameraY, scale, viewportWidth, viewportHeight,
      ambient, lights, occlusionMap, lightingModel,
    );
    this.composite(target, cameraX, cameraY, scale);
  }

  /** Returns the occlusion-aware correction for a south-facing elevated
   * receiver. The shared multiply pass supplies unrestricted illumination;
   * this ratio removes only light arriving through the receiver's back face. */
  southFaceBrightness(
    worldX: number,
    projectedWorldY: number,
    ambient: RgbColor,
    elevationLayer = 0,
  ): number {
    const startedAt = performance.now();
    this.resolveOverlay();
    const unrestricted = this.samplePreparedLuma(this.pixels, worldX, projectedWorldY, true);
    const facePixels = this.southFacePixelsByElevation.get(elevationLayer);
    const ambientLevel = perceivedLight(ambient);
    const restricted = Math.max(
      ambientLevel,
      facePixels === undefined ? 0 : this.samplePreparedLuma(facePixels, worldX, projectedWorldY, false),
    );
    const brightness = unrestricted <= 0 ? 1 : Math.max(0, Math.min(1, restricted / unrestricted));
    this.receiverMsValue += performance.now() - startedAt;
    return brightness;
  }

  private recordLightmapFrame(): void {
    const milliseconds = this.boundsResizeMsValue
      + this.rasterizeMsValue
      + this.floodMsValue
      + this.mergeMsValue
      + this.uploadMsValue
      + this.receiverMsValue
      + this.compositeMsValue;
    this.lightmapFrameTimes[this.lightmapFrameCursor] = milliseconds;
    this.lightmapFrameCursor = (this.lightmapFrameCursor + 1) % this.lightmapFrameTimes.length;
    this.lightmapFrameCount = Math.min(this.lightmapFrameTimes.length, this.lightmapFrameCount + 1);
  }

  private receiverLayer(layers: Map<number, Uint8ClampedArray>, elevation: number, size: number): Uint8ClampedArray {
    let pixels = layers.get(elevation);
    if (pixels === undefined || pixels.length !== size) { pixels = new Uint8ClampedArray(size); layers.set(elevation, pixels); }
    return pixels;
  }

  /** Copy aligned ground samples directly, including transparent-to-black
   * margins outside the prepared flood. Fractional projections stay bilinear. */
  writeReceiverPlane(pixels: Uint8ClampedArray, left: number, top: number, width: number, height: number,
    step: number, elevation: number): void {
    const source = this.receiverPixelsByElevation.get(elevation);
    const sx = lightmapCoordinate(left + step / 2, this.preparedMinTileX, LIGHT_TEXELS_PER_TILE);
    const sy = lightmapCoordinate(top + step / 2, this.preparedMinTileY, LIGHT_TEXELS_PER_TILE);
    if (source && (step !== 16 / LIGHT_TEXELS_PER_TILE || !Number.isInteger(sx) || !Number.isInteger(sy))) {
      for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
        const c = this.sampleReceiverLight(left + (x + .5) * step, top + (y + .5) * step, elevation);
        pixels[i] = c.r; pixels[i + 1] = c.g; pixels[i + 2] = c.b; pixels[i + 3] = 255;
      }
      return;
    }
    const stride = this.preparedTileWidth * LIGHT_TEXELS_PER_TILE;
    const preparedHeight = this.preparedTileHeight * LIGHT_TEXELS_PER_TILE;
    if (source && sx === 0 && sy === 0 && width === stride && height === preparedHeight) {
      pixels.set(source);
      for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
      return;
    }
    pixels.fill(0);
    if (source) {
      const start = Math.max(0, -sx), end = Math.min(width, stride - sx);
      const bottom = Math.min(height, preparedHeight - sy);
      if (start < end) for (let y = Math.max(0, -sy); y < bottom; y++) {
        const row = (sy + y) * stride + sx;
        pixels.set(source.subarray((row + start) * 4, (row + end) * 4), (y * width + start) * 4);
      }
    }
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  }

  /** Pure RGB sampling of the requested receiver plane into a caller-supplied
   * object to avoid per-sprite allocations on the hot drawReceiver path. */
  sampleReceiverLightInto(
    out: { r: number; g: number; b: number },
    worldX: number,
    projectedWorldY: number,
    elevation: number,
    receiver: 'flat' | 'south' | 'omni' = 'flat',
  ): RgbColor {
    const buffer = (receiver === 'south' ? this.receiverFaceRgbByElevation : this.receiverPixelsByElevation).get(elevation);
    if (buffer === undefined || !this.retainedReceiverFields) { out.r = 0; out.g = 0; out.b = 0; return out; }
    const width = this.preparedTileWidth * LIGHT_TEXELS_PER_TILE, height = this.preparedTileHeight * LIGHT_TEXELS_PER_TILE;
    const x = lightmapCoordinate(worldX, this.preparedMinTileX, LIGHT_TEXELS_PER_TILE);
    const y = lightmapCoordinate(projectedWorldY, this.preparedMinTileY, LIGHT_TEXELS_PER_TILE);
    if (x < 0 || y < 0 || x >= width || y >= height) { out.r = 0; out.g = 0; out.b = 0; return out; }
    // Ground raster samples land on texel centres. Interpolate only for
    // off-centre samples such as moving actors and fractional projections.
    if (Number.isInteger(x) && Number.isInteger(y)) {
      const offset = (y * width + x) * 4;
      out.r = buffer[offset]!; out.g = buffer[offset + 1]!; out.b = buffer[offset + 2]!;
      return out;
    }
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
    const fx = x - x0, fy = y - y0, ifx = 1 - fx, ify = 1 - fy;
    const o00 = (y0 * width + x0) * 4, o01 = (y0 * width + x1) * 4;
    const o10 = (y1 * width + x0) * 4, o11 = (y1 * width + x1) * 4;
    out.r = Math.round((buffer[o00]! * ifx + buffer[o01]! * fx) * ify + (buffer[o10]! * ifx + buffer[o11]! * fx) * fy);
    out.g = Math.round((buffer[o00 + 1]! * ifx + buffer[o01 + 1]! * fx) * ify + (buffer[o10 + 1]! * ifx + buffer[o11 + 1]! * fx) * fy);
    out.b = Math.round((buffer[o00 + 2]! * ifx + buffer[o01 + 2]! * fx) * ify + (buffer[o10 + 2]! * ifx + buffer[o11 + 2]! * fx) * fy);
    return out;
  }

  /** The light a thing standing here takes on its side to the viewer. Its foot alone will not do: that one point can lie
   * in the thing's own shade, or beside a lamp instead of before it, and the whole picture would then be dark amid lit
   * ground. So the light left, right and in front of the foot pulls it along: half way up to it, a quarter way down, so
   * that a night as a whole stays as dark as it is. In real darkness all of these are dark, and so is the thing. */
  sampleStandingLightInto(out: { r: number; g: number; b: number }, worldX: number, projectedWorldY: number, elevation: number): RgbColor {
    this.sampleReceiverLightInto(out, worldX, projectedWorldY, elevation, 'south');
    const face = this.receiverFaceRgbByElevation.get(elevation), ground = this.receiverPixelsByElevation.get(elevation);
    if (face === undefined || ground === undefined || !this.retainedReceiverFields) return out;
    const width = this.preparedTileWidth * LIGHT_TEXELS_PER_TILE, height = this.preparedTileHeight * LIGHT_TEXELS_PER_TILE;
    const footX = lightmapCoordinate(worldX, this.preparedMinTileX, LIGHT_TEXELS_PER_TILE);
    const footY = lightmapCoordinate(projectedWorldY, this.preparedMinTileY, LIGHT_TEXELS_PER_TILE);
    let r = 0, g = 0, b = 0;
    // One texel for each point: this runs for every standing thing of every frame.
    for (let i = 0; i < STANDING_LIGHT_POINTS.length; i += 2) {
      const x = Math.round(footX + STANDING_LIGHT_POINTS[i]!), y = Math.round(footY + STANDING_LIGHT_POINTS[i + 1]!);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const at = (y * width + x) * 4;
      r += Math.max(face[at]!, ground[at]! * GROUND_GLOW);
      g += Math.max(face[at + 1]!, ground[at + 1]! * GROUND_GLOW);
      b += Math.max(face[at + 2]!, ground[at + 2]! * GROUND_GLOW);
    }
    const points = STANDING_LIGHT_POINTS.length / 2;
    out.r = towardsLightAround(out.r, r / points); out.g = towardsLightAround(out.g, g / points); out.b = towardsLightAround(out.b, b / points);
    return out;
  }

  /** Pure RGB sampling of the requested receiver plane, with no emitter loop.
   * The legacy screen-composite field is deliberately not used here. */
  sampleReceiverLight(worldX: number, projectedWorldY: number, elevation: number, receiver: 'flat' | 'south' | 'omni' = 'flat'): RgbColor {
    return this.sampleReceiverLightInto({ r: 0, g: 0, b: 0 }, worldX, projectedWorldY, elevation, receiver);
  }

  private southFaceLayer(elevation: number, cellCount: number): Uint8Array {
    const current = this.southFacePixelsByElevation.get(elevation);
    if (current !== undefined && current.length === cellCount) return current;
    const next = new Uint8Array(cellCount);
    this.southFacePixelsByElevation.set(elevation, next);
    return next;
  }

  private occlusionLayer(
    width: number,
    height: number,
    minTileX: number,
    minTileY: number,
    occlusionMap: LightOcclusionMap | null,
    elevation: number,
  ): RasterizedOcclusionLayer {
    const cached = this.occlusionLayers.get(elevation);
    if (cached !== undefined) {
      this.occlusionCacheHitsValue += 1;
      return cached;
    }
    const spare = this.spareLayers.pop();
    const cellCount = width * height;
    const occlusion = spare?.occlusion ?? new Uint8Array(cellCount);
    const trunkOwners = spare?.trunkOwners ?? new Uint16Array(cellCount);
    const receiverOwners = spare?.receiverOwners ?? new Uint16Array(cellCount);
    const relitReceiverOwners = spare?.relitReceiverOwners ?? new Uint16Array(cellCount);
    const trunkCellIndices = spare?.trunkCellIndices ?? new Uint32Array(cellCount);
    const occlusionPrefix = spare?.occlusionPrefix ?? new Uint32Array((width + 1) * (height + 1));
    let trunkCellCount = 0;
    let cleanEmpty = false;
    if (occlusionMap === null) {
      if (spare === undefined || !spare.cleanEmpty) {
        occlusion.fill(0);
        trunkOwners.fill(0);
        receiverOwners.fill(0);
        relitReceiverOwners.fill(0);
        occlusionPrefix.fill(0);
      }
      cleanEmpty = true;
    } else {
      trunkCellCount = rasterizeLightOcclusion(
        occlusion,
        width,
        height,
        minTileX,
        minTileY,
        LIGHT_TEXELS_PER_TILE,
        occlusionMap,
        trunkOwners,
        receiverOwners,
        trunkCellIndices,
        relitReceiverOwners,
        elevation,
      );
      buildLightOcclusionPrefix(occlusionPrefix, width, height, occlusion);
    }
    const layer = spare !== undefined ? (spare.trunkCellCount = trunkCellCount, spare.cleanEmpty = cleanEmpty, spare) : {
      occlusion,
      trunkOwners,
      receiverOwners,
      relitReceiverOwners,
      trunkCellIndices,
      occlusionPrefix,
      trunkCellCount,
      cleanEmpty,
    } satisfies RasterizedOcclusionLayer;
    this.occlusionLayers.set(elevation, layer);
    this.occlusionRebuildsValue += 1;
    return layer;
  }

  private samplePreparedLuma(
    buffer: Uint8ClampedArray | Uint8Array,
    worldX: number,
    projectedWorldY: number,
    rgba: boolean,
  ): number {
    const width = this.canvas.width;
    const height = this.canvas.height;
    if (width <= 0 || height <= 0 || buffer.length === 0) return 0;
    const sampleX = Math.max(0, Math.min(
      width - 1,
      lightmapCoordinate(worldX, this.preparedMinTileX, LIGHT_TEXELS_PER_TILE),
    ));
    const sampleY = Math.max(0, Math.min(
      height - 1,
      lightmapCoordinate(projectedWorldY, this.preparedMinTileY, LIGHT_TEXELS_PER_TILE),
    ));
    const left = Math.floor(sampleX);
    const top = Math.floor(sampleY);
    const right = Math.min(width - 1, left + 1);
    const bottom = Math.min(height - 1, top + 1);
    const amountX = sampleX - left;
    const amountY = sampleY - top;
    const at = (x: number, y: number): number => {
      const index = y * width + x;
      if (!rgba) return buffer[index] ?? 0;
      const offset = index * 4;
      return (buffer[offset] ?? 0) * 0.2126
        + (buffer[offset + 1] ?? 0) * 0.7152
        + (buffer[offset + 2] ?? 0) * 0.0722;
    };
    const upper = at(left, top) + (at(right, top) - at(left, top)) * amountX;
    const lower = at(left, bottom) + (at(right, bottom) - at(left, bottom)) * amountX;
    return upper + (lower - upper) * amountY;
  }

  private resize(width: number, height: number): void {
    if (this.canvas.width === width && this.canvas.height === height && this.image !== null) return;
    this.spareLayers.length = 0;
    this.canvas.width = width;
    this.canvas.height = height;
    this.haloCanvas.width = width;
    this.haloCanvas.height = height;
    this.pixels = new Uint8ClampedArray(width * height * 4);
    this.lightPixels = new Uint8ClampedArray(width * height * 4);
    this.haloPixels = new Uint8ClampedArray(width * height * 4);
    this.occlusionLayers.clear();
    this.southFacePixelsByElevation.clear();
    this.receiverPixelsByElevation.clear(); this.receiverFaceRgbByElevation.clear();
    this.lastLightsByElevation.clear(); this.steadyByElevation.clear();
    this.elevationReceiverRevisions.clear();
    this.baseReceiverRevision = ++this.receiverRevisionValue;
    this.image = new ImageData(this.pixels, width, height);
    this.haloImage = new ImageData(this.haloPixels, width, height);
    this.lastMinTileX = Number.NaN;
    this.lastMinTileY = Number.NaN;
    this.lastLightSignature = Number.NaN;
    this.lastActiveLightCount = 0;
    this.lastAmbientSignature = Number.NaN;
    this.lastOcclusionMap = null;
    this.lastLightingModel = 'classic';
    this.haloVisible = false;
  }
}
