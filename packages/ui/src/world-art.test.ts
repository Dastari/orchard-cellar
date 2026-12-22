import { beforeEach, describe, expect, it, vi } from 'vitest';

type Art = typeof import('./art-density.js');
let art: Art;
/** The world's memory account is one per page load, so every test starts with a new module. */
beforeEach(async () => { vi.resetModules(); art = await import('./art-density.js'); art.beginWorldArtFrame(0); art.setWorldArtBudget(1000); });
const page = () => ({}) as CanvasImageSource;
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
function band(y: number, height: number, bytes = 100, peers?: number[]) {
  const image = page(), load = vi.fn(async () => image);
  return { image, load, band: { y, height, bytes, load, ...(peers === undefined ? {} : { peers }) } };
}

describe('redrawn art for the world pass', () => {
  it('is never asked for at one pixel per pixel', () => {
    const native = page(), a = band(0, 32);
    art.registerArtDetail(native, { 2: [a.band] });
    expect(art.worldArt(native, 0, 16, 1)).toBeNull(); expect(art.worldArt(native, 0, 16, .5)).toBeNull();
    expect(a.load).not.toHaveBeenCalled(); expect(art.worldArtDiagnostics().bytes).toBe(0);
  });
  it('is fetched once, when first drawn large enough, and only for the rows drawn', async () => {
    const native = page(), a = band(0, 32), b = band(32, 32), before = art.worldArtVersion();
    art.registerArtDetail(native, { 2: [a.band, b.band] });
    expect(art.worldArt(native, 32, 16, 2)).toBe('pending'); expect(art.worldArt(native, 32, 16, 2)).toBe('pending');
    await settle();
    expect(art.worldArtVersion()).toBeGreaterThan(before);
    expect(art.worldArt(native, 32, 16, 2)).toMatchObject({ image: b.image, density: 2, y: 32 });
    expect(b.load).toHaveBeenCalledTimes(1); expect(a.load).not.toHaveBeenCalled();
    expect(art.worldArt(page(), 0, 16, 2)).toBeNull();
  });
  it('takes the largest copy that is not denser than the screen, and the smallest one between 1 and 2', async () => {
    const native = page(), two = band(0, 32), four = band(0, 32);
    art.registerArtDetail(native, { 2: [two.band], 4: [four.band] });
    for (const scale of [1.5, 2, 3, 4, 5]) art.worldArt(native, 0, 16, scale);
    await settle();
    expect([1.5, 2, 3, 4, 5].map(scale => (art.worldArt(native, 0, 16, scale) as { density: number }).density)).toEqual([2, 2, 2, 4, 4]);
  });
  it('switches an asset as a whole: one missing band keeps all its frames native', async () => {
    let arrive!: () => void;
    const native = page(), a = band(0, 32, 100, [1]), second = page();
    const slow = vi.fn(() => new Promise<CanvasImageSource>(resolve => { arrive = () => resolve(second); }));
    art.registerArtDetail(native, { 2: [a.band, { y: 32, height: 32, bytes: 100, load: slow, peers: [0] }] });
    expect(art.worldArt(native, 0, 16, 2)).toBe('pending'); expect(slow).toHaveBeenCalledTimes(1);
    await settle();
    expect(art.worldArt(native, 0, 16, 2)).toBe('pending'); expect(art.worldArt(native, 32, 16, 2)).toBe('pending');
    arrive(); await settle();
    expect(art.worldArt(native, 0, 16, 2)).toMatchObject({ image: a.image }); expect(art.worldArt(native, 32, 16, 2)).toMatchObject({ image: second });
  });
  it('waits for a detail list that is still on its way, then says whether there is any', () => {
    const native = page(), plain = page();
    art.expectArtDetail(native); art.expectArtDetail(plain);
    expect(art.worldArt(native, 0, 16, 2)).toBe('pending');
    const before = art.worldArtVersion();
    art.registerArtDetail(plain, { 2: [] });
    expect(art.worldArtVersion()).toBe(before + 1); expect(art.worldArt(plain, 0, 16, 2)).toBeNull();
  });
  it('loads a band that two pages share once', async () => {
    const one = page(), two = page(), a = band(0, 32);
    for (const native of [one, two]) art.registerArtDetail(native, { 2: [{ ...a.band, key: 'same' }] });
    art.worldArt(one, 0, 16, 2); art.worldArt(two, 0, 16, 2); await settle();
    expect(a.load).toHaveBeenCalledTimes(1); expect(art.worldArtDiagnostics()).toMatchObject({ bytes: 100, ready: 1 });
    expect(art.worldArt(two, 0, 16, 2)).toMatchObject({ image: a.image });
  });
  it('stays inside its memory: idle bands leave first, and nothing in use is dropped', async () => {
    const pages = [0, 1, 2].map(() => ({ native: page(), ...band(0, 32, 400) })), dropped = vi.fn(), stop = art.onWorldArtDropped(dropped);
    for (const { native, band: rows } of pages) art.registerArtDetail(native, { 2: [rows] });
    const [a, b, c] = pages as [typeof pages[0], typeof pages[0], typeof pages[0]];
    art.worldArt(a.native, 0, 16, 2); await settle();
    art.beginWorldArtFrame(3000); art.worldArt(b.native, 0, 16, 2); await settle();
    // Both were drawn a moment ago: the third finds no room and stays native.
    expect(art.worldArt(c.native, 0, 16, 2)).toBe('pending'); expect(c.load).not.toHaveBeenCalled();
    expect(art.worldArtDiagnostics()).toMatchObject({ bytes: 800, refusals: 1, drops: 0 });
    art.beginWorldArtFrame(art.WORLD_ART_IDLE_MS + 1); art.worldArt(c.native, 0, 16, 2); await settle();
    expect(dropped).toHaveBeenCalledExactlyOnceWith(a.image);
    expect(art.worldArt(c.native, 0, 16, 2)).toMatchObject({ image: c.image }); expect(art.worldArt(b.native, 0, 16, 2)).toMatchObject({ image: b.image });
    expect(art.worldArtDiagnostics()).toMatchObject({ bytes: 800, drops: 1 });
    // A dropped band is fetched again when it is needed again.
    art.beginWorldArtFrame(3 * art.WORLD_ART_IDLE_MS); expect(art.worldArt(a.native, 0, 16, 2)).toBe('pending'); expect(a.load).toHaveBeenCalledTimes(2);
    stop();
  });
  it('never drops a band the interface shows, because the interface does not ask again', async () => {
    const native = page(), shown = band(0, 32, 900), other = page(), next = band(0, 32, 900);
    art.registerArtDetail(native, { 2: [shown.band] }); art.registerArtDetail(other, { 2: [next.band] });
    const context = { drawImage: vi.fn(), getTransform: () => ({ a: 2, b: 0 }) } as unknown as CanvasRenderingContext2D;
    art.worldArt(native, 0, 16, 2); art.drawArt(context, native, 0, 0, 16, 16, 0, 0, 16, 16); await settle();
    expect(art.worldArtDiagnostics().bytes).toBe(0);
    art.beginWorldArtFrame(60_000); art.worldArt(other, 0, 16, 2); await settle();
    expect(art.worldArt(native, 0, 16, 2)).toMatchObject({ image: shown.image });
  });
  it('keeps the native art when a download fails, and tries again later', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined), native = page(), dense = page();
    const load = vi.fn<() => Promise<CanvasImageSource>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(dense);
    art.registerArtDetail(native, { 2: [{ y: 0, height: 32, bytes: 10, load }] });
    expect(art.worldArt(native, 0, 16, 2)).toBe('pending'); await settle();
    // Not 'pending': the ground must not wait for it.
    expect(art.worldArt(native, 0, 16, 2)).toBeNull(); expect(art.worldArtDiagnostics().bytes).toBe(0);
    art.beginWorldArtFrame(31_000); art.worldArt(native, 0, 16, 2); await settle();
    expect(art.worldArt(native, 0, 16, 2)).toMatchObject({ image: dense }); warn.mockRestore();
  });
  it('allows a phone less than a computer', () => {
    const MiB = 1024 * 1024;
    expect(art.defaultWorldArtBudget({ coarse: true, deviceMemory: 8 })).toBe(64 * MiB);
    expect(art.defaultWorldArtBudget({ coarse: false, deviceMemory: 4 })).toBe(64 * MiB);
    expect(art.defaultWorldArtBudget({ coarse: false })).toBe(160 * MiB);
  });
});
