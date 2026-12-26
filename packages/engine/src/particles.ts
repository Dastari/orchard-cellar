import { worldAssetFrameSource } from './world-asset-presentation.js';
import type { LoadedAsset } from '@orchard/ui';
import { selectAtlasFrame } from '@orchard/ui';

export type ParticleSpace = 'world' | 'screen';
export type ParticleKind = 'rain_streak' | 'rain_splash';

export interface ParticleSpawn {
  readonly space: ParticleSpace;
  readonly x: number;
  readonly y: number;
  readonly velocityX: number;
  readonly velocityY: number;
  readonly lifetime: number;
  readonly kind?: ParticleKind;
}

export type ParticleExpire = (
  space: ParticleSpace,
  x: number,
  y: number,
  kind: ParticleKind,
) => void;

export class ParticlePool {
  private readonly active: Uint8Array;
  private readonly screenSpace: Uint8Array;
  private readonly kind: Uint8Array;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly depthY: Float32Array;
  private readonly velocityX: Float32Array;
  private readonly velocityY: Float32Array;
  private readonly lifetime: Float32Array;
  private readonly initialLifetime: Float32Array;
  private cursor = 0;
  private activeCountValue = 0;
  /** The particles of this frame from the back to the front, and the first one that is not drawn yet. */
  private readonly order: Uint16Array;
  private readonly depths: Float64Array;
  private queued = 0;
  private next = 0;

  constructor(readonly capacity: number) {
    this.order = new Uint16Array(capacity);
    this.depths = new Float64Array(capacity);
    this.active = new Uint8Array(capacity);
    this.screenSpace = new Uint8Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.depthY = new Float32Array(capacity);
    this.velocityX = new Float32Array(capacity);
    this.velocityY = new Float32Array(capacity);
    this.lifetime = new Float32Array(capacity);
    this.initialLifetime = new Float32Array(capacity);
  }

  get activeCount(): number { return this.activeCountValue; }

  spawn(particle: ParticleSpawn): number {
    return this.spawnValues(
      particle.space,
      particle.x,
      particle.y,
      particle.velocityX,
      particle.velocityY,
      particle.lifetime,
      particle.kind,
      particle.y,
    );
  }

  spawnValues(
    space: ParticleSpace,
    x: number,
    y: number,
    velocityX: number,
    velocityY: number,
    lifetime: number,
    kind: ParticleKind = 'rain_streak',
    depthY = y,
  ): number {
    for (let checked = 0; checked < this.capacity; checked += 1) {
      const index = (this.cursor + checked) % this.capacity;
      if (this.active[index] !== 0) continue;
      this.active[index] = 1;
      this.screenSpace[index] = space === 'screen' ? 1 : 0;
      this.kind[index] = kind === 'rain_splash' ? 1 : 0;
      this.x[index] = x;
      this.y[index] = y;
      this.depthY[index] = depthY;
      this.velocityX[index] = velocityX;
      this.velocityY[index] = velocityY;
      this.lifetime[index] = lifetime;
      this.initialLifetime[index] = lifetime;
      this.cursor = (index + 1) % this.capacity;
      this.activeCountValue += 1;
      return index;
    }
    return -1;
  }

  update(deltaSeconds: number, onExpire?: ParticleExpire): void {
    for (let index = 0; index < this.capacity; index += 1) {
      if (this.active[index] === 0) continue;
      const remaining = this.lifetime[index] ?? 0;
      const movementSeconds = Math.min(deltaSeconds, Math.max(0, remaining));
      this.x[index] = (this.x[index] ?? 0) + (this.velocityX[index] ?? 0) * movementSeconds;
      this.y[index] = (this.y[index] ?? 0) + (this.velocityY[index] ?? 0) * movementSeconds;
      this.lifetime[index] = remaining - deltaSeconds;
      if ((this.lifetime[index] ?? 0) > 0) continue;
      onExpire?.(
        this.screenSpace[index] === 1 ? 'screen' : 'world',
        this.x[index] ?? 0,
        this.y[index] ?? 0,
        this.kind[index] === 1 ? 'rain_splash' : 'rain_streak',
      );
      this.active[index] = 0;
      this.activeCountValue -= 1;
    }
  }

  /** Puts the particles in their order for one frame, from this depth on. */
  queue(cameraY: number, scale: number, screenPositionScale: number, minimumDepth: number): void {
    this.queued = 0; this.next = 0;
    for (let index = 0; index < this.capacity; index += 1) {
      if (this.active[index] === 0) continue;
      const screen = this.screenSpace[index] !== 0;
      const depth = ((this.depthY[index] ?? 0) - (screen ? 0 : cameraY)) * (screen ? screenPositionScale : scale);
      if (!(depth >= minimumDepth)) continue;
      this.depths[index] = depth;
      this.order[this.queued] = index;
      this.queued += 1;
    }
    this.order.subarray(0, this.queued).sort((one, other) => this.depths[one]! - this.depths[other]! || one - other);
  }

  /** Is there a particle before this depth that is not drawn yet? */
  due(maximumDepth: number): boolean {
    return this.next < this.queued && this.depths[this.order[this.next]!]! < maximumDepth;
  }

  /** Draws the queued particles up to this depth, each once a frame. */
  draw(
    context: CanvasRenderingContext2D,
    cameraX: number,
    cameraY: number,
    scale: number,
    color = '#a9d9e870',
    screenPositionScale = scale,
    screenSizeScale = screenPositionScale,
    splashAsset: LoadedAsset | null = null,
    streakAsset: LoadedAsset | null = null,
    maximumDepth = Number.POSITIVE_INFINITY,
  ): number {
    if (!this.due(maximumDepth)) return 0;
    context.fillStyle = color;
    let draws = 0;
    for (; this.due(maximumDepth); this.next += 1) {
      const index = this.order[this.next]!;
      if (this.active[index] === 0) continue;
      const screen = this.screenSpace[index] !== 0;
      const sizeScale = screen ? screenSizeScale : scale;
      const positionScale = screen ? screenPositionScale : scale;
      const x = ((this.x[index] ?? 0) - (screen ? 0 : cameraX)) * positionScale;
      const y = ((this.y[index] ?? 0) - (screen ? 0 : cameraY)) * positionScale;
      if (this.kind[index] === 1) {
        if (splashAsset !== null) {
          const frameCount = splashAsset.metadata.animations['splash']?.length ?? 0;
          const progress = 1 - (this.lifetime[index] ?? 0) / Math.max(0.001, this.initialLifetime[index] ?? 0);
          const frame = selectAtlasFrame(
            splashAsset.metadata,
            'splash',
            animationFrameForProgress(frameCount, progress),
          );
          if (frame !== null) {
            const source = worldAssetFrameSource(context, splashAsset, frame)!;
            context.drawImage(
              source.image,
              source.x,
              source.y,
              source.width,
              source.height,
              Math.round(x - splashAsset.anchor[0] * sizeScale),
              Math.round(y - splashAsset.anchor[1] * sizeScale),
              frame.width * sizeScale,
              frame.height * sizeScale,
            );
            draws += 1;
            continue;
          }
        }
        const pixel = Math.max(1, Math.round(sizeScale));
        const centerX = Math.round(x);
        const centerY = Math.round(y);
        context.fillRect(centerX - 2 * pixel, centerY, 5 * pixel, pixel);
        context.fillRect(centerX - 3 * pixel, centerY - pixel, pixel, pixel);
        context.fillRect(centerX + 2 * pixel, centerY - pixel, pixel, pixel);
        draws += 3;
      } else {
        if (streakAsset !== null) {
          const frame = selectAtlasFrame(streakAsset.metadata, 'base', 0);
          if (frame !== null) {
            const source = worldAssetFrameSource(context, streakAsset, frame)!;
            context.drawImage(
              source.image,
              source.x,
              source.y,
              source.width,
              source.height,
              Math.round(x - streakAsset.anchor[0] * sizeScale),
              Math.round(y - streakAsset.anchor[1] * sizeScale),
              frame.width * sizeScale,
              frame.height * sizeScale,
            );
            draws += 1;
            continue;
          }
        }
        context.fillRect(
          Math.round(x),
          Math.round(y),
          Math.max(1, sizeScale),
          Math.max(2, 6 * sizeScale),
        );
        draws += 1;
      }
    }
    return draws;
  }
}

export function animationFrameForProgress(frameCount: number, progress: number): number {
  if (frameCount <= 1) return 0;
  return Math.min(frameCount - 1, Math.max(0, Math.floor(progress * frameCount)));
}
