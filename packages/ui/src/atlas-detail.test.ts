import { describe, expect, it } from 'vitest';
import { parseAtlasDetail } from './atlas-detail.js';

const file = (digit: string) => `atlas-${digit.repeat(64)}.png`;
const index = (bands: unknown) => ({ schemaVersion: 1, pages: { [file('a')]: { 2: bands } } });
describe('detail art index', () => {
  it('accepts bands with and without peers', () => {
    const value = index([[0, 32, file('b'), [1]], [32, 32, file('c'), [0]], [64, 32, file('d')]]);
    expect(parseAtlasDetail(value)).toBe(value);
  });
  it.each([
    ['a peer that does not exist', [[0, 32, file('b'), [1]]]], ['a peer that is no position', [[0, 32, file('b'), ['0']]]],
    ['a list that is no list', [[0, 32, file('b'), 1]]], ['a file outside the atlas', [[0, 32, '../x.png']]], ['an empty band', [[0, 0, file('b')]]],
  ])('refuses %s', (_name, bands) => { expect(() => parseAtlasDetail(index(bands))).toThrow('Invalid atlas detail page'); });
});
