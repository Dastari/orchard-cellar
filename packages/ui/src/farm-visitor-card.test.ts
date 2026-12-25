import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { UiKitArt } from './kit/components/art.js';
import { FarmVisitorCard } from './farm-visitor-card.js';
import { uiTestArt } from './kit/lab/testing/art.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const ask = { key: '10:ann', name: 'Ann' }, there = new Set([ask.key]);
function card() {
  const answer = vi.fn(), made = new FarmVisitorCard(art, answer);
  const press = (id: string) => { made.root.arrange(); const { element } = made.root.entries().find((entry) => entry.element.id === id)!, point = { x: element.rect.x + 4, y: element.rect.y + 4 }; made.root.pointer({ type: 'down', point, pointerId: 1, button: 0 }); made.root.pointer({ type: 'up', point, pointerId: 1, button: 0 }); };
  return { answer, made, press };
}
describe('the note about somebody who knocks', () => {
  it('stays shut until the farmer answers the knock, and gives each of the three answers once', () => {
    for (const say of ['visit', 'friend', 'no'] as const) {
      const { answer, made, press } = card(); made.update(480, 270, there); expect(made.active).toBe(false);
      made.open(ask); made.update(480, 270, there); press(`farm-visitor.${say}`);
      expect(answer.mock.calls).toEqual([[ask, say]]); expect(made.active).toBe(false); made.dispose();
    }
  });
  it('closes by itself when nobody stands there any more', () => {
    const { answer, made } = card(); made.open(ask); made.update(480, 270, new Set()); expect(made.active).toBe(false); expect(answer).not.toHaveBeenCalled(); made.dispose();
  });
  it('stands in the middle of the screen', () => {
    const { made } = card(); made.open(ask); made.update(480, 270, there); made.root.arrange();
    const { rect } = made.root.entries().find(({ element }) => element.id === 'farm-visitor')!.element;
    expect(Math.abs(rect.x + rect.width / 2 - 240)).toBeLessThanOrEqual(1); expect(Math.abs(rect.y + rect.height / 2 - 135)).toBeLessThanOrEqual(1); made.dispose();
  });
  it('fits a phone', () => {
    const { made } = card(); made.open(ask); made.update(390 / 2, 300, there); made.root.arrange();
    const { rect } = made.root.entries().find(({ element }) => element.id === 'farm-visitor')!.element; expect(rect.x).toBeGreaterThanOrEqual(0); expect(rect.x + rect.width).toBeLessThanOrEqual(390 / 2); made.dispose();
  });
});
