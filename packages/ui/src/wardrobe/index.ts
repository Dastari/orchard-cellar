/**
 * The wardrobe: one figure from skin, hair, clothes, armour and a held thing (wiki: Roadmap/Mix and Match Wardrobe).
 * `catalogue` reads the index, `layers` knows the order and the fallbacks, `compose` stacks pixels, `art` and
 * `figures` are the bounded caches, `items` says how items look. World, portrait and paper doll all use this.
 */
import { announceArt } from '../art-density.js';
import { atlasIndexUrl } from '../assets.js';
import { loadArtFile } from '../art-image.js';
import { WardrobeArt } from './art.js';
import { FigureCache } from './figures.js';
import { LookHold } from './hold.js';

export * from './art.js';
export * from './catalogue.js';
export * from './colours.js';
export * from './compose.js';
export * from './draw.js';
export * from './dyes.js';
export * from './figures.js';
export * from './hold.js';
export * from './items.js';
export * from './layers.js';
export * from './look.js';
export * from './png.js';
export * from './pose.js';
export * from './quiet-moves.js';

const wardrobeFile = <T>(url: string, read: (response: Response) => Promise<T>): Promise<T> => loadArtFile(url, async response => {
  if (!response.ok) throw new Error(`Unable to load ${url}: ${response.status}`); return await read(response);
});
/** The wardrobe of this page, shared by everything that draws a character. */
export const wardrobeArt = new WardrobeArt({
  index: () => wardrobeFile(atlasIndexUrl('wardrobe.json'), async response => await response.json() as unknown),
  picture: file => wardrobeFile(`/generated/${file}`, async response => new Uint8Array(await response.arrayBuffer())),
});
// Books, name plates and the HUD keep what they painted, so they must hear when a sheet arrives.
wardrobeArt.onChange(announceArt);
/** Figures for Canvas 2D: every picture keeps its own canvas. */
export const wardrobeFigures = new FigureCache(wardrobeArt, false);
/** Figures for the WebGL world: canvases are used again. */
export const wardrobeGpuFigures = new FigureCache(wardrobeArt, true);
/** Last complete look per subject so changing hair or clothes never flicks back to the old atlas. */
export const wardrobeLooks = new LookHold(wardrobeArt);
/** Fetches the index and the sheets that every character needs. */
export async function warmWardrobe(): Promise<void> {
  try { await wardrobeArt.load(); await Promise.all(['base', 'hands'].map(sheet => wardrobeArt.request(sheet))); } catch { /* The atlas figure stays. */ }
}
