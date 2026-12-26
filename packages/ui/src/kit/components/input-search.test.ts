import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { UiKitArt } from './art.js';
import { uiInput, type UiInputOptions } from './input.js';
import { uiInventoryPanel } from './inventory-panel.js';
import { uiFlex } from './layout.js';
import { uiFixed } from '../layout/box.js';
import { uiTestArt } from '../lab/testing/art.js';
import type { UiElement } from '../runtime/element.js';
import { UiRoot } from '../runtime/root.js';

const SCALE = 4, FIELD = { x: 10, y: 10, width: 116 };
let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
afterAll(() => { vi.unstubAllGlobals(); });

function show(options: Partial<UiInputOptions>, height?: number): { readonly data: Uint8ClampedArray; readonly field: UiElement } {
  const canvas = createCanvas(140 * SCALE, 60 * SCALE), root = new UiRoot({ scale: SCALE, art }); root.resize(140 * SCALE, 60 * SCALE);
  const field = uiInput({ label: 'Find', placeholder: 'Hex', ...options, layout: { width: uiFixed(FIELD.width), ...(height === undefined ? {} : { height: uiFixed(height) }) } });
  root.mount(uiFlex({ position: 'absolute', inset: { left: uiFixed(FIELD.x), top: uiFixed(FIELD.y) } }, [field])); root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, 0);
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height); root.dispose(); return { data, field };
}
/** The box of what differs between two pictures, in logical pixels, from `from` to `to` across the field. */
function drawn(one: Uint8ClampedArray, two: Uint8ClampedArray, from = 0, to: number = FIELD.width): { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number } {
  let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
  for (let y = 0; y < 60 * SCALE; y += 1) for (let x = (FIELD.x + from) * SCALE; x < (FIELD.x + to) * SCALE; x += 1) {
    const at = (y * 140 * SCALE + x) * 4;
    if (one[at] !== two[at] || one[at + 1] !== two[at + 1] || one[at + 2] !== two[at + 2]) { top = Math.min(top, y); bottom = Math.max(bottom, y + 1); left = Math.min(left, x); right = Math.max(right, x + 1); }
  }
  return { top: top / SCALE - FIELD.y, bottom: bottom / SCALE - FIELD.y, left: left / SCALE - FIELD.x, right: right / SCALE - FIELD.x };
}

describe('the search field', () => {
  it.each([['sm', undefined, 16], ['sm', 18, 18], ['md', undefined, 18], ['lg', undefined, 24]] as const)('holds the magnifier inside its face, in line with the text (%s, %s)', (size, given, height) => {
    const plain = show({ size, search: true, placeholder: ' ' }, given), empty = show({ size, clearable: true, placeholder: ' ' }, given);
    const sign = drawn(plain.data, empty.data), text = drawn(show({ size, search: true, placeholder: 'HEX' }, given).data, plain.data, 16);
    expect(plain.field.rect.height).toBe(height);
    // The frame takes 2.5 at the top and at the sides, and its lip 5.5 at the bottom.
    expect(sign.top).toBeGreaterThanOrEqual(2.5); expect(sign.bottom).toBeLessThanOrEqual(height - 5.5);
    expect(sign.left).toBeGreaterThanOrEqual(2.5); expect(sign.right).toBeLessThanOrEqual(text.left);
    expect(Math.abs((sign.top + sign.bottom) / 2 - (text.top + text.bottom) / 2)).toBeLessThanOrEqual(.5);
    expect(Math.abs((text.top + text.bottom) / 2 - (height - 3) / 2)).toBeLessThanOrEqual(.75);
  });
  it('is the field of the bags', () => {
    const bags = uiInventoryPanel({ container: 'bag', count: 4, columns: 4 }), kinds: string[] = [];
    const walk = (node: UiElement): void => { kinds.push(node.kind); node.children.forEach(walk); }; walk(bags);
    expect(kinds).toContain('search-sign'); bags.dispose();
  });
});
