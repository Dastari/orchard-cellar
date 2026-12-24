import { describe, expect, it, vi } from 'vitest';
import { uiTestArt } from '../../ui/src/kit/lab/testing/art.js';
import type { DeedModel } from '@orchard/ui/deed';
import { drawChatAndDeed, FARM_DEED_GRANTED_MS, FarmDeedGate, type FarmDeedWindow } from './farm-deed-gate.js';

const deed: DeedModel = { place: 'Main Island, parcel 7', lines: ['Open land on every side.'], brief: ['Open land'], price: '5', state: 'open', owner: '', survey: null };
const desk: FarmDeedWindow = { width: 960, height: 540, scale: 2, dpr: 1, touch: false, keep: [], cover: [] }, phone: FarmDeedWindow = { width: 390, height: 844, scale: 1, dpr: 3, touch: true, keep: [], cover: [] };
async function gate(window: FarmDeedWindow) {
  const kit = await import('@orchard/ui/deed'), art = await uiTestArt(), load = vi.fn(() => Promise.resolve(kit)), made = new FarmDeedGate({ art, open: () => true, still: () => true, load });
  const look = async (held: DeedModel | null, now: number): Promise<void> => { made.update(held, window, now); await Promise.resolve(); await Promise.resolve(); made.update(held, window, now); made.root.arrange(); };
  const press = (id: string): void => { const { element } = made.root.entries().find(entry => entry.element.id === id)!, point = { x: element.rect.x + 4, y: element.rect.y + 4 }; made.root.pointer({ type: 'down', point, pointerId: 1, button: 0 }); made.root.pointer({ type: 'up', point, pointerId: 1, button: 0 }); };
  const [host] = made.hosts();
  return { made, load, look, press, host: host! };
}

describe('the place of the deed in the game', () => {
  it('fetches the sheet when a deed is first held, and shows it only while one is', async () => {
    const { made, load, look, host } = await gate(desk);
    await look(null, 0); expect(load).not.toHaveBeenCalled(); expect(host.active()).toBe(false);
    await look(deed, 1); expect(load).toHaveBeenCalledTimes(1); expect(host.active()).toBe(true); expect(host.blocking()).toBe(false);
    await look(null, 2); expect(host.active()).toBe(false);
    made.dispose();
  });
  it('keeps a granted deed for a moment after the item has left the hand', async () => {
    const { made, look, host } = await gate(desk);
    await look(deed, 0); made.grant('Wren', 100);
    await look(null, 200); expect(host.active()).toBe(true); expect(made.root.entries().find(({ element }) => element.id === 'deed-sheet')!.element.label).toContain('Granted to Wren');
    await look(null, 100 + FARM_DEED_GRANTED_MS); expect(host.active()).toBe(false);
    made.dispose();
  });
  it('unrolls on a phone at a tap, holds the world still, and rolls up again', async () => {
    const { made, look, press, host } = await gate(phone);
    await look(deed, 0); expect(host.blocking()).toBe(false);
    press('deed-unroll'); await look(null, 1); expect(made.reading).toBe(true); expect(host.blocking()).toBe(true);
    press('deed-close'); await look(deed, 2); expect(made.reading).toBe(false); expect(host.active()).toBe(true);
    made.dispose();
  });
  it('reads a deed until it is put away', async () => {
    const { made, look, press } = await gate(desk);
    made.read({ ...deed, state: 'sealed', owner: 'Wren' });
    await look(null, 0); await look(null, 1e6); expect(made.reading).toBe(true);
    press('deed-close'); await look(null, 1e6 + 1); expect(made.reading).toBe(false);
    made.dispose();
  });

  it('draws passive chat behind the open deed and active chat composer in front (BUG-209)', () => {
    const ctx = {} as CanvasRenderingContext2D;
    const passive: string[] = [];
    drawChatAndDeed(ctx, false, false, () => passive.push('chat'), (_c, reading) => passive.push(`deed:${reading}`));
    expect(passive).toEqual(['chat', 'deed:false']);

    const typing: string[] = [];
    drawChatAndDeed(ctx, false, true, () => typing.push('chat'), (_c, reading) => typing.push(`deed:${reading}`));
    expect(typing).toEqual(['deed:false', 'chat']);

    const spyglass: string[] = [];
    drawChatAndDeed(ctx, true, false, () => spyglass.push('chat'), (_c, reading) => spyglass.push(`deed:${reading}`));
    expect(spyglass).toEqual([]);

    const spyglassChat: string[] = [];
    drawChatAndDeed(ctx, true, true, () => spyglassChat.push('chat'), (_c, reading) => spyglassChat.push(`deed:${reading}`));
    expect(spyglassChat).toEqual(['chat']);
  });
});
