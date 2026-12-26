/**
 * Draws the sheet of a drawing for the bag: worn paper with a turned corner and a measuring line under the place where the piece stands.
 *
 *   npx tsx packages/tools/src/draw-recipe-sheet.ts [assets folder]
 *
 * The piece itself is not in this picture: the slot draws it on the sheet in brown ink, from the art of the item. The same words draw the same picture.
 */
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ramps from '../../assets/art-bible/ramps.json' with { type: 'json' };
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

export const RECIPE_SHEET = 'icon_recipe_sheet';
const paper = ramps.ramps.CANVAS.steps, wood = ramps.ramps.TIMBER.steps;
/** The sheet in pixels of the bag's 16 px picture; the edges are worn in at a few places. */
const LEFT = 1, TOP = .5, RIGHT = 15, BOTTOM = 15.5, CORNER = 3;
const WORN: readonly (readonly [side: 'left' | 'right' | 'top', from: number, to: number])[] = [['left', 4, 5], ['left', 10.5, 12], ['right', 2.5, 3.5], ['right', 8, 9.5], ['top', 5, 6.5], ['top', 11, 11.5]];

/** The colour at a point of the sheet, or null beside it. `pen` is the breadth of its outline. */
export function recipeSheetAt(x: number, y: number, pen: number): string | null {
  const bite = (side: string, along: number): number => WORN.some(([at, from, to]) => at === side && along >= from && along < to) ? pen : 0;
  const left = x - LEFT - bite('left', y), right = RIGHT - bite('right', y) - x, top = y - TOP - bite('top', x), bottom = BOTTOM - y;
  // The turned corner lies on the sheet as a small triangle; beyond it nothing is left.
  const turned = (RIGHT - x) + (BOTTOM - y) - CORNER;
  if (left < 0 || right < 0 || top < 0 || bottom < 0 || turned < 0) return null;
  if (left < pen || right < pen || top < pen || bottom < pen || turned < pen) return paper[0]!;
  if (RIGHT - x < CORNER && BOTTOM - y < CORNER) return RIGHT - x > CORNER - pen || BOTTOM - y > CORNER - pen ? paper[1]! : paper[3]!;
  // A measuring line with its two ends, as on every plan.
  if (y >= 13 && y < 13 + pen && x >= 3.5 && x < 11.5 || y >= 12.5 && y < 13.5 + pen && (x >= 3.5 && x < 3.5 + pen || x >= 11.5 - pen && x < 11.5)) return wood[3]!;
  if (left < pen * 2 || top < pen * 2) return paper[6]!;
  if (right < pen * 2 || bottom < pen * 2) return paper[3]!;
  if (right < pen * 3 || bottom < pen * 3) return paper[4]!;
  // It was folded once; the fold ends where the piece stands.
  if (y >= 7.5 && y < 7.5 + pen / 2 && (x < 3 || x >= 13)) return paper[4]!;
  return paper[5]!;
}

export function recipeSheetPicture(fine: 2 | 4): { width: number; height: number; data: Uint8Array } {
  const side = 16 * fine, data = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) {
    const colour = recipeSheetAt((x + .5) / fine, (y + .5) / fine, .5);
    if (colour !== null) data.set([1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16)).concat(255), (y * side + x) * 4);
  }
  return { width: side, height: side, data };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = resolve(process.argv[2] ?? fileURLToPath(new URL('../../assets', import.meta.url)));
  for (const fine of [2, 4] as const) { const { width, height, data } = recipeSheetPicture(fine); await writeFile(join(folder, `detail/icons/${RECIPE_SHEET}.hd${fine}.png`), encodePng(width, height, data)); }
  const { width, height, data } = recipeSheetPicture(2), cell = reduceCell({ width, height, rgba: new Uint32Array(data.slice().buffer) }), colours = namedColours([cell], Object.keys((await loadPalette()).colors));
  await writeFile(join(folder, `ui/${RECIPE_SHEET}.sprite.json`), `${JSON.stringify({
    name: RECIPE_SHEET, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [pixelGrid(cell, colours.named)] }, frameKinds: { base: 'state' },
    sourcePalette: colours.sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: `${RECIPE_SHEET}.hd2.png`, sourcePath: `packages/assets/detail/icons/${RECIPE_SHEET}.hd2.png`,
    tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
}
