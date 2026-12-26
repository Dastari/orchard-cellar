import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { GAMEPLAY_ART_ASSET_NAMES, WORLD_ART_ASSET_NAMES } from '@orchard/engine/overworld-art';

/** World pictures load when they are first needed. What reads one while the page starts gets the empty stand-in and keeps it for ever:
 * gusts, leaves and the splash of a watering can were drawn as nothing that way (BUG-231). Hand over `art` itself and read the picture when it is drawn. */
it('hands no picture that loads later to anything while the page starts', () => {
  const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
  const late = [...Object.keys(GAMEPLAY_ART_ASSET_NAMES), ...Object.keys(WORLD_ART_ASSET_NAMES)].join('|');
  // A statement at the very left runs once, at the start; what stands behind an arrow in it runs later.
  const early = source.split('\n').filter(line => /^(?:const|let|new|[a-z][\w.]*\()/.test(line)).map(line => line.split('=>')[0]!);
  expect(early.some(line => line.includes('new RainFall(art)'))).toBe(true);
  expect(early.filter(line => new RegExp(`\\bart\\.(?:${late})\\b`).test(line))).toEqual([]);
});

it('draws every part of the weather in the frame', () => {
  // The cloud shadows once lost their only caller in a rewrite of the light, and nothing noticed.
  const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
  for (const part of ['rain.begin(', 'rain.drawDepthRange(', 'rain.drawFalling(', 'wetLand.begin(', 'wetSkins.begin(', 'setWetSkins(', 'groundCache.wet =', 'weatherEffects.drawWind(', 'weatherEffects.drawCloudShadows(']) expect(source).toContain(part);
});
