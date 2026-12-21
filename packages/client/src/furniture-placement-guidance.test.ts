import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { furniturePlacementPlace, furniturePlacementPrompt, furniturePlacementRefusal } from './furniture-placement-guidance.js';

describe('held furniture guidance (BUG-015)', () => {
  it('is ready only in a home the player may build in', () => {
    expect(furniturePlacementPlace({ generator: 'residence', canBuild: true })).toBe('ready');
    expect(furniturePlacementPlace({ generator: 'residence', canBuild: false })).toBe('no_access');
    for (const generator of ['homestead', 'cellar', 'overworld']) {
      expect(furniturePlacementPlace({ generator, canBuild: true })).toBe('outside');
    }
  });

  it('offers F and furnish mode at home, on keyboard and touch', () => {
    expect(furniturePlacementPrompt('ready', 'RUSTIC BED', false)).toBe('[F] PLACE RUSTIC BED  [B] FURNISH');
    expect(furniturePlacementPrompt('ready', 'RUSTIC BED', true)).toBe('[F] PLACE RUSTIC BED  HAMMER FURNISH');
  });

  it('never offers F where it cannot work, and says what to do instead', () => {
    for (const place of ['no_access', 'outside'] as const) {
      expect(furniturePlacementPrompt(place, 'RUSTIC BED', false)).not.toContain('[F]');
    }
    expect(furniturePlacementPrompt('outside', 'RUSTIC BED', false)).toBe('RUSTIC BED GOES INSIDE YOUR HOME');
    expect(furniturePlacementRefusal('outside', true)).toContain('GO IN');
    expect(furniturePlacementRefusal('outside', false)).toContain('MARLOW');
    expect(furniturePlacementRefusal('no_access', true)).toContain('BUILDER');
  });

  it('places from the F key through the furnish-mode check, and explains itself only after every other action', () => {
    const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
    const handler = source.slice(source.indexOf("if (event.code === 'KeyF' && !event.repeat)"));
    const place = handler.indexOf('placeFurnitureAt(tile, furniture.itemKind)');
    const refuse = handler.indexOf('furniturePlacementRefusal(');
    expect(place).toBeGreaterThan(0);
    expect(place).toBeLessThan(handler.indexOf('toggleHomesteadGate()'));
    expect(refuse).toBeGreaterThan(handler.indexOf("'CHEST PICKED UP'"));
    expect(source.match(/network\.placeHearthFurniture\(/g)).toHaveLength(1);
  });
});
