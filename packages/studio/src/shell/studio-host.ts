import type { StudioShellController } from './controller.js';

/** Where the map editor of before stays until its last pages have moved: people and living things, names of places, single edge pieces. */
export const STUDIO_OLD_MAP_PATH = '/build/map/old';
/** Where the item editor of before stays: every single fact, machines, shops, and what happens when a thing is used. */
export const STUDIO_OLD_ITEMS_PATH = '/author/items/old';
/** Where the people editor of before stays: health, orders for the village, recipes in exchange, what somebody can cross. */
export const STUDIO_OLD_PEOPLE_PATH = '/author/npcs/old';
/** The pages of the new frame, with the address of the tool whose rights they need. Every other address belongs to a tool that still stands in the old one. */
const FRAME_PATHS: Readonly<Record<string, string>> = { '/': '/build/map', '/build/map': '/build/map', '/author/items': '/author/items', '/author/dialogue': '/author/dialogue', '/author/npcs': '/author/npcs', '/author/quests': '/author/quests', '/author/names': '/author/npcs', '/author/rules': '/author/world-tables', '/author/rooms': '/author/npcs' };
/** Tools of before beside a page that replaces them, and the address the old shell knows them by. */
const OLD_PATHS: Readonly<Record<string, string>> = { [STUDIO_OLD_MAP_PATH]: '/build/map', [STUDIO_OLD_ITEMS_PATH]: '/author/items', [STUDIO_OLD_PEOPLE_PATH]: '/author/npcs' };

/** How the old shell is told apart from the page around it. */
export interface StudioShellPlace {
  /** The route of the old shell for an address, and the address for a route: what the new frame has taken over lives beside it. */
  readonly routeOf: (path: string) => string; readonly addressOf: (route: string) => string;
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
  #known(path: string): string { return path in FRAME_PATHS || path in OLD_PATHS || this.controller.tools.tools().some(({ routes }) => routes.includes(path)) ? path : '/'; }
  #show(asked: string): void {
    const path = this.#known(asked), turn = ++this.#turn; if (path !== asked) this.page.replace(path);
    if (path in FRAME_PATHS) {
      this.#shell?.dispose(); this.#shell = null; this.#shown = 'frame'; this.controller.navigate(FRAME_PATHS[path]!);
      if (this.#frame) { this.#frame.wake(path); return; }
      void this.parts.frame().then(frame => { this.#frame ??= frame; if (turn === this.#turn) this.#frame.wake(path); }, () => { if (turn === this.#turn) this.open(STUDIO_OLD_MAP_PATH); });
      return;
    }
    this.#frame?.sleep(path === STUDIO_OLD_MAP_PATH);
    // The shell follows its own addresses; it only has to be there.
    if (this.#shell) { this.#shown = 'shell'; return; }
    this.#shell = this.parts.shell({ routeOf: path => path === '/' ? '/build/map' : OLD_PATHS[path] ?? path, addressOf: route => Object.keys(OLD_PATHS).find(old => OLD_PATHS[old] === route) ?? route, leave: next => { if (!(next in FRAME_PATHS)) return false; this.page.later(() => { this.open(next); }); return true; } });
    this.#shown = 'shell'; this.#shell.mount();
  }
}
