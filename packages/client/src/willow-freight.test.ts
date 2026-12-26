import { describe, expect, it, vi } from 'vitest';
import { TILE_SIZE_FIXED, tileTargetBounds, TOPSIDE_SPACE_ID, decksOver, type CollisionMap } from '@orchard/sim';
import { parked } from '@orchard/sim/living/freight';
import { freightCollision, freightView, nearWillowCart, willowCartInteractions } from './willow-freight.js';
import { WorldInteractionRegistry } from './world-interactions.js';

describe('Bramble donation availability', () => {
  it('guides touch players to the cart before it names the donation', () => {
    const row = { motion: JSON.stringify(parked), item: 'apple', quantity: 0 };
    expect(freightView(row, 'touch')?.name).toBe('Bramble  Approach to donate');
    expect(freightView(row, 'touch-ready')?.name).toBe('Bramble  Donate 2 apples');
    expect(freightView(row)?.name).toBe('Bramble  Donate 2 apples');
  });

  it('stands in the way on the ground, but not on a deck, as in the world', () => {
    const row = { motion: JSON.stringify(parked), item: 'apple', quantity: 0 }, open = { width: 512, height: 512, blocked: new Uint8Array(512 * 512) } as CollisionMap, boxes = freightCollision(row, open).obstacles!;
    const rows = Array.from({ length: 12 }, () => '.'.repeat(12)), over = { ...open, ...decksOver('ground', [{ id: 'yard', tileX: 104, tileY: 438, height: 0, rows, ends: [] }]) };
    expect(boxes.length).toBeGreaterThan(0); expect(freightCollision(row, over).obstacles).toEqual([]);
  });

  it('uses the same two-tile pickup radius for the action and Shift+J', () => {
    const edge = { x: 111.5 * TILE_SIZE_FIXED, y: 445.5 * TILE_SIZE_FIXED };
    expect(nearWillowCart(TOPSIDE_SPACE_ID, edge)).toBe(true);
    expect(nearWillowCart(TOPSIDE_SPACE_ID, { ...edge, x: edge.x + 1 })).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID + 1, edge)).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID)).toBe(false);
  });

  it('does not offer what the world refuses: a lamp post between the player and the cart', () => {
    const south = { x: 109.5 * TILE_SIZE_FIXED, y: 447.5 * TILE_SIZE_FIXED }, beside = { x: 111 * TILE_SIZE_FIXED, y: 446.5 * TILE_SIZE_FIXED };
    const open = { width: 512, height: 512, blocked: new Uint8Array(512 * 512), obstacles: [] } as unknown as CollisionMap, post = { ...open, obstacles: [tileTargetBounds({ tileX: 109, tileY: 446 })] };
    expect(nearWillowCart(TOPSIDE_SPACE_ID, south, open)).toBe(true);
    expect(nearWillowCart(TOPSIDE_SPACE_ID, south, post)).toBe(false);
    expect(nearWillowCart(TOPSIDE_SPACE_ID, beside, post)).toBe(true);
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
