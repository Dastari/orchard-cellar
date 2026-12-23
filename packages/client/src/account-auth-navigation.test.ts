import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');
const main = read('./main.ts'), accountMain = read('./account-main.ts'), start = read('./sign-in-start.ts');

describe('account authentication navigation', () => {
  it('signs in on the card, and keeps the full page for a browser that shows no form there', () => {
    expect(accountMain).toContain('signInAtCamp({ trouble: error !== null })');
    expect(start).toContain("leave: () => { void beginOidcLogin('login')");
  });
  it('never opens a window of its own, so managed previews are not stranded in a popup', () => {
    for (const source of [main, accountMain, start]) expect(source).not.toContain('beginOidcPopupLogin');
  });
  it('throws away an answer this tab never asked for before anything reads the address (BUG-143)', () => {
    const away = main.indexOf('answered() && !oidcCallbackIsOurs()'); expect(away).toBeGreaterThan(0);
    expect(main.indexOf('new URLSearchParams(location.search);')).toBeGreaterThan(away); expect(main.indexOf('const oidcCallback = hasOidcCallback()')).toBeGreaterThan(away);
  });
});
