import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { workspaceRoot } from '../assets/load.js';
import { contentAddressedFilename } from '../assets/semantic-packs.js';

const source = new URL('packages/assets/wardrobe/', workspaceRoot);
/**
 * Copies the wardrobe into `generated/`: pictures under content-hash names, which browsers may keep for ever, and
 * `wardrobe.json` with designs, colours and those names. It is not part of the atlas index, whose hash is the world's
 * asset revision: a new hat must not change that.
 */
export async function publishWardrobe(output: URL): Promise<number> {
  const [catalogue, colours] = await Promise.all(['catalogue.json', 'colours.json'].map(async name => JSON.parse(await readFile(new URL(name, source), 'utf8')) as { sheets: Record<string, unknown> }));
  const files: Record<string, string[]> = {}, names = Object.keys(catalogue!.sheets);
  for (const name of names) files[name] = await Promise.all(['native', 'detail'].map(async folder => {
    const picture = await readFile(new URL(`${folder}/${name}.png`, source)), file = contentAddressedFilename('atlas', picture);
    await writeFile(new URL(file, output), picture); return file;
  }));
  await writeFile(new URL('wardrobe.json', output), JSON.stringify({ schemaVersion: 1, catalogue, colours, files }));
  return names.length;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`Published ${await publishWardrobe(new URL('packages/assets/generated/', workspaceRoot))} wardrobe sheets.`);
}
