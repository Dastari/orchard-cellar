import { writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, fishKinds, fishTimesInWords } from '@orchard/sim';
import { uiTestArt, uiTestAsset, useUiTestDetailArt } from '../kit/lab/testing/art.js';
import type { UiKitArt } from '../kit/components/art.js';
import { GameFishBook, type GameFishBookRow } from './fish-book.js';

const registry = bootstrapContentRegistry(), kinds = fishKinds(registry);
const caught: Record<string, GameFishBookRow['caught']> = { bream: { heaviest: '2.1 kg', count: 14 }, trout: { heaviest: '3.4 kg', count: 3 }, eel: { heaviest: '950 g', count: 1 }, pike: { heaviest: '11 kg', count: 6 } };
const rows: readonly GameFishBookRow[] = kinds.map((kind) => { const itemKind = kind.item.id.slice('item:'.length); return { itemKind, name: kind.item.displayName, when: fishTimesInWords(kind), caught: caught[itemKind] ?? null, best: itemKind === 'pike' ? 'Heaviest of all: 14 kg, Ada' : itemKind === 'trout' ? 'Heaviest of all: 3.4 kg, Ben' : null, now: itemKind === 'pike' || itemKind === 'bream' }; });
let art: UiKitArt;
const open: GameFishBook[] = [];
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterEach(() => open.splice(0).forEach((book) => book.dispose()));
afterAll(() => vi.unstubAllGlobals());
function book(screen = { width: 640, height: 360 }) {
  const close = vi.fn(), made = new GameFishBook(art, { artwork: Object.fromEntries(rows.map(({ itemKind }) => [itemKind, uiTestAsset(registry.items.get(`item:${itemKind}`)!.icon.asset, 'ui')])), contentRegistry: () => registry, onClose: close });
  open.push(made); made.update(rows, screen);
  return { made, close, screen, words: () => made.root.entries().map(({ element }) => element.props['text']).filter((text) => typeof text === 'string'), node: (id: string) => made.root.entries().find(({ element }) => element.id === id)?.element };
}

describe("the window of the Angler's Notebook", () => {
  it('has a line for each fish, caught or not, and counts the kinds', () => {
    const { made, words, node, screen } = book();
    for (const { itemKind, name } of rows) { expect(node(`fish-book:fish:${itemKind}`), itemKind).toBeDefined(); expect(words()).toContain(name); }
    expect(words()).toEqual(expect.arrayContaining(['11 kg', '6 caught', 'Not caught yet', '4 of 8 kinds caught', 'Autumn and winter, by day. It bites now', 'Heaviest of all: 14 kg, Ada']));
    made.update(rows.map((row) => ({ ...row, caught: { heaviest: '1.0 kg', count: 1 } })), screen); expect(words()).toContain('8 of 8 kinds caught'); expect(words()).not.toContain('Not caught yet');
  });
  it('closes with Escape, and fits a phone', () => {
    const { made, close, node } = book({ width: 320, height: 240 }), { x, y, width, height } = node('fish-book')!.rect;
    expect([x >= 0, y >= 0, x + width <= 320, y + height <= 240]).toEqual([true, true, true, true]);
    made.root.key({ key: 'Escape' }); expect(close).toHaveBeenCalledTimes(1); made.update(null, { width: 320, height: 240 }); expect(made.open).toBe(false);
  });
  it.runIf(process.env['BOARD_PICTURE'])('draws a picture for people', async () => {
    useUiTestDetailArt();
    for (const [name, width, height] of [['anglers-notebook', 640, 400], ['anglers-notebook-phone', 360, 420]] as const) {
      const { made } = book({ width, height }), canvas = createCanvas(width * 2, height * 2), context = canvas.getContext('2d');
      for (let turn = 0; turn < 3; turn += 1) {
        context.setTransform(2, 0, 0, 2, 0, 0); context.imageSmoothingEnabled = false; context.fillStyle = '#3f7550'; context.fillRect(0, 0, width, height);
        made.draw(context as unknown as CanvasRenderingContext2D); await new Promise((resolve) => setTimeout(resolve, 150));
      }
      writeFileSync(`${process.env['BOARD_PICTURE']!}/${name}.png`, canvas.toBuffer('image/png'));
    }
  });
});
