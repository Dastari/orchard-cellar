import { describe, expect, it } from 'vitest';
import { tileFrame } from './tile-frame.js';

describe('the picture of a tile', () => {
  it('goes round with the tiles along an edge, whichever picture was chosen', () => {
    expect([640, 641, 647, 648].map(x => tileFrame('prop_cinder_harbour_edge_south', 5, x, 215))).toEqual([0, 1, 7, 0]);
    expect([-1, 0, 211].map(y => tileFrame('prop_cinder_harbour_edge_west', 0, 643, y))).toEqual([7, 0, 3]);
    for (const floor of ['floor', 'floor_joined']) expect(tileFrame(`prop_cinder_harbour_${floor}`, 0, 643, 209)).toBe(11);
  });
  it('is the chosen one for everything else', () => { expect(tileFrame('prop_cinder_harbour_lamp', 1, 650, 200)).toBe(1); expect(tileFrame('constructor', 2, 3, 4)).toBe(2); });
});
