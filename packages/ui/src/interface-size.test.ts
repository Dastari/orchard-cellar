import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAMP_SIZE_KEY, changeCampSize, changeInterfaceSize, fittedUiScale, INTERFACE_SIZE_KEY, interfaceScale, interfaceSizeModel, interfaceSizes, MIN_UI_LOGICAL_HEIGHT, MIN_UI_LOGICAL_WIDTH,
  nearestSize, onCampSize, onInterfaceSize, readCampSize, readInterfaceSize, sizePlace, steppedInterfaceSize, type InterfaceView,
} from './interface-size.js';

const owner: InterfaceView = { width: 4096, height: 1464, dpr: 1.25 };
const VIEWS: Readonly<Record<string, InterfaceView>> = {
  'an ultrawide at 125 %': owner, 'a desk': { width: 1920, height: 1080, dpr: 1 }, 'a laptop': { width: 1440, height: 800, dpr: 2 }, 'at 150 %': { width: 1707, height: 960, dpr: 1.5 }, 'a low window': { width: 900, height: 420, dpr: 1 },
  'a phone upright': { width: 390, height: 763, dpr: 3, touch: true }, 'a phone sideways': { width: 750, height: 369, dpr: 3, touch: true }, 'a tablet': { width: 1024, height: 768, dpr: 2, touch: true }, 'a tiny window': { width: 320, height: 240, dpr: 1 },
};
afterEach(() => { changeInterfaceSize(null); changeCampSize(null); vi.unstubAllGlobals(); });

describe('the size of the interface', () => {
  it('stays as it was on Auto', () => {
    for (const view of Object.values(VIEWS)) expect(interfaceScale(null, view)).toBe(fittedUiScale(2, view.width, view.height));
    expect([fittedUiScale(3, 1920, 1080), fittedUiScale(3, 640, 480), fittedUiScale(3, 1366, 1024), fittedUiScale(2, 1024, 768)]).toEqual([3, 1, 3, 2]);
    // phones lying down keep 1, or their HUD would lie over itself
    expect([fittedUiScale(2, 844, 390), fittedUiScale(3, 932, 430)]).toEqual([1, 1]);
  });

  it('offers only sizes that are sharp on this display and fit the window', () => {
    expect(interfaceSizes(owner)).toEqual([.8, 1.6, 2.4, 3.2, 4.8]);
    expect(interfaceSizes(VIEWS['a desk']!)).toEqual([1, 2, 3, 4]);
    expect(interfaceSizes(VIEWS['a laptop']!)).toEqual([1.5, 2]);
    // a phone held upright has room for one size alone
    expect(interfaceSizes(VIEWS['a phone upright']!)).toEqual([]);
    for (const view of Object.values(VIEWS)) for (const size of interfaceSizes(view)) {
      expect([1, 2, 3, 4, 6, 8, 12]).toContain(Math.round(size * view.dpr * 1e6) / 1e6);
      expect(view.width / size).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_WIDTH); expect(view.height / size).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_HEIGHT);
    }
  });

  it('never leaves the window, whatever was saved and however small the window becomes', () => {
    for (const saved of [null, .5, 1.6, 4.8, 12]) for (const view of Object.values(VIEWS)) {
      const scale = interfaceScale(saved, view), auto = interfaceScale(null, view);
      if (scale === auto) continue;
      expect(view.width / scale).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_WIDTH); expect(view.height / scale).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_HEIGHT);
    }
    // the choice comes back with the larger window
    expect([interfaceScale(4.8, owner), interfaceScale(4.8, { width: 900, height: 700, dpr: 1.25 }), interfaceScale(4.8, owner)]).toEqual([4.8, 2.4, 4.8]);
    // the same size on a display with other pixels
    expect(interfaceScale(2.4, { width: 1920, height: 1080, dpr: 1 })).toBe(2);
  });

  it('goes from Auto to the next size either way, and stops at the ends', () => {
    expect(interfaceScale(null, owner)).toBe(2);
    expect([steppedInterfaceSize(null, owner, 1), steppedInterfaceSize(null, owner, -1)]).toEqual([2.4, 1.6]);
    expect([steppedInterfaceSize(4.8, owner, 1), steppedInterfaceSize(.8, owner, -1), steppedInterfaceSize(1.6, owner, -1)]).toEqual([4.8, .8, .8]);
    expect(steppedInterfaceSize(null, VIEWS['a phone upright']!, 1)).toBeNull();
    const sizes = interfaceSizes(owner);
    expect(sizePlace(sizes, 1.6)).toBe(1); expect(sizePlace(sizes, 2)).toBeCloseTo(1.55, 2); expect([sizePlace(sizes, .1), sizePlace(sizes, 99), sizePlace([], 2)]).toEqual([0, 4, 0]);
    expect(nearestSize([], 2)).toBe(-1); expect(nearestSize([1, 2, 4], 2.1)).toBe(1);
  });

  it('is kept on the device, and a bad value there is Auto', () => {
    const kept = new Map<string, string>(), storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
    expect(readInterfaceSize(storage)).toBeNull();
    changeInterfaceSize(2.4, storage); expect(kept.get(INTERFACE_SIZE_KEY)).toBe('2.4'); expect(readInterfaceSize(storage)).toBe(2.4); expect(readInterfaceSize()).toBe(2.4);
    changeInterfaceSize(null, storage); expect(kept.get(INTERFACE_SIZE_KEY)).toBe('auto'); expect(readInterfaceSize(storage)).toBeNull();
    for (const bad of ['', ' ', 'large', 'NaN', 'Infinity', '0', '-2', '1000', '{}']) { kept.set(INTERFACE_SIZE_KEY, bad); expect(readInterfaceSize(storage), bad).toBeNull(); }
    const broken = { getItem: (): string => { throw new Error('denied'); }, setItem: (): void => { throw new Error('denied'); } };
    expect(readInterfaceSize(broken)).toBeNull(); changeInterfaceSize(1.6, broken); expect(readInterfaceSize()).toBe(1.6);
  });

  it('is kept apart for the camp and the game', () => {
    const kept = new Map<string, string>(), storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
    const game = vi.fn(), camp = vi.fn(), stops = [onInterfaceSize(game), onCampSize(camp)], both = () => [readInterfaceSize(), readCampSize(), readInterfaceSize(storage), readCampSize(storage)];
    changeInterfaceSize(2.4, storage); expect(both()).toEqual([2.4, null, 2.4, null]); expect([game, camp].map(({ mock }) => mock.calls.length)).toEqual([1, 0]);
    changeCampSize(1.6, storage); expect(both()).toEqual([2.4, 1.6, 2.4, 1.6]); expect([game, camp].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
    changeInterfaceSize(null, storage); expect(both()).toEqual([null, 1.6, null, 1.6]); expect([...kept]).toEqual([[INTERFACE_SIZE_KEY, 'auto'], [CAMP_SIZE_KEY, '1.6']]);
    kept.set(CAMP_SIZE_KEY, 'large'); expect(readCampSize(storage)).toBeNull(); for (const stop of stops) stop();
  });

  it('tells who draws with it, once for each change', () => {
    const told = vi.fn(), stop = onInterfaceSize(told);
    changeInterfaceSize(3.2); changeInterfaceSize(3.2); expect(told).toHaveBeenCalledOnce();
    expect(interfaceSizeModel(owner)).toEqual({ auto: false, now: 3.2, sizes: [.8, 1.6, 2.4, 3.2, 4.8] });
    changeInterfaceSize(null); expect(told).toHaveBeenCalledTimes(2); stop(); changeInterfaceSize(1.6); expect(told).toHaveBeenCalledTimes(2);
  });
});
