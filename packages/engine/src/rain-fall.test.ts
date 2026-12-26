import { describe, expect, it, vi } from 'vitest';
import { Landing, RainFall, type LandingSpot, type RainView } from './rain-fall.js';

const paper = () => ({ width: 0, height: 0, getContext: () => ({ fillStyle: '', fillRect: vi.fn() }) }) as unknown as HTMLCanvasElement;
const screen = () => { const at: { x: number; y: number }[] = []; return { at, context: { globalAlpha: 1, drawImage: (...all: number[]) => { at.push({ x: all[5]!, y: all[6]! }); } } as unknown as CanvasRenderingContext2D }; };
const ground = (): LandingSpot => ({ kind: Landing.Ground, lift: 0 });
const view = (over: Partial<RainView> & { force?: number; amount?: number } = {}): RainView => {
  const { force = 1, amount = 1, ...rest } = over;
  return { look: { force, amount, wet: 1, pools: 1 }, nowMs: 5_000, cameraX: 1000, cameraY: 800, scale: 2, width: 1280, height: 720, highest: 0, landingAt: ground, puddles: [], light: null, ...rest };
};

describe('rain on the ground', () => {
  it('lands only where there is open ground or water', () => {
    const rain = new RainFall(null, paper);
    rain.begin(view()); expect(rain.activeCount).toBeGreaterThan(100);
    // What has landed already is seen to its end.
    rain.begin(view({ nowMs: 6_000, landingAt: () => ({ kind: Landing.None, lift: 0 }) })); expect(rain.activeCount).toBe(0);
    rain.begin(null); expect(rain.enabled).toBe(false); expect(rain.activeCount).toBe(0);
    const { context, at } = screen(); expect(rain.drawDepthRange(context, 0, 0, 2) + rain.drawFalling(context) + at.length).toBe(0);
  });
  it('is more with every kind of rain, and comes and goes with its amount', () => {
    const count = (force: number, amount = 1): readonly [number, number] => { const rain = new RainFall(null, paper); rain.begin(view({ force, amount })); return [rain.activeCount, rain.drawFalling(screen().context)]; };
    const [light, steady, downpour, little] = [count(0), count(1), count(2), count(1, .2)];
    for (const n of [0, 1] as const) { expect(light[n]).toBeLessThan(steady[n]); expect(steady[n]).toBeLessThan(downpour[n]); expect(little[n]).toBeLessThan(steady[n] / 3); }
  });
  it('stays on its place in the world while the camera walks', () => {
    const places = (cameraX: number): Set<string> => {
      const rain = new RainFall(null, paper), { context, at } = screen();
      rain.begin(view({ cameraX })); rain.drawDepthRange(context, cameraX, 800, 2);
      return new Set(at.map(({ x, y }) => `${x + cameraX * 2},${y}`));
    };
    const here = places(1000), there = places(1010), same = [...here].filter(place => there.has(place)).length;
    expect(same / here.size).toBeGreaterThan(.9);
  });
  it('asks once for a landing place and not in every frame', () => {
    const rain = new RainFall(null, paper), landingAt = vi.fn(ground);
    rain.begin(view({ landingAt })); const first = landingAt.mock.calls.length;
    rain.begin(view({ landingAt, nowMs: 5_016 })); expect(landingAt.mock.calls.length - first).toBeLessThan(first * .15);
  });
  it('draws a splash between what lies behind it and what stands before it, and none twice', () => {
    const rain = new RainFall(null, paper); rain.begin(view());
    const behind = screen(), before = screen(), whole = screen();
    rain.drawDepthRange(behind.context, 1000, 800, 2, Number.NEGATIVE_INFINITY, 300); rain.drawDepthRange(before.context, 1000, 800, 2, 300);
    // A mark is drawn ten canvas pixels above the depth it stands at.
    expect(behind.at.length).toBeGreaterThan(10); expect(behind.at.every(({ y }) => y + 10 <= 301)).toBe(true); expect(before.at.every(({ y }) => y + 10 >= 299)).toBe(true);
    expect(rain.due(Number.POSITIVE_INFINITY)).toBe(false); rain.begin(view()); expect([rain.due(-100), rain.due(300)]).toEqual([false, true]); rain.drawDepthRange(whole.context, 1000, 800, 2); expect(whole.at.length).toBe(behind.at.length + before.at.length);
  });
  it('lies as high as the ground it lands on', () => {
    const top = (lift: number): number => { const rain = new RainFall(null, paper), { context, at } = screen(); rain.begin(view({ landingAt: () => ({ kind: Landing.Ground, lift }) })); rain.drawDepthRange(context, 1000, 800, 2); return Math.min(...at.map(({ y }) => y)); };
    expect(top(0) - top(32)).toBe(64);
  });
  it('adds its little light at night where nothing else lights it, so that no drop is dark on lit ground', () => {
    const blends = (light: RainView['light']): string[] => {
      const seen = new Set<string>(), rain = new RainFall(null, paper), context = { globalAlpha: 1, globalCompositeOperation: 'source-over', drawImage(this: { globalCompositeOperation: string }) { seen.add(this.globalCompositeOperation); } };
      rain.begin(view({ light })); rain.drawDepthRange(context as unknown as CanvasRenderingContext2D, 1000, 800, 2); rain.drawFalling(context as unknown as CanvasRenderingContext2D); rain.drawOnRoof(context as unknown as CanvasRenderingContext2D, 0, 0, 0, 2);
      expect(context.globalCompositeOperation).toBe('source-over'); return [...seen];
    };
    expect(blends({ r: 24, g: 28, b: 60 })).toEqual(['lighter']); expect(blends({ r: 200, g: 200, b: 200 })).toEqual(['source-over']);
    // Lit later with the whole picture.
    expect(blends(null)).toEqual(['source-over']);
  });
  it('shows rings on puddles', () => {
    const none = (): LandingSpot => ({ kind: Landing.None, lift: 0 }), rain = new RainFall(null, paper);
    rain.begin(view({ force: 2, landingAt: none, puddles: Array.from({ length: 40 }, (_, n) => ({ x: 1100, y: 900 + n, rank: n / 40 })) }));
    expect(rain.activeCount).toBeGreaterThan(20);
  });
  it('goes on after a long break without a jump', () => {
    const rain = new RainFall(null, paper), fallen = (): number => (rain as unknown as { fallen: number }).fallen;
    rain.begin(view({ nowMs: 0 })); rain.begin(view({ nowMs: 16 })); const one = fallen(); rain.begin(view({ nowMs: 90_000 })); expect(fallen()).toBe(one);
    expect(one).toBeGreaterThan(0);
  });
});

it('shows the splash of a tool also when it does not rain, for a short time', () => {
  const rain = new RainFall(null, paper), context = { fillStyle: '', fillRect: vi.fn() } as unknown as CanvasRenderingContext2D;
  rain.spawnWorldSplash(40, 56); rain.begin(null);
  expect(rain.drawDepthRange(context, 0, 0, 2)).toBeGreaterThan(0);
  for (let n = 0; n < 60; n += 1) rain.update();
  expect(rain.activeCount).toBe(0);
});
