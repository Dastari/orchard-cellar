import { expectArtDetail, registerArtDetail, type ArtDensity, type ArtDetailBand } from './art-density.js';
import { loadArtFile, loadArtImage } from './art-image.js';
import { releaseFile } from './release-file.js';

export type AtlasDetailBand = readonly [y: number, height: number, file: string, peers?: readonly number[]];
/** `atlas.detail.json`: the denser copies of immutable 1x pages, keyed by the 1x file name. It is separate from the
 * atlas index on purpose: the index's hash is the world's asset revision, and detail art must not change it. */
export interface AtlasDetailManifest {
  readonly schemaVersion: 1;
  /** Per density, the page's redrawn bands: `[first native row, native rows, file, peers]`. Peers are the positions, in
   * the same list, of the bands that hold other frames of an asset in this band; left out when there are none. */
  readonly pages: Readonly<Record<string, Readonly<Partial<Record<`${ArtDensity}`, readonly AtlasDetailBand[]>>>>>;
}
const FILE = /^atlas-[a-f0-9]{64}\.png$/;
export function parseAtlasDetail(value: unknown): AtlasDetailManifest {
  const manifest = value as AtlasDetailManifest | null;
  if (typeof manifest !== 'object' || manifest === null || manifest.schemaVersion !== 1
    || typeof manifest.pages !== 'object' || manifest.pages === null) throw new Error('Invalid atlas detail index');
  for (const [page, files] of Object.entries(manifest.pages)) {
    if (!FILE.test(page) || Object.entries(files).some(([density, bands]) => !['2', '4'].includes(density) || !Array.isArray(bands)
      || bands.some(([y, height, file, peers]) => !Number.isInteger(y) || y < 0 || !Number.isInteger(height) || height < 1 || !FILE.test(file)
        || (peers !== undefined && (!Array.isArray(peers) || peers.some(peer => !Number.isInteger(peer) || bands[peer] === undefined)))))) {
      throw new Error(`Invalid atlas detail page: ${page}`);
    }
  }
  return manifest;
}

async function loadDetailIndex(packed: boolean): Promise<AtlasDetailManifest | null> {
  const read = async (response: Response) => response.ok ? parseAtlasDetail(await response.json()) : null;
  if (packed) {
    // Older builds only have the combined index. It also covers every packed sheet.
    const index = await loadArtFile(releaseFile('/generated/atlas.packs-detail.json'), read).catch(() => null);
    if (index) return index;
  }
  return loadArtFile(releaseFile('/generated/atlas.detail.json'), read);
}

let pending: Promise<AtlasDetailManifest | null> | null = null;
// Many assets share a page. Claim it before awaiting the index, including pages with no detail.
const attached = new WeakSet<HTMLImageElement>();
/** Attaches the denser copies of a loaded page. Never delays or fails the page itself. */
export function attachAtlasDetail(image: HTMLImageElement, filename: string, packed: boolean): void {
  if (attached.has(image) || typeof document === 'undefined' || new URLSearchParams(globalThis.location?.search ?? '').get('artDetail') === '0') return;
  attached.add(image);
  pending ??= loadDetailIndex(packed).catch((error: unknown) => { console.warn('Detail art index is unavailable; using native art', error); return null; });
  expectArtDetail(image);
  void pending.then(manifest => {
    const files = manifest?.pages[filename] ?? {};
    const bands = (density: ArtDensity): readonly ArtDetailBand[] => (files[density] ?? []).map(([y, height, file, peers]) => ({ y, height,
      key: file, bytes: image.naturalWidth * height * density * density * 4, ...(peers === undefined ? {} : { peers }),
      load: async () => {
        // The page has something to show without it, so art that is still missing goes first.
        const detail = await loadArtImage(`/generated/${file}`, `detail atlas image ${file}`, true);
        if (detail.naturalWidth !== image.naturalWidth * density || detail.naturalHeight !== height * density) {
          throw new Error(`Detail band does not match its native page: ${file}`);
        }
        // Decoded before its first frame, so that frame does not wait for it.
        await detail.decode?.().catch(() => undefined);
        return detail;
      } }));
    registerArtDetail(image, { 2: bands(2), 4: bands(4) });
  });
}
