import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const quests = JSON.parse(readFileSync(join(root, 'packages/assets/content/quests.json'), 'utf8')) as readonly { id: string }[];
const sources = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (
  entry.isDirectory() ? (entry.name === 'node_modules' || entry.name === 'fixtures' ? [] : sources(join(folder, entry.name)))
    : /\.tsx?$/u.test(entry.name) && !/\.(test|fixture|d)\.ts$/u.test(entry.name) ? [join(folder, entry.name)] : []
));

describe('quests live in the content', () => {
  it('no quest is handled by code of its own', () => {
    const ids = quests.map(({ id }) => id.slice('quest:'.length)), files = ['client', 'engine', 'lifecycle-authoring', 'sim', 'studio', 'ui', 'world'].flatMap((name) => sources(join(root, 'packages', name, 'src')));
    expect(ids.length).toBeGreaterThanOrEqual(10); expect(files.length).toBeGreaterThan(500);
    expect(files.flatMap((file) => { const text = readFileSync(file, 'utf8'); return ids.filter((id) => text.includes(id)).map((id) => `${file.slice(root.length + 1)}: ${id}`); })).toEqual([]);
  });
});
