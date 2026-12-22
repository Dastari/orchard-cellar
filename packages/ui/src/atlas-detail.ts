import { registerArtDetail, type ArtDensity, type ArtDetailBand } from './art-density.js';
import { assetRequestQueue } from './asset-request-queue.js';
import { loadHtmlImage } from './html-image.js';

/** `atlas.detail.json`: the denser copies of immutable 1x pages, keyed by the 1x file name. It is separate from the
 * atlas index on purpose: the index's hash is the world's asset revision, and detail art must not change it. */
export interface AtlasDetailManifest {
  readonly schemaVersion: 1;
  /** Per density, the page's redrawn bands: `[first native row, native rows, file]`. */
  readonly pages: Readonly<Record<string, Readonly<Partial<Record<`${ArtDensity}`, readonly (readonly [number, number, string])[]>>>>>;
}
const FILE = /^atlas-[a-f0-9]{64}\.png$/;
export function parseAtlasDetail(value: unknown): AtlasDetailManifest {
  const manifest = value as AtlasDetailManifest | null;
  if (typeof manifest !== 'object' || manifest === null || manifest.schemaVersion !== 1
    || typeof manifest.pages !== 'object' || manifest.pages === null) throw new Error('Invalid atlas detail index');
  for (const [page, files] of Object.entries(manifest.pages)) {
    if (!FILE.test(page) || Object.entries(files).some(([density, bands]) => !['2', '4'].includes(density) || !Array.isArray(bands)
      || bands.some(([y, height, file]) => !Number.isInteger(y) || y < 0 || !Number.isInteger(height) || height < 1 || !FILE.test(file)))) {
      throw new Error(`Invalid atlas detail page: ${page}`);
    }
  }
  return manifest;
}
let pending: Promise<AtlasDetailManifest | null> | null = null;
/** Attaches the denser copies of a loaded page. Never delays or fails the page itself. */
export function attachAtlasDetail(image: HTMLImageElement, filename: string, indexUrl: string): void {
  if (typeof document === 'undefined' || new URLSearchParams(globalThis.location?.search ?? '').get('artDetail') === '0') return;
  pending ??= assetRequestQueue.run(async () => {
    const response = await fetch(indexUrl);
    return response.ok ? parseAtlasDetail(await response.json()) : null;
  }).catch((error: unknown) => { console.warn('Detail art index is unavailable; using native art', error); return null; });
  void pending.then(manifest => {
    const files = manifest?.pages[filename];
    if (!files) return;
    const bands = (density: ArtDensity): readonly ArtDetailBand[] => (files[density] ?? []).map(([y, height, file]) => ({ y, height,
      load: () => assetRequestQueue.run(async () => {
        const detail = await loadHtmlImage(`/generated/${file}`, `detail atlas image ${file}`);
        if (detail.naturalWidth !== image.naturalWidth * density || detail.naturalHeight !== height * density) {
          throw new Error(`Detail band does not match its native page: ${file}`);
        }
        return detail;
      }) }));
    registerArtDetail(image, { 2: bands(2), 4: bands(4) });
  });
}
