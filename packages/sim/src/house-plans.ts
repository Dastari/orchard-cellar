/** Whole houses, put together from the tiles and parts of the house set, for the brush (house-brush.ts). Each row of signs
 * is a row of tiles from back to front; a part stands on a tile counted from the left and from the back. */
import type { HouseLook, HouseEdge, HousePartName, HousePitch } from './house-set.js';

export type HousePlanPart = readonly [name: HousePartName, tileX: number, tileY: number, state?: Readonly<Record<string, string | number>>];
export interface HousePlan {
  readonly id: string; readonly title: string;
  readonly tiles: Readonly<Record<string, { readonly look: HouseLook; readonly storeys: number; readonly pitch: HousePitch; readonly edge: HouseEdge }>>;
  readonly rows: readonly string[]; readonly parts: readonly HousePlanPart[];
}

/** The two houses the owner approved (the old one shows its usual faint light at night), and one of each castle stone. */
export const HOUSE_PLANS: readonly HousePlan[] = [
  {
    id: 'country-house', title: 'Country house',
    tiles: {
      A: { look: 'pale', storeys: 2, pitch: 'normal', edge: 'eaves' },
      B: { look: 'pale', storeys: 2, pitch: 'low', edge: 'wing' },
    },
    rows: [
      '.AAAAAAAAAAAAAAAAA.',
      'BBBAAAAAAAAAAAAABBB',
      'BBBAAAAAAAAAAAAABBB',
      'BBB.....BBB.....BBB',
      'BBB.............BBB',
    ],
    parts: [
      ['window', 3, 2, { kind: 'whole', light: 'lit', shift: 6 }], ['window', 3, 2, { kind: 'short', storey: 2, shift: 6 }],
      ['window', 4, 2, { kind: 'whole', shift: 7 }], ['window', 4, 2, { kind: 'short', light: 'lit', storey: 2, shift: 7 }],
      ['window', 6, 2, { kind: 'whole', light: 'lit', shift: -7 }], ['window', 6, 2, { kind: 'short', light: 'lit', storey: 2, shift: -7 }],
      ['window', 7, 2, { kind: 'whole', shift: -6 }], ['window', 7, 2, { kind: 'short', storey: 2, shift: -6 }],
      ['window', 11, 2, { kind: 'whole', shift: 6 }], ['window', 11, 2, { kind: 'short', storey: 2, shift: 6 }],
      ['window', 12, 2, { kind: 'whole', light: 'lit', shift: 7 }], ['window', 12, 2, { kind: 'short', storey: 2, shift: 7 }],
      ['window', 14, 2, { kind: 'whole', shift: -7 }], ['window', 14, 2, { kind: 'short', light: 'lit', storey: 2, shift: -7 }],
      ['window', 15, 2, { kind: 'whole', light: 'lit', shift: -6 }], ['window', 15, 2, { kind: 'short', light: 'lit', storey: 2, shift: -6 }],
      ['window', 0, 4, { kind: 'whole', shift: 7 }], ['window', 0, 4, { kind: 'short', storey: 2, shift: 7 }],
      ['window', 2, 4, { kind: 'whole', shift: -7 }], ['window', 2, 4, { kind: 'short', light: 'lit', storey: 2, shift: -7 }],
      ['attic', 1, 4, { raise: -4 }], ['ivy', 2, 4, { kind: '1 storey, leaning right', shift: 7 }], ['window', 16, 4, { kind: 'whole', shift: 7 }],
      ['window', 16, 4, { kind: 'short', light: 'lit', storey: 2, shift: 7 }], ['window', 18, 4, { kind: 'whole', light: 'lit', shift: -7 }],
      ['window', 18, 4, { kind: 'short', storey: 2, shift: -7 }], ['attic', 17, 4, { raise: -4 }],
      ['ivy', 16, 4, { kind: '1 storey, leaning left', shift: -7 }], ['slim', 8, 3, { storey: 2, raise: 2, shift: 3 }],
      ['slim', 9, 3, { light: 'lit', storey: 2, raise: 2 }], ['slim', 10, 3, { storey: 2, raise: 2, shift: -3 }], ['door', 9, 3, { light: 'lit' }],
      ['steps', 9, 3, { kind: 'narrow' }], ['balcony', 9, 3], ['lamp', 8, 3, { shift: 3 }], ['lamp', 10, 3, { shift: -3 }],
      ['sign', 9, 3, { raise: -2 }], ['chimney', 4, 0, { kind: '1 pot', raise: -6 }], ['chimney', 14, 0, { kind: '1 pot', raise: -6 }],
    ],
  },
  {
    id: 'old-dark-house', title: 'Old dark house',
    tiles: {
      A: { look: 'old', storeys: 1, pitch: 'normal', edge: 'gable' },
      B: { look: 'old', storeys: 1, pitch: 'normal', edge: 'eaves' },
      C: { look: 'old', storeys: 4, pitch: 'normal', edge: 'tower' },
      D: { look: 'old', storeys: 2, pitch: 'steep', edge: 'eaves' },
      E: { look: 'old', storeys: 3, pitch: 'low', edge: 'wing' },
      F: { look: 'later', storeys: 3, pitch: 'normal', edge: 'gable' },
      G: { look: 'later', storeys: 3, pitch: 'normal', edge: 'eaves' },
      H: { look: 'later', storeys: 3, pitch: 'normal', edge: 'wing' },
    },
    rows: [
      'ABCCCCDDDDDDDEEEFGGGGGGGF',
      'ABCCCCDDDDDDDEEEFGGGGGGGF',
      'ABCCCCDDDDDDDEEEFGGGGGGGF',
      '..CCCC.......EEE......HHH',
      '......................HHH',
    ],
    parts: [
      ['window', 1, 2, { kind: 'short', light: 'faint', shift: -8 }], ['chimney', 0, 0, { kind: '2 pots', raise: -14, shift: 5 }],
      ['window', 4, 3, { kind: 'whole', light: 'faint', storey: 3, raise: 20, shift: -8 }], ['slit', 3, 3, { storey: 3, shift: -2 }],
      ['slit', 5, 3, { storey: 2, raise: 2, shift: -6 }], ['slit', 3, 3, { raise: 2, shift: -2 }],
      ['ivy', 2, 3, { kind: '3 storeys, leaning right' }], ['ivy', 3, 3, { kind: '1 storey, leaning left', shift: -2 }],
      ['tall', 7, 2, { shift: -3 }], ['tall', 8, 2, { light: 'faint', shift: 5 }], ['tall', 10, 2, { light: 'faint', shift: -3 }],
      ['tall', 11, 2, { shift: 5 }], ['buttress', 6, 2, { kind: '2 storeys', shift: 1 }], ['buttress', 8, 2, { kind: '2 storeys', shift: -7 }],
      ['buttress', 9, 2, { kind: '2 storeys', shift: 1 }], ['buttress', 11, 2, { kind: '2 storeys', shift: -7 }],
      ['buttress', 12, 2, { kind: '2 storeys', shift: 1 }], ['chimney', 9, 0, { kind: '3 pots', raise: 14 }], ['steps', 14, 3, { kind: 'broad' }],
      ['door', 14, 3], ['lamp', 13, 3, { shift: 6 }], ['wide', 14, 3, { light: 'faint', storey: 2, raise: 12 }], ['sign', 14, 3, { raise: -5 }],
      ['buttress', 13, 3, { kind: '2 storeys' }], ['buttress', 15, 3, { kind: '2 storeys' }], ['spike', 4, 1, { raise: 78, shift: -8 }],
      ['window', 17, 2, { kind: 'whole', shift: -8 }], ['window', 17, 2, { kind: 'whole', light: 'faint', storey: 2, shift: -8 }],
      ['window', 17, 2, { kind: 'short', storey: 3, shift: -8 }], ['window', 18, 2, { kind: 'whole', shift: -4 }],
      ['window', 18, 2, { kind: 'whole', storey: 2, shift: -4 }], ['window', 18, 2, { kind: 'short', storey: 3, shift: -4 }],
      ['window', 19, 2, { kind: 'whole' }], ['window', 19, 2, { kind: 'whole', storey: 2 }], ['window', 19, 2, { kind: 'short', storey: 3 }],
      ['window', 20, 2, { kind: 'whole', light: 'faint', shift: 4 }], ['window', 20, 2, { kind: 'whole', storey: 2, shift: 4 }],
      ['window', 20, 2, { kind: 'short', storey: 3, shift: 4 }], ['dormer', 17, 2, { kind: 'large', light: 'faint', shift: 5 }],
      ['dormer', 20, 2, { kind: 'small', shift: -6 }], ['chimney', 17, 0, { kind: '2 pots', raise: -14, shift: -3 }],
      ['chimney', 19, 0, { kind: '4 pots', raise: -2 }], ['chimney', 22, 0, { kind: '2 pots', raise: -12, shift: -8 }],
      ['window', 22, 4, { kind: 'whole', shift: 5 }], ['window', 22, 4, { kind: 'short', storey: 3, shift: 5 }],
      ['window', 24, 4, { kind: 'whole', shift: -5 }], ['window', 24, 4, { kind: 'short', storey: 3, shift: -5 }],
      ['wide', 23, 4, { light: 'faint', storey: 2 }], ['attic', 23, 4, { raise: 2 }], ['ivy', 24, 4, { kind: '3 storeys, leaning right', shift: 6 }],
    ],
  },
  {
    id: 'watch-house', title: 'Watch house, fortress stone',
    tiles: {
      A: { look: 'fortress', storeys: 4, pitch: 'normal', edge: 'tower' },
      B: { look: 'fortress', storeys: 2, pitch: 'normal', edge: 'eaves' },
      C: { look: 'fortress', storeys: 2, pitch: 'normal', edge: 'wing' },
    },
    rows: [
      'AAABBBBBBBBB',
      'AAABBBBBBBBB',
      'AAABBBBBBBBB',
      'AAA.....CCC.',
    ],
    parts: [
      ['slit', 1, 3, { raise: 4 }], ['slit', 1, 3, { storey: 2 }], ['window', 1, 3, { kind: 'whole', light: 'lit', storey: 3 }],
      ['tall', 4, 2, { light: 'lit' }], ['tall', 6, 2], ['buttress', 5, 2, { kind: '2 storeys' }], ['lamp', 8, 3, { shift: 4 }],
      ['door', 9, 3], ['steps', 9, 3, { kind: 'broad' }], ['window', 9, 3, { kind: 'whole', light: 'lit', storey: 2 }],
      ['chimney', 5, 0, { kind: '2 pots', raise: 4 }], ['dormer', 5, 2, { kind: 'small', light: 'lit' }],
    ],
  },
  {
    id: 'garden-hall', title: 'Garden hall, palace stone',
    tiles: {
      A: { look: 'palace', storeys: 3, pitch: 'normal', edge: 'tower' },
      B: { look: 'palace', storeys: 2, pitch: 'normal', edge: 'eaves' },
      C: { look: 'palace', storeys: 2, pitch: 'low', edge: 'wing' },
    },
    rows: [
      'AAABBBBBBBBBBAAA',
      'AAABBBBBBBBBBAAA',
      'AAABBBBBBBBBBAAA',
      '......CCCC......',
    ],
    parts: [
      ['window', 1, 2, { kind: 'whole' }], ['window', 1, 2, { kind: 'whole', light: 'lit', storey: 2 }], ['window', 1, 2, { kind: 'whole', storey: 3 }],
      ['window', 14, 2, { kind: 'whole' }], ['window', 14, 2, { kind: 'whole', light: 'lit', storey: 2 }], ['window', 14, 2, { kind: 'whole', storey: 3 }],
      ['tall', 3, 2, { light: 'lit', shift: 4 }], ['tall', 5, 2, { light: 'lit', shift: -4 }], ['tall', 10, 2, { light: 'lit', shift: 4 }],
      ['tall', 12, 2, { light: 'lit', shift: -4 }], ['door', 7, 3, { light: 'lit', shift: 8 }], ['steps', 7, 3, { kind: 'broad', shift: 8 }],
      ['slim', 7, 3, { light: 'lit', storey: 2, raise: 2, shift: -2 }], ['slim', 8, 3, { light: 'lit', storey: 2, raise: 2, shift: 2 }],
      ['dormer', 4, 2, { kind: 'small' }], ['dormer', 11, 2, { kind: 'small' }],
    ],
  },
];
