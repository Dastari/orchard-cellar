import { readFileSync, writeFileSync } from 'node:fs';
import { bootstrapContentRegistry, buildContentRegistry } from '@orchard/sim';
import { ferryTownPackage } from '../packages/sim/src/living/ferry-town.js';
import { decode } from '../packages/studio/src/tools/living-world/model.js';
import { reviewTown } from '../packages/studio/src/tools/living-world/publication.js';
import { checkAdditionalTowns, compileTownRoster } from '../packages/world/src/town-authority.js';

// A release stages this through Studio after the map and content are in place.
// No writes to the world, no implicit activation or bypass of the pause switch.
const [output, input] = process.argv.slice(2);
if (!output) throw Error('Usage: tsx scripts/ferry-town.ts NEW_FILE [content-rows.json]');
const registry = input ? buildContentRegistry(JSON.parse(readFileSync(input, 'utf8'))).registry : bootstrapContentRegistry();
const pkg = ferryTownPackage(registry);
checkAdditionalTowns(registry, compileTownRoster(registry, pkg));
const reviewed = reviewTown(registry, decode(JSON.stringify(pkg)), 0, null);
writeFileSync(output, reviewed.raw, { flag: 'wx' });
console.log(registry.contentHash, reviewed.notes);
