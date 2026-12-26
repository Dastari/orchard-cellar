/** Where the page keeps the names of the files with the code of the world (see `worldCode` in the Vite config). */
export const WORLD_CODE = 'world-code';

interface Page {
  querySelector(selector: string): { getAttribute(name: string): string | null } | null;
  createElement(tag: 'link'): HTMLLinkElement;
  readonly head: { append(link: HTMLLinkElement): void };
}

/**
 * Fetches the code of the world while the player is still choosing at the fire. It does not run before Play, and it goes
 * behind everything the camp asks for. Whoever presses Play sooner shares the request that is on its way. The art the game
 * opens with needs nothing here: it comes with the item slots of the camp.
 */
export function fetchWorldCode(page: Page = document): void {
  for (const href of page.querySelector(`meta[name="${WORLD_CODE}"]`)?.getAttribute('content')?.split(' ') ?? []) {
    const link = page.createElement('link');
    link.rel = 'modulepreload'; link.crossOrigin = ''; link.setAttribute('fetchpriority', 'low'); link.href = href;
    page.head.append(link);
  }
}
