import type { StudioShellController } from './controller.js';

/** Where the map editor of before stays until its last pages have moved: people and living things, names of places, single edge pieces. */
export const STUDIO_OLD_MAP_PATH = '/build/map/old';
/** The pages of the new frame. Every other address belongs to a tool that still stands in the old one. */
const FRAME_PATHS: readonly string[] = ['/', '/build/map'];

/** How the old shell is told apart from the page around it. */
export interface StudioShellPlace {
  /** The address under which the old map editor is shown. */
  readonly oldMapPath: string;
  /** Asked before the shell goes somewhere: true when somebody else takes it from there. */
  readonly leave: (path: string) => boolean;
}
export interface StudioFrameLike { wake(path: string): void; sleep(forOldMap: boolean): void; render(): void }
export interface StudioShellLike { mount(): void; dispose(): void; render(): void }
interface Page { readonly pathname: () => string; readonly push: (path: string) => void; readonly replace: (path: string) => void; readonly onBack: (back: () => void) => void; /** After the press that asked for it has ended. */ readonly later: (act: () => void) => void }
const browser: Page = {
  pathname: () => location.pathname, push: path => { history.pushState(null, '', path); }, replace: path => { history.replaceState(null, '', path); },
  onBack: back => { window.addEventListener('popstate', back); }, later: act => { queueMicrotask(act); },
};

/** One page, two frames: the new one with the map, and the old one with the tools that have not moved yet. Going from one to the other
 * keeps the connection; only one of them holds the canvas. */
export class StudioHost {
  #frame: StudioFrameLike | null = null; #shell: StudioShellLike | null = null; #shown: 'frame' | 'shell' | null = null; #turn = 0;

  constructor(readonly controller: StudioShellController, readonly parts: { readonly frame: () => Promise<StudioFrameLike>; readonly shell: (place: StudioShellPlace) => StudioShellLike }, readonly page: Page = browser) {}

  mount(): void { this.page.onBack(() => { this.#show(this.page.pathname()); }); this.#show(this.page.pathname()); }
  /** Somebody who may not see the map starts with the first tool they may use. */
  #home(): string { const { controller } = this, session = controller.session.snapshot(); if (session.phase !== 'connected' || controller.tools.resolve('/build/map', session.role) !== null) return '/'; return controller.tools.routes(session.role)[0]?.path ?? '/'; }
  render(): void { if (this.#shown === 'frame' && this.#home() !== '/') { this.open(this.#home()); return; } if (this.#shown === 'frame') this.#frame?.render(); else this.#shell?.render(); }
  /** Goes to a page of Studio. */
  open(path: string): void { if (path !== this.page.pathname()) this.page.push(path); this.#show(path); }

  /** An address that no tool has, or one of a page that is gone, is the start page. */
  #known(path: string): string { return FRAME_PATHS.includes(path) || path === STUDIO_OLD_MAP_PATH || this.controller.tools.tools().some(({ routes }) => routes.includes(path)) ? path : '/'; }
  #show(asked: string): void {
    const path = this.#known(asked), turn = ++this.#turn; if (path !== asked) this.page.replace(path);
    if (FRAME_PATHS.includes(path)) {
      this.#shell?.dispose(); this.#shell = null; this.#shown = 'frame'; this.controller.navigate('/build/map');
      if (this.#frame) { this.#frame.wake(path); return; }
      void this.parts.frame().then(frame => { this.#frame ??= frame; if (turn === this.#turn) this.#frame.wake(path); }, () => { if (turn === this.#turn) this.open(STUDIO_OLD_MAP_PATH); });
      return;
    }
    this.#frame?.sleep(path === STUDIO_OLD_MAP_PATH);
    // The shell follows its own addresses; it only has to be there.
    if (this.#shell) { this.#shown = 'shell'; return; }
    this.#shell = this.parts.shell({ oldMapPath: STUDIO_OLD_MAP_PATH, leave: next => { if (!FRAME_PATHS.includes(next)) return false; this.page.later(() => { this.open(next); }); return true; } });
    this.#shown = 'shell'; this.#shell.mount();
  }
}
