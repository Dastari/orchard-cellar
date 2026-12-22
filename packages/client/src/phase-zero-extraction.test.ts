import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function typescriptSources(root: URL): readonly { readonly path: string; readonly source: string }[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const entryUrl = new URL(entry.isDirectory() ? `${entry.name}/` : entry.name, root);
    if (entry.isDirectory()) return typescriptSources(entryUrl);
    return entry.name.endsWith('.ts')
      ? [{ path: entryUrl.pathname, source: readFileSync(entryUrl, 'utf8') }]
      : [];
  });
}

function importsMatching(root: URL, forbidden: RegExp): readonly string[] {
  return typescriptSources(root).flatMap(({ path, source }) => {
    const moduleSpecifiers = [...source.matchAll(/(?:from\s+|import\s*\()(['"])([^'"]+)\1/g)]
      .map((match) => match[2]!);
    return moduleSpecifiers.filter((specifier) => forbidden.test(specifier))
      .map((specifier) => `${path}: ${specifier}`);
  });
}

describe('package boundaries', () => {
  it('leaves no extracted implementation tree in the game client', () => {
    for (const path of ['./render/', './ui/', './auth/', './net/generated/', './editor/']) {
      expect(existsSync(new URL(path, import.meta.url)), path).toBe(false);
    }
    for (const path of [
      '../editor.html', '../audio-preview.html', './editor-main.ts', './audio-preview.ts',
      './character-studio.ts', './ui-lab.ts',
    ]) expect(existsSync(new URL(path, import.meta.url)), path).toBe(false);
  });

  it('keeps the game entry free of Studio routes and compatibility branches', () => {
    const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
    expect(main).not.toMatch(/\/editor(?:\/|['"])/u);
    expect(main).not.toMatch(/(?:ui[_-]lab|character[_-]studio|item[_-]studio|offline[_-]editor)/iu);
  });

  it('uses the shared owner-or-admin rule at every game administration gate', () => {
    const overworld = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
    expect(overworld.match(/\bcanAdministerWorld\(/g)).toHaveLength(4);
    expect(overworld).not.toMatch(/membership\?\.role\s*[!=]==?\s*['"]owner['"]/);
  });

  it('keeps client, Studio, renderer, UI, bindings, and auth boundaries acyclic', () => {
    const client = new URL('./', import.meta.url);
    const studio = new URL('../../studio/src/', import.meta.url);
    const engine = new URL('../../engine/src/', import.meta.url);
    const ui = new URL('../../ui/src/', import.meta.url);
    expect(importsMatching(client, /^@orchard\/studio(?:\/|$)/)).toEqual([]);
    expect(importsMatching(client, /^@orchard\/ui\/studio(?:\/|$)/)).toEqual([]);
    expect(importsMatching(studio, /^@orchard\/client(?:\/|$)/)).toEqual([]);
    expect(importsMatching(engine, /^@orchard\/(?:auth|world-bindings)(?:\/|$)/)).toEqual([]);
    expect(importsMatching(ui, /^@orchard\/(?:auth|world-bindings)(?:\/|$)/)).toEqual([]);
  });
});
