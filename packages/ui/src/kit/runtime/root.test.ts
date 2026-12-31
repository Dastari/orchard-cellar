import { expect, it, vi } from 'vitest';
import { UiRoot } from './root.js';
import { UiElement, type UiElementPointer } from './element.js';
import { uiFixed } from '../layout/box.js';

it('forwards native pointer identity and modifiers in logical coordinates', () => {
  const received: UiElementPointer[] = [];
  class NativeInput extends EventTarget {
    style = {}; dataset = {}; value = '';
    setAttribute() {} setSelectionRange() {} remove() {} focus() {}
  }
  const documentStub = Object.assign(new EventTarget(), {
    hidden: false, activeElement: null, body: { append() {} },
    createElement: () => new NativeInput(),
  });
  const canvas = Object.assign(new EventTarget(), {
    width: 0, height: 0, style: { touchAction: 'auto' },
    setAttribute() {}, focus() {}, setPointerCapture() {},
    hasPointerCapture: () => false, releasePointerCapture() {},
    getBoundingClientRect: () => ({ x: 20, y: 30, left: 20, top: 30, width: 400, height: 200 }),
  });
  vi.stubGlobal('document', documentStub);
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    devicePixelRatio: 1.25,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const root = new UiRoot({ scale: 2 });
  try {
    root.mount(new UiElement({ style: { width: uiFixed(100), height: uiFixed(100) },
      onPointer: event => { received.push(event); return true; } }));
    root.bindCanvas(canvas as unknown as HTMLCanvasElement);
    canvas.dispatchEvent(Object.assign(new Event('pointerdown', { cancelable: true }), {
      clientX: 60, clientY: 70, pointerId: 42, pointerType: 'touch', isPrimary: false,
      button: 0, shiftKey: true, altKey: true, ctrlKey: true, metaKey: true,
    }));
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ type: 'down', point: { x: 20, y: 20 },
      pointerId: 42, pointerType: 'touch', isPrimary: false, button: 0,
      shiftKey: true, altKey: true, ctrlKey: true, metaKey: true });
  } finally { root.dispose(); vi.unstubAllGlobals(); }
});

it('tracks window growth and shrinkage on CSS-sized canvases and restores inline styles on unbind (BUG-179)', () => {
  class NativeInput extends EventTarget {
    style = {}; dataset = {}; value = '';
    setAttribute() {} setSelectionRange() {} remove() {} focus() {}
  }
  const documentStub = Object.assign(new EventTarget(), {
    hidden: false, activeElement: null, body: { append() {} },
    createElement: () => new NativeInput(),
  });
  let viewportWidth = 1280, viewportHeight = 720;
  const parent = {};
  const style: { touchAction: string; width: string; height: string } = { touchAction: 'auto', width: '', height: '' };
  const parsePx = (value: string, fallback: number) => value.endsWith('px') ? Number.parseFloat(value) : fallback;
  const canvas = Object.assign(new EventTarget(), {
    width: 0, height: 0, style, parentElement: parent,
    setAttribute() {}, focus() {}, setPointerCapture() {},
    hasPointerCapture: () => false, releasePointerCapture() {},
    getBoundingClientRect: () => ({
      x: 0, y: 0, left: 0, top: 0,
      width: parsePx(style.width, viewportWidth),
      height: parsePx(style.height, viewportHeight),
    }),
  });
  const observed: unknown[] = [];
  const observers: Array<() => void> = [];
  const visualViewport = new EventTarget();
  const windowStub = Object.assign(new EventTarget(), {
    devicePixelRatio: 1.25,
    visualViewport,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  });
  vi.stubGlobal('document', documentStub);
  vi.stubGlobal('window', windowStub);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { observers.push(callback); }
    observe(target: unknown) { observed.push(target); }
    disconnect() {}
  });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const root = new UiRoot({ scale: 2 });
  try {
    const unbind = root.bindCanvas(canvas as unknown as HTMLCanvasElement);
    expect(observed).toContain(canvas);
    expect(observed).toContain(parent);
    expect(root.viewport).toEqual({ x: 0, y: 0, width: 640, height: 360 });
    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(900);
    expect(style.width).toBe('1280px');
    expect(style.height).toBe('720px');

    // Grow window: CSS 100vw/100dvh takes effect instead of staying pinned at 1280x720.
    viewportWidth = 1500; viewportHeight = 900;
    windowStub.dispatchEvent(new Event('resize'));
    expect(root.viewport).toEqual({ x: 0, y: 0, width: 750, height: 450 });
    expect(canvas.width).toBe(1875);
    expect(canvas.height).toBe(1125);
    expect(style.width).toBe('1500px');
    expect(style.height).toBe('900px');

    // Shrink window (including uneven DPR rounding): stays snapped to exact device pixels.
    viewportWidth = 1281; viewportHeight = 720;
    for (const callback of observers) callback();
    expect(root.viewport).toEqual({ x: 0, y: 0, width: 640, height: 360 });
    expect(canvas.width).toBe(1601);
    expect(style.width).toBe(`${1601 / 1.25}px`);

    // Unbind restores prior inline styles so another shell sharing the canvas can follow CSS.
    unbind();
    expect(style.width).toBe('');
    expect(style.height).toBe('');
    expect(style.touchAction).toBe('auto');
  } finally { root.dispose(); vi.unstubAllGlobals(); }
});

it('preserves explicit caller-driven canvas sizing against CSS resize observers (BUG-179)', () => {
  class NativeInput extends EventTarget {
    style = {}; dataset = {}; value = '';
    setAttribute() {} setSelectionRange() {} remove() {} focus() {}
  }
  const documentStub = Object.assign(new EventTarget(), {
    hidden: false, activeElement: null, body: { append() {} },
    createElement: () => new NativeInput(),
  });
  const style = { touchAction: 'auto', width: '240px', height: '120px' };
  const canvas = Object.assign(new EventTarget(), {
    width: 0, height: 0, style, parentElement: {},
    setAttribute() {}, focus() {}, setPointerCapture() {},
    hasPointerCapture: () => false, releasePointerCapture() {},
    getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: 240, height: 120 }),
  });
  const observers: Array<() => void> = [];
  const windowStub = Object.assign(new EventTarget(), {
    devicePixelRatio: 1,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  });
  vi.stubGlobal('document', documentStub);
  vi.stubGlobal('window', windowStub);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { observers.push(callback); }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const root = new UiRoot({ scale: 1 });
  try {
    root.bindCanvas(canvas as unknown as HTMLCanvasElement);
    root.resize(360, 180, 1);
    for (const callback of observers) callback();
    windowStub.dispatchEvent(new Event('resize'));
    expect(root.viewport).toEqual({ x: 0, y: 0, width: 360, height: 180 });
    expect(canvas.width).toBe(360);
    expect(canvas.height).toBe(180);
  } finally { root.dispose(); vi.unstubAllGlobals(); }
});

it('skips idle repaints until invalidated or a discrete animation phase flips', () => {
  const ctx = {
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    imageSmoothingEnabled: false,
  } as unknown as CanvasRenderingContext2D;
  const root = new UiRoot({ scale: 1 });
  try {
    root.resize(200, 100, 1);
    let blinks = true;
    const node = new UiElement({
      style: { width: uiFixed(80), height: uiFixed(20) },
      get animated() { return blinks; },
      paintPhase: (now, reduced) => reduced ? true : Math.floor(now / 530) % 2 === 0,
      paint() {},
    });
    root.mount(node);
    expect(root.needsPaint(100)).toBe(true);
    root.drawInContext(ctx, 100);
    // Same caret phase (floor(100/530) === floor(400/530) === 0): idle frame needs no paint.
    expect(root.needsPaint(400)).toBe(false);
    // Caret flips at 530ms: must repaint.
    expect(root.needsPaint(600)).toBe(true);
    root.drawInContext(ctx, 600);
    expect(root.needsPaint(900)).toBe(false);
    // Explicit invalidation always repaints immediately.
    root.invalidate();
    expect(root.needsPaint(900)).toBe(true);
    // Non-animated tree stays completely idle.
    blinks = false;
    root.drawInContext(ctx, 900);
    expect(root.needsPaint(5000)).toBe(false);
  } finally { root.dispose(); }
});
