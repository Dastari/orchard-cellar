import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodePng } from './assets/png.js';
import { RECIPE_SHEET, recipeSheetPicture } from './draw-recipe-sheet.js';

it('ships the picture that the program draws, at both sizes', () => {
  for (const fine of [2, 4] as const) {
    const shipped = decodePng(readFileSync(new URL(`../../assets/detail/icons/${RECIPE_SHEET}.hd${fine}.png`, import.meta.url))), drawn = recipeSheetPicture(fine);
    expect([shipped.width, shipped.height]).toEqual([16 * fine, 16 * fine]);
    expect(Buffer.from(shipped.rgba).equals(Buffer.from(drawn.data)), `hd${fine}`).toBe(true);
  }
});

it('leaves the place of the piece free: nothing but bright paper where the slot draws it', () => {
  const { width, data } = recipeSheetPicture(4);
  // The slot draws the piece at 3,2 with a side of 10 (`DRAWN_PIECE` in the item slot).
  for (let y = 2 * 4; y < 12 * 4; y += 1) for (let x = 3 * 4; x < 13 * 4; x += 1) {
    const at = (y * width + x) * 4;
    expect(data[at + 3], `${x},${y}`).toBe(255); expect(data[at]! + data[at + 1]! + data[at + 2]!, `${x},${y}`).toBeGreaterThan(600);
  }
});
