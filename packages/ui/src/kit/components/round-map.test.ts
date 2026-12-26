import { createCanvas } from '@napi-rs/canvas';
import { beforeAll, expect, it, vi } from 'vitest';
import type { UiKitArt } from './art.js';
import { uiTestArt } from '../lab/testing/art.js';
import { UiElement } from '../runtime/element.js';
import { UiRoot } from '../runtime/root.js';
import { uiRoundMap, uiRoundMapPlaces, uiRoundMapSize, type UiRoundMapModel } from './round-map.js';

let art: UiKitArt; beforeAll(async () => { art = await uiTestArt(); });
const bare: UiRoundMapModel = { zone: 'Home Meadows', moon: true, compass: false, fieldMap: false, tile: 2, zoomIn: true, zoomOut: true };
const rich: UiRoundMapModel = { ...bare, warning: 'Hostile', watch: { time: '12:48', date: 'Summer 24' }, online: 12, compass: true, fieldMap: true };
function shown(model: UiRoundMapModel, size: 'full' | 'small' | 'closed' = 'full') {
  let now = model; const land = vi.fn(), root = new UiRoot({ scale: 1, art }); root.resize(300, 200);
  const map = uiRoundMap({ model: () => now, land, drawMoon: vi.fn(), moonTip: () => 'Full moon', nameTip: () => now.zone, onFold: vi.fn(), onOpenMap: vi.fn(), onZoom: vi.fn(), onPlayers: vi.fn() });
  root.mount(new UiElement({ kind: 'screen', style: { display: 'stack', width: 'grow', height: 'grow' }, children: [map] })); map.fit(296, 4, size); root.arrange();
  const canvas = createCanvas(300, 200), context = canvas.getContext('2d');
  const draw = (next: UiRoundMapModel = now): Uint8ClampedArray => { now = next; map.fit(296, 4, size); root.arrange(); context.clearRect(0, 0, 300, 200); root.drawInContext(context as unknown as CanvasRenderingContext2D, 0); return context.getImageData(0, 0, 300, 200).data; };
  return { map, land, draw, context };
}
const painted = (data: Uint8ClampedArray, x: number, y: number): boolean => data[(Math.floor(y) * 300 + Math.floor(x)) * 4 + 3]! > 0;

it('cuts the land round and leaves the corners to the world', () => {
  const f = shown(bare); f.land.mockImplementation((context: CanvasRenderingContext2D, glass: { x: number; y: number; width: number; height: number }) => { context.fillStyle = '#ff0000'; context.fillRect(glass.x, glass.y, glass.width, glass.height); });
  const data = f.draw(), { glass, cx, cy } = uiRoundMapPlaces('full', f.map.rect, bare);
  expect(painted(data, cx + 20, cy + 20)).toBe(true); for (const [x, y] of [[glass.x + 2, glass.y + glass.height - 3], [glass.x + glass.width - 3, glass.y + 2]] as const) expect(painted(data, x, y)).toBe(false);
});
it('grows a line for the watch, the people and a warning, and keeps every word inside itself', () => {
  for (const size of ['full', 'small'] as const) {
    const plain = uiRoundMapSize(size, bare).height; expect(uiRoundMapSize(size, { ...bare, online: 3 }).height).toBe(plain + 11);
    expect(uiRoundMapSize(size, rich).height).toBe(plain + (size === 'full' ? 22 : 33));
    const r = { x: 0, y: 0, ...uiRoundMapSize(size, rich) }, { people, name, moon, open, out, in: into } = uiRoundMapPlaces(size, r, rich);
    for (const box of [people, name, moon, open, out, into]) if (box) { expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(r.width); expect(box.y + box.height).toBeLessThanOrEqual(r.height); }
    expect([open !== null, out !== null]).toEqual([true, size === 'full']);
  }
  const { open, out, people } = uiRoundMapPlaces('full', { x: 0, y: 0, ...uiRoundMapSize('full', bare) }, bare); expect([open, out, people]).toEqual([null, null, null]);
});
it('shows the marks only with a compass: near ones at their place, far ones at the rim, never under a button', () => {
  const f = shown(bare), same = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => a.every((value, index) => value === b[index]);
  const marks = [{ sign: 'home', x: 200, y: 0 }] as const, without = f.draw().slice(); expect(same(f.draw({ ...bare, marks }), without)).toBe(true);
  const compass = { ...bare, compass: true }, empty = f.draw(compass).slice(), { cx, cy, hole, moon } = uiRoundMapPlaces('full', f.map.rect, compass);
  const changed = (mark: UiRoundMapModel['marks']): { x: number; y: number } => { const data = f.draw({ ...compass, marks: mark }); let count = 0, x = 0, y = 0; for (let at = 0; at < data.length; at += 4) if (data[at] !== empty[at] || data[at + 3] !== empty[at + 3]) { count += 1; x += at / 4 % 300; y += Math.floor(at / 4 / 300); } return { x: x / count - cx, y: y / count - cy }; };
  const far = changed(marks); expect(far.x).toBeGreaterThan(hole - 4); expect(Math.abs(far.y)).toBeLessThan(2);
  const near = changed([{ sign: 'quest', x: 10, y: -5 }]); expect(near.x).toBeGreaterThan(17); expect(near.x).toBeLessThan(23); expect(near.y).toBeLessThan(-7);
  // Toward the moon at ten o'clock it stands nearer to the middle.
  const moved = changed([{ sign: 'door', x: -87, y: -52 }]); expect(Math.hypot(cx + moved.x - moon.x - 12, cy + moved.y - moon.y - 12)).toBeGreaterThan(12); expect(moved.x).toBeLessThan(-20);
});
it('says under the name that one is in a private place, folded too, in another ink and with another mark for a red one', () => {
  for (const size of ['full', 'small'] as const) for (const base of [bare, rich]) for (const inPrivate of ['asked', 'attacked'] as const) {
    const model = { ...base, inPrivate }, r = { x: 0, y: 0, ...uiRoundMapSize(size, model) }; expect(r.height).toBe(uiRoundMapSize(size, base).height + 11); expect(r.width).toBe(uiRoundMapSize(size, base).width);
    const { people, name } = uiRoundMapPlaces(size, r, model), before = uiRoundMapPlaces(size, r, base); expect(name).toEqual(before.name); if (people) expect(people.y).toBe(before.people!.y + 11);
  }
  for (const size of ['full', 'closed'] as const) { const f = shown({ ...rich, inPrivate: 'asked' }, size), asked = f.draw().slice(), attacked = f.draw({ ...rich, inPrivate: 'attacked' }).slice(); expect(asked.every((value, at) => value === attacked[at])).toBe(false); }
  expect(uiRoundMapSize('closed', { ...rich, inPrivate: 'asked' }).width).toBeGreaterThan(uiRoundMapSize('closed', rich).width);
});
it('folds to the name and the moon', () => {
  const f = shown(rich, 'closed'); f.draw(); expect(f.map.rect.height).toBe(26); expect(f.map.rect.x + f.map.rect.width).toBe(296); expect(f.land).not.toHaveBeenCalled();
});
it('has no line and no words for a land without a name', () => {
  const nameless = { ...rich, zone: '' };
  for (const size of ['full', 'small'] as const) {
    const r = { x: 0, y: 0, ...uiRoundMapSize(size, nameless) }, { name, people } = uiRoundMapPlaces(size, r, nameless);
    expect(r.height).toBe(uiRoundMapSize(size, rich).height - 11); expect(name).toBeNull(); expect(people!.y + people!.height).toBeLessThanOrEqual(r.height);
  }
  const f = shown(nameless, 'closed'); f.draw(); expect(f.map.rect.width).toBe(26);
});
it('takes the longest name, at half a pixel too', () => {
  for (const size of ['full', 'small', 'closed'] as const) for (const zone of ['The Home Meadows', 'The Whispering Wood of the Far North']) for (const right of [296, 295.5, 295.3]) {
    const f = shown({ ...rich, zone }, size); f.map.fit(right, 4, size); f.draw(); expect(() => f.map.fit(right, 4, size), `${size} ${zone} ${right}`).not.toThrow();
  }
});
it('gives a long name room without moving the glass', () => {
  const zone = 'The Wood of the Far North', small = uiRoundMapSize('small', bare), wide = uiRoundMapSize('small', { ...bare, zone }); expect(wide.width).toBeGreaterThan(small.width); expect(wide.height).toBe(small.height);
  const at = (size: typeof small, model: UiRoundMapModel) => uiRoundMapPlaces('small', { x: 296 - size.width, y: 4, ...size }, model), short = at(small, bare), long = at(wide, { ...bare, zone });
  expect(long.glass).toEqual(short.glass); expect(long.name!.x + 2).toBeGreaterThanOrEqual(296 - wide.width); expect(long.name!.width).toBeGreaterThan(small.width);
});
it('gives the weather glass a line of its own, inside the map in both sizes', () => {
  const forecast = { sky: 'rain', rain: [10, 18], wind: 1 } as const;
  for (const size of ['full', 'small'] as const) {
    expect(uiRoundMapSize(size, { ...rich, forecast }).height).toBe(uiRoundMapSize(size, rich).height + 11);
    expect(uiRoundMapSize(size, { ...rich, forecast }).width).toBe(uiRoundMapSize(size, rich).width);
    const f = shown(rich, size), row = { from: f.map.rect.y + f.map.rect.height, left: f.map.rect.x };
    const ink = (data: Uint8ClampedArray, from: number, until: number): number => { let count = 0; for (let y = from; y < until; y++) for (let x = 0; x < 300; x++) if (painted(data, x, y)) { count++; if (x < row.left) return -1; } return count; };
    expect(ink(f.draw({ ...rich, forecast }), row.from, row.from + 11), size).toBeGreaterThan(60);
  }
});
