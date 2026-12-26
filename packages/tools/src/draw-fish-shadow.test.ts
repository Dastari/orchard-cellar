import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodePng } from './assets/png.js';
import { FISH_FRAME, FISH_FRAMES, fishShadowAt, fishShadowSheet } from './draw-fish-shadow.js';

const sheet = decodePng(readFileSync(new URL('../../assets/detail/nature/nature_cf_fish_shadow_01.hd2.png', import.meta.url)));

it('ships the picture that the program draws, frame for frame as the game plays it', () => {
  const sprite = JSON.parse(readFileSync(new URL('../../assets/props/nature_cf_fish_shadow_01.sprite.json', import.meta.url), 'utf8')) as { size: [number, number]; frames: { sway: unknown[] } };
  expect([FISH_FRAMES, FISH_FRAME]).toEqual([sprite.frames.sway.length, sprite.size[0] * 2]);
  expect([sheet.width, sheet.height]).toEqual([FISH_FRAMES * FISH_FRAME, FISH_FRAME]);
  expect(Buffer.from(sheet.rgba).equals(Buffer.from(fishShadowSheet()))).toBe(true);
});

it('is nothing but shade, so it takes its colour from the water, and stays inside its frame', () => {
  for (let frame = 0; frame < FISH_FRAMES; frame += 1) {
    let shade = 0, light = 0;
    for (let y = 0; y < FISH_FRAME; y += 1) for (let x = 0; x < FISH_FRAME; x += 1) {
      const colour = fishShadowAt(frame, x, y);
      if (colour === null) continue;
      expect(x === 0 || y === 0 || x === FISH_FRAME - 1 || y === FISH_FRAME - 1, `frame ${frame}, ${x},${y}`).toBe(false);
      if (colour[3] === 0x64) { expect(colour).toEqual([0, 0, 0, 0x64]); shade += 1; } else light += 1;
    }
    // Enough of it to be found from the bank.
    expect(shade, `frame ${frame}`).toBeGreaterThan(70);
    expect(light, `frame ${frame}`).toBeLessThan(10);
  }
});
