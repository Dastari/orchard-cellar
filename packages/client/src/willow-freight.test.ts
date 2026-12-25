import { describe, expect, it, vi } from 'vitest';
import { TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { parked } from '@orchard/sim/living/freight';
import { freightView, nearWillowCart, willowCartInteractions } from './willow-freight.js';
import { WorldInteractionRegistry } from './world-interactions.js';

describe('Bramble donation availability', () => {
  it('guides touch players to the cart before it names the donation', () => {
    const row = { motion: JSON.stringify(parked), item: 'apple', quantity: 0 };
    expect(freightView(row, 'touch')?.name).toBe('Bramble  Approach to donate');
    expect(freightView(row, 'touch-ready')?.name).toBe('Bramble  Donate 2 apples');
    expect(freightView(row)?.name).toBe('Bramble  [Shift+J] Donate 2 apples');
  });

  it('uses the same two-tile pickup radius for the action and Shift+J', () => {
    const edge = { x: 111.5 * TILE_SIZE_FIXED, y: 445.5 * TILE_SIZE_FIXED };
    expect(nearWillowCart(TOPSIDE_SPACE_ID, edge)).toBe(true);
    expect(nearWillowCart(TOPSIDE_SPACE_ID, { ...edge, x: edge.x + 1 })).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID + 1, edge)).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID)).toBe(false);
  });

  it('offers the donation as an action, but never before a person who stands farther off', () => {
    const registry = new WorldInteractionRegistry<null>(), donate = vi.fn(), talk = vi.fn(), at = { x: 110 * TILE_SIZE_FIXED, y: 445 * TILE_SIZE_FIXED };
    let free = true, person = false;
    registry.register('willow-cart', () => willowCartInteractions(free, donate));
    registry.register('people', () => person ? [{ kind: 'merchant', stableId: 'npc', x: at.x + 2 * TILE_SIZE_FIXED, y: at.y, prompt: '[E] Talk', activate: talk }] : []);
    expect(registry.resolve(null, at.x, at.y)?.prompt).toBe('[E] Donate 2 apples'); registry.resolve(null, at.x, at.y)!.activate(); expect(donate).toHaveBeenCalledTimes(1);
    person = true; expect(registry.resolve(null, at.x, at.y)?.prompt).toBe('[E] Talk'); person = false; free = false; expect(registry.resolve(null, at.x, at.y)).toBeNull();
  });
});
