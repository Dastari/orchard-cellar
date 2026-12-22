import { beforeAll, expect, it, vi } from 'vitest';
import { uiTestArt } from '../lab/testing/art.js';
import { uiButton } from '../components/button.js';
import type { UiKitArt } from '../components/art.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from './element.js';
import { UiRoot } from './root.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });

function fixture(surface: 'capture' | 'passthrough', overflow?: 'scroll-y') {
  const press = vi.fn(), root = new UiRoot({ art, scale: 1 }); root.resize(200, 200);
  const button = uiButton({ label: 'Take', onPress: press });
  const empty = new UiElement({ kind: 'box', style: { width: 'grow', height: uiFixed(80), shrink: 0, overflow } });
  root.mount(new UiElement({ kind: 'box', pointerMode: surface, style: { display: 'flex', direction: 'column', width: 'grow', height: 'grow' }, children: [button, empty] })); root.arrange();
  const at = { x: button.rect.x + button.rect.width / 2, y: button.rect.y + button.rect.height };
  const tap = (below: number, pointerType: 'touch' | 'mouse') => {
    for (const type of ['down', 'up'] as const) root.pointer({ type, point: { x: at.x, y: at.y + below }, pointerId: 1, button: 0, pointerType, isPrimary: true });
  };
  return { root, button, press, tap };
}

it('lets a finger miss a compact button by the rest of 44, and a mouse by nothing', () => {
  const f = fixture('capture'), room = (44 - f.button.rect.height) / 2;
  f.tap(room - 1, 'mouse'); expect(f.press).not.toHaveBeenCalled();
  f.tap(room - 1, 'touch'); expect(f.press).toHaveBeenCalledOnce();
  f.tap(room + 4, 'touch'); expect(f.press).toHaveBeenCalledOnce();
  f.root.dispose();
});
it('never reaches out from the clear room of the HUD, nor out of a scroll area', () => {
  const clear = fixture('passthrough'); clear.tap(4, 'touch'); expect(clear.press).not.toHaveBeenCalled(); clear.root.dispose();
  const scroll = fixture('capture', 'scroll-y'); scroll.tap(4, 'touch'); expect(scroll.press).not.toHaveBeenCalled(); scroll.root.dispose();
});
