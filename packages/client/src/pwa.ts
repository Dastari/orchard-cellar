import { GAME_NAME } from '@orchard/sim/game-name';
import type { PwaUpdateStatus } from '@orchard/ui/pwa-update';

export { pwaUpdateLabel, type PwaUpdateStatus } from '@orchard/ui/pwa-update';

export const PWA_UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1_000;
/** How long "Load it" waits for the new worker before the page reloads without it. */
export const PWA_TAKEOVER_PATIENCE_MS = 4_000;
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
      if (takeLoadedMark() && registration.waiting !== null) {
        this.ownWorker = registration.waiting;
        this.ownWorker.postMessage({ type: 'SKIP_WAITING' });
      }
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
      this.setStatus('available');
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
      this.setStatus('available');
      return;
    }
    this.setStatus('current');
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
