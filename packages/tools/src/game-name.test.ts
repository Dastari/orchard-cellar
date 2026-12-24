import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAME_NAME } from '@orchard/sim/game-name';

const ROOT = join(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
/** Everything a player can come to read: the game, its content, the pages and letters of the sign-in service, the papers. */
const PLACES = ['packages/client', 'packages/engine', 'packages/sim', 'packages/ui', 'packages/world', 'packages/auth', 'packages/assets/content', 'ops', 'scripts', 'README.md', 'CREDITS.md'];
const SKIP = new Set(['node_modules', 'dist', 'generated', 'output']);
const TEXTS = new Set(['.ts', '.mjs', '.js', '.json', '.html', '.css', '.webmanifest', '.svg', '.properties', '.ftl', '.md', '.py', '.sh', '.conf', '.service', '.example']);
/** The only places that may still say the old name: what the game was called before, and the stored welcome it replaces. */
const HISTORY = new Map([['CREDITS.md', 1], ['packages/world/src/chat-policy.ts', 2]]);
const OLD_NAME = /orchard\s*(?:&|&amp;|&#38;|\\u0026|\+|and)\s*cellar/giu;
/** Sentences that used the first half of the old name for the game itself. Orchards with trees are none of them. */
const OLD_WORDS = /[Oo]pening the [Oo]rchard|Welcome to (?:the )?Orchard\b|[Ee]nter the [Oo]rchard|Orchard guide|[Nn]ew [Oo]rchard version|[Tt]end the [Oo]rchard/gu;

const files = (path: string): string[] => extname(path) !== '' && !path.startsWith('packages/') && !path.startsWith('ops') && !path.startsWith('scripts') ? [path]
  : readdirSync(join(ROOT, path), { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? SKIP.has(entry.name) ? [] : files(join(path, entry.name))
    : TEXTS.has(extname(entry.name)) && !/\.test\.ts$/u.test(entry.name) ? [join(path, entry.name)] : []);

describe('the name of the game', () => {
  it('is the new one wherever a player can read it', () => {
    const found = PLACES.flatMap(files).flatMap(file => {
      const text = read(file), old = [...text.matchAll(OLD_NAME), ...text.matchAll(OLD_WORDS)].map(([words]) => `${relative(ROOT, join(ROOT, file))}: ${words}`);
      return old.length > (HISTORY.get(file) ?? 0) ? old : [];
    });
    // Code takes the name from `GAME_NAME` (@orchard/sim/game-name).
    expect(found).toEqual([]);
  });

  it('stands in the files that cannot read the constant', () => {
    const page = read('packages/client/index.html'), card = JSON.parse(read('packages/client/public/manifest.webmanifest')) as Record<string, unknown>;
    expect(page).toContain(`<title>${GAME_NAME}</title>`);
    expect(page).toContain(`<meta name="apple-mobile-web-app-title" content="${GAME_NAME}" />`);
    expect(page).toContain(`<canvas id="game" width="480" height="270" aria-label="${GAME_NAME}"`);
    expect(card).toMatchObject({ name: GAME_NAME, short_name: GAME_NAME });
    expect(JSON.parse(read('ops/orchard-auth/realm/orchard-realm.json'))).toMatchObject({ realm: 'orchard', displayName: GAME_NAME });
    for (const file of ['ops/orchard-auth/.env.example', 'ops/orchard-auth/bin/prepare-service.sh']) expect(read(file)).toContain(`SMTP_FROM_DISPLAY_NAME="${GAME_NAME}"`);
    expect(read('ops/orchard-auth/themes/orchard/email/html/template.ftl')).toContain(`alt="${GAME_NAME}"`);
    const subjects = read('ops/orchard-auth/themes/orchard/email/messages/messages_en.properties').split('\n').filter(line => /^\w+Subject=/u.test(line));
    expect(subjects.length).toBeGreaterThan(5);
    for (const subject of subjects) expect(subject).toContain(GAME_NAME);
  });

  it('comes to the running account server by a script that saves first, can go back and leaves the mail password alone', () => {
    const script = read('ops/orchard-auth/bin/new-name.sh'), at = (words: string): number => { expect(script).toContain(words); return script.indexOf(words); };
    expect(at('if $DRY_RUN')).toBeLessThan(at('say "Saved: ')); expect(at('say "Saved: ')).toBeLessThan(at('write_names "$wanted"')); expect(at('only_the_names_changed\nsay')).toBeLessThan(at('install_theme "$theme"'));
    at('--undo'); at("name.startsWith('webAuthnPolicy')"); at('smtpServer: { ...realm.smtpServer, fromDisplayName: names.sender }');
    expect(script).not.toMatch(/--password\b(?!-file)|source [^\n]*\.env|set -x/u);
  });

  it('leaves the technical names alone, which players would lose something by', () => {
    const realm = JSON.parse(read('ops/orchard-auth/realm/orchard-realm.json')) as { clients: readonly { clientId: string }[] };
    expect(realm.clients.map(({ clientId }) => clientId)).toEqual(expect.arrayContaining(['orchard-web', 'orchard-studio']));
    expect(read('packages/auth/src/oidc.ts')).toContain("'https://auth.orchard.dastari.net/realms/orchard'");
    expect(read('packages/client/src/overworld-main.ts')).toContain("'orchard-cellar-world'");
  });
});
