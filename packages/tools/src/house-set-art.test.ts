import { readdirSync, readFileSync } from 'node:fs';
import { houseSheets } from '@orchard/sim/house-set';
import { describe, expect, it } from 'vitest';

const props = new URL('../../assets/props/', import.meta.url);
describe('the drawings of painted houses', () => {
  it('are exactly the ones the joining rule names, in its order', () => {
    const drawn = readdirSync(props).flatMap(file => /^(prop_house_(?:pale|old|later|fortress|palace)_.*)\.sprite\.json$/.exec(file)?.[1] ?? []), sheets = houseSheets();
    expect(drawn.sort()).toEqual([...sheets.keys()].sort());
    for (const [name, frames] of sheets) {
      const sprite = JSON.parse(readFileSync(new URL(`${name}.sprite.json`, props), 'utf8')) as { frames: Record<string, unknown[]>; frameKinds: Record<string, string> };
      expect(Object.fromEntries(Object.entries(sprite.frames).map(([frame, pictures]) => [frame, pictures.length])), name).toEqual(frames);
      expect(new Set(Object.values(sprite.frameKinds)), name).toEqual(new Set(['variant']));
    }
  });
});
