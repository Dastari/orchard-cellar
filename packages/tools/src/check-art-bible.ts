/**
 * Checks the detail art against the Art Bible. `npm run assets:bible` checks; `-- --shrink` takes mended names off the
 * list in packages/assets/art-bible/offenders.json. Nothing here adds a name to that list.
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { depthFaults, isStandingThing, pictureFacts, rampFaults, vividFaults, type BibleOffenders, type BibleRamps } from './assets/art-bible.js';
import { assetsRoot, readJson } from './assets/load.js';
import { decodePng } from './assets/png.js';
import { depthProblems } from './bounds/hiding.js';
import { SpritePixels } from './bounds/pixels.js';

const offendersFile = new URL('art-bible/offenders.json', assetsRoot);
const offenders = await readJson(offendersFile) as BibleOffenders;
const { ramps } = await readJson(new URL('art-bible/ramps.json', assetsRoot)) as BibleRamps;
const detail = new URL('detail/', assetsRoot).pathname, wardrobe = new URL('wardrobe/detail/', assetsRoot).pathname;
const folders = [...(await readdir(detail)).map(folder => [folder, join(detail, folder)] as const), ['wardrobe', wardrobe] as const];

const faults = rampFaults(ramps), vivid = new Map<string, number>();
let pictures = 0;
for (const [folder, path] of folders) for (const file of (await readdir(path)).filter(name => name.endsWith('.png')).sort()) {
  const name = file.replace(/(\.hd[24])?\.png$/, ''), facts = pictureFacts(decodePng(await readFile(join(path, file))));
  pictures += 1;
  if (facts.partial > 0) faults.push(`${folder}/${file}: ${facts.partial} half see-through pixels; only the ground shadow #00000064 is allowed`);
  if (facts.black > 0) faults.push(`${folder}/${file}: ${facts.black} pure black pixels; use the darkest step of the ramp`);
  if (isStandingThing(folder, name)) vivid.set(name, Math.max(vivid.get(name) ?? 0, facts.vivid));
}
const { faults: tooVivid, mended: paler } = vividFaults(vivid, offenders), { faults: depths, mended: deepened } = depthFaults(depthProblems(new SpritePixels()), offenders);
const mended = [...paler, ...deepened];
faults.push(...tooVivid, ...depths);
if (process.argv.includes('--shrink') && mended.length > 0) {
  await writeFile(offendersFile, `${JSON.stringify({ ...offenders, vivid: offenders.vivid.filter(name => !paler.includes(name)), depth: offenders.depth.filter(name => !deepened.includes(name)) }, null, 2)}\n`);
  console.log(`Taken off the list: ${mended.join(', ')}`);
} else faults.push(...mended.map(name => `${name} is mended or gone: take it off the list with npm run assets:bible -- --shrink`));

if (faults.length > 0) {
  console.error(`Art Bible: ${faults.length} faults (https://wiki.orchard.dastari.net/Art/Art%20Bible/Checking%20New%20Art)\n${faults.map(fault => `  ${fault}`).join('\n')}`);
  process.exitCode = 1;
} else console.log(`Art Bible: ${pictures} pictures and ${Object.keys(ramps).length} ramps checked; ${offenders.vivid.length - (process.argv.includes('--shrink') ? paler.length : 0)} old pictures still too vivid, ${offenders.depth.length - (process.argv.includes('--shrink') ? deepened.length : 0)} old things block too much or too little ground at their back.`);
