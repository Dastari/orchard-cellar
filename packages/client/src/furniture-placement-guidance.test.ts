import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { furniturePlacementPlace, furniturePlacementPrompt, furniturePlacementRefusal } from './furniture-placement-guidance.js';
import { swingKeyIntent } from './selected-item-use.js';

describe('held furniture guidance (BUG-015)', () => {
  it('is ready only in a home the player may build in', () => {
    expect(furniturePlacementPlace({ generator: 'residence', canBuild: true })).toBe('ready');
    expect(furniturePlacementPlace({ generator: 'residence', canBuild: false })).toBe('no_access');
    for (const generator of ['homestead', 'cellar', 'overworld']) {
      expect(furniturePlacementPlace({ generator, canBuild: true })).toBe('outside');
    }
  });

  it('offers F and furnish mode at home, on keyboard and touch', () => {
    expect(furniturePlacementPrompt('ready', 'Rustic Bed', false)).toBe('[F] Place Rustic Bed  [B] Furnish');
    expect(furniturePlacementPrompt('ready', 'Rustic Bed', true)).toBe('[F] Place Rustic Bed  Hammer Furnish');
  });

  it('never offers F where it cannot work, and says what to do instead', () => {
    for (const place of ['no_access', 'outside'] as const) {
      expect(furniturePlacementPrompt(place, 'Rustic Bed', false)).not.toContain('[F]');
    }
    expect(furniturePlacementPrompt('outside', 'Rustic Bed', false)).toBe('Rustic Bed goes inside your home');
    expect(furniturePlacementRefusal('outside', true, 'Somebody')).toContain('Go in');
    expect(furniturePlacementRefusal('outside', false, 'Somebody')).toContain('Somebody sells homestead deeds');
    expect(furniturePlacementRefusal('no_access', true, 'Somebody')).toContain('builder');
  });

  it('places from the F key through the furnish-mode check, and explains itself only after every other action', () => {
    const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
    const handler = source.slice(source.indexOf("if (event.code === 'KeyF' && !event.repeat)"));
    const place = handler.indexOf('placeFurnitureAt(tile, furniture.itemKind)');
    const refuse = handler.indexOf('furniturePlacementRefusal(');
    expect(place).toBeGreaterThan(0);
    // The gate is asked before a tool swings, but furniture never swings: with a piece in hand it is placed first.
    expect(handler).toContain('toggleFarmGate(farmGate)');
    expect(place).toBeLessThan(handler.indexOf('toggleFarmGate(farmGate)'));
    expect(swingKeyIntent({ hasAuthoredSwing: false, resourceTargeted: false, cellarWallInReach: false, cellarToolReady: false })).toBe('contextual');
    expect(refuse).toBeGreaterThan(handler.indexOf("'Chest picked up'"));
    expect(source.match(/network\.placeHearthFurniture\(/g)).toHaveLength(1);
  });
});
