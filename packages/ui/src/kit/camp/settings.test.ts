import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeCampSize, changeInterfaceSize, readCampSize, readInterfaceSize } from '../../interface-size.js';
import { changeReducedFlashes, readReducedFlashes } from '../../reduced-flashes-setting.js';
import { campTestStage, type CampTestWindow } from '../lab/testing/camp.js';
import { choose, chooseDeeds, faults, form, make, SCREENS, WINDOWS, written } from '../lab/testing/camp-screens.js';
import { campSize, campSizeModel } from './host.js';
import type { CampStage, CampVolume } from './index.js';
import { campZoom } from './scene.js';

/** Screens that only last a moment, and cards over the world, whose own menu has the settings. */
const WITHOUT = new Set(['loading', 'slow', 'start', 'note', 'form over the world']);
const BEHIND = new Set(['settings-away', 'settings-panel']);
function sound(master = .8) {
  const volumes: Record<CampVolume, number> = { master, music: .5, sfx: .35 };
  return { volumes: () => volumes, setVolume: vi.fn((bus: CampVolume, value: number) => { volumes[bus] = value; }) };
}
const sizesOf = ({ width, height, dpr = 1 }: CampTestWindow) => campSizeModel(width, height, dpr, null).sizes;
const resized = (stage: CampStage, { width, height, dpr = 1 }: CampTestWindow) => stage.host.resize(width, height, dpr);
/** What is drawn over everything else, so that the hand reaches it. */
const live = (stage: CampStage) => stage.host.controls().filter(({ id, disabled }) => id.startsWith('settings-') && !BEHIND.has(id) && !disabled);
function inside(stage: CampStage): string[] {
  const { width, height } = stage.host.design, all = live(stage);
  return all.flatMap((a, n) => [
    ...(a.x < 0 || a.y < 0 || a.x + a.w > width || a.y + a.h > height ? [`${a.id} leaves the window`] : []), ...([a.x, a.y, a.w, a.h].some(value => value % 2 !== 0) ? [`${a.id} lies between two points`] : []),
    ...all.slice(n + 1).filter(b => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 2 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 2).map(b => `${a.id} lies over ${b.id}`),
  ]);
}
afterEach(() => { changeCampSize(null); changeInterfaceSize(null); changeReducedFlashes(false); });

describe.each(Object.entries(WINDOWS))('the size of the camp on a %s', (_, window) => {
  it('keeps every screen, its button and the open settings inside the window at every size', async () => {
    const { stage } = await campTestStage(window), found: string[] = [];
    stage.offerSettings(sound(0));
    for (const size of [null, ...sizesOf(window)]) {
      changeCampSize(size); resized(stage, window);
      for (const [name, screen] of Object.entries(SCREENS)) {
        const at = `${name} at ${size ?? 'Auto'}`;
        stage.show(screen); found.push(...faults(stage.host).map(fault => `${at}: ${fault}`));
        const { settings } = stage.back, button = stage.host.rectOf('cog');
        if ((button === undefined) !== WITHOUT.has(name)) found.push(`${at}: ${button ? 'a' : 'no'} button for settings`);
        settings!.toggle(true); found.push(...inside(stage).map(fault => `${at}, settings: ${fault}`));
        if (!stage.host.controls().some(({ id }) => id === 'settings-close')) found.push(`${at}: cannot be closed`);
        settings!.toggle(false);
      }
    }
    stage.dispose(); expect(found).toEqual([]);
  });
});

describe('the size of the camp', () => {
  it('offers several sizes on every screen of a player, in half steps, and Auto is one of them', () => {
    const densities = (width: number, height: number, dpr = 1) => campSizeModel(width, height, dpr, null).sizes.map(size => Math.round(size * dpr * 100) / 200);
    expect(densities(1920, 950)).toEqual([1, 1.5, 2, 2.5]); expect(densities(1280, 720)).toEqual([1, 1.5]); expect(densities(1366, 600)).toEqual([1, 1.5]);
    expect(densities(1280, 720, 2)).toEqual([1.5, 2, 2.5, 3, 3.5]);
    expect(densities(390, 844, 3)).toEqual([2.5, 3, 3.5]); expect(densities(844, 390, 3)).toEqual([2.5, 3]); expect(densities(412, 915, 2.625)).toEqual([2, 2.5, 3]);
    // a small window of a desktop holds the ordinary size only
    expect(densities(360, 600)).toEqual([]);
    for (const { width, height, dpr = 1 } of Object.values(WINDOWS)) {
      const auto = campSize(width, height, dpr); expect(campSizeModel(width, height, dpr, null)).toMatchObject({ auto: true, now: auto.density * 2 / dpr }); expect(Number.isInteger(auto.density)).toBe(true);
      const all = densities(width, height, dpr); if (all.length > 0) expect(all).toContain(auto.density);
      for (const size of [.5, 2, 12]) {
        const { density, ...design } = campSize(width, height, dpr, size); expect(Number.isInteger(density * 2)).toBe(true);
        if (density > auto.density) expect(design.width > design.height ? design.width >= 664 && design.height >= 376 : design.width >= 312 && design.height >= 480).toBe(true);
      }
    }
    // the choice of a large window, in a small one and back
    expect([campSize(4096, 1464, 1.25, 4.8).density, campSize(700, 600, 1.25, 4.8).density, campSize(390, 844, 3, 1).density]).toEqual([3, 1, 2.5]);
  });

  it('keeps every screen and the settings whole in the smallest rooms a size may leave', async () => {
    const found: string[] = [];
    for (const touch of [false, true]) for (const [width, height] of [[664, 376], [312, 480], [480, 480]] as const) {
      const { stage } = await campTestStage({ width, height, touch }); stage.offerSettings(sound(0));
      for (const [name, screen] of Object.entries(SCREENS)) {
        const at = `${name} in ${width}x${height}`; stage.show(screen); found.push(...faults(stage.host).map(fault => `${at}: ${fault}`));
        stage.back.settings!.toggle(true); found.push(...inside(stage).map(fault => `${at}, settings: ${fault}`)); stage.back.settings!.toggle(false);
      }
      stage.dispose();
    }
    expect(found).toEqual([]);
  });

  it('draws whole screen pixels between two whole sizes too: no gap and no grey line where things touch', async () => {
    const { stage, canvas, draw } = await campTestStage({ width: 1277, height: 719 }); changeCampSize(3); resized(stage, { width: 1277, height: 719 }); expect(stage.host.design).toEqual({ width: 852, height: 480, density: 1.5 });
    const red = '#ff0000', green = '#00ff00';
    // boards side by side and over each other, as a frame is put together from its parts
    stage.show(() => ({ name: 'boards', layers: [c => {
      c.fill(0, 0, c.width, c.height, red);
      for (let n = 0; n < 40; n += 1) { c.fill(11 + n * 7, 21, 7, 9, green); c.pixels('board', 11 + n * 7, 30, 7, 9, () => green); c.stretch(c.made('run', 1, 1, () => green), 0, 0, 1, 1, 11 + n * 7, 39, 7, 9); }
    }] }));
    await draw();
    const colours = new Map<number, number>(), left = Math.round(11 * 1.5), wide = Math.round(291 * 1.5) - left, top = Math.round(21 * 1.5), high = Math.round(48 * 1.5) - top;
    for (const pixel of new Uint32Array(canvas.getContext('2d').getImageData(left, top, wide, high).data.buffer)) colours.set(pixel, (colours.get(pixel) ?? 0) + 1);
    expect([...colours.keys()]).toEqual([0xff00ff00]); stage.dispose();
  });

  it('leaves the camp itself as large as it was', async () => {
    const { width, height, dpr } = WINDOWS['very wide']!, auto = campSize(width, height, dpr!).density, drawn = (size: number | null) => { const { density, ...design } = campSize(width, height, dpr!, size); return campZoom('desk', { ...design, density, auto }) * density; };
    expect([drawn(1.6), drawn(2.4), drawn(null), drawn(4), drawn(4.8)]).toEqual([5, 5, 5, 5, 5]);
  });

  it('changes at once, also on a window that is made smaller, and comes back', async () => {
    const window = WINDOWS['very wide']!, { stage } = await campTestStage(window); stage.offerSettings(sound()); stage.show(choose());
    stage.host.press('cog'); expect(stage.host.controls().some(({ id }) => id === 'settings-size')).toBe(true);
    stage.host.press('settings-auto'); expect(readCampSize()).toBeNull();
    changeCampSize(4.8); resized(stage, window); expect(stage.host.design.density).toBe(3);
    // no larger size fits here: the slider leaves, the panel and its button stay
    resized(stage, { width: 340, height: 440 }); expect(live(stage).map(({ id }) => id)).toEqual(['settings-close', 'settings-music', 'settings-sfx', 'settings-flashes']); expect(inside(stage)).toEqual([]);
    resized(stage, window); expect(stage.host.design.density).toBe(3); stage.host.press('settings-auto'); expect(readCampSize()).toBeNull();
    stage.dispose();
  });
});

describe('the camp and the game', () => {
  it('have a size each: neither moves the other, and cards over the world follow the game', async () => {
    const window = WINDOWS['very wide']!, { stage } = await campTestStage(window), density = () => { resized(stage, window); return stage.host.design.density; };
    stage.offerSettings(sound()); stage.show(choose()); stage.host.press('cog'); expect(density()).toBe(2);
    changeInterfaceSize(4.8); expect(density()).toBe(2); expect(readCampSize()).toBeNull(); expect(stage.host.sizes()).toMatchObject({ auto: true, now: 3.2 });
    stage.host.focus('settings-size'); stage.host.key({ key: 'ArrowLeft' }); expect([readCampSize(), readInterfaceSize(), density()]).toEqual([2.4, 4.8, 1.5]);
    expect(stage.host.controls().find(({ id }) => id === 'settings-size')?.label).toBe('Interface size, 120%');
    stage.host.overWorld = true; expect(density()).toBe(3); changeCampSize(3.2); expect(density()).toBe(3); changeInterfaceSize(null); expect(density()).toBe(2);
    stage.host.overWorld = false; changeCampSize(4.8); expect(density()).toBe(3); stage.host.press('settings-auto'); expect([readCampSize(), readInterfaceSize()]).toEqual([null, null]);
    stage.dispose();
  });
});

describe('the settings at the camp', () => {
  const drag = (stage: CampStage, id: string, from: number, to: number, end: 'up' | 'cancel' = 'up') => {
    const { x, y, w, h } = stage.host.rectOf(id)!, at = (type: 'down' | 'move' | 'up' | 'cancel', part: number) => stage.host.pointer({ type, point: { x: (x + 8 + (w - 16) * part) / 2, y: (y + h / 2) / 2 }, pointerId: 1, button: 0 });
    at('down', from); at('move', to); const before = readCampSize(); at(end, to); return before;
  };
  it('sets the size when the slider is let go, the volumes while it moves, and the flashes', async () => {
    const { stage } = await campTestStage(WINDOWS['very wide']!), own = sound(); stage.offerSettings(own); stage.show(choose()); stage.host.press('cog');
    expect(drag(stage, 'settings-size', .5, 0)).toBeNull(); expect(readCampSize()).toBe(1.6);
    drag(stage, 'settings-size', 0, 1, 'cancel'); expect(readCampSize()).toBe(1.6);
    drag(stage, 'settings-music', .5, .25); expect(own.setVolume).toHaveBeenLastCalledWith('music', .25); expect(own.setVolume.mock.calls.length).toBeGreaterThan(1);
    drag(stage, 'settings-sfx', .5, 2); expect(own.setVolume).toHaveBeenLastCalledWith('sfx', 1);
    stage.host.press('settings-flashes'); expect(readReducedFlashes()).toBe(true); expect(stage.host.controls().find(({ id }) => id === 'settings-flashes')?.label).toBe('Reduced flashes, on');
    expect(stage.host.controls().some(({ id }) => id === 'settings-master')).toBe(false);
    // somebody who silenced the whole game finds out why the music does not play
    stage.host.press('settings-close'); own.setVolume('master', 0); stage.host.press('cog'); expect(stage.host.controls().some(({ id }) => id === 'settings-master')).toBe(true);
    stage.dispose();
  });

  it('works with the keyboard alone, and Escape leads back to the button', async () => {
    const { stage } = await campTestStage(WINDOWS['very wide']!), own = sound(), deeds = chooseDeeds(), { host } = stage, at = () => host.root.focus.current?.id;
    stage.offerSettings(own); stage.show(choose({}, deeds)); host.key({ key: 'Tab' }); host.focus('cog'); host.key({ key: 'Enter' }); expect(at()).toBe('settings-close');
    host.key({ key: 'Tab' }); expect(at()).toBe('settings-size'); host.key({ key: 'ArrowLeft' }); expect(readCampSize()).toBe(2.4);
    host.focus('settings-music'); host.key({ key: 'ArrowRight' }); expect(own.setVolume).toHaveBeenLastCalledWith('music', .55);
    // nothing behind it hears the keys
    host.key({ key: 'ArrowDown' }); expect(at()).toBe('settings-sfx'); expect(deeds.select).not.toHaveBeenCalled(); expect(deeds.enter).not.toHaveBeenCalled();
    host.key({ key: 'Escape' }); expect(stage.back.settings!.open).toBe(false); expect(at()).toBe('cog');
    stage.dispose();
  });

  it('closes with a press beside it, not with one on it, and leaves with the world', async () => {
    const { stage } = await campTestStage({ width: 390, height: 844, dpr: 3, touch: true }), deeds = chooseDeeds(), { host } = stage;
    stage.offerSettings(sound()); stage.show(choose({}, deeds)); host.press('cog');
    const tap = (x: number, y: number) => { for (const type of ['down', 'up'] as const) host.pointer({ type, point: { x: x / 2, y: y / 2 }, pointerId: 1, button: 0 }); };
    const panel = host.rectOf('settings-panel')!; tap(panel.x + 6, panel.y + panel.h - 6); expect(stage.back.settings!.open).toBe(true);
    const go = host.rectOf('go')!; tap(go.x + 20, go.y + 20); expect(stage.back.settings!.open).toBe(false); expect(deeds.enter).not.toHaveBeenCalled();
    for (const { id, w, h } of live(stage)) expect(Math.min(w, h), id).toBeGreaterThanOrEqual(42);
    stage.offerSettings(null); expect(host.rectOf('cog')).toBeUndefined(); stage.dispose();
  });

  it('leaves the item slots under it their colours, and closes with a press on one', async () => {
    const { stage } = await campTestStage(WINDOWS['desk']!), { host } = stage; stage.offerSettings(sound()); stage.show(choose()); host.press('cog');
    const held = host.controls().filter(({ kind }) => kind === 'slot'), last = held.at(-1)!; expect(held.length).toBeGreaterThan(0); expect(held.some(({ disabled }) => disabled)).toBe(false);
    for (const type of ['down', 'up'] as const) host.pointer({ type, point: { x: last.x / 2 + 10, y: last.y / 2 + 10 }, pointerId: 1, button: 0 });
    expect(stage.back.settings!.open).toBe(false); stage.dispose();
  });

  it('is only one button more: nothing else moves for it', async () => {
    for (const window of [WINDOWS['desk']!, WINDOWS['phone upright']!]) {
      const { stage, canvas, draw } = await campTestStage(window), screen = choose(); stage.show(screen); await draw(); await draw();
      const { width, height } = canvas, pixels = () => new Uint32Array(canvas.getContext('2d').getImageData(0, 0, width, height).data.buffer), before = pixels();
      stage.offerSettings(sound()); await draw(); const after = pixels(), { x, y, w, h } = stage.host.rectOf('cog')!, d = stage.host.design.density;
      let beside = 0, own = 0;
      before.forEach((colour, n) => { if (colour === after[n]) return; const X = n % width / d, Y = Math.floor(n / width) / d; if (X >= x && X < x + w && Y >= y && Y < y + h + 3) own += 1; else beside += 1; });
      expect(beside).toBe(0); expect(own).toBeGreaterThan(500); stage.dispose();
    }
  });

  it('lets the panel through the form of the account server, which lies over the canvas', async () => {
    const { stage } = await campTestStage({ width: 1280, height: 720, dpr: 2 }); stage.offerSettings(sound()); stage.show(SCREENS['form']!); expect(form.room!.under).toBeUndefined();
    stage.host.press('cog'); expect(form.room!.under).toEqual((({ x, y, w, h }) => ({ x, y, w, h }))(stage.host.rectOf('settings-panel')!));
    stage.host.press('settings-close'); expect(form.room!.under).toBeUndefined();
    // a name that was being written stays as it was
    const name = written('Mara'); stage.show(make({ name })); stage.host.press('cog'); stage.host.root.text('x'); stage.host.press('settings-close'); expect(name.snapshot().value).toBe('Mara');
    stage.dispose();
  });
});
