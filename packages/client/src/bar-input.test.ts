import { describe, expect, it } from 'vitest';
import { barKeyStep, BarWheel } from './bar-input.js';

const key = (code: string, more: Partial<KeyboardEvent> = {}) => ({ code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });
const spin = (timeStamp: number, deltaY: number, more: Partial<WheelEvent> = {}) => ({ timeStamp, deltaY, deltaMode: 0, ctrlKey: true, metaKey: false, ...more });
function held() { const wheel = new BarWheel(); wheel.modifier({ ctrlKey: true }); return wheel; }

describe('the swap key', () => {
  it('is the key left of the 1, on a Mac with a European keyboard too', () => {
    expect([barKeyStep(key('Backquote')), barKeyStep(key('IntlBackslash')), barKeyStep(key('Backquote', { shiftKey: true })), barKeyStep(key('KeyT'))]).toEqual([1, 1, -1, null]);
  });
  it('leaves the shortcuts of the browser and the system alone, and does not race when held', () => {
    for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) expect(barKeyStep(key('Backquote', more))).toBeNull();
  });
});

describe('Ctrl and the wheel', () => {
  it('turns one bar per notch, down to the next and up to the previous', () => {
    const wheel = held();
    expect([wheel.wheel(spin(0, 100), false), wheel.wheel(spin(300, 100), false), wheel.wheel(spin(600, -120), false)]).toEqual([1, 1, -1]);
    expect(held().wheel(spin(0, 3, { deltaMode: 1 }), false)).toBe(1);
  });
  it('does not race: two notches at once are one turn', () => {
    const wheel = held(); expect([wheel.wheel(spin(0, 100), false), wheel.wheel(spin(50, 100), false), wheel.wheel(spin(230, 100), false)]).toEqual([1, 'hold', 1]);
  });
  it('leaves the plain wheel to the zoom', () => {
    expect(held().wheel(spin(0, 100, { ctrlKey: false }), false)).toBe('pass');
  });
  it('knows a pinch from the key: it never turns the bars, and the page does not zoom', () => {
    const wheel = new BarWheel();
    for (let at = 0; at < 1000; at += 16) expect(wheel.wheel(spin(at, 50), false)).toBe('hold');
    wheel.modifier({ ctrlKey: true }); wheel.release(); expect(wheel.wheel(spin(2000, 100), false)).toBe('hold');
  });
  it('turns once per swipe on a trackpad, whatever the glide', () => {
    const wheel = held(), answers = [];
    for (let at = 0; at < 1200; at += 16) answers.push(wheel.wheel(spin(at, 12), false));
    expect(answers.filter(answer => answer !== 'hold')).toEqual([1]);
    expect([wheel.wheel(spin(1500, -30), false), wheel.wheel(spin(1516, -30), false)]).toEqual(['hold', -1]);
  });
  it('takes Cmd on a Mac, which no pinch sets', () => {
    expect(new BarWheel().wheel(spin(0, 100, { ctrlKey: false, metaKey: true }), false)).toBe(1);
  });
});
