import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fetchWorldCode, WORLD_CODE } from './fetch-ahead.js';

function page(content: string | null) {
  const links: Record<string, string>[] = [];
  return { links, querySelector: (selector: string) => selector === `meta[name="${WORLD_CODE}"]` && content !== null ? { getAttribute: () => content } : null,
    createElement: () => ({ setAttribute(this: Record<string, string>, name: string, value: string) { this[name] = value; } }) as unknown as HTMLLinkElement,
    head: { append(link: HTMLLinkElement) { const { rel, href, crossOrigin, fetchpriority } = link as unknown as Record<string, string>; links.push({ rel: rel!, href: href!, crossOrigin: crossOrigin!, fetchpriority: fetchpriority! }); } } };
}

describe('the code of the world', () => {
  it('is fetched behind everything else, each file the page names once', () => {
    const tab = page('/assets/overworld-main-1.js /assets/game-ui-2.js');
    fetchWorldCode(tab);
    expect(tab.links).toEqual(['/assets/overworld-main-1.js', '/assets/game-ui-2.js'].map(href => ({ rel: 'modulepreload', href, crossOrigin: '', fetchpriority: 'low' })));
  });
  it('comes by itself after Play in a page that names none, as while developing', () => {
    const tab = page(null);
    expect(() => fetchWorldCode(tab)).not.toThrow();
    expect(tab.links).toEqual([]);
  });
  it('waits until the pictures of the camp are there, and is fetched when one of them fails too', () => {
    const camp = readFileSync(new URL('./camp-main.ts', import.meta.url), 'utf8');
    expect(camp).toMatch(/low: true \}\)\)\n.*\n\s+\.then\(\(\) => fetchWorldCode\(\), \(\) => fetchWorldCode\(\)\);/u);
  });
});
