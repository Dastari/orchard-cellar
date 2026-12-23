import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ops = new URL('../../../ops/orchard-auth/', import.meta.url), read = (path: string): string => readFileSync(new URL(path, ops), 'utf8');
const login = 'themes/orchard/login/', properties = read(`${login}theme.properties`), setting = (name: string): string => new RegExp(`^${name}=(.*)$`, 'mu').exec(properties)?.[1] ?? '';
const script = read(`${login}resources/${setting('scripts')}`), css = read(`${login}resources/${setting('styles')}`);
const frame = readFileSync(new URL('../../auth/src/oidc-frame.ts', import.meta.url), 'utf8');

describe('the account server\'s login theme', () => {
  it('names files that exist, and copies no page of the account server', () => {
    expect(setting('parent')).toBe('base');
    for (const file of [...setting('styles').split(' '), ...setting('scripts').split(' ')]) { expect(file).toMatch(/-\d+\.(css|js)$/u); expect(existsSync(new URL(`${login}resources/${file}`, ops))).toBe(true); }
    expect(existsSync(new URL(`${login}login.ftl`, ops))).toBe(false); expect(setting('meta')).toContain('https://orchard.dastari.net');
  });
  it('gives its classes a look', () => {
    const classes = new Set([...properties.matchAll(/^kc\w+=(.*)$/gmu)].flatMap(found => found[1]!.split(' ')));
    for (const own of ['kit-main', 'kit-foot', 'kit-back', 'kit-other', 'kit-says', 'kit-two']) { expect(script).toContain(own); classes.add(own); }
    classes.delete('kit-help'); for (const name of classes) expect(css, name).toMatch(new RegExp(`\\.${name}(?![\\w-])`, 'u'));
  });
  it('talks to the game around it only, in words both sides know, and never of what is typed', () => {
    for (const word of ['page', 'busy', 'again', 'escape']) { expect(script).toContain(`tell('${word}'`); expect(frame).toContain(`'${word}'`); }
    for (const word of ['write', 'room']) { expect(script).toContain(`'orchard:sign-in:${word}'`); expect(frame).toContain(`\${OIDC_FORM_MESSAGE}${word}`); }
    expect(script.match(/postMessage\(/gu)).toHaveLength(1); expect(script).toContain("}, more), game)"); expect(script).toContain('event.source !== window.parent || event.origin !== game');
    expect(script).not.toMatch(/eval\(|new Function|importScripts|https?:\/\//u);
    const told = script.slice(script.indexOf('var report = function'), script.indexOf('report();')); expect(told).not.toContain('.value');
  });
  it('leaves the fields to password managers: it only names those the account server has not named, and never a password', () => {
    expect(script).toContain("!field.getAttribute('autocomplete')"); expect(script).not.toMatch(/autocomplete[^\n]*(password|off)/iu);
  });
});

describe('the scripts for the live account server', () => {
  const apply = read('bin/camp-sign-in-apply.sh'), undo = read('bin/camp-sign-in-undo.sh'), shared = read('bin/camp-sign-in-lib.sh'), all = apply + undo + shared;
  const realm = JSON.parse(read('realm/orchard-realm.json')) as { readonly [name: string]: unknown; readonly browserSecurityHeaders: Readonly<Record<string, string>>; readonly clients: readonly { readonly clientId: string; readonly redirectUris: readonly string[] }[] };
  it('change five settings and nothing else, and the reference realm says the same', () => {
    expect(shared.match(/^ {2}(\w+|'browserSecurityHeaders\.\w+'): (?:realm|headers)\./gmu)).toHaveLength(5);
    expect(realm).toMatchObject({ rememberMe: true, ssoSessionIdleTimeoutRememberMe: 30 * 86_400, ssoSessionMaxLifespanRememberMe: 30 * 86_400, ssoSessionIdleTimeout: 1800, ssoSessionMaxLifespan: 28_800 });
    expect(realm.browserSecurityHeaders).toMatchObject({ xFrameOptions: '', contentSecurityPolicy: 'frame-src \'self\'; frame-ancestors https://orchard.dastari.net; object-src \'none\';' });
    expect(realm.clients.find(client => client.clientId === 'orchard-web')?.redirectUris).toEqual(['https://orchard.dastari.net/']);
  });
  it('save first, have a dry run that stops before any change, and clean up on every way out', () => {
    const dry = apply.indexOf('if $DRY_RUN'), saved = apply.indexOf("say \"Saved: "), written = apply.indexOf('write_settings "$WORK/wanted.json"'), installed = apply.indexOf('install_theme "$NEW_THEME"');
    expect(dry).toBeGreaterThan(0); expect(saved).toBeGreaterThan(dry); expect(written).toBeGreaterThan(saved); expect(installed).toBeGreaterThan(written);
    for (const change of ['write_settings "$saved', 'install_theme "$saved']) expect(undo.indexOf(change)).toBeGreaterThan(undo.indexOf('if $DRY_RUN'));
    expect(shared).toContain('trap cleanup EXIT');
  });
  it('never put a password on a command line, nor print one', () => {
    expect(all).not.toMatch(/--password\b(?!-file)/u); expect(all).not.toMatch(/(echo|say) [^\n]*\$password/u); expect(all).not.toMatch(/source [^\n]*\.env/u); expect(all).not.toMatch(/set -x/u);
  });
});
