import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { parked } from '@orchard/sim/living/freight';
import { freightView, nearWillowCart } from './willow-freight.js';

describe('Bramble donation availability', () => {
  it('guides touch players to the cart before prompting them to tap the visible donation button', () => {
    const row = { motion: JSON.stringify(parked), item: 'apple', quantity: 0 };
    expect(freightView(row, 'touch')?.name).toBe('Bramble  Approach to donate');
    expect(freightView(row, 'touch-ready')?.name).toBe('Bramble  Tap Donate 2 apples');
    expect(freightView(row)?.name).toBe('Bramble  [Shift+J] Donate 2 apples');
  });

  it('uses the same two-tile pickup radius for the HUD button and Shift+J', () => {
    const edge = { x: 111.5 * TILE_SIZE_FIXED, y: 445.5 * TILE_SIZE_FIXED };
    expect(nearWillowCart(TOPSIDE_SPACE_ID, edge)).toBe(true);
    expect(nearWillowCart(TOPSIDE_SPACE_ID, { ...edge, x: edge.x + 1 })).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID + 1, edge)).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID)).toBe(false);
  });
});
