import { afterEach, describe, expect, it, vi } from 'vitest';
import { worldLoadingStage } from '@orchard/engine/loading-screen';
import {
  OverworldUi, pwaUpdatePromptLayout,
  type OverworldUiCallbacks, type OverworldUiItemArt, type PixelUi, type UiSkin,
} from '@orchard/ui';
import { WorldUpdateOverlay } from './world-update-overlay.js';
import {
  PWA_BUILD_ANSWER_MS, PWA_TAKEOVER_PATIENCE_MS,
  PWA_UPDATE_CHECK_INTERVAL_MS,
  PwaClient,
  pwaUpdateLabel,
  shouldSuppressGameShellGesture,
} from './pwa.js';

describe('PWA update presentation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('retries failed initial registration on resume and shares concurrent attempts', async () => {
    const registration = Object.assign(new EventTarget(), {
      waiting: null, installing: null, update: vi.fn(async () => undefined),
    });
    const register = vi.fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValue(registration);
    const serviceWorker = Object.assign(new EventTarget(), { controller: {}, register });
    const document = Object.assign(new EventTarget(), { visibilityState: 'visible', querySelector: () => null });
    const window = Object.assign(new EventTarget(), { setInterval: vi.fn() });
    vi.stubEnv('PROD', true);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { serviceWorker });
    vi.stubGlobal('document', document);
    vi.stubGlobal('window', window);
    const client = new PwaClient();
    await client.start();
    expect(client.status).toBe('error');
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('pageshow'));
    document.dispatchEvent(new Event('visibilitychange'));
    await client.start();
    expect(client.status).toBe('current');
    expect(register).toHaveBeenCalledTimes(2);
    expect(window.setInterval).toHaveBeenCalledOnce();
    await client.checkForUpdate();
    expect(registration.update).toHaveBeenCalledOnce();
  });

  it('goes on without updates where the browser blocks workers and answers with nothing', async () => {
    const serviceWorker = Object.assign(new EventTarget(), { controller: null, register: vi.fn(async () => undefined) });
    vi.stubEnv('PROD', true); vi.stubGlobal('isSecureContext', true); vi.stubGlobal('navigator', { serviceWorker });
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible', querySelector: () => null }));
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: vi.fn() }));
    const client = new PwaClient(); await client.start();
    expect(client.status).toBe('error');
    await expect(client.checkForUpdate()).resolves.toBeUndefined();
    expect(client.status).toBe('error');
  });

  it('does not take the very first worker for an update while it takes charge', async () => {
    const worker = Object.assign(new EventTarget(), { state: 'installing', postMessage: vi.fn() });
    const registration = Object.assign(new EventTarget(), { waiting: null as typeof worker | null, installing: worker as typeof worker | null, update: vi.fn(async () => undefined) });
    const serviceWorker = Object.assign(new EventTarget(), { controller: null as object | null, register: vi.fn(async () => registration) });
    vi.stubEnv('PROD', true); vi.stubGlobal('isSecureContext', true); vi.stubGlobal('navigator', { serviceWorker });
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible', querySelector: () => null }));
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: vi.fn() }));
    const client = new PwaClient(); await client.start();
    // it claims the page before the browser has moved it from "waiting" to "active"
    worker.state = 'installed'; registration.installing = null; registration.waiting = worker; serviceWorker.controller = worker;
    worker.dispatchEvent(new Event('statechange')); serviceWorker.dispatchEvent(new Event('controllerchange'));
    expect(client.status).toBe('current');
    // a later one is an update
    registration.waiting = Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn() });
    await client.checkForUpdate(); expect(client.status).toBe('available');
  });

  /** A page under an old worker, with a new one that waits. */
  const page = async (stored: Map<string, string>, answer?: (message: { type: string }, ports?: MessagePort[]) => void) => {
    const worker = Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn(answer) });
    const registration = Object.assign(new EventTarget(), { waiting: worker as typeof worker | null, installing: null, update: vi.fn(async () => undefined) });
    const serviceWorker = Object.assign(new EventTarget(), { controller: {} as object, register: vi.fn(async () => registration) });
    const reload = vi.fn();
    vi.stubEnv('PROD', true); vi.stubGlobal('isSecureContext', true); vi.stubGlobal('navigator', { serviceWorker });
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible', querySelector: () => null }));
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: vi.fn() })); vi.stubGlobal('location', { reload });
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); }, removeItem: (key: string) => { stored.delete(key); } });
    const client = new PwaClient(); await client.start();
    const takeOver = (): void => { registration.waiting = null; serviceWorker.controller = worker; serviceWorker.dispatchEvent(new Event('controllerchange')); };
    return { client, worker, registration, reload, takeOver };
  };

  it('loads the new version after a few seconds when the old worker does not let go, and does not offer it again', async () => {
    vi.useFakeTimers();
    const stored = new Map<string, string>(), before = await page(stored);
    expect(before.client.status).toBe('available');
    before.client.applyUpdate(); await before.client.checkForUpdate();
    expect(before.client.status).toBe('updating');
    vi.advanceTimersByTime(PWA_TAKEOVER_PATIENCE_MS - 1); expect(before.reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(before.reload).toHaveBeenCalledOnce();
    // The page is the new one now, and its worker still waits.
    const after = await page(stored);
    expect(after.client.status).toBe('current'); expect(after.worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    await after.client.checkForUpdate(); expect(after.client.status).toBe('current');
    after.takeOver(); expect(after.client.status).toBe('current'); expect(after.reload).not.toHaveBeenCalled();
    // The next version is offered as always.
    after.registration.waiting = Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn() });
    await after.client.checkForUpdate(); expect(after.client.status).toBe('available');
    // So is one that waits when a page opens without having asked for it.
    expect((await page(stored)).client.status).toBe('available');
  });

  it('says nothing when the waiting worker is the one of the version the page already shows', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answers = (build: string | null) => (message: { type: string }, ports?: MessagePort[]) => { if (message.type === 'BUILD' && build !== null) ports?.[0]?.postMessage(build); };
    vi.stubEnv('VITE_PWA_BUILD_ID', '0.116.0-new');
    const own = await page(new Map(), answers('0.116.0-new')), seen: string[] = [];
    own.client.subscribe(status => { seen.push(status); });
    await vi.waitFor(() => expect(own.client.status).toBe('current'));
    expect(seen).not.toContain('available'); expect(own.worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    own.takeOver(); await own.client.checkForUpdate();
    expect(own.client.status).toBe('current'); expect(own.reload).not.toHaveBeenCalled();
    // A worker of another version is offered, and it is not told to take over.
    const other = await page(new Map(), answers('0.117.0-next'));
    await vi.waitFor(() => expect(other.client.status).toBe('available'));
    expect(other.worker.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    // So is one from before workers could answer.
    const silent = await page(new Map(), answers(null));
    expect(silent.client.status).toBe('checking');
    await vi.advanceTimersByTimeAsync(PWA_BUILD_ANSWER_MS); expect(silent.client.status).toBe('available');
  });

  it('never reloads by itself after "Later", also when the new worker takes over', async () => {
    vi.useFakeTimers();
    const { client, reload, takeOver } = await page(new Map());
    client.applyUpdate(); client.postponeUpdate();
    expect(client.status).toBe('available');
    vi.advanceTimersByTime(PWA_TAKEOVER_PATIENCE_MS * 2); takeOver();
    expect(reload).not.toHaveBeenCalled(); expect(client.status).toBe('available');
    client.applyUpdate(); expect(reload).toHaveBeenCalledOnce();
  });

  it('paints and activates an arriving update while disconnected world readiness blocks normal rendering', async () => {
    const worker = Object.assign(new EventTarget(), { state: 'installing', postMessage: vi.fn() });
    const registration = Object.assign(new EventTarget(), {
      waiting: null as typeof worker | null,
      installing: null as typeof worker | null,
      update: vi.fn(async () => undefined),
    });
    const serviceWorker = Object.assign(new EventTarget(), {
      controller: {}, register: vi.fn(async () => registration),
    });
    const document = Object.assign(new EventTarget(), { visibilityState: 'visible', querySelector: () => null });
    const reload = vi.fn();
    vi.stubEnv('PROD', true);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { serviceWorker });
    vi.stubGlobal('document', document);
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: vi.fn() }));
    vi.stubGlobal('location', { reload });
    const client = new PwaClient();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, {
      applyClientUpdate: () => client.applyUpdate(),
    } as OverworldUiCallbacks);
    const statuses: string[] = [];
    client.subscribe((status) => {
      statuses.push(status);
      ui.setPwaUpdateStatus(status, { width: 360, height: 280 });
    });
    await client.start();
    expect(client.status).toBe('current');

    registration.installing = worker;
    registration.dispatchEvent(new Event('updatefound'));
    registration.waiting = worker;
    worker.state = 'installed';
    worker.dispatchEvent(new Event('statechange'));
    expect(client.status).toBe('available');
    expect(reload).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(client.status).toBe('available');

    expect(worldLoadingStage({
      connected: false, error: 'disconnected', identityReady: true,
      worldReady: true, playerReady: true, profileReady: true,
    }).ready).not.toBe(true);
    const context = { translate: vi.fn(), fillRect: vi.fn() };
    const paint = vi.spyOn(ui, 'drawBlockingOverlay').mockImplementation(() => undefined);
    const cursor = vi.spyOn(ui, 'drawCursorOverlay').mockImplementation(() => undefined);
    const renderer = {
      cssWidth: 740, cssHeight: 580,
      compositeWorld: vi.fn(), beginWorld: vi.fn(),
      beginUi: vi.fn(() => context as unknown as CanvasRenderingContext2D), endUi: vi.fn(),
    };
    const overlay = new WorldUpdateOverlay();
    expect(overlay.draw(renderer, ui, { scale: 2, left: 20, top: 20 }, true)).toBe(true);
    expect(renderer.compositeWorld).toHaveBeenCalledOnce();
    expect(renderer.beginWorld).not.toHaveBeenCalled();
    expect(context.fillRect).not.toHaveBeenCalled();
    expect(renderer.beginUi).toHaveBeenCalledWith(2);
    expect(context.translate).toHaveBeenCalledWith(10, 10);
    expect(paint).toHaveBeenCalledOnce();
    expect(cursor).toHaveBeenCalledOnce();
    expect(renderer.endUi).toHaveBeenCalledOnce();
    const refresh = pwaUpdatePromptLayout(360, 280).refreshButton;
    ui.pointerDown({ x: refresh.x + 4, y: refresh.y + 4 }, 0);
    expect(client.status).toBe('updating');
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled();
    // Remove the old modal from the retained image once the decision changes.
    expect(overlay.draw(renderer, ui, { scale: 2, left: 20, top: 20 }, true)).toBe(true);
    expect(renderer.compositeWorld).toHaveBeenCalledTimes(2);
    expect(overlay.draw(renderer, ui, { scale: 2, left: 20, top: 20 }, true)).toBe(false);
    serviceWorker.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledOnce();
    expect(statuses).toEqual(['unsupported', 'checking', 'current', 'available', 'updating']);
  });
  it('keeps update activation explicit and gives every lifecycle state a concise menu label', () => {
    expect(pwaUpdateLabel('current')).toBe('Check update');
    expect(pwaUpdateLabel('available')).toBe('Update');
    expect(pwaUpdateLabel('updating')).toBe('Updating');
    expect(pwaUpdateLabel('error')).toBe('Retry update');
    expect(pwaUpdateLabel('unsupported')).toBe('Update unavailable');
  });

  it('checks often enough for a long-running installed game session', () => {
    expect(PWA_UPDATE_CHECK_INTERVAL_MS).toBe(5 * 60 * 1_000);
  });

  it('blocks canvas-native gestures without interfering with text editing', () => {
    expect(shouldSuppressGameShellGesture('touchmove', true, false)).toBe(true);
    expect(shouldSuppressGameShellGesture('gesturestart', true, false)).toBe(true);
    expect(shouldSuppressGameShellGesture('wheel', true, false, true)).toBe(true);
    expect(shouldSuppressGameShellGesture('wheel', true, false, false)).toBe(false);
    expect(shouldSuppressGameShellGesture('touchmove', true, true)).toBe(false);
    expect(shouldSuppressGameShellGesture('touchmove', false, false)).toBe(false);
  });
});
