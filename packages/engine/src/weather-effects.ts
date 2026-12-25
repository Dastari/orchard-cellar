import { worldAssetFrameSource } from './world-asset-presentation.js';
import { AUTHORITY_HZ, type WeatherVisualState } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import { selectAtlasFrame } from '@orchard/ui';
import { weatherCellNoise } from './cell-noise.js';
import { isLoadingArt } from './lazy-art.js';
import { CLOUD_HEIGHT, CLOUD_KINDS, CLOUD_WIDTH, weatherHash } from './weather-paint.js';

export { weatherCellNoise };

/** Native pixels from one cloud to the next. */
const CLOUD_SPACING_X = 470, CLOUD_SPACING_Y = 300;
/** Seconds in which the shadows go when the rain begins, and come back after it. */
const CLOUD_FADE = 5;
const GUST_SPACING_X = 176;
const GUST_SPACING_Y = 112;

export interface WindTreeSource {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly kind: string;
  readonly leafProfile?: 'oak' | 'birch' | 'spruce';
  readonly canopyWidth?: number;
}

export function weatherLoopPhase(seconds: number, period: number, offset: number): number {
  const elapsed = seconds + offset * period;
  return ((elapsed % period) + period) % period / period;
}

/** Integrates cloud motion from monotonic authority deltas. Multiplying total
 * uptime by the current wind vector makes a direction change reinterpret all
 * previous motion and teleport the cloud field. */
export class CloudDriftIntegrator {
  private x = 0;
  private y = 0;
  private lastAuthorityTick: number | null = null;

  advance(
    renderAuthorityTick: number,
    speed: number,
    directionX: number,
    directionY: number,
  ): readonly [number, number] {
    if (this.lastAuthorityTick === null) {
      const seconds = renderAuthorityTick / AUTHORITY_HZ;
      this.x = seconds * speed * directionX;
      this.y = seconds * speed * directionY;
      this.lastAuthorityTick = renderAuthorityTick;
      return [this.x, this.y];
    }
    const elapsedTicks = renderAuthorityTick - this.lastAuthorityTick;
    this.lastAuthorityTick = renderAuthorityTick;
    // Background tabs, reconnects, and clock correction snaps should not make
    // cosmetic clouds race through missed history on one frame.
    if (elapsedTicks < 0 || elapsedTicks > AUTHORITY_HZ * 4) return [this.x, this.y];
    const elapsedSeconds = elapsedTicks / AUTHORITY_HZ;
    this.x += elapsedSeconds * speed * directionX;
    this.y += elapsedSeconds * speed * directionY;
    return [this.x, this.y];
  }

  reset(): void {
    this.lastAuthorityTick = null;
  }
}

export function windLeafOpacity(progress: number): number {
  if (progress <= 0 || progress >= 1) return 0;
  const fadeIn = Math.min(1, progress / 0.08);
  const fadeOut = progress <= 0.62 ? 1 : (1 - progress) / 0.38;
  return Math.max(0, Math.min(1, fadeIn * fadeOut * fadeOut));
}

export function windLeafEmission(windStrength: number): {
  readonly interval: number;
  readonly probability: number;
  readonly maximumAlpha: number;
} {
  const strength = Math.max(0, Math.min(1, (windStrength - 0.3) / 0.7));
  return {
    interval: 2.8 - strength * 1.2,
    probability: 0.06 + strength * 0.24,
    maximumAlpha: 0.42 + strength * 0.26,
  };
}

/** A leaf turns over and over as it flies, each from another side; a leaf with one picture stays as it is. */
export function leafPicture(leaf: LoadedAsset, age: number, start: number): readonly [group: string, picture: number] {
  const count = leaf.metadata.animations['tumble']?.length ?? 0;
  if (count === 0) return ['base', 0];
  const speed = leaf.metadata.animationMeta?.['tumble']?.fps ?? 10;
  return ['tumble', Math.floor(age * speed + start * count) % count];
}

export function windDirectionLabel(directionX: number, directionY: number): string {
  const horizontal = Math.abs(directionX) < 0.25 ? '' : directionX > 0 ? 'E' : 'W';
  const vertical = Math.abs(directionY) < 0.25 ? '' : directionY > 0 ? 'S' : 'N';
  return `${vertical}${horizontal}` || '-';
}

export function treeSwayOffset(
  weather: WeatherVisualState,
  renderAuthorityTick: number,
  treeSeed: number,
): readonly [number, number] {
  if (weather.wind < 0.3) return [0, 0];
  const seconds = renderAuthorityTick / AUTHORITY_HZ;
  const phase = seconds * Math.PI * (0.7 + weather.wind * 0.75) + (treeSeed % 29) * 0.11;
  const wave = Math.sin(phase) * 0.78 + Math.sin(phase * 0.43 + 1.7) * 0.22;
  // Automatic weather peaks at 0.34–0.42. Whole-world-pixel rounding made
  // every one of those breezes completely still, despite emitting leaves.
  // Ease in a readable crown bend, keeping the same maximum storm amplitude;
  // the renderer scales these fractional offsets before rasterizing the tree.
  const strength = Math.min(1, (weather.wind - 0.3) / 0.7);
  const amplitude = Math.sqrt(strength) * 1.8;
  return [
    weather.windDirectionX * wave * amplitude,
    weather.windDirectionY * wave * amplitude * 0.75,
  ];
}

function drawFrame(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  animation: string,
  frameIndex: number,
  x: number,
  y: number,
  scale: number,
  flipX = false,
): boolean {
  if (isLoadingArt(asset)) return false;
  const frame = selectAtlasFrame(asset.metadata, animation, frameIndex);
  if (frame === null) return false;
  const source = worldAssetFrameSource(context, asset, frame);
  if (source === null) return false;
  const drawX = Math.round(x);
  const drawY = Math.round(y);
  const width = frame.width * scale;
  const height = frame.height * scale;
  if (flipX) {
    context.save();
    context.translate(drawX + width, 0);
    context.scale(-1, 1);
    context.drawImage(source.image, source.x, source.y, source.width, source.height, 0, drawY, width, height);
    context.restore();
  } else {
    context.drawImage(source.image, source.x, source.y, source.width, source.height, drawX, drawY, width, height);
  }
  return true;
}

/** The pictures of wind and leaves. Asked for at each draw and never kept (see `RainArt`). */
export interface WeatherArt {
  readonly windGust: LoadedAsset;
  readonly oakLeaf: LoadedAsset;
  readonly birchLeaf: LoadedAsset;
  readonly spruceLeaf: LoadedAsset;
}

/** Cloud shadows and wind debris derived entirely from shared weather + clock state. */
export class WeatherEffects {
  private readonly cloudDrift = new CloudDriftIntegrator();

  /** How much of the cloud shadows is there: none under a sky of rain. */
  private sky = Number.NaN;
  private skyTick = 0;

  /** `cloud`: the picture of the shadow of one kind of cloud (`paintCloud`), or null while there is none. */
  constructor(private readonly art: WeatherArt, private readonly cloud: (kind: number) => CanvasImageSource | null = () => null) {}

  resetTimeline(): void {
    this.cloudDrift.reset();
  }

  /**
   * The shadows of the clouds over the land, drawn over everything that stands on it: large, and darker to the middle in three steps (the owner's
   * choice of 26 December 2026). `sunlight` (0 to 1) is how strongly the sun shines: a cloud can only take away light that is there, so the night
   * stays as it is. Under a sky of rain no single cloud throws a shadow.
   */
  drawCloudShadows(
    context: CanvasRenderingContext2D,
    weather: WeatherVisualState,
    renderAuthorityTick: number,
    cameraX: number,
    cameraY: number,
    scale: number,
    viewportWorldWidth: number,
    viewportWorldHeight: number,
    sunlight = 1,
  ): number {
    const passed = (renderAuthorityTick - this.skyTick) / AUTHORITY_HZ / CLOUD_FADE, clear = weather.raining ? 0 : 1;
    this.skyTick = renderAuthorityTick;
    this.sky = !(passed >= 0 && passed < 1) || Number.isNaN(this.sky) ? clear : clear > this.sky ? Math.min(1, this.sky + passed) : Math.max(0, this.sky - passed);
    if (this.sky <= 0 || weather.cloudShadow <= 0.01 || sunlight <= 0.01) return 0;
    const [driftX, driftY] = this.cloudDrift.advance(renderAuthorityTick, 3 + weather.wind * 6, weather.windDirectionX, weather.windDirectionY);
    const wide = CLOUD_WIDTH / 2, high = CLOUD_HEIGHT / 2, left = cameraX - driftX, top = cameraY - driftY;
    const chance = 0.25 + weather.cloudShadow * 0.6, before = context.globalAlpha;
    const strength = Math.min(0.44, 0.2 + weather.cloudShadow * 0.32) * Math.min(1, sunlight * 1.25) * this.sky;
    let draws = 0;
    for (let cellY = Math.floor((top - high - 90) / CLOUD_SPACING_Y); cellY * CLOUD_SPACING_Y < top + viewportWorldHeight; cellY += 1) {
      for (let cellX = Math.floor((left - wide - 140) / CLOUD_SPACING_X); cellX * CLOUD_SPACING_X < left + viewportWorldWidth; cellX += 1) {
        // Where the sky closes a cloud grows darker, it is never there all at once.
        const there = Math.min(1, (chance - weatherHash(cellX, cellY, 71)) / 0.08);
        if (there <= 0) continue;
        const x = cellX * CLOUD_SPACING_X + weatherHash(cellX, cellY, 72) * 140 - left, y = cellY * CLOUD_SPACING_Y + weatherHash(cellX, cellY, 73) * 90 - top;
        if (x >= viewportWorldWidth || y >= viewportWorldHeight || x <= -wide || y <= -high) continue;
        const picture = this.cloud(Math.floor(weatherHash(cellX, cellY, 74) * CLOUD_KINDS));
        if (picture === null) continue;
        context.globalAlpha = before * strength * there;
        context.drawImage(picture, 0, 0, CLOUD_WIDTH, CLOUD_HEIGHT, Math.round(x * scale), Math.round(y * scale), wide * scale, high * scale);
        draws += 1;
      }
    }
    context.globalAlpha = before;
    return draws;
  }

  drawWind(
    context: CanvasRenderingContext2D,
    weather: WeatherVisualState,
    renderAuthorityTick: number,
    cameraX: number,
    cameraY: number,
    scale: number,
    viewportWorldWidth: number,
    viewportWorldHeight: number,
    trees: readonly WindTreeSource[],
  ): number {
    // A light breeze moves shadows but does not fill the screen with debris.
    if (weather.wind < 0.3) return 0;
    const seconds = renderAuthorityTick / AUTHORITY_HZ;
    const previousAlpha = context.globalAlpha;
    let draws = 0;
    const { windGust } = this.art, gustFrames = windGust.metadata.animations['gust'] ?? [];
    const gustPeriod = 4.5 - weather.wind * 2.6;
    const gustDuration = Math.max(0.2, gustFrames.length / 14);
    const firstGustX = Math.floor((cameraX - 32) / GUST_SPACING_X);
    const lastGustX = Math.ceil((cameraX + viewportWorldWidth + 32) / GUST_SPACING_X);
    const firstGustY = Math.floor((cameraY - 24) / GUST_SPACING_Y);
    const lastGustY = Math.ceil((cameraY + viewportWorldHeight + 24) / GUST_SPACING_Y);
    context.globalAlpha = previousAlpha * Math.min(0.82, 0.28 + weather.wind * 0.54);
    for (let cellY = firstGustY; cellY <= lastGustY; cellY += 1) {
      for (let cellX = firstGustX; cellX <= lastGustX; cellX += 1) {
        if (weatherCellNoise(cellX, cellY, 0x47555354) > weather.wind * 0.44) continue;
        const phase = weatherLoopPhase(seconds, gustPeriod, weatherCellNoise(cellX, cellY, 0x50484153));
        const activeFraction = gustDuration / gustPeriod;
        if (phase >= activeFraction) continue;
        const animationProgress = phase / activeFraction;
        const frameIndex = Math.min(gustFrames.length - 1, Math.floor(animationProgress * gustFrames.length));
        const gustTravel = animationProgress * 18 * weather.wind;
        const worldX = cellX * GUST_SPACING_X + weatherCellNoise(cellX, cellY, 0x47555358) * 96
          + gustTravel * weather.windDirectionX;
        const worldY = cellY * GUST_SPACING_Y + weatherCellNoise(cellX, cellY, 0x47555359) * 72
          + gustTravel * weather.windDirectionY;
        if (drawFrame(
          context, windGust, 'gust', frameIndex,
          (worldX - cameraX) * scale, (worldY - cameraY) * scale, scale,
          weather.windDirectionX < 0,
        )) draws += 1;
      }
    }
    draws += this.drawTreeLeaves(context, weather, seconds, cameraX, cameraY, scale, trees, previousAlpha);
    context.globalAlpha = previousAlpha;
    return draws;
  }

  private drawTreeLeaves(
    context: CanvasRenderingContext2D,
    weather: WeatherVisualState,
    seconds: number,
    cameraX: number,
    cameraY: number,
    scale: number,
    trees: readonly WindTreeSource[],
    baseAlpha: number,
  ): number {
    const emission = windLeafEmission(weather.wind);
    const interval = emission.interval;
    const lifetime = 2.35;
    const generations = Math.ceil(lifetime / interval) + 1;
    let draws = 0;
    for (const tree of trees) {
      const treePhase = weatherCellNoise(tree.id, 0, 0x4c465048) * interval;
      const latestGeneration = Math.floor((seconds - treePhase) / interval);
      for (let offset = 0; offset < generations; offset += 1) {
        const generation = latestGeneration - offset;
        if (weatherCellNoise(tree.id, generation, 0x4c465052) > emission.probability) continue;
        const timeNoise = weatherCellNoise(tree.id, generation, 0x4c46544d);
        const spawnedAt = generation * interval + treePhase + timeNoise * interval * 0.14;
        const age = seconds - spawnedAt;
        if (age < 0 || age >= lifetime) continue;
        const progress = age / lifetime;
        const opacity = windLeafOpacity(progress) * emission.maximumAlpha;
        if (opacity <= 0.01) continue;
        const canopyWidth = tree.canopyWidth ?? 34;
        const startX = tree.x + (weatherCellNoise(tree.id, generation, 0x4c465358) - 0.5) * canopyWidth;
        const startY = tree.y - 47 + weatherCellNoise(tree.id, generation, 0x4c465359) * 22;
        const travelSpeed = 21 + weather.wind * 34;
        const crosswind = (weatherCellNoise(tree.id, generation, 0x4c465843) - 0.5) * 8;
        const worldX = startX
          + weather.windDirectionX * travelSpeed * age
          - weather.windDirectionY * crosswind * age;
        const worldY = startY
          + weather.windDirectionY * travelSpeed * age
          + weather.windDirectionX * crosswind * age
          - Math.sin(progress * Math.PI) * (7 + weather.wind * 5)
          + progress * progress * 9;
        context.globalAlpha = baseAlpha * opacity;
        const leaf = this.leafAsset(tree.leafProfile ?? 'oak');
        const [group, picture] = leafPicture(leaf, age, timeNoise);
        if (drawFrame(
          context,
          leaf,
          group,
          picture,
          (worldX - cameraX) * scale,
          (worldY - cameraY) * scale,
          scale * 0.7,
          weatherCellNoise(tree.id, generation, 0x4c464c50) > 0.5,
        )) draws += 1;
      }
    }
    return draws;
  }

  private leafAsset(profile: 'oak' | 'birch' | 'spruce'): LoadedAsset {
    if (profile === 'birch') return this.art.birchLeaf;
    if (profile === 'spruce') return this.art.spruceLeaf;
    return this.art.oakLeaf;
  }
}
