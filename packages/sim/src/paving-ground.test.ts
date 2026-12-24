import { describe, expect, it } from 'vitest';
import { pavingFamilyOf, pavingLayers, type PavingCell } from './paving-ground.js';

const NAMES: Readonly<Record<string, string>> = { s: 'village_setts', y: 'village_yard', o: 'village_soot', b: 'village_brick', w: 'village_worn', t: 'village_trail', m: 'village_mown' };
/** Reads a little map: letters are families, `.` grass, `~` sea, `=` old paving without a family. */
const layers = (rows: readonly string[], x = 1, y = 1, variant = 0) => pavingLayers((dx, dy): PavingCell => {
  const c = rows[y + dy]?.[x + dx] ?? '.', family = pavingFamilyOf(NAMES[c] === undefined ? undefined : [{ slot: 'surface', family: NAMES[c]! }]);
  return { family, paving: c === '=' || family?.paved === true, sea: c === '~', elevation: 0 };
}, variant).map(({ assetId, group, frame }) => `${assetId.slice('tile_village_'.length)}.${group}.${frame}`);

describe('paving ground', () => {
  it('closes a field, a line and a single cell with the matching blob frames', () => {
    expect(layers(['sss', 'sss', 'sss'])).toEqual(['setts.blob.46']);
    expect(layers(['...', '.s.', '...'])).toEqual(['setts.blob.0']);
    expect(layers(['.s.', '.s.', '.s.'])).toEqual(['setts.blob.6']);
    // A corner counts only where both sides beside it are paved.
    expect(layers(['s.s', '.s.', 's.s'])).toEqual(['setts.blob.0']);
  });
  it('varies the closed field and always gives the same cell the same picture', () => {
    const seen = new Set(Array.from({ length: 100 }, (_, variant) => layers(['sss', 'sss', 'sss'], 1, 1, variant)[0]));
    expect([...seen].sort()).toEqual(['setts.blob.46', ...Array.from({ length: 7 }, (_, frame) => `setts.full.${frame}`)]);
    expect(layers(['sss', 'sss', 'sss'], 1, 1, 57)).toEqual(layers(['sss', 'sss', 'sss'], 1, 1, 57));
  });
  it('runs quay stone to the edge of the sea, but not the street', () => {
    expect(layers(['www', 'www', '~~~'])).toEqual(['worn.blob.46']);
    expect(layers(['sss', 'sss', '~~~'])).toEqual(layers(['sss', 'sss', '...']));
  });
  it('joins old paving, and puts the border of the stronger family on the weaker one only', () => {
    expect(layers(['===', 'sss', 'sss'])).toEqual(['setts.blob.46']);
    expect(layers(['yss', 'yss', 'yss'], 0)).toEqual(expect.arrayContaining([expect.stringMatching(/^setts\.sill\.[4-7]$/u)]));
    expect(layers(['yss', 'yss', 'yss'], 1)).toEqual(['setts.blob.46']);
    // Soot lies on the earth of the yard, and the street on both.
    expect(layers(['yoo', 'yoo', 'yoo'], 0)).toEqual(expect.arrayContaining([expect.stringMatching(/^soot\.sill\.[4-7]$/u)])); expect(layers(['yoo', 'yoo', 'yoo'])).toEqual(['soot.blob.46']);
    expect(layers(['oss', 'oss', 'oss'], 0)).toEqual(expect.arrayContaining([expect.stringMatching(/^setts\.sill\.[4-7]$/u)]));
    // Only the corner touches: one corner stone.
    expect(layers(['yys', 'yyy', 'yyy'])).toEqual(['yard.blob.46', 'setts.sill.16']);
  });
  it('lets a mown way open into a street and closes a forest trail before it', () => {
    expect(layers(['...', 'mms', '...'])).toEqual(['mown.over.16']);
    expect(layers(['...', 'tts', '...'])).toEqual(['trail.over.13']);
    expect(layers(['...', 'tt=', '...'])).toEqual(['trail.over.16']);
  });
});
