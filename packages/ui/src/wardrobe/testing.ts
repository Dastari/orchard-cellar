import { readFile } from 'node:fs/promises';
import { WardrobeArt, type WardrobeSource } from './art.js';
import { readWardrobeCatalogue } from './repository.js';

// Used by the proof pictures and the importer's tests; the page has its own ways to these.
export { drawArt } from '../art-density.js';
export { decodeSheetPng } from './png.js';

const root = new URL('../../../assets/wardrobe/', import.meta.url);
/** The wardrobe straight from the repository, for tests and proof pictures. Never part of a browser bundle. */
export async function repositoryWardrobe(): Promise<WardrobeSource> {
  const [{ catalogue, folders }, colours] = await Promise.all([readWardrobeCatalogue(root), readFile(new URL('colours.json', root), 'utf8').then(text => JSON.parse(text) as unknown)]);
  const paths = new Map<string, string>();
  const files = Object.fromEntries(Object.keys(catalogue.sheets).map((name, index) => [name, ['native', 'detail'].map((folder, density) => {
    const file = `atlas-${(index * 2 + density).toString(16).padStart(64, '0')}.png`; paths.set(file, `${folders[name]!}${folder}/${name}.png`); return file;
  })]));
  return { index: () => Promise.resolve({ schemaVersion: 1, catalogue, colours, files }),
    picture: async file => new Uint8Array(await readFile(new URL(paths.get(file)!, root))) };
}
export async function localWardrobe(budget?: number): Promise<WardrobeArt> {
  const art = new WardrobeArt(await repositoryWardrobe(), budget); await art.load(); return art;
}
/** A `fetch` that answers as the generated folder would, for code that uses the page's own wardrobe. */
export async function wardrobeFetch(): Promise<(url: string) => Promise<Response>> {
  const source = await repositoryWardrobe();
  return async url => {
    const file = url.split('/').at(-1)!.split('?')[0]!;
    return file === 'wardrobe.json' ? new Response(JSON.stringify(await source.index())) : file.startsWith('atlas-') ? new Response(await source.picture(file) as BodyInit) : new Response(null, { status: 404 });
  };
}
