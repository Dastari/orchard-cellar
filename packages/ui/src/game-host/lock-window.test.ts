import { expect, it, vi } from 'vitest';
import { GameLockWindow, type GameLockModel } from './lock-window.js';

const model = (more: Partial<GameLockModel> = {}): GameLockModel => ({ title: 'Cupboard', metal: 'iron', pins: 3, pin: 0, riseMs: 1_400, from: 600, to: 800, turn: 'a', easing: null, hint: 'Hold, and let go in the light band.', picks: '3 picks', easySeconds: 11, ...more });
function game() {
  let now = 1_000; const onHeld = vi.fn(), onEase = vi.fn(), window = new GameLockWindow({ model: model(), clock: () => now, onHeld, onEase, onClose: vi.fn() });
  window.resize(844, 390, 2, 1, true);
  return { window, onHeld, onEase, pass: (ms: number) => { now += ms; }, field: () => window.root.entries().find(({ element }) => element.id === 'lock.field')!.element };
}
const pointer = (type: 'down' | 'up' | 'move', point: { x: number; y: number }) => ({ type, point, pointerId: 1, button: 0, isPrimary: true, pointerType: 'mouse' }) as const;

it('says how long a pin was held, by pointer or by key, and only once', () => {
  const it = game(), { x, y, width, height } = it.field().rect, middle = { x: x + width / 2, y: y + height / 2 };
  it.window.root.pointer(pointer('down', middle)); it.pass(900); it.window.root.pointer(pointer('up', middle)); expect(it.onHeld).toHaveBeenCalledExactlyOnceWith(900);
  // Until the world has answered, nothing is lifted.
  it.window.press(); it.pass(100); it.window.release(); expect(it.onHeld).toHaveBeenCalledOnce();
  it.window.update(model({ pin: 1, turn: 'b' })); it.window.press(); it.window.press(); it.pass(300); it.window.release(); it.window.release(); expect(it.onHeld).toHaveBeenLastCalledWith(300); expect(it.onHeld).toHaveBeenCalledTimes(2); it.window.dispose();
});
it('takes the hand back when an answer never comes', () => {
  const it = game(); it.window.press(); it.pass(500); it.window.release(); it.pass(3_000); it.window.press(); it.pass(200); it.window.release(); expect(it.onHeld).toHaveBeenLastCalledWith(200); it.window.dispose();
});
it('has a slow way without the game, and no pin is lifted meanwhile', () => {
  const it = game(), slowly = it.window.root.entries().find(({ element }) => element.id === 'lock.ease')!.element; it.window.root.focus.set(slowly); it.window.root.key({ key: 'Enter' }); expect(it.onEase).toHaveBeenCalledOnce();
  it.window.update(model({ easing: .4 })); it.window.press(); it.pass(500); it.window.release(); expect(it.onHeld).not.toHaveBeenCalled(); expect(slowly.disabled).toBe(true); it.window.dispose();
});
it('paints every pin and metal', () => {
  const it = game(), fillRect = vi.fn(), context = { fillStyle: '', fillRect } as never, paint = it.field().hooks.paint!;
  for (const metal of ['iron', 'brass', 'steel'] as const) { it.window.update(model({ metal, pins: 5, pin: 2 })); fillRect.mockClear(); paint(it.field(), { context, now: 0, focused: false, hovered: false, reducedMotion: true }); expect(fillRect.mock.calls.length).toBeGreaterThan(60);
    for (const [x, y, width, height] of fillRect.mock.calls as [number, number, number, number][]) { expect(width).toBeGreaterThan(0); expect(height).toBeGreaterThan(0); expect(x).toBeGreaterThanOrEqual(it.field().rect.x); expect(y + height).toBeLessThanOrEqual(it.field().rect.y + 104); } }
  it.window.dispose();
});
it('keeps the lock and the slow way on the paper of a small window', () => {
  const window = new GameLockWindow({ model: model(), onHeld: vi.fn(), onEase: vi.fn(), onClose: vi.fn() }); window.resize(270, 230, 2, 1, false);
  const all = window.root.entries().map(({ element }) => element), of = (id: string) => all.find(one => one.id === id)!.rect, frame = of('lock');
  for (const { x, width } of [of('lock.field'), of('lock.ease')]) expect(x + width).toBeLessThanOrEqual(frame.x + frame.width - 16); window.dispose();
});
