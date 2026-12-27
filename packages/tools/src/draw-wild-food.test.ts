import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodePng } from './assets/png.js';
import { berryBush, wildFoodIcon } from './draw-wild-food.js';

it('draws the wild food of the game, pixel for pixel', () => {
  for (const [file, drawn] of [['nature/plant_wild_berries.hd2', berryBush()], ...(['berries', 'mushroom'] as const).flatMap(kind =>
    ([2, 4] as const).map(detail => [`icons/icon_wild_${kind}.hd${detail}`, wildFoodIcon(kind, detail)] as const))] as const) {
    const stored = decodePng(readFileSync(new URL(`../../assets/detail/${file}.png`, import.meta.url)));
    expect([stored.width, stored.height], file).toEqual([drawn.width, drawn.height]);
    expect(Buffer.from(stored.rgba).equals(Buffer.from(drawn.rgba.buffer)), file).toBe(true);
  }
});
