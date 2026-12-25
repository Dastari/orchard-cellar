import { readdir, readFile } from 'node:fs/promises';
import { joinWardrobe, type JoinedWardrobe, type WardrobePart } from './more.js';

/** Reads the catalogue with all added files from `packages/assets/wardrobe/`. For the atlas build, importers and tests; never part of a browser bundle. */
export async function readWardrobeCatalogue<T extends WardrobePart>(root: URL): Promise<JoinedWardrobe<T>> {
  const json = async (path: string): Promise<unknown> => JSON.parse(await readFile(new URL(path, root), 'utf8')) as unknown;
  const added = (await readdir(new URL('more/', root)).catch(() => [] as string[])).filter(name => name.endsWith('.json')).sort();
  return joinWardrobe(await json('catalogue.json') as T, await Promise.all(added.map(name => json(`more/${name}`))) as WardrobePart[]);
}
