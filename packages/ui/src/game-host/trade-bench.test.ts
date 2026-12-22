import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, type ItemStack } from '@orchard/sim';
import { uiTestArt } from '../kit/lab/testing/art.js';
import type { UiKitArt } from '../kit/components/art.js';
import { TradeBenchWindow, tradeBenchPieces, type TradeBenchFacts } from './trade-bench.js';

const registry = bootstrapContentRegistry(), DESKTOP = { width: 640, height: 400, touch: false }, PHONE = { width: 390, height: 780, touch: true };
let art: UiKitArt;
const open: TradeBenchWindow[] = [];
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterEach(() => open.splice(0).forEach((window) => window.dispose()));
afterAll(() => vi.unstubAllGlobals());

const facts = (goods: readonly ItemStack[] = [], changes: Partial<TradeBenchFacts> = {}): TradeBenchFacts => ({
  registry, station: 'anvil', title: 'Anvil', made: new Set(), known: new Set(), ranks: {},
  carried: { hotbar: { id: 'hotbar', capacity: 10, slots: Array.from({ length: 10 }, () => null) },
    backpack: { id: 'backpack', capacity: 8, slots: Array.from({ length: 8 }, (_, index) => goods[index] ?? null) } }, ...changes,
});
const GOODS = [{ itemKind: 'iron_bar', quantity: 6 }, { itemKind: 'leather', quantity: 2 }, { itemKind: 'stick', quantity: 4 }];
function bench(screen: typeof DESKTOP, first: TradeBenchFacts) {
  const make = vi.fn(), close = vi.fn(), key = vi.fn(() => true), window = new TradeBenchWindow(art, { make, close, key });
  open.push(window); window.update(first, screen);
  const node = (id: string) => window.root.entries().find((entry) => entry.element.id === id)?.element;
  const press = (id: string) => { const element = node(id)!; window.root.focus.set(element, 'keyboard'); window.root.key({ key: 'Enter' }); };
  const tap = (id: string) => {
    const { x, y, width, height } = node(id)!.rect, by = window.root.zoom, point = { x: (x + width / 2) * by, y: (y + height / 2) * by }, pointerType = screen.touch ? 'touch' : 'mouse';
    window.root.pointer({ type: 'move', point, button: 0, pointerId: 1, pointerType });
    window.root.pointer({ type: 'down', point, button: 0, pointerId: 1, pointerType }); window.update(first, screen);
    window.root.pointer({ type: 'up', point, button: 0, pointerId: 1, pointerType });
  };
  return { window, make, close, key, node, press, tap };
}

describe('what a trade bench offers', () => {
  it('shows needs, experience and the first piece bonus as the server counts them', () => {
    const sword = tradeBenchPieces(facts(GOODS)).find(({ id }) => id === 'arming_sword')!;
    expect(sword).toMatchObject({ name: 'Arming Sword', group: 'Weapons', line: 'Smithing, level 10', quality: 'Plain', pieces: 2, experience: 175, firstBonus: 140 });
    expect(sword.needs).toEqual([{ itemKind: 'iron_bar', name: 'Iron Bar', needed: 3, carried: 6 }, { itemKind: 'leather', name: 'Leather', needed: 1, carried: 2 }, { itemKind: 'stick', name: 'Stick', needed: 1, carried: 4 }]);
    expect(tradeBenchPieces(facts(GOODS, { made: new Set(['arming_sword']) })).find(({ id }) => id === 'arming_sword')).toMatchObject({ experience: 35, firstBonus: 0 });
  });
});

describe('the bench window', () => {
  for (const [name, screen] of [['desktop', DESKTOP], ['phone', PHONE]] as const) it(`opens with something that can be made and makes it (${name})`, () => {
    const { window, make, tap, node } = bench(screen, facts(GOODS));
    expect(window.active).toBe(true);
    tap('trade-bench.make');
    expect(make).toHaveBeenCalledOnce();
    const [id, pieces] = make.mock.calls[0]!;
    expect(pieces).toBe(1);
    expect(tradeBenchPieces(facts(GOODS)).find((piece) => piece.id === id)!.pieces).toBeGreaterThan(0);
    // Everything stays inside the screen.
    const view = window.root.viewport;
    for (const target of ['trade-bench.make', 'trade-bench.close']) {
      const { x, y, width, height } = node(target)!.rect;
      expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(view.width); expect(y + height).toBeLessThanOrEqual(view.height);
    }
  });

  it('makes nothing without the goods', () => {
    const { make, press } = bench(DESKTOP, facts());
    press('trade-bench.make');
    expect(make).not.toHaveBeenCalled();
  });

  it('keeps its nodes when the bag changes, closes with Escape and lets other windows open by key', () => {
    const { window, node, close, key } = bench(DESKTOP, facts(GOODS));
    const button = node('trade-bench.make');
    window.update(facts([{ itemKind: 'iron_bar', quantity: 2 }]), DESKTOP);
    expect(node('trade-bench.make')).toBe(button);
    window.root.key({ key: 'Escape' }); expect(close).toHaveBeenCalledOnce();
    window.root.key({ key: 'i' }); expect(key).toHaveBeenCalledWith('KeyI');
    window.update(null, DESKTOP); expect(window.active).toBe(false);
  });
});
