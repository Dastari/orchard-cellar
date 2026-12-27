import { bootstrapContentRegistry, HUNGER_LOW_CENTI, TILE_SIZE_FIXED } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { hungerHint, needsHungerHint } from './hunger-hint.js';

const registry = bootstrapContentRegistry(), at = (x: number, y: number) => ({ x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED });

describe('the first hunger', () => {
  it('is told once it hurts, to somebody who never cooked', () => {
    expect(needsHungerHint(HUNGER_LOW_CENTI + 1, [])).toBe(false);
    expect(needsHungerHint(HUNGER_LOW_CENTI, [{ statisticKind: 'food_eaten', value: 3n }])).toBe(true);
    expect(needsHungerHint(0, [{ statisticKind: 'food_cooked', value: 1n }])).toBe(false);
  });
  it('names the nearest fire and the way there', () => {
    expect(hungerHint(registry, 0, at(340, 363))).toBe("You are hungry. Meat cooks on a fire: the nearest is at Marlow's Camp, to the north-west. Your Camp Pack has a fire too.");
    expect(hungerHint(registry, 0, at(336, 330))).toContain('to the south.');
    expect(hungerHint(registry, 0, at(400, 319))).toMatch(/Fin/u);
  });
  it('knows only the pack when no fire is near', () => {
    for (const words of [hungerHint(registry, 0, at(700, 700)), hungerHint(registry, 77, at(340, 363))]) expect(words).toBe('You are hungry. Meat and fish cook on any fire. Your Camp Pack has a fire too.');
  });
});
