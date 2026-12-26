import type { LoadedAsset } from '@orchard/ui';
import { bootstrapContentRegistry, type WeatherVisualState } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { isLoadingArt, setLazyArtLoaderForTests } from './lazy-art.js';
import { withLazyGameplayArt } from './overworld-art.js';
import { RainFall } from './rain-fall.js';
import { WeatherEffects, CloudDriftIntegrator, leafPicture, treeSwayOffset, weatherCellNoise, weatherLoopPhase, windDirectionLabel, windLeafEmission, windLeafOpacity } from './weather-effects.js';

describe('deterministic weather effects', () => {
  it('keeps world-cell placement stable and distinct', () => {
    expect(weatherCellNoise(12, -4, 7)).toBe(weatherCellNoise(12, -4, 7));
    expect(weatherCellNoise(12, -4, 7)).not.toBe(weatherCellNoise(13, -4, 7));
    expect(weatherCellNoise(12, -4, 7)).toBeGreaterThanOrEqual(0);
    expect(weatherCellNoise(12, -4, 7)).toBeLessThan(1);
  });

  it('changes cloud direction without reapplying it to total server uptime', () => {
    const drift = new CloudDriftIntegrator();
    const initial = drift.advance(100, 10, 1, 0);
    expect(initial[0]).toBe(100 / 20 * 10);
    expect(drift.advance(100, 10, -1, 0)).toEqual(initial);
    const west = drift.advance(101, 10, -1, 0);
    expect(west[0]).toBe(initial[0] - 10 / 20);
    expect(west[1]).toBe(0);
    expect(drift.advance(10_000, 10, 1, 0)).toEqual(west);
  });

  it('loops animated gusts smoothly for positive and negative clock offsets', () => {
    expect(weatherLoopPhase(0, 4, 0)).toBe(0);
    expect(weatherLoopPhase(1, 4, 0)).toBe(0.25);
    expect(weatherLoopPhase(5, 4, 0)).toBe(0.25);
    expect(weatherLoopPhase(-1, 4, 0)).toBe(0.75);
  });

  it('turns a flying leaf over and over, and leaves an old leaf as it is', () => {
    const leaf = (animations: Record<string, unknown[]>): LoadedAsset => (
      { metadata: { animations, animationMeta: { tumble: { fps: 10 } } } } as unknown as LoadedAsset
    );
    const turning = leaf({ base: [{}], tumble: Array.from({ length: 8 }, () => ({})) });
    const seen = Array.from({ length: 16 }, (_, step) => leafPicture(turning, (step + 0.5) / 10, 0));
    expect(seen.every(([group]) => group === 'tumble')).toBe(true);
    expect(seen.map(([, picture]) => picture)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7]);
    expect(leafPicture(turning, 0, 0.5)).toEqual(['tumble', 4]);
    expect(leafPicture(leaf({ base: [{}] }), 1.3, 0.5)).toEqual(['base', 0]);
  });

  it('fades tree leaves out instead of popping at the lifetime boundary', () => {
    expect(windLeafOpacity(0)).toBe(0);
    expect(windLeafOpacity(0.08)).toBe(1);
    expect(windLeafOpacity(0.62)).toBe(1);
    expect(windLeafOpacity(0.8)).toBeGreaterThan(0);
    expect(windLeafOpacity(0.8)).toBeLessThan(1);
    expect(windLeafOpacity(1)).toBe(0);
  });

  it('scales sparse translucent leaf emission with meaningful wind strength', () => {
    const light = windLeafEmission(0.35);
    const strong = windLeafEmission(1);
    expect(strong.probability).toBeGreaterThan(light.probability);
    expect(strong.interval).toBeLessThan(light.interval);
    expect(strong.maximumAlpha).toBeLessThan(0.7);
    expect(light.maximumAlpha).toBeLessThan(strong.maximumAlpha);
  });

  it('sways trees along the shared wind vector only in meaningful wind', () => {
    const calm = { raining: false, cloudShadow: 0, wind: 0.2, windDirectionX: 1, windDirectionY: 0 };
    expect(treeSwayOffset(calm, 50, 3)).toEqual([0, 0]);
    const windy = { ...calm, wind: 1 };
    const offsets = Array.from({ length: 20 }, (_, tick) => treeSwayOffset(windy, tick * 5, 3));
    expect(offsets.some(([x]) => x !== 0)).toBe(true);
    expect(offsets.every(([, y]) => y === 0)).toBe(true);
  });

  it.each([0.34, 0.42])('keeps ordinary wind %s visible in every direction before screen scaling', (wind) => {
    for (const [windDirectionX, windDirectionY] of [[1, 0], [0, 1], [-1, 0], [0, -1], [Math.SQRT1_2, Math.SQRT1_2]] as const) {
      const weather = { raining: true, cloudShadow: 0.86, wind, windDirectionX, windDirectionY };
      const offsets = Array.from({ length: 600 }, (_, tick) => treeSwayOffset(weather, tick, 3));
      // At the normal 3x world scale an ordinary breeze must move the crown
      // by at least a screen pixel across its cycle, even for north/south wind.
      const x = offsets.map(([value]) => value * 3);
      const y = offsets.map(([, value]) => value * 3);
      expect(Math.max(Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y))).toBeGreaterThan(1);
      expect(offsets.every(([dx, dy]) => Math.abs(dx) <= 1.8 && Math.abs(dy) <= 1.35)).toBe(true);
      expect(offsets.every(([dx, dy]) => Math.abs(dx * weather.windDirectionY - dy / 0.75 * weather.windDirectionX) < 1e-10)).toBe(true);
    }
  });

  it('enters wind smoothly and keeps strong gusts within the original bend limit', () => {
    const weather = { raining: false, cloudShadow: 0, wind: 0.3, windDirectionX: 1, windDirectionY: 0 };
    expect(treeSwayOffset(weather, 50, 3)[0]).toBe(0);
    expect(Math.abs(treeSwayOffset({ ...weather, wind: 0.3000001 }, 50, 3)[0])).toBeLessThan(0.001);
    for (const wind of [1, 1.1]) {
      const offsets = Array.from({ length: 600 }, (_, tick) => treeSwayOffset({ ...weather, wind }, tick, 3));
      expect(offsets.every(([x, y]) => Math.abs(x) <= 1.8 && y === 0)).toBe(true);
    }
  });

  it('labels top-down wind vectors with compass directions', () => {
    expect(windDirectionLabel(1, 0)).toBe('E');
    expect(windDirectionLabel(-0.8, -0.4)).toBe('NW');
    expect(windDirectionLabel(0.8, 0.4)).toBe('SE');
  });

  it('can reset cloud integration without replaying hidden-tab drift', () => {
    const drift = new CloudDriftIntegrator();
    expect(drift.advance(100, 10, 1, 0)[0]).toBeGreaterThan(0);
    drift.reset();
    expect(drift.advance(200, 10, -1, 0)[0]).toBeLessThan(0);
  });
});

/** BUG-231: the splash, gusts and leaves were drawn with the empty stand-ins they were given at the start. */
describe('weather pictures that load later', () => {
  const frame = { x: 0, y: 0, width: 8, height: 8, durationTicks: 1 };
  const picture = (name: string): LoadedAsset => ({ name, image: { name }, anchor: [0, 0], atlasRevision: 1,
    metadata: { animations: { base: [frame], gust: [frame], splash: [frame, frame], tumble: [frame] }, animationMeta: { splash: { fps: 20 } }, variants: {}, states: {} } } as unknown as LoadedAsset);
  const weather: WeatherVisualState = { raining: true, cloudShadow: 1, wind: 1, windDirectionX: 1, windDirectionY: 0 };
  const trees = (['oak', 'birch', 'spruce'] as const).flatMap((leafProfile, kind) => Array.from({ length: 30 }, (_, index) => (
    { id: kind * 100 + index, x: index * 10, y: 100, kind: leafProfile, leafProfile })));

  it('draws nothing while a picture loads, and the picture as soon as it is there', async () => {
    const arrived = new Map<string, () => void>();
    setLazyArtLoaderForTests(name => new Promise(done => { arrived.set(name, () => { done(picture(name)); }); }));
    try {
      const art = withLazyGameplayArt({} as never, bootstrapContentRegistry());
      const rain = new RainFall(art), effects = new WeatherEffects(art);
      const drawn = (): Set<string> => {
        const names = new Set<string>();
        const context = { globalAlpha: 1, fillStyle: '', save() {}, restore() {}, translate() {}, scale() {}, fillRect() { names.add('plain'); },
          drawImage(image: { name?: string }) { names.add(image.name ?? 'empty'); } } as unknown as CanvasRenderingContext2D;
        for (let tick = 0; tick < 120; tick += 1) {
          if (tick % 10 === 0) rain.spawnWorldSplash(40, 56);
          rain.update();
          rain.drawDepthRange(context, 0, 0, 2);
          effects.drawWind(context, weather, tick, 0, 0, 2, 320, 180, trees);
        }
        return names;
      };
      expect(isLoadingArt(art.rainSplash)).toBe(true);
      expect(drawn()).toEqual(new Set());
      for (const arrive of arrived.values()) arrive();
      await new Promise(done => { setTimeout(done, 0); });
      expect([...drawn()].sort()).toEqual(['effect_cf_leaf_birch', 'effect_cf_leaf_oak', 'effect_cf_leaf_spruce',
        'effect_cf_rain_splash', 'effect_cf_wind_gust']);
    } finally { setLazyArtLoaderForTests(null); }
  });
});

describe('the shadows of clouds', () => {
  const cloudy: WeatherVisualState = { raining: false, cloudShadow: .78, wind: .2, windDirectionX: 1, windDirectionY: 0 }, picture = {} as CanvasImageSource;
  const sky = (cloud: (kind: number) => CanvasImageSource | null = () => picture) => {
    const effects = new WeatherEffects({} as never, cloud), context = { globalAlpha: 1, seen: [] as { alpha: number; x: number }[], drawImage(_image: unknown, ...at: number[]) { this.seen.push({ alpha: this.globalAlpha, x: at[4]! }); } };
    const draw = (weather: WeatherVisualState, tick: number, sunlight = 1) => { context.seen.length = 0; effects.drawCloudShadows(context as unknown as CanvasRenderingContext2D, weather, tick, 0, 0, 2, 1600, 1200, sunlight); expect(context.globalAlpha).toBe(1); return [...context.seen]; };
    return { draw, darkest: (weather: WeatherVisualState, tick: number, sunlight = 1) => Math.max(0, ...draw(weather, tick, sunlight).map(({ alpha }) => alpha)) };
  };

  it('are as strong as the sun shines and never there at night', () => {
    expect(sky().darkest(cloudy, 0, 0)).toBe(0);
    const day = sky().darkest(cloudy, 0);
    expect(day).toBeGreaterThan(.35); expect(day).toBeLessThanOrEqual(.44);
    expect(sky().darkest(cloudy, 0, .4)).toBeCloseTo(day * .5);
  });
  it('go slowly when it begins to rain, and come back slowly', () => {
    const { darkest } = sky(), day = darkest(cloudy, 0), rain = { ...cloudy, raining: true };
    const going = Array.from({ length: 12 }, (_, n) => darkest(rain, 10 + n * 10));
    expect(going[0]).toBeGreaterThan(day * .8); expect(going.at(-1)).toBe(0);
    expect(going.every((one, n) => n === 0 || one <= going[n - 1]!)).toBe(true);
    expect(darkest(cloudy, 130)).toBeLessThan(day * .2);
    expect(sky().darkest(rain, 0)).toBe(0);
  });
  it('never come out of nothing when the sky closes', () => {
    const { draw } = sky(); let before = new Map<number, number>();
    for (let n = 0; n <= 100; n += 1) {
      const now = new Map(draw({ ...cloudy, wind: 0, windDirectionX: 0, cloudShadow: .1 + n * .007 }, 0).map(({ x, alpha }) => [x, alpha]));
      if (n > 0) for (const [x, alpha] of now) if (!before.has(x)) expect(alpha).toBeLessThan(.06);
      before = now;
    }
  });
  it('wait for their picture', () => { expect(sky(() => null).draw(cloudy, 0)).toEqual([]); });
});
