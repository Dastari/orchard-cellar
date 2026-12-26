import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ui, type UiRect } from '@orchard/ui/studio';
import { uiTestArt } from '../../../ui/src/kit/lab/testing/art.js';
import { StudioShellApp } from './app.js';
import { StudioCanvasToolRegistry } from './canvas-tool-registry.js';
import { StudioShellController } from './controller.js';

const kept = vi.hoisted(() => ({ art: null as unknown }));
vi.mock('@orchard/ui/studio', async original => ({ ...await original<typeof import('@orchard/ui/studio')>(),
  loadUiKitArt: async () => kept.art, loadStudioSpatialArt: async () => ({}) }));

const WIDTH = 1440, HEIGHT = 900;
let frame: (() => void) | null = null;
class Element extends EventTarget {
  style = {}; dataset: Record<string, string> = {}; value = '';
  setAttribute(): void {} removeAttribute(): void {} append(): void {} remove(): void {} focus(): void {} blur(): void {} setSelectionRange(): void {} hasPointerCapture(): boolean { return false; } setPointerCapture(): void {} releasePointerCapture(): void {}
}
beforeAll(async () => {
  // This also puts up a page of its own, which knows only canvases; the one below takes its place.
  kept.art = await uiTestArt();
  const page = Object.assign(new EventTarget(), { hidden: false, body: new Element(), activeElement: null, createElement: (kind: string) => kind === 'canvas' ? createCanvas(1, 1) : new Element() });
  vi.stubGlobal('document', page); vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('location', { pathname: '/operate/players' }); vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {} }); vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) => { frame = draw; return 1; }); vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterAll(() => vi.unstubAllGlobals());

/** The whole shell at the size of a laptop's window, with a tool whose side panel holds more than fits. */
async function panel() {
  const controller = new StudioShellController(async () => { throw new Error('offline'); });
  controller.session.connected({ identity: 'test-owner', role: 'owner', contentRevision: null, mapRevision: null });
  const tools = new StudioCanvasToolRegistry(), pressed: string[] = [], push = (id: string) => ui.button({ id, label: id, onPress: () => { pressed.push(id); } });
  tools.register('players', async () => () => ({ kit: { workspace: ui.flex({}, []), inspector: ui.flex({ width: 'grow', gap: 4 },
    [push('first'), ui.text('A long preview. '.repeat(400)), push('commit')]) } }));
  const backing = createCanvas(WIDTH, HEIGHT), canvas = Object.assign(new Element(), { clientWidth: WIDTH, clientHeight: HEIGHT, width: WIDTH, height: HEIGHT,
    getContext: () => backing.getContext('2d'), getBoundingClientRect: () => ({ x: 0, y: 0, width: WIDTH, height: HEIGHT }) });
  const app = new StudioShellApp(canvas as unknown as HTMLCanvasElement, controller, tools);
  app.mount(); await new Promise(done => setTimeout(done, 0));
  const draw = (): void => { for (let n = 0; n < 4; n += 1) { const next = frame; frame = null; next?.(); } };
  const button = (id: string): UiRect => {
    let found: readonly { id: string; rect: UiRect; clip: UiRect }[] = [];
    canvas.dispatchEvent(new CustomEvent('orchard:studio-inspect', { detail: (seen: { elements: typeof found }) => { found = seen.elements; } }));
    const { rect, clip } = found.find(element => element.id === id)!;
    return { ...rect, height: clip.height === rect.height ? rect.height : 0 };
  };
  const point = (rect: UiRect) => ({ clientX: (rect.x + rect.width / 2) * 2, clientY: (rect.y + rect.height / 2) * 2 });
  const wheel = (rect: UiRect, deltaY: number): void => { canvas.dispatchEvent(Object.assign(new Event('wheel'), { ...point({ ...rect, y: 200, height: 0 }), deltaX: 0, deltaY })); draw(); };
  const press = (rect: UiRect): void => { for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(Object.assign(new Event(type), { ...point(rect), pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 })); draw(); };
  for (let turn = 0; turn < 5; turn += 1) { draw(); await new Promise(done => setTimeout(done, 0)); }
  return { app, draw, button, wheel, press, pressed };
}

describe('side panels of the shell', () => {
  it('scroll to their last button, however long the text above it is', async () => {
    const { app, button, wheel } = await panel();
    expect(button('commit').height).toBe(0);
    for (let turn = 0; turn < 40; turn += 1) wheel(button('commit'), 400);
    expect(button('commit').height).toBeGreaterThan(0);
    app.dispose();
  });
  it('stay where they were scrolled to when the world changes something', async () => {
    const { app, draw, button, wheel, press, pressed } = await panel();
    press(button('first')); expect(pressed).toEqual(['first']);
    for (let turn = 0; turn < 40; turn += 1) wheel(button('commit'), 400);
    const before = button('commit');
    for (let news = 0; news < 3; news += 1) { app.render(); draw(); }
    expect(button('commit')).toEqual(before); expect(before.height).toBeGreaterThan(0);
    app.dispose();
  });

  it('shows connecting while loading a direct Observe link and opens it once the role arrives (BUG-154)', async () => {
    vi.stubGlobal('location', { pathname: '/observe/world' });
    let notify = (): void => undefined;
    let view = {
      connected: true, synchronizing: true, identity: 'owner-1', role: null as 'owner' | null,
      contentRevision: 1n, mapRevision: 1, mapDocument: null,
      publishingMap: false, worldMutating: false, error: null,
      rows: { placeables: [], npcs: [], homesteads: [], players: [] },
    };
    const controller = new StudioShellController(async (_env, onChanged) => {
      notify = onChanged;
      return { view: () => view, connect: () => notify(), disconnect: () => undefined };
    });
    const tools = new StudioCanvasToolRegistry();
    tools.register('observe', async () => () => ({ kit: { workspace: ui.text('Observe world ready', { id: 'observe-ready' }) } }));
    const backing = createCanvas(WIDTH, HEIGHT), canvas = Object.assign(new Element(), { clientWidth: WIDTH, clientHeight: HEIGHT, width: WIDTH, height: HEIGHT,
      getContext: () => backing.getContext('2d'), getBoundingClientRect: () => ({ x: 0, y: 0, width: WIDTH, height: HEIGHT }) });
    const app = new StudioShellApp(canvas as unknown as HTMLCanvasElement, controller, tools);
    const draw = (): void => { for (let n = 0; n < 4; n += 1) { const next = frame; frame = null; next?.(); } };
    const inspect = (): { route: string; elements: readonly { id: string }[] } => {
      let seen = { route: '', elements: [] as readonly { id: string }[] };
      canvas.dispatchEvent(new CustomEvent('orchard:studio-inspect', { detail: (value: typeof seen) => { seen = value; } }));
      return seen;
    };

    app.mount();
    controller.chooseEnvironment('production');
    await controller.connectExplicit();
    await new Promise(done => setTimeout(done, 0));
    draw();
    expect(inspect().elements.some(element => element.id === 'studio-connection-status')).toBe(true);

    view = { ...view, synchronizing: false, role: 'owner' };
    notify();
    app.render();
    for (let turn = 0; turn < 5; turn += 1) { draw(); await new Promise(done => setTimeout(done, 0)); }
    expect(inspect().route).toBe('/observe/world');
    expect(inspect().elements.some(element => element.id === 'observe-ready')).toBe(true);
    expect(canvas.dataset['canvasRoute']).toBe('/observe/world');
    app.dispose();
    vi.stubGlobal('location', { pathname: '/operate/players' });
  });
});
