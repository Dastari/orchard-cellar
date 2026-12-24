/**
 * Adds only the people of the village to the wardrobe that is already here (see `wardrobe/villagers.ts`):
 *
 *   npm run import:villagers -w @orchard/tools -- /path/to/art/hd
 *
 * `import:wardrobe` does the same at its end, so both ways give the same wardrobe.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceRoot } from './assets/load.js';
import { addVillagers } from './wardrobe/villagers.js';

const bytes = await addVillagers(resolve(process.argv[2] ?? ''), fileURLToPath(new URL('packages/assets/wardrobe/', workspaceRoot)));
if (bytes === 0) throw new Error('Usage: import:villagers -- <art/hd folder with out/bible/villagers>');
console.log(`Imported the people of the village, ${(bytes / 1024).toFixed(0)} KB.`);
