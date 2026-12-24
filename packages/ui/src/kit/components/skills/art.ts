import { announceArt } from '../../../art-density.js';
import { assetRequestQueue } from '../../../asset-request-queue.js';
import { loadHtmlImage } from '../../../html-image.js';
import { releaseFile } from '../../../release-file.js';

/** The painted lands and little scenes of the skill window. They are big, so each is asked for the first time it is drawn: the land of a
 * track when its tab opens, a scene when its skill is chosen. Until it is there the caller paints the ground of the frame. */
export type SkillPictureLoader = (name: string) => Promise<CanvasImageSource>;
const RETRY_MS = 15_000;
const browser: SkillPictureLoader = name => assetRequestQueue.run(() => loadHtmlImage(releaseFile(`/ui/skills/${name}.png`), `the picture ${name} of the skill window`));
let load = browser;
const pictures = new Map<string, CanvasImageSource | { readonly failedAt: number } | null>();
/** Tests and the design sheets read the pictures from disk. Without an argument the browser's loader comes back. */
export function useSkillPictures(loader: SkillPictureLoader = browser): void { load = loader; pictures.clear(); }

export function skillPicture(name: string): CanvasImageSource | null {
  const known = pictures.get(name);
  if (known === null) return null;
  if (known !== undefined && !('failedAt' in known)) return known;
  if (known !== undefined && Date.now() - known.failedAt < RETRY_MS) return null;
  if (load === browser && typeof Image === 'undefined') return null;
  pictures.set(name, null);
  load(name).then(image => { pictures.set(name, image); announceArt(); }, (error: unknown) => { pictures.set(name, { failedAt: Date.now() }); console.warn('A picture of the skill window failed to load', error); });
  return null;
}
