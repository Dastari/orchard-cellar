import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { workspaceRoot } from './load.js';
import { decodePng } from './png.js';

const WIDE = 32;

// The picture people see is the fine one: at half its size two faces can come out the same.
it.each(['rustic_round', 'townhouse_longcase'])('gives every half hour of the %s clock a face of its own', (name) => {
  const fine = decodePng(readFileSync(new URL(`packages/assets/detail/structures/prop_cf_furniture_${name}_clock.hd2.png`, workspaceRoot)));
  const faces = Array.from({ length: fine.width / WIDE }, (_frame, frame) => Array.from({ length: fine.height }, (_row, y) =>
    Buffer.from(fine.rgba.subarray((y * fine.width + frame * WIDE) * 4, (y * fine.width + (frame + 1) * WIDE) * 4)).toString('base64')).join());
  // The first is the clock at rest.
  expect(faces).toHaveLength(25);
  expect(new Set(faces.slice(1)).size).toBe(24);
});
