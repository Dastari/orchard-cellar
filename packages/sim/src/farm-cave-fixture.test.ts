import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { expect, it } from 'vitest';
import { cellarCave, farmCaveScenery } from './cave-systems.js';

/** A farm saves only the seed of its cave. People build, dig and sleep in it, so the same seed must draw the same cave
 * for ever. If this fails, do not refresh the values: keep the old drawing for the farms that have it. */
it.each([[1, 'small adad446d20560f91'], [7, 'medium 35956d38218903ba'], [22, 'medium 556bc58a89a2c96d'], [4_000_000_007, 'small f9d8fdff68ee94b0']])('draws the cave of seed %i as on the day it was founded', (seed, expected) => {
  const farm = cellarCave(seed)!;
  const { cave, originX, originY, passage } = farm, { obstacles } = farmCaveScenery(farm);
  const shape = utf8ToBytes(JSON.stringify([cave.width, cave.height, originX, originY, passage, obstacles]));
  const hash = bytesToHex(sha256.create().update(cave.tiles).update(shape).digest()).slice(0, 16);
  expect(`${cave.size} ${hash}`).toBe(expected);
});
