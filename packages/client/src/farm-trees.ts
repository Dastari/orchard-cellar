import { readWoodSet, type WoodSet, type WoodSheet } from '@orchard/terrain-painter/wood';

/** Where the trees of each kind of painted forest lie. Files of their own, fetched for a farm that has such a forest beside it and for no other. */
const files = import.meta.glob<string>('../../terrain-painter/src/wood/data/*.{png,json}', { eager: true, import: 'default', query: '?url&no-inline' });
const fileOf = (name: string): string => { const found = Object.entries(files).find(([path]) => path.endsWith(`/${name}`)); if (found === undefined) throw new Error(`forest_unknown:${name}`); return found[1]; };

export async function farmTrees(kind: string, load: (url: string) => Promise<Response> = url => fetch(url)): Promise<WoodSet> {
  const [png, sheet] = await Promise.all([`${kind}.png`, `${kind}.json`].map(async name => { const answer = await load(fileOf(name)); if (!answer.ok) throw new Error(`forest_not_loaded:${name}:${answer.status}`); return answer; }));
  return await readWoodSet(new Uint8Array(await png!.arrayBuffer()), await sheet!.json() as WoodSheet);
}
