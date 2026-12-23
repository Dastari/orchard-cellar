import { describe, expect, it, vi } from 'vitest';
import { uiFixed } from '../../layout/box.js';
import { UiRoot } from '../../runtime/root.js';
import { uiStudioDay, uiStudioSwatch, type UiStudioDayHours } from './person.js';

function strip(hours: UiStudioDayHours, onChange?: (next: UiStudioDayHours) => void) {
  const root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(240, 60);
  root.mount(uiStudioDay({ id: 'day', label: 'Their day', hours, up: [6, 22], shortest: 2, ...(onChange ? { onChange } : {}), layout: { width: uiFixed(240) } })); root.arrange();
  const send = (type: 'down' | 'move' | 'up' | 'cancel', hour: number) => root.pointer({ type, point: { x: hour * 10, y: 12 }, pointerId: 1, pointerType: 'mouse', button: 0 } as never);
  return { root, draw: (from: number, to: number, end: 'up' | 'cancel' = 'up') => { send('down', from); send('move', to); send(end, to); } };
}
describe('the day of a person', () => {
  it('is drawn along by its ends and its break, in whole hours, and keeps its shortest length', () => {
    const say = vi.fn(), { draw } = strip({ from: 8, to: 18, rest: 13 }, say);
    draw(8, 9.2); expect(say).toHaveBeenLastCalledWith({ from: 9, to: 18, rest: 13 });
    draw(18, 30); expect(say).toHaveBeenLastCalledWith({ from: 9, to: 22, rest: 13 });
    draw(13, 2); expect(say).toHaveBeenLastCalledWith({ from: 9, to: 22, rest: 10 });
    draw(22, 0); expect(say).toHaveBeenLastCalledWith({ from: 9, to: 11, rest: 10 }); expect(say).toHaveBeenCalledTimes(4);
  });
  it('says nothing for a press elsewhere, a move that ends where it began, or one that was broken off', () => {
    const say = vi.fn(), { draw } = strip({ from: 8, to: 18 }, say); draw(13, 15); draw(8, 8); draw(8, 12, 'cancel'); expect(say).not.toHaveBeenCalled();
  });
  it('is only looked at when nobody may change it', () => { expect(() => strip({ from: 8, to: 18 }).draw(8, 12)).not.toThrow(); });
});
it('presses a colour with the keyboard too', () => {
  const press = vi.fn(), root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(40, 40); const swatch = uiStudioSwatch({ label: 'Red', inks: ['#7c1830', '#b52a36', '#f56c55'], onPress: press }); root.mount(swatch); root.arrange();
  root.focus.set(swatch); expect(root.key({ key: 'Enter' })).toBe(true); expect(press).toHaveBeenCalledTimes(1);
});
