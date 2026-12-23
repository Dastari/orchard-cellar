import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { campTestStage } from '../../ui/src/kit/lab/testing/camp.js';
import { AccountDesk, type AccountDeskHost } from './account-desk.js';
import { LOCAL_PROFILES_KEY, readLocalProfiles } from './account-profile.js';

async function page(options: Partial<AccountDeskHost> = {}, signedIn: string | null = null, problem: string | null = null, names: readonly string[] = []) {
  const values = new Map(names.length > 0 ? [[LOCAL_PROFILES_KEY, JSON.stringify({ names, lastUsed: names[0] })]] : []);
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const { stage } = await campTestStage({ width: 1280, height: 720 });
  const host = { configured: true, localProfiles: false, storage, signIn: vi.fn<AccountDeskHost['signIn']>(async () => undefined), signOut: vi.fn(), enter: vi.fn<AccountDeskHost['enter']>(async () => undefined), changed: () => stage.refresh(), version: 'Version 1', ...options };
  const desk = new AccountDesk(host, signedIn === null ? null : { displayName: signedIn }, problem);
  stage.show(back => desk.screen(back));
  const has = (id: string) => stage.host.controls().find(part => part.id === id);
  return { desk, host, stage, has, storage, press: (id: string) => stage.host.press(id), key: (key: string) => stage.host.key({ key }), type: (text: string) => { for (const letter of text) stage.host.root.text(letter); }, settle: () => new Promise(resolve => setTimeout(resolve, 0)) };
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('the first screen', () => {
  it.each([['go', 'login'], ['register', 'register'], ['recover', 'recover']] as const)('opens the account page once for %s', async (id, intent) => {
    const at = await page(); at.press(id); at.press(id); at.key('Enter');
    expect(at.host.signIn).toHaveBeenCalledExactlyOnceWith(intent); expect(at.desk.waiting).toBe(true);
    at.stage.dispose();
  });
  it('says what went wrong and lets the player try again', async () => {
    const signIn = vi.fn<AccountDeskHost['signIn']>().mockRejectedValueOnce(new Error('Provider unavailable')).mockResolvedValue(undefined), at = await page({ signIn });
    at.press('recover'); await at.settle(); expect(at.desk.waiting).toBe(false); expect(at.has('recover')?.disabled).toBe(false);
    at.press('recover'); expect(signIn).toHaveBeenCalledTimes(2);
    at.stage.dispose();
  });
  it('says so and can be pressed again when the characters cannot be shown', async () => {
    const enter = vi.fn<AccountDeskHost['enter']>().mockRejectedValueOnce(new Error('chunk')).mockResolvedValue(undefined), at = await page({ enter }, 'wren_player');
    at.key('Enter'); await at.settle(); expect(at.desk.waiting).toBe(false);
    at.key('Enter'); await at.settle(); expect(enter).toHaveBeenCalledTimes(2); expect(at.desk.waiting).toBe(true);
    at.stage.dispose();
  });
  it('goes on to the characters with one press, or signs out', async () => {
    const at = await page({}, 'wren_player'); at.key('Enter'); at.press('out');
    expect(at.host.enter).toHaveBeenCalledExactlyOnceWith(null); expect(at.host.signOut).not.toHaveBeenCalled();
    const other = await page({}, 'wren_player'); other.press('out'); other.key('Enter');
    expect(other.host.signOut).toHaveBeenCalledOnce(); expect(other.host.enter).not.toHaveBeenCalled();
    at.stage.dispose(); other.stage.dispose();
  });
  it('keeps local profiles to builds that allow them', async () => {
    const at = await page(); expect(at.has('local')).toBeUndefined(); at.stage.dispose();
    const both = await page({ localProfiles: true }); both.press('local'); expect(both.has('name')).toBeDefined();
    both.press('local'); expect(both.has('register')).toBeDefined(); both.stage.dispose();
  });
  it('makes a local profile from a good name, and remembers it', async () => {
    const at = await page({ configured: false, localProfiles: true });
    at.type('!'); at.key('Enter'); expect(at.host.enter).not.toHaveBeenCalled();
    at.key('Backspace'); at.type('Mara'); at.key('Enter');
    expect(at.host.enter).toHaveBeenCalledExactlyOnceWith('Mara'); expect(readLocalProfiles(at.storage).lastUsed).toBe('Mara');
    at.stage.dispose();
  });
  it('chooses a profile with the arrow keys and drops what was written with Escape', async () => {
    const at = await page({ configured: false, localProfiles: true }, null, null, ['Mara', 'Tobias']);
    at.key('ArrowDown'); at.key('Enter'); expect(at.host.enter).toHaveBeenCalledExactlyOnceWith('Tobias'); at.stage.dispose();
    const other = await page({ configured: false, localProfiles: true }, null, null, ['Mara', 'Tobias']);
    other.desk.name.setValue('Nobody'); other.stage.refresh(); other.key('Escape'); expect(other.desk.name.snapshot().value).toBe('');
    other.key('Enter'); expect(other.host.enter).toHaveBeenCalledExactlyOnceWith('Mara'); other.stage.dispose();
  });
  it('spends the sign-in code before anything is fetched, and takes it out of the address first (BUG-087)', () => {
    const source = readFileSync(new URL('./account-main.ts', import.meta.url), 'utf8'), at = (text: string) => { const index = source.indexOf(text); expect(index, text).toBeGreaterThan(-1); return index; };
    expect(at("history.replaceState(null, '', '/')")).toBeLessThan(at('completeOidcCallback(initialSearch)'));
    expect(at('completeOidcCallback(initialSearch)')).toBeLessThan(at('await endOidcSession()'));
    expect(at('completeOidcCallback(initialSearch)')).toBeLessThan(at('await openCamp()'));
    expect(source.match(/completeOidcCallback\(/gu)).toHaveLength(1);
  });
});
