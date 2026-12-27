import { GAME_NAME } from '@orchard/sim/game-name';
import type { PwaUpdateStatus } from '@orchard/ui/pwa-update';

export { pwaUpdateLabel, type PwaUpdateStatus } from '@orchard/ui/pwa-update';

export const PWA_UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1_000;
/** How long "Load it" waits for the new worker before the page reloads without it. */
export const PWA_TAKEOVER_PATIENCE_MS = 4_000;
/** How long a waiting worker may take to say which version it belongs to. Workers from before 0.116 never answer. */
export const PWA_BUILD_ANSWER_MS = 1_500;
const PWA_LOADED_KEY = 'orchard-pwa-loaded-without-worker';
const PWA_HISTORY_GUARD_KEY = '__orchardPwaHistoryGuard';

export function isStandaloneWebApp(): boolean {
  const iosNavigator = navigator as Navigator & { readonly standalone?: boolean };
  return iosNavigator.standalone === true
    || matchMedia('(display-mode: standalone)').matches
    || matchMedia('(display-mode: fullscreen)').matches;
}

function editableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || (target instanceof HTMLElement && target.isContentEditable);
}

export function shouldSuppressGameShellGesture(
  kind: 'touchmove' | 'gesturestart' | 'gesturechange' | 'wheel',
  cancelable: boolean,
  editing: boolean,
  ctrlKey = false,
): boolean {
  if (!cancelable || editing) return false;
  return kind !== 'wheel' || ctrlKey;
}

/**
 * Prevents document scrolling, pull-to-refresh, pinch zoom, and trackpad zoom
 * from stealing a full-screen game gesture. Hidden native text fields retain
 * normal editing behaviour for chat, filters, clipboard, and IME input.
 */
export function installGameShellGestureGuards(shell: HTMLElement): () => void {
  const suppress = (event: Event): void => {
    const kind = event.type as 'touchmove' | 'gesturestart' | 'gesturechange' | 'wheel';
    const ctrlKey = event instanceof WheelEvent && event.ctrlKey;
    if (shouldSuppressGameShellGesture(kind, event.cancelable, editableTarget(event.target), ctrlKey)) {
      event.preventDefault();
    }
  };
  shell.addEventListener('touchmove', suppress, { passive: false });
  shell.addEventListener('gesturestart', suppress, { passive: false });
  shell.addEventListener('gesturechange', suppress, { passive: false });
  shell.addEventListener('wheel', suppress, { passive: false, capture: true });
  return () => {
    shell.removeEventListener('touchmove', suppress);
    shell.removeEventListener('gesturestart', suppress);
    shell.removeEventListener('gesturechange', suppress);
    shell.removeEventListener('wheel', suppress, { capture: true });
  };
}

/** Installed game windows have no useful document history. Keep edge swipes
 * and Android's browser Back action inside the game, where Escape/Menu owns
 * navigation instead. Normal browser tabs retain ordinary history behaviour. */
export function installStandaloneHistoryGuard(): () => void {
  if (!isStandaloneWebApp()) return () => undefined;
  const original = history.state !== null && typeof history.state === 'object'
    ? history.state as Record<string, unknown> : {};
  history.replaceState({ ...original, [PWA_HISTORY_GUARD_KEY]: 'base' }, '', location.href);
  history.pushState({ ...original, [PWA_HISTORY_GUARD_KEY]: 'top' }, '', location.href);
  const restoreTop = (event: PopStateEvent): void => {
    const state = event.state as Record<string, unknown> | null;
    if (state?.[PWA_HISTORY_GUARD_KEY] === 'base') history.forward();
  };
  window.addEventListener('popstate', restoreTop);
  return () => window.removeEventListener('popstate', restoreTop);
}

function leaveLoadedMark(): void {
  try { sessionStorage.setItem(PWA_LOADED_KEY, '1'); } catch { /* Without storage the notice may show once more. */ }
}

function takeLoadedMark(): boolean {
  try {
    const marked = sessionStorage.getItem(PWA_LOADED_KEY) !== null;
    sessionStorage.removeItem(PWA_LOADED_KEY);
    return marked;
  } catch { return false; }
}

/** Which version a worker belongs to, or null when it does not say. */
function buildOf(worker: ServiceWorker): Promise<string | null> {
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    const done = (build: string | null): void => { clearTimeout(patience); port1.close(); resolve(build); };
    const patience = setTimeout(() => done(null), PWA_BUILD_ANSWER_MS);
    port1.onmessage = (event: MessageEvent<unknown>) => done(typeof event.data === 'string' ? event.data : null);
    try { worker.postMessage({ type: 'BUILD' }, [port2]); } catch { done(null); }
  });
}

/** Owns the service-worker update handshake. A downloaded worker remains in
 * the browser's waiting state until the player explicitly presses UPDATE, so
 * a live session is never replaced halfway through an action. */
export class PwaClient {
  private registration: ServiceWorkerRegistration | null = null;
  private listeners = new Set<(status: PwaUpdateStatus) => void>();
  private updateStatus: PwaUpdateStatus = 'unsupported';
  private reloadForUpdate = false;
  private patience: ReturnType<typeof setTimeout> | undefined;
  /** The worker of the version this page already shows. It may still wait for the old one to finish. */
  private ownWorker: ServiceWorker | null = null;
  /** Workers that said they belong to another version, or did not answer. */
  private readonly otherWorkers = new WeakSet<ServiceWorker>();
  private asking: ServiceWorker | null = null;
  private activatedUpdate = false;
  private starting: Promise<void> | null = null;
  private resumeListenersInstalled = false;

  get status(): PwaUpdateStatus { return this.updateStatus; }

  subscribe(listener: (status: PwaUpdateStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.updateStatus);
    return () => this.listeners.delete(listener);
  }

  async start(): Promise<void> {
    if (this.starting !== null) return this.starting;
    if (this.registration !== null) return;
    if (!import.meta.env.PROD || !isSecureContext || !('serviceWorker' in navigator)) return;
    if (!this.resumeListenersInstalled) {
      this.resumeListenersInstalled = true;
      window.setInterval(() => void this.checkForUpdate(), PWA_UPDATE_CHECK_INTERVAL_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.checkForUpdate();
      });
      window.addEventListener('online', () => void this.checkForUpdate());
      window.addEventListener('pageshow', () => void this.checkForUpdate());
    }
    this.starting = this.register().finally(() => { this.starting = null; });
    return this.starting;
  }

  private async register(): Promise<void> {
    this.setStatus('checking');
    try {
      const registration = await navigator.serviceWorker.register('/service-worker.js', {
        scope: '/',
        updateViaCache: 'none',
      });
      // A browser that blocks workers may answer with nothing: this throws, and nothing is kept to ask later.
      this.observeRegistration(registration);
      this.registration = registration;
      const controllerAtStart = navigator.serviceWorker.controller;
      if (takeLoadedMark() && registration.waiting !== null) this.adopt(registration.waiting);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (this.reloadForUpdate) {
          this.forgetReload();
          location.reload();
          return;
        }
        if (this.ownWorker !== null && navigator.serviceWorker.controller === this.ownWorker) {
          this.refreshStatus();
          return;
        }
        // Another open window of the game may have activated the worker. Do not
        // reload this live session without consent; offer the same refresh UI.
        if (controllerAtStart !== null) {
          this.activatedUpdate = true;
          this.setStatus('available');
        }
      });
      this.refreshStatus();
    } catch {
      this.setStatus('error');
    }
  }

  async checkForUpdate(): Promise<void> {
    if (this.registration === null) {
      await this.start();
      return;
    }
    if (this.updateStatus === 'updating') return;
    if (this.activatedUpdate || (this.registration.waiting !== null && this.registration.waiting !== this.ownWorker)) {
      this.refreshStatus();
      return;
    }
    this.setStatus('checking');
    try {
      await this.registration.update();
      this.refreshStatus();
    } catch {
      this.setStatus('error');
    }
  }

  applyUpdate(): void {
    if (this.activatedUpdate) {
      location.reload();
      return;
    }
    const worker = this.registration?.waiting;
    if (worker === null || worker === undefined) {
      void this.checkForUpdate();
      return;
    }
    this.reloadForUpdate = true;
    this.setStatus('updating');
    worker.postMessage({ type: 'SKIP_WAITING' });
    // The browser holds the new worker back while the old one still has a request open, up to five minutes.
    // The page itself comes from the network first, so a reload shows the new version without it.
    clearTimeout(this.patience);
    this.patience = setTimeout(() => {
      if (!this.reloadForUpdate) return;
      this.forgetReload();
      leaveLoadedMark();
      location.reload();
    }, PWA_TAKEOVER_PATIENCE_MS);
  }

  /** "Later": the new version stays on offer, and nothing reloads by itself. */
  postponeUpdate(): void {
    if (!this.reloadForUpdate) return;
    this.forgetReload();
    this.setStatus('available');
  }

  private forgetReload(): void {
    this.reloadForUpdate = false;
    clearTimeout(this.patience);
    this.patience = undefined;
  }

  private observeRegistration(registration: ServiceWorkerRegistration): void {
    const observeWorker = (worker: ServiceWorker | null): void => {
      if (worker === null) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed') this.refreshStatus();
        else if (worker.state === 'redundant') this.setStatus('error');
      });
    };
    observeWorker(registration.installing);
    registration.addEventListener('updatefound', () => observeWorker(registration.installing));
  }

  private refreshStatus(): void {
    if (this.activatedUpdate) {
      this.setStatus('available');
      return;
    }
    const waiting = this.registration?.waiting ?? null, { controller } = navigator.serviceWorker;
    // The first worker of all takes charge at once and for a moment is still listed as waiting: it is no update to itself.
    if (waiting !== null && controller !== null && controller !== waiting && waiting !== this.ownWorker) {
      this.offer(waiting);
      return;
    }
    this.setStatus('current');
  }

  /** The page comes from the network first, so it can already be the new version while the new worker still waits. */
  private offer(waiting: ServiceWorker): void {
    const own: unknown = import.meta.env.VITE_PWA_BUILD_ID;
    if (typeof own !== 'string' || this.otherWorkers.has(waiting)) {
      this.setStatus('available');
      return;
    }
    if (this.asking === waiting) return;
    this.asking = waiting;
    void buildOf(waiting).then(build => {
      if (this.asking === waiting) this.asking = null;
      if (build === own) this.adopt(waiting); else this.otherWorkers.add(waiting);
      if (this.updateStatus !== 'updating') this.refreshStatus();
    });
  }

  /** This worker belongs to the version the page already shows: it takes over without a word. */
  private adopt(worker: ServiceWorker): void {
    this.ownWorker = worker;
    worker.postMessage({ type: 'SKIP_WAITING' });
  }

  private setStatus(status: PwaUpdateStatus): void {
    if (status === this.updateStatus) return;
    this.updateStatus = status;
    const announcement = document.querySelector<HTMLElement>('#pwa-update-status');
    if (announcement !== null) announcement.textContent = status === 'available'
      ? `A new version of ${GAME_NAME} is ready. Refresh now or continue this session.`
      : status === 'updating' ? `Updating ${GAME_NAME}.` : '';
    for (const listener of this.listeners) listener(status);
  }
}

export const pwaClient = new PwaClient();
