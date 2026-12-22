import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { assetsRoot, walk } from './load.js';
import { framesForAsset } from './pixels.js';
import { decodePng, type DecodedPng } from './png.js';
import type { AssetSource } from './types.js';

/**
 * Detail art: `<asset name>.hd2.png` and `<asset name>.hd4.png` beside the sources, the asset redrawn at 2 or 4 times
 * the pixels. Each is one row of every frame, in the frame order of the asset's JSON. The JSON keeps the native
 * drawing and all metadata, so an asset without detail art builds and draws exactly as before.
 */
export type DetailDensity = 2 | 4;
export type DetailArt = Readonly<Record<DetailDensity, ReadonlyMap<string, DecodedPng>>>;
export interface DetailPlacement {
  readonly name: string; readonly sourceIndex: number;
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
}
export const DETAIL_BAND_HEIGHT = 256;
const SIDECAR = /^(.+)\.hd([24])\.png$/;

/** Rejects a drawing whose size does not match its asset. */
export function assertDetailSize(asset: Pick<AssetSource, 'name' | 'size'>, frameCount: number, density: DetailDensity, png: Pick<DecodedPng, 'width' | 'height'>): void {
  const width = asset.size[0] * density * frameCount, height = asset.size[1] * density;
  if (png.width !== width || png.height !== height) {
    throw new Error(`${asset.name}.hd${density}.png is ${png.width}x${png.height}; ${frameCount} frames need ${width}x${height}`);
  }
}
export async function loadDetailArt(assets: readonly AssetSource[]): Promise<DetailArt> {
  const byName = new Map(assets.map(asset => [asset.name, asset]));
  const art = { 2: new Map<string, DecodedPng>(), 4: new Map<string, DecodedPng>() };
  const files = (await walk(assetsRoot.pathname)).filter(path => !path.includes('/generated/') && SIDECAR.test(basename(path))).sort();
  for (const path of files) {
    const [, name, step] = SIDECAR.exec(basename(path))!, density = Number(step) as DetailDensity, asset = byName.get(name!);
    if (!asset) throw new Error(`Detail art without an asset: ${basename(path)}`);
    if (art[density].has(asset.name)) throw new Error(`Duplicate detail art: ${basename(path)}`);
    const png = decodePng(await readFile(path));
    assertDetailSize(asset, Object.values(framesForAsset(asset)).reduce((sum, grids) => sum + grids.length, 0), density, png);
    art[density].set(asset.name, png);
  }
  return art;
}
export interface DetailBand { readonly y: number; readonly height: number }
/** Cuts a page into rows of whole frames, about `DETAIL_BAND_HEIGHT` native pixels tall. A game that draws one icon
 * then loads one band, not a page of 64 MiB. */
export function detailBands(pageHeight: number, placements: readonly DetailPlacement[]): DetailBand[] {
  const cuts = [...new Set(placements.map(placement => placement.y))].sort((left, right) => left - right)
    .filter(y => placements.every(placement => y <= placement.y || y >= placement.y + placement.height));
  const bands: DetailBand[] = []; let start = 0;
  for (const [index, cut] of cuts.entries()) {
    const next = cuts[index + 1] ?? pageHeight;
    if (next - start > DETAIL_BAND_HEIGHT && cut > start) { bands.push({ y: start, height: cut - start }); start = cut; }
  }
  if (start < pageHeight) bands.push({ y: start, height: pageHeight - start });
  return bands;
}
/** One band at `density`, or null when none of its assets has that detail. Neighbours are enlarged as they are. */
export function composeDetailBand(page: { readonly width: number; readonly rgba: Uint8Array }, band: DetailBand,
  placements: readonly DetailPlacement[], art: DetailArt, density: DetailDensity): Uint8Array | null {
  const redrawn = placements.filter(({ name, y }) => y >= band.y && y < band.y + band.height && art[density].has(name));
  if (redrawn.length === 0) return null;
  const width = page.width * density, result = new Uint8Array(width * band.height * density * 4), target = new Uint32Array(result.buffer);
  const source = new Uint32Array(page.rgba.slice(band.y * page.width * 4, (band.y + band.height) * page.width * 4).buffer);
  for (let y = 0; y < band.height; y += 1) {
    const row = y * density * width;
    for (let x = 0; x < page.width; x += 1) target.fill(source[y * page.width + x]!, row + x * density, row + (x + 1) * density);
    for (let copy = 1; copy < density; copy += 1) target.copyWithin(row + copy * width, row, row + width);
  }
  for (const placement of redrawn) {
    const png = art[density].get(placement.name)!, span = placement.width * density * 4;
    for (let row = 0; row < placement.height * density; row += 1) {
      const from = (row * png.width + placement.sourceIndex * placement.width * density) * 4;
      result.set(png.rgba.subarray(from, from + span), (((placement.y - band.y) * density + row) * width + placement.x * density) * 4);
    }
  }
  return result;
}
