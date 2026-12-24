import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { GameUiRuntime } from './game-host/runtime.js';
import type { UiPoint } from './geometry.js';
import type { UiKitArt } from './kit/components/art.js';
import { uiTestArt } from './kit/lab/testing/art.js';
import { TouchControls, touchControlLayout } from './touch-controls.js';

let art: UiKitArt; const cleanup: (() => void)[] = [], layout = touchControlLayout(844, 390), middle = layout.joystickCenter;
beforeAll(async () => { art = await uiTestArt(); });
afterEach(() => cleanup.splice(0).forEach(done => done()));
function pad() {
  const controls = new TouchControls(art, vi.fn(), true), runtime = new GameUiRuntime(), tap = vi.fn(); controls.onPadTap = tap; controls.setBounds(844, 390);
  runtime.register({ id: 'touch', root: controls.root, priority: 10, active: () => controls.visible, blocking: () => false });
  cleanup.push(() => { runtime.dispose(); controls.dispose(); });
  return { controls, tap, touch: (type: 'down' | 'move' | 'up' | 'cancel', point: UiPoint = middle) => runtime.pointer({ type, point, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 }, { hostId: 'touch' }) };
}
it('takes a touch without a direction as a tap, also when the finger trembles', () => {
  const { tap, touch } = pad(); touch('down'); touch('move', { x: middle.x + 4, y: middle.y - 3 }); expect(tap).not.toHaveBeenCalled(); touch('up'); expect(tap).toHaveBeenCalledOnce();
});
it('never takes steering for a tap, not even when the finger comes back to the middle', () => {
  const { controls, tap, touch } = pad(); touch('down'); touch('move', { x: middle.x + 25, y: middle.y }); expect(controls.direction).toBe('right'); touch('move'); touch('up'); expect(tap).not.toHaveBeenCalled();
});
it('stays silent when the touch is taken away or the controls are hidden', () => {
  const { controls, tap, touch } = pad(); touch('down'); touch('cancel'); touch('down'); controls.setBlocked(true); touch('up'); expect(tap).not.toHaveBeenCalled();
});
