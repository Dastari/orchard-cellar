import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { WardrobePart } from '@orchard/ui/wardrobe/more';
import { readWardrobeCatalogue } from '@orchard/ui/wardrobe/repository';
import { loadDetailArt, type DetailArt } from '../assets/detail-art.js';
import { loadAssets, loadPalette, workspaceRoot } from '../assets/load.js';
import { contentAddressedFilename } from '../assets/semantic-packs.js';
import { repositoryItems, thingSheets } from './carried-things.js';

const source = new URL('packages/assets/wardrobe/', workspaceRoot);
/**
 * Copies the wardrobe into `generated/`: pictures under content-hash names, which browsers may keep for ever, and
 * `wardrobe.json` with designs, colours and those names. It is not part of the atlas index, whose hash is the world's
 * asset revision: a new hat must not change that. The pictures of small and big things in the hand are made here from the
 * item pictures.
 */
export async function publishWardrobe(output: URL, detail?: DetailArt): Promise<number> {
  const [{ catalogue, folders }, colours] = await Promise.all([readWardrobeCatalogue<WardrobePart>(source), readFile(new URL('colours.json', source), 'utf8').then(text => JSON.parse(text) as unknown)]);
  const files: Record<string, string[]> = {}, names = Object.keys(catalogue.sheets);
  for (const name of names) files[name] = await Promise.all(['native', 'detail'].map(async folder => {
    const picture = await readFile(new URL(`${folders[name]!}${folder}/${name}.png`, source)), file = contentAddressedFilename('atlas', picture);
    await writeFile(new URL(file, output), picture); return file;
  }));
  const assets = await loadAssets(), { things, sheets } = thingSheets(await repositoryItems(), new Map(assets.map(asset => [asset.name, asset])), (detail ?? await loadDetailArt(assets))[2], await loadPalette());
  const layouts = [...catalogue.layouts], maps = [...catalogue.maps], records = { ...catalogue.sheets };
  for (const [name, sheet] of Object.entries(sheets)) {
    records[name] = { layout: layouts.push(sheet.layout) - 1, map: maps.push(sheet.map.join(' ')) - 1, cells: sheet.cells, size: sheet.size };
    files[name] = await Promise.all([sheet.native, sheet.detail].map(async picture => { const file = contentAddressedFilename('atlas', picture); await writeFile(new URL(file, output), picture); return file; }));
  }
  await writeFile(new URL('wardrobe.json', output), JSON.stringify({ schemaVersion: 1, catalogue: { ...catalogue, things, layouts, maps, sheets: records }, colours, files }));
  return Object.keys(records).length;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`Published ${await publishWardrobe(new URL('packages/assets/generated/', workspaceRoot))} wardrobe sheets.`);
}
