import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';
import { bootstrapContentDefinitions } from '@orchard/sim';

const PACKAGES = new URL('../../', import.meta.url).pathname;
/** The game itself. Demonstrations, art labels and tools for authors may show whoever they like. */
const GAME = ['client', 'engine', 'sim', 'ui', 'world'];
const NOT_READ = /\.(?:test|fixture)\.ts$|\.generated\.ts$|\/lab\/|\/kit\/components\/game-surface\.ts$|\/generated-field-schemas\.ts$/u;
const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => entry.isDirectory()
  ? files(join(folder, entry.name)) : entry.name.endsWith('.ts') ? [join(folder, entry.name)] : []);
/** Texts between quotes; a comment is taken first, so that it is not read as a text. */
const TEXTS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/gu;

it('no text of the program spells the name of a person', () => {
  const names = bootstrapContentDefinitions().flatMap((entry) => entry.kind === 'npc' && entry.mount === undefined && entry.retired !== true ? [entry.displayName] : []);
  expect(names.length).toBeGreaterThan(5);
  const spelled = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${names.join('|')})(?![\\p{L}\\p{N}_])`, 'u');
  const found = GAME.flatMap((name) => files(join(PACKAGES, name, 'src'))).filter((file) => !NOT_READ.test(file)).flatMap((file) => [...readFileSync(file, 'utf8').matchAll(TEXTS)]
    .filter(([text]) => !text.startsWith('/') && spelled.test(text)).map(([text]) => `${relative(PACKAGES, file)}: ${text}`));
  // The person may get another name in Studio. Write `{first:npc:…}` and fill it in with `fillNames(text, registry.definitions)`.
  // A thing with the same name, such as a plant, belongs in NOT_READ or gets another word.
  expect(found).toEqual([]);
});
