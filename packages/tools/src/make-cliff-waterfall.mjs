/** Cuts the falling water out of the village waterfall, so it stands in any real cliff two levels high: `node packages/tools/src/make-cliff-waterfall.mjs`.
 * The village piece carries its own grass and rock sides, which show as square edges beside a cliff of the map. Only the water, its dark rim,
 * the splash and the boulders at its foot stay. Not a pixel is redrawn: the native sheet and the detail sheet are both cut the same way. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readPng, writePng } from '../../../scripts/willowharbour-village/png.mjs';

const root = resolve(import.meta.dirname, '../../..'), at = path => resolve(root, 'packages/assets', path);
const FROM = 'prop_cf_willow_waterfall', NAME = 'prop_cf_cliff_waterfall', WIDTH = 96, HEIGHT = 160;
/** Kept, in detail pixels: above the lip and below the splash the water of the map itself shows. */
export const kept = (x, y) => y >= 32 && y < 116 ? x >= 21 && x < 75 : y >= 24 && y < 32 ? x >= 26 && x < 70 : y >= 116 && y < 144 && x >= 22 && x < 73;

const detail = readPng(at(`detail/structures/${FROM}.hd2.png`)), data = detail.data.slice();
for (let y = 0; y < detail.height; y += 1) for (let x = 0; x < detail.width; x += 1) if (!kept(x % WIDTH, y % HEIGHT)) data.fill(0, (y * detail.width + x) * 4, (y * detail.width + x) * 4 + 4);
writePng(at(`detail/structures/${NAME}.hd2.png`), { ...detail, data });

const native = JSON.parse(readFileSync(at(`props/${FROM}.sprite.json`), 'utf8'));
const frames = { flow: native.frames.flow.map(frame => frame.map((row, y) => [...row].map((sign, x) => kept(x * 2, y * 2) || kept(x * 2 + 1, y * 2) ? sign : '.').join(''))) };
const used = new Set(frames.flow.flat().join(''));
// The anchor lies on the crest tile, two rows of cliff above the foot.
writeFileSync(at(`props/${NAME}.sprite.json`), JSON.stringify({ ...native, name: NAME, anchor: [24, 31], frames, sourcePalette: Object.fromEntries(Object.entries(native.sourcePalette).filter(([sign]) => used.has(sign))), approved: true }, null, 2) + '\n');
