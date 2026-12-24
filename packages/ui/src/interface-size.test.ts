import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAMP_SIZE_KEY, changeCampSize, changeInterfaceSize, createAutoInterfaceScale, fittedUiScale, INTERFACE_SIZE_KEY, interfaceScale, interfaceSizeModel, interfaceSizes, MIN_UI_LOGICAL_HEIGHT, MIN_UI_LOGICAL_WIDTH,
  nearestSize, onCampSize, onInterfaceSize, readCampSize, readInterfaceSize, sharpInterfaceSizes, sizePlace, steppedInterfaceSize, type InterfaceView,
} from './interface-size.js';
import { UiRoot } from './kit/runtime/root.js';
import { uiSettings } from './kit/components/settings.js';

const owner: InterfaceView = { width: 4096, height: 1464, dpr: 1.25 };
const VIEWS: Readonly<Record<string, InterfaceView>> = {
  'an ultrawide at 125 %': owner, 'a desk': { width: 1920, height: 1080, dpr: 1 }, 'a laptop': { width: 1440, height: 800, dpr: 2 }, 'at 150 %': { width: 1707, height: 960, dpr: 1.5 }, 'a low window': { width: 900, height: 420, dpr: 1 },
  'a phone upright': { width: 390, height: 763, dpr: 3, touch: true }, 'a phone sideways': { width: 750, height: 369, dpr: 3, touch: true }, 'a tablet': { width: 1024, height: 768, dpr: 2, touch: true }, 'a tiny window': { width: 320, height: 240, dpr: 1 },
};
const SHARP_PIXELS = [1, 2, 3, 4, 6, 8, 12];
afterEach(() => { changeInterfaceSize(null); changeCampSize(null); vi.unstubAllGlobals(); });

describe('the size of the interface', () => {
  it('picks the nearest even SHARP size on Auto, or the largest that fits when none does', () => {
    expect(interfaceScale(null, owner)).toBe(2.4);
    expect(interfaceScale(null, VIEWS['a desk']!)).toBe(2);
    expect(interfaceScale(null, VIEWS['a laptop']!)).toBe(2);
    expect(interfaceScale(null, VIEWS['at 150 %']!)).toBe(2);
    expect(interfaceScale(null, VIEWS['a low window']!)).toBe(1);
    expect(interfaceScale(null, VIEWS['a phone upright']!)).toBe(1);
    expect(interfaceScale(null, VIEWS['a phone sideways']!)).toBe(1);
    expect(interfaceScale(null, VIEWS['a tablet']!)).toBe(2);
    // Tiny window where no SHARP size fits: takes the largest scale that fits so nothing sticks out
    const tiny = VIEWS['a tiny window']!, tinyScale = interfaceScale(null, tiny);
    expect(tinyScale).toBeCloseTo(240 / 270, 5);
    expect(tiny.width / tinyScale).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_WIDTH);
    expect(tiny.height / tinyScale).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_HEIGHT);
    // Legacy helper remains unchanged
    expect([fittedUiScale(3, 1920, 1080), fittedUiScale(3, 640, 480), fittedUiScale(3, 1366, 1024), fittedUiScale(2, 1024, 768)]).toEqual([3, 1, 3, 2]);
    expect([fittedUiScale(2, 844, 390), fittedUiScale(3, 932, 430)]).toEqual([1, 1]);
  });

  it('offers only sizes that are sharp on this display and fit the window', () => {
    expect(interfaceSizes(owner)).toEqual([.8, 1.6, 2.4, 3.2, 4.8]);
    expect(interfaceSizes(VIEWS['a desk']!)).toEqual([1, 2, 3, 4]);
    expect(interfaceSizes(VIEWS['a laptop']!)).toEqual([1.5, 2]);
    // a phone held upright has room for one size alone
    expect(interfaceSizes(VIEWS['a phone upright']!)).toEqual([]);
    expect(sharpInterfaceSizes(VIEWS['a phone upright']!)).toEqual([1]);
    for (const view of Object.values(VIEWS)) for (const size of interfaceSizes(view)) {
      expect(SHARP_PIXELS).toContain(Math.round(size * view.dpr * 1e6) / 1e6);
      expect(view.width / size).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_WIDTH); expect(view.height / size).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_HEIGHT);
    }
  });

  it('never leaves the window, whatever was saved and however small the window becomes', () => {
    for (const saved of [null, .5, 1.6, 4.8, 12]) for (const view of Object.values(VIEWS)) {
      const scale = interfaceScale(saved, view);
      const minHeight = view.touch ? 300 : MIN_UI_LOGICAL_HEIGHT;
      expect(view.width / scale).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_WIDTH);
      expect(view.height / scale).toBeGreaterThanOrEqual(minHeight);
    }
    // the choice comes back with the larger window
    expect([interfaceScale(4.8, owner), interfaceScale(4.8, { width: 900, height: 700, dpr: 1.25 }), interfaceScale(4.8, owner)]).toEqual([4.8, 2.4, 4.8]);
    // the same size on a display with other pixels
    expect(interfaceScale(2.4, { width: 1920, height: 1080, dpr: 1 })).toBe(2);
  });

  it('pulls a window from 700 to 2600 in steps of one at 100, 110, 125, 150 and 175% zoom without flicker or overflow', () => {
    const zooms = [1, 1.1, 1.25, 1.5, 1.75] as const;
    const heightModes: readonly (readonly [string, (width: number) => number])[] = [
      ['tall', () => 900],
      ['16:9', width => Math.round(width * 9 / 16)],
      ['short', () => 520],
    ];
    let verifiedTransitions = 0;

    for (const dpr of zooms) {
      for (const [modeName, heightOf] of heightModes) {
        const auto = createAutoInterfaceScale();
        const upSteps: { width: number; from: number; to: number }[] = [];
        let prevUp: number | undefined, prevUpSharp = false;

        // Pull larger: 700 -> 2600 in steps of 1
        for (let width = 700; width <= 2600; width += 1) {
          const height = heightOf(width), view: InterfaceView = { width, height, dpr };
          const scale = auto(null, view), sharp = sharpInterfaceSizes(view), isSharp = sharp.length > 0;
          if (isSharp) {
            expect(sharp, `${dpr} ${modeName} w=${width}`).toContain(scale);
            expect(SHARP_PIXELS).toContain(Math.round(scale * dpr * 1e6) / 1e6);
          } else {
            const most = Math.min(width / MIN_UI_LOGICAL_WIDTH, height / MIN_UI_LOGICAL_HEIGHT);
            expect(scale).toBeCloseTo(Math.min(2, most), 5);
          }
          expect(Math.floor(width / scale), `${dpr} ${modeName} w=${width}`).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_WIDTH);
          expect(Math.floor(height / scale), `${dpr} ${modeName} w=${width}`).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_HEIGHT);
          if (prevUp !== undefined) {
            expect(scale, `${dpr} ${modeName} monotonic up at w=${width}`).toBeGreaterThanOrEqual(prevUp - 1e-9);
            if (prevUpSharp && isSharp && scale > prevUp + 1e-6) {
              // Stepping up only moves to the next even size in SHARP
              const prevIdx = sharp.findIndex(value => Math.abs(value - prevUp!) < 1e-6);
              const nextIdx = sharp.findIndex(value => Math.abs(value - scale) < 1e-6);
              expect(nextIdx - prevIdx, `${dpr} ${modeName} w=${width} ${prevUp} -> ${scale}`).toBe(1);
              upSteps.push({ width, from: prevUp, to: scale });
            }
          }
          prevUp = scale; prevUpSharp = isSharp;
        }

        // Pull smaller: 2600 -> 700 in steps of 1
        const downSteps: { width: number; from: number; to: number }[] = [];
        let prevDown = prevUp!, prevDownSharp = prevUpSharp;
        for (let width = 2600; width >= 700; width -= 1) {
          const height = heightOf(width), view: InterfaceView = { width, height, dpr };
          const scale = auto(null, view), sharp = sharpInterfaceSizes(view), isSharp = sharp.length > 0;
          if (isSharp) expect(sharp).toContain(scale);
          expect(Math.floor(width / scale)).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_WIDTH);
          expect(Math.floor(height / scale)).toBeGreaterThanOrEqual(MIN_UI_LOGICAL_HEIGHT);
          expect(scale, `${dpr} ${modeName} monotonic down at w=${width}`).toBeLessThanOrEqual(prevDown + 1e-9);
          if (prevDownSharp && isSharp && scale < prevDown - 1e-6) downSteps.push({ width, from: prevDown, to: scale });
          prevDown = scale; prevDownSharp = isSharp;
        }

        // Every step-up must step back down strictly later (at a smaller width), so wiggling does not flicker
        expect(downSteps.length).toBe(upSteps.length);
        for (let i = 0; i < upSteps.length; i += 1) {
          const up = upSteps[i]!, down = downSteps[downSteps.length - 1 - i]!;
          expect(down.width, `${dpr} ${modeName} hysteresis`).toBeLessThan(up.width);
          verifiedTransitions += 1;

          // Wiggle +/- 10px around step-up point after stepping up: zero flicker
          const wiggleUp = createAutoInterfaceScale();
          expect(wiggleUp(null, { width: up.width, height: heightOf(up.width), dpr })).toBe(up.to);
          for (const delta of [-1, 1, -5, 5, -10, 0, -8, 3]) {
            const w = up.width + delta;
            if (w <= down.width) continue;
            expect(wiggleUp(null, { width: w, height: heightOf(w), dpr })).toBe(up.to);
          }

          // Wiggle +/- 10px around step-down point after stepping down: zero flicker
          const wiggleDown = createAutoInterfaceScale();
          expect(wiggleDown(null, { width: down.width, height: heightOf(down.width), dpr })).toBe(down.to);
          for (const delta of [1, -1, 5, -5, 10, 0, 8, -3]) {
            const w = down.width + delta;
            if (w >= up.width) continue;
            expect(wiggleDown(null, { width: w, height: heightOf(w), dpr })).toBe(down.to);
          }

          // Real UI layout (Settings window) stays completely inside the window at both sides of the step
          for (const checkW of [down.width, up.width]) {
            const checkH = heightOf(checkW), scale = interfaceScale(null, { width: checkW, height: checkH, dpr });
            const settings = uiSettings({ model: { audioVolumes: { master: .8, music: .7, sfx: .35 }, interfaceSize: interfaceSizeModel({ width: checkW, height: checkH, dpr }, null) }, tab: 'interface', onVolume: vi.fn(), onMute: vi.fn(), onBackground: vi.fn(), onNameplates: vi.fn(), onLighting: vi.fn(), onBack: vi.fn() });
            const root = new UiRoot({ scale: scale as 1 | 2 | 3, dpr });
            root.resize(checkW, checkH, dpr); root.mount(settings); settings.setSettingsViewport(root.viewport.width, root.viewport.height); root.arrange();
            expect(settings.rect.x).toBeGreaterThanOrEqual(0);
            expect(settings.rect.y).toBeGreaterThanOrEqual(0);
            expect(settings.rect.x + settings.rect.width).toBeLessThanOrEqual(root.viewport.width);
            expect(settings.rect.y + settings.rect.height).toBeLessThanOrEqual(root.viewport.height);
            root.dispose();
          }
        }
      }
    }
    expect(verifiedTransitions).toBeGreaterThanOrEqual(7);
  });

  it('goes from Auto to the next size either way, and stops at the ends', () => {
    expect(interfaceScale(null, owner)).toBe(2.4);
    expect([steppedInterfaceSize(null, owner, 1), steppedInterfaceSize(null, owner, -1)]).toEqual([3.2, 1.6]);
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
