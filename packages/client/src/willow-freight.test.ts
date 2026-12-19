import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { nearWillowCart } from './willow-freight.js';

describe('Bramble donation availability', () => {
  it('uses the same two-tile pickup radius for the HUD button and Shift+J', () => {
    const edge = { x: 111.5 * TILE_SIZE_FIXED, y: 445.5 * TILE_SIZE_FIXED };
    expect(nearWillowCart(TOPSIDE_SPACE_ID, edge)).toBe(true);
    expect(nearWillowCart(TOPSIDE_SPACE_ID, { ...edge, x: edge.x + 1 })).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID + 1, edge)).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID)).toBe(false);
  });
});
