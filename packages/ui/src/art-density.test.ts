import { describe, expect, it, vi } from 'vitest';
import { artDetailVersion, artSurfaceDensity, chooseArtDensity, deriveArtDetail, drawArt, onArtDetailReady, registerArtDetail } from './art-density.js';

function context(scale: number) {
  const drawImage = vi.fn();
  return { drawImage, imageSmoothingEnabled: false, imageSmoothingQuality: 'low', getTransform: () => ({ a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 }) } as unknown as
    CanvasRenderingContext2D & { drawImage: ReturnType<typeof vi.fn> };
}
const page = () => ({}) as CanvasImageSource;

describe('detail art density', () => {
  it('keeps native art at native size and takes the largest exact step above it', () => {
    expect(chooseArtDensity(1, [2, 4])).toEqual({ density: 1, smooth: false });
    expect(chooseArtDensity(.5, [2, 4])).toEqual({ density: 1, smooth: false });
    expect(chooseArtDensity(2, [2, 4])).toEqual({ density: 2, smooth: false });
    expect(chooseArtDensity(4, [2, 4])).toEqual({ density: 4, smooth: false });
    expect(chooseArtDensity(6, [2, 4])).toEqual({ density: 2, smooth: false });
    expect(chooseArtDensity(8, [2, 4])).toEqual({ density: 4, smooth: false });
    expect(chooseArtDensity(4, [])).toEqual({ density: 1, smooth: false });
  });
  it('averages a denser copy down between steps', () => {
    expect(chooseArtDensity(1.5, [2, 4])).toEqual({ density: 2, smooth: true });
    expect(chooseArtDensity(3, [2, 4])).toEqual({ density: 4, smooth: true });
    expect(chooseArtDensity(3, [2])).toEqual({ density: 2, smooth: false });
  });
  it('fetches a copy only when it is needed, and draws native art until it arrives', async () => {
    const native = page(), double = page(), quad = page(), load2 = vi.fn(async () => double), load4 = vi.fn(async () => quad);
    registerArtDetail(native, { 2: [{ y: 32, height: 64, load: load2 }], 4: [{ y: 32, height: 64, load: load4 }] });
    const small = context(1); drawArt(small, native, 16, 32, 16, 16, 5, 6, 16, 16);
    expect(load2).not.toHaveBeenCalled();
    const ready = vi.fn(), stop = onArtDetailReady(ready), before = artDetailVersion(), target = context(2);
    drawArt(target, native, 16, 32, 16, 16, 5, 6, 16, 16);
    expect(target.drawImage).toHaveBeenLastCalledWith(native, 16, 32, 16, 16, 5, 6, 16, 16);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1)); stop();
    expect(artDetailVersion()).toBe(before + 1);
    drawArt(target, native, 16, 32, 16, 16, 5, 6, 16, 16);
    expect(target.drawImage).toHaveBeenLastCalledWith(double, 32, 0, 32, 32, 5, 6, 16, 16);
    drawArt(target, native, 16, 24, 16, 16, 5, 6, 16, 16); // starts above the redrawn rows
    expect(target.drawImage).toHaveBeenLastCalledWith(native, 16, 24, 16, 16, 5, 6, 16, 16);
    expect(load2).toHaveBeenCalledTimes(1); expect(load4).not.toHaveBeenCalled();
  });
  it('paints a kept surface twice as dense only where the page has detail and is enlarged', () => {
    const native = page(), detailed = page();
    registerArtDetail(detailed, { 2: [{ y: 0, height: 16, load: async () => page() }] });
    expect(artSurfaceDensity(context(2), native)).toBe(1);
    expect(artSurfaceDensity(context(1), detailed)).toBe(1);
    expect(artSurfaceDensity(context(2), detailed)).toBe(2); expect(artSurfaceDensity(context(3), detailed)).toBe(2);
  });
  it('restores the smoothing it changed and survives a failed download', async () => {
    const native = page(), quad = page(), warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    registerArtDetail(native, { 4: [{ y: 0, height: 16, load: async () => quad }] });
    const target = context(3); drawArt(target, native, 0, 0, 16, 16, 0, 0, 16, 16); await Promise.resolve(); await Promise.resolve();
    drawArt(target, native, 0, 0, 16, 16, 0, 0, 16, 16);
    expect(target.drawImage).toHaveBeenLastCalledWith(quad, 0, 0, 64, 64, 0, 0, 16, 16);
    expect(target.imageSmoothingEnabled).toBe(false); expect(target.imageSmoothingQuality).toBe('low');
    const broken = page(); registerArtDetail(broken, { 2: [{ y: 0, height: 16, load: async () => { throw new Error('offline'); } }] });
    const other = context(2); drawArt(other, broken, 0, 0, 8, 8, 0, 0, 8, 8); await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    drawArt(other, broken, 0, 0, 8, 8, 0, 0, 8, 8);
    expect(other.drawImage).toHaveBeenLastCalledWith(broken, 0, 0, 8, 8, 0, 0, 8, 8); warn.mockRestore();
  });
  it('gives a copied frame the detail of its page, even when the page learns of it later', async () => {
    const native = page(), quad = page(), copy = page(), sharp = page(), crop = vi.fn(() => sharp), load = vi.fn(async () => quad);
    deriveArtDetail(copy, native, { x: 16, y: 40, width: 16, height: 16 }, crop);
    const target = context(4), draw = () => drawArt(target, copy, 0, 0, 16, 16, 5, 6, 16, 16);
    draw(); expect(target.drawImage).toHaveBeenLastCalledWith(copy, 0, 0, 16, 16, 5, 6, 16, 16);
    registerArtDetail(native, { 4: [{ y: 32, height: 64, load }] });
    draw(); await vi.waitFor(() => expect(crop).toHaveBeenCalledWith(quad, { x: 64, y: 32, width: 64, height: 64 }));
    await vi.waitFor(() => { draw(); expect(target.drawImage).toHaveBeenLastCalledWith(sharp, 0, 0, 64, 64, 5, 6, 16, 16); });
    expect(load).toHaveBeenCalledTimes(1);
  });
});
