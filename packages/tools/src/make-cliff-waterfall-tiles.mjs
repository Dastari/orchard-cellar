/** Cuts the falling water of `prop_cf_cliff_waterfall` into tiles, so a river of any width falls over a cliff of any height with the same
 * water as the fall of the main island: `node packages/tools/src/make-cliff-waterfall-tiles.mjs`. Not a pixel is redrawn.
 * Frames: for every moment of the water five rows (crest, first course, courses between, last course, foot) of three tiles (left, middle, right). */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readPng, writePng } from '../../../scripts/willowharbour-village/png.mjs';

const root = resolve(import.meta.dirname, '../../..'), at = path => resolve(root, 'packages/assets', path);
const FROM = 'prop_cf_cliff_waterfall', NAME = 'tile_cf_cliff_waterfall', TILE = 16;
/** The row of the piece each course is cut from. The crest is its second row: above it the river itself shows. */
const ROWS = [1, 2, 3, 3, 4], COLUMNS = [0, 1, 2];

const native = JSON.parse(readFileSync(at(`props/${FROM}.sprite.json`), 'utf8'));
const cuts = native.frames.flow.flatMap((frame, moment) => ROWS.flatMap(row => COLUMNS.map(column => ({ frame, moment, row, column }))));
const base = cuts.map(({ frame, row, column }) => frame.slice(row * TILE, (row + 1) * TILE).map(line => line.slice(column * TILE, (column + 1) * TILE)));
const sheet = { ...native }; for (const key of ['frames', 'frameKinds', 'fps']) delete sheet[key];
writeFileSync(at(`tiles/${NAME}.tile.json`), JSON.stringify({ ...sheet, name: NAME, category: 'tiles', size: [TILE, TILE], anchor: [8, 15], frames: { base } }, null, 2) + '\n');

const detail = readPng(at(`detail/structures/${FROM}.hd2.png`)), size = TILE * 2, width = size * cuts.length, data = new Uint8Array(width * size * 4);
cuts.forEach(({ moment, row, column }, index) => {
  for (let y = 0; y < size; y += 1) {
    const from = ((row * size + y) * detail.width + moment * size * COLUMNS.length + column * size) * 4;
    data.set(detail.data.subarray(from, from + size * 4), (y * width + index * size) * 4);
  }
});
writePng(at(`detail/terrain/${NAME}.hd2.png`), { width, height: size, data });
