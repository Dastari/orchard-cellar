import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import { UiLabWorld } from './world.js';
import { touchSpecimen } from './specimens/anchors.js';
import { uiTestArt } from './testing/art.js';

async function labFixture(width = 1280, height = 800) {
  const art = await uiTestArt(), frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  class Input extends EventTarget {
    style = {}; dataset = {}; value = ''; tabIndex = 0; spellcheck = false;
    setAttribute() {} remove() {} setSelectionRange() {}
    focus() { documentStub.activeElement = this; }
  }
  const documentStub = Object.assign(new EventTarget(), { activeElement: null as unknown, hidden: false,
    body: { append() {} }, createElement: (tag: string) => tag === 'canvas' ? createCanvas(1, 1) : new Input() });
  const windowStub = Object.assign(new EventTarget(), { devicePixelRatio: 1,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }) });
  const captured = new Set<number>();
  const canvasStub = Object.assign(new EventTarget(), { clientWidth: width, clientHeight: height,
    width, height, style: { touchAction: '' }, dataset: {} as Record<string, string>, tabIndex: 0,
    setAttribute() {}, focus() { documentStub.activeElement = this; },
    setPointerCapture: (id: number) => captured.add(id), hasPointerCapture: (id: number) => captured.has(id), releasePointerCapture: (id: number) => captured.delete(id),
    getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width, height }),
    getContext: () => createCanvas(width, height).getContext('2d'),
  });
  vi.stubGlobal('document', documentStub); vi.stubGlobal('window', windowStub);
  vi.stubGlobal('location', { search: '?specimen=touch-actions&scale=2' });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const flush = () => { const pending = [...frames.values()]; frames.clear(); for (const callback of pending) callback(0); };
  const send = (type: string, pointerId: number, position: { x: number; y: number }) => {
    canvasStub.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId, pointerType: 'touch', isPrimary: pointerId === 1, button: 0, clientX: position.x, clientY: position.y })); flush();
  };
  return { canvasStub, windowStub, art, flush, send, captured };
}

it('releases simultaneous specimen pointers independently and cancels held input on blur or Escape', async () => {
  const { canvasStub, windowStub, art, flush, send, captured } = await labFixture();
  let lab: UiLabWorld | undefined;
  try {
    lab = new UiLabWorld(canvasStub as unknown as HTMLCanvasElement, { art, specimens: [touchSpecimen] });
    flush();
    const state = lab.inspect(), specimen = state.specimens.find(entry => !entry.code)!;
    const point = (label: string) => {
      const rect = specimen.elements.find(entry => entry.label === label)!.rect, camera = state.camera;
      return { x: camera.viewport.x + (specimen.rect.x - camera.x + (rect.x + rect.width / 2) * state.scale) * camera.zoom,
        y: camera.viewport.y + (specimen.rect.y - camera.y + (rect.y + rect.height / 2) * state.scale) * camera.zoom };
    };
    const movement = point('Movement'), action = point('interact');
    const direction = () => lab!.inspect().specimens.find(entry => !entry.code)!.elements.find(entry => entry.label === 'right' || entry.label === 'idle')?.label;
    send('pointerdown', 1, movement); send('pointermove', 1, { x: movement.x + 30, y: movement.y });
    send('pointerdown', 2, action); send('pointerup', 2, action);
    expect(direction()).toBe('right'); expect(captured.has(1)).toBe(true);
    send('pointerup', 1, movement); expect(direction()).toBe('idle'); expect(captured.size).toBe(0);
    for (const cancel of ['blur', 'Escape']) {
      send('pointerdown', 1, { x: movement.x + 30, y: movement.y }); send('pointerdown', 2, action);
      if (cancel === 'blur') windowStub.dispatchEvent(new Event('blur'));
      else canvasStub.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }));
      flush(); expect(direction()).toBe('idle'); expect(captured.size).toBe(0);
    }
  } finally { lab?.dispose(); vi.unstubAllGlobals(); }
});

it.each([[740, 320], [320, 568], [390, 844], [568, 320], [932, 430]])(
  'reaches tools and distant districts by touch at %i × %i without panning the specimen',
  async (width, height) => {
    const { canvasStub, art, flush, send, captured } = await labFixture(width, height);
    const pressed: number[] = [];
    let lab: UiLabWorld | undefined;
    try {
      lab = new UiLabWorld(canvasStub as unknown as HTMLCanvasElement, {
        art, specimens: [touchSpecimen, { ...touchSpecimen, id: 'second', matrix: { mode: ['a', 'b'] } }],
        navigation: Array.from({ length: 21 }, (_, i) => ({
          id: 'tool' + i, label: 'Tool ' + i, icon: { cf: 'book' }, onPress: () => { pressed.push(i); },
        })),
      });
      flush();
      const clip = (id: string) => lab!.chrome.entries().find(e => e.element.id === id)!.element.clip;
      // Chrome is drawn at 2x even when the specimen scale changes.
      const tap = (id: string) => {
        const rect = clip(id);
        expect(rect.height).toBeGreaterThan(0);
        const point = { x: 2 * rect.x + rect.width, y: 2 * rect.y + rect.height };
        send('pointerdown', 1, point);
        send('pointerup', 1, point);
      };
      const swipe = (x: number, start: number, end: number) => {
        send('pointerdown', 1, { x, y: start });
        for (let i = 1; i <= 4; i++) send('pointermove', 1, { x, y: start + (end - start) * i / 4 });
        send('pointerup', 1, { x, y: end });
      };
      const initialY = lab.camera.y;
      const initialTop = clip('workbench.nav.tool4').y;
      swipe(38, 218, 66);
      expect(pressed).toEqual([]);
      expect(clip('workbench.nav.tool4').y).toBeLessThan(initialTop);
      tap('workbench.nav.tool4');
      expect(pressed).toEqual([4]);
      tap('lab.browse');
      const list = clip('lab.districts');
      for (let i = 0; i < 12 && clip('lab.jump.authored').height < 12; i++) {
        swipe(2 * list.x + list.width, 2 * (list.y + list.height) - 10, 2 * list.y + 10);
      }
      expect(lab.camera.y).toBe(initialY);
      tap('lab.jump.authored');
      expect(lab.camera.y).toBe(4400);
      tap('lab.fit');
      expect(lab.camera.zoom).toBeLessThan(1);
      tap('lab.actual');
      expect(lab.camera.zoom).toBe(1);
      tap('lab.next');
      const second = () => lab!.inspect().specimens.find(s => s.id === 'second' && !s.code)!;
      expect(lab.camera.visible(second().rect)).toBe(true);
      tap('lab.more');
      tap('lab.variant');
      expect(second().props['mode']).toBe('b');
      tap('lab.prev');
      expect(lab.camera.visible(lab.inspect().specimens[0]!.rect)).toBe(true);
      expect(captured.size).toBe(0);
    } finally { lab?.dispose(); vi.unstubAllGlobals(); }
  },
);
