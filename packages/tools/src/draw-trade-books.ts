/** The three bindings on the booksellers' shelves. Run with npx tsx packages/tools/src/draw-trade-books.ts. */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bible from '../../assets/art-bible/ramps.json' with { type: 'json' };
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const assets = fileURLToPath(new URL('../../assets', import.meta.url));
const { TIMBER, SAGECLOTH, NIGHT, BRASS, CANVAS, OXBLOOD } = bible.ramps;
const bindings = { first: TIMBER.steps, good: SAGECLOTH.steps, fine: NIGHT.steps };
type Edition = keyof typeof bindings;

// Coordinates in half-pixels. The board overhangs the pages and the cloth wraps around the spine.
function colour(edition: Edition, x: number, y: number): string | undefined {
  const cloth = bindings[edition], paper = CANVAS.steps, gold = BRASS.steps;
  const fine = edition === 'fine', corners = edition !== 'first';
  if (x >= 18 && x <= 21 && y >= 24 && y <= 30 && y < 30 + Math.abs(x - 19.5)) return OXBLOOD.steps[x === 21 ? 1 : 4];
  if (x < 3 || x > 28 || y < 1 || y > 29 || x + y < 7 || y - x > 23 || x + y > 56) return undefined;
  if (x === 3 || x === 28 || y === 1 || y === 29 || x + y === 7 || y - x === 23 || x + y === 56) return cloth[0];
  if (y >= 22) {
    if (y >= 28 || x < 6) return cloth[x === 4 ? 3 : 1];
    if (y === 22 || y === 27 || x === 6 || x === 27) return paper[0];
    if (x === 7 || y === 23 || x === 26) return paper[2];
    return paper[y === 25 && (x < 13 || x >= 22) ? 3 : y === 24 ? 5 : 4];
  }
  if (x <= 9) {
    if (x === 9) return cloth[1];
    if (y === 5 || y === 17) return corners ? gold[x < 7 ? 4 : 2] : cloth[4];
    if (y === 6 || y === 18) return cloth[1];
    return cloth[x === 5 || y === 2 ? 5 : x < 7 ? 4 : 2];
  }
  const edge = Math.min(x - 10, 27 - x, y - 2, 21 - y);
  if (corners && Math.abs(x - 18.5) + Math.abs(y - 11.5) >= 15) return gold[y < 12 ? 4 : 2];
  if (fine && edge === 2) return gold[y === 4 || x === 12 ? 4 : 2];
  // Small stamped lozenge, with a star and a hollow centre on the finer covers.
  const dx = Math.abs(x - 18.5), dy = Math.abs(y - 11);
  if (fine && dx + dy <= 5 && (dx < 1 || dy === 0 || dx + dy <= 3)) return gold[y < 12 ? 5 : 3];
  if (!fine && dx + dy <= 4 && (corners || dy < 2)) return corners && dx + dy < 2 ? cloth[2] : paper[y < 12 ? 5 : 3];
  if (edge === 0) return cloth[y === 2 || x === 10 ? 4 : 1];
  if (edge === 1 && (x === 26 || y === 20)) return cloth[2];
  return cloth[3];
}

const palette = Object.keys((await loadPalette()).colors);
for (const edition of Object.keys(bindings) as Edition[]) {
  const name = `icon_trade_book_${edition}`;
  for (const scale of [1, 2]) {
    const side = 32 * scale, data = new Uint8Array(side * side * 4);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const hex = colour(edition, Math.floor(x / scale), Math.floor(y / scale));
      if (hex) data.set([1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).concat(255), (y * side + x) * 4);
    }
    const file = `${name}.hd${2 * scale}.png`;
    await writeFile(join(assets, 'detail/icons', file), encodePng(side, side, data));
    if (scale !== 1) continue;
    const cell = reduceCell({ width: side, height: side, rgba: new Uint32Array(data.buffer) }), colours = namedColours([cell], palette);
    await writeFile(join(assets, 'ui', `${name}.sprite.json`), `${JSON.stringify({
      name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [pixelGrid(cell, colours.named)] }, frameKinds: { base: 'state' },
      sourcePalette: colours.sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: file, sourcePath: `packages/assets/detail/icons/${file}`,
      tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
    }, null, 2)}\n`);
  }
}
