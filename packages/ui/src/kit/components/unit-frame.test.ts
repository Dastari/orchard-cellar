import { createCanvas } from '@napi-rs/canvas';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { UiKitArt } from './art.js';
import { uiTestArt } from '../lab/testing/art.js';
import { UiRoot } from '../runtime/root.js';
import { UI_UNIT_HEIGHT, UI_UNIT_MIN_WIDTH, UI_UNIT_REACH, uiUnitBreath, uiUnitFrame, uiUnitLow, uiUnitTime, uiUnitWidth, type UiUnitKind, type UiUnitModel } from './unit-frame.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const PLAYER: UiUnitModel = { name: 'Rosalind', kind: 'player', health: { now: 80, full: 120 }, mana: { now: 40, full: 90 }, vigour: { now: 50, full: 100 }, hunger: { now: 60, full: 100 } };
const mountFrame = (model: () => UiUnitModel | null, mirrored = false) => {
  const portrait = vi.fn(), root = new UiRoot({ scale: 1, art }); root.resize(200, 100);
  const frame = uiUnitFrame({ id: 'unit', label: 'You', mirrored, reach: UI_UNIT_REACH, model, portrait, tooltip: part => part }); root.mount(frame);
  const canvas = createCanvas(600, 300), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D; context.scale(3, 3);
  const draw = (now: number): Uint8ClampedArray => { root.arrange(); context.clearRect(0, 0, 200, 100); root.drawInContext(context, now); return context.getImageData(0, 0, 600, 300).data; };
  const parts = (): string[] => { root.arrange(); return root.entries().filter(({ element }) => element.focusable && element.visible && element.parent!.visible).map(({ element }) => element.id); };
  return { root, frame, portrait, draw, parts };
};
const ink = (data: Uint8ClampedArray, x: number, y: number): readonly number[] => { const at = (Math.round(y * 3) * 600 + Math.round(x * 3)) * 4; return [data[at]!, data[at + 1]!, data[at + 2]!]; };

describe('the medallion', () => {
  it('is as wide as what it shows: a fixed width with a bar, its words without one', () => {
    expect(uiUnitWidth('full', PLAYER)).toBe(146); expect(uiUnitWidth('small', PLAYER)).toBe(86);
    const fin = uiUnitWidth('full', { name: 'Fin', kind: 'person' }); expect(fin).toBeLessThan(100); expect(uiUnitWidth('full', { name: 'Fin', kind: 'person', doing: 'Fisherman' })).toBeGreaterThan(fin);
    expect(uiUnitWidth('small', { name: 'A very long authoritative creature name', kind: 'enemy', health: PLAYER.health! })).toBe(127);
  });
  it('has a part to point at for each thing it knows, on the mirrored side too', () => {
    let model: UiUnitModel | null = PLAYER; const f = mountFrame(() => model); f.frame.fit({ x: 10, y: 10, width: 146, height: UI_UNIT_HEIGHT.full });
    expect(f.parts()).toEqual(['unit:name', 'unit:health', 'unit:mana', 'unit:vigour', 'unit:hunger']); expect(f.frame.frame).toEqual({ x: 10, y: 10, width: 146, height: 50 });
    model = { name: 'Fin', kind: 'person' }; f.frame.fit({ x: 10, y: 10, width: 90, height: 50 }); expect(f.parts()).toEqual(['unit:name']); f.root.dispose();
    const left = mountFrame(() => PLAYER), right = mountFrame(() => PLAYER, true), rects = [left, right].map(({ frame, root }) => {
      frame.fit({ x: 10, y: 10, width: 146, height: 50 }); root.arrange(); return root.entries().filter(({ element }) => element.id.startsWith('unit:')).map(({ element }) => element.rect); });
    rects[0]!.forEach((rect, index) => { const other = rects[1]![index]!; expect(other.width).toBeCloseTo(rect.width, 0); expect(Math.abs(other.x + other.width + rect.x - 166)).toBeLessThanOrEqual(1); });
    left.root.dispose(); right.root.dispose();
  });
  it('draws every kind in both sizes and on both sides, with the portrait once in its round window', () => {
    for (const kind of ['player', 'enemy', 'guardian', 'person', 'animal', 'thing'] satisfies UiUnitKind[]) for (const mirrored of [false, true]) for (const [height, width] of [[UI_UNIT_HEIGHT.full, 146], [UI_UNIT_HEIGHT.small, UI_UNIT_MIN_WIDTH]] as const) {
      const f = mountFrame(() => ({ ...PLAYER, kind, doing: kind === 'player' ? '' : 'Something' }), mirrored); f.frame.fit({ x: 10, y: 10, width, height });
      expect(f.draw(0).some(value => value !== 0)).toBe(true); expect(f.portrait).toHaveBeenCalledOnce();
      const box = f.portrait.mock.calls[0]![1] as { x: number; y: number; width: number; height: number }; expect(box.width).toBe(box.height); expect(box.x).toBeGreaterThan(10); expect(box.x + box.width).toBeLessThan(10 + width); expect(box.y + box.height).toBeLessThan(10 + height); f.root.dispose();
    }
  });
  it('shows for a moment what a blow took, and nothing of the last target on the next one', () => {
    let model: UiUnitModel = { name: 'Slime', kind: 'enemy', health: { now: 100, full: 100 } }; const f = mountFrame(() => model); f.frame.fit({ x: 10, y: 10, width: 146, height: 50 });
    const at = { x: 10 + 47 + 80, y: 33 }, full = ink(f.draw(0), at.x, at.y); model = { ...model, health: { now: 50, full: 100 } };
    const pale = ink(f.draw(100), at.x, at.y), empty = ink(f.draw(2000), at.x, at.y); expect(pale).not.toEqual(full); expect(pale).not.toEqual(empty); expect(empty).not.toEqual(full);
    model = { name: 'Skeleton', kind: 'enemy', health: { now: 20, full: 100 } }; expect(ink(f.draw(2100), at.x, at.y)).toEqual(empty); f.root.dispose();
  });
  it('warns only the player, with a slow breath that stands still for those who asked for it', () => {
    expect(uiUnitLow({ ...PLAYER, health: { now: 36, full: 120 } })).toBe(true); expect(uiUnitLow(PLAYER)).toBe(false); expect(uiUnitLow({ name: 'Slime', kind: 'enemy', health: { now: 1, full: 100 } })).toBe(false);
    expect(uiUnitBreath({ time: 0 })).toBe(1); expect(uiUnitBreath({ time: 1.25 })).toBeCloseTo(0); expect(uiUnitBreath({ time: 1.25, still: true })).toBe(.75);
  });
  it('writes the time of an effect short', () => { expect([4, 60, 252, 6600].map(uiUnitTime)).toEqual(['4s', '60s', '4m', '2h']); });
});
