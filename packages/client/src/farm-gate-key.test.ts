import { bootstrapContentRegistry } from '@orchard/sim';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { swingKeyIntent, swingKeyOpensGate } from './selected-item-use.js';

const items = bootstrapContentRegistry().items;
const intent = { hasAuthoredSwing: true, resourceTargeted: false, cellarWallInReach: false, cellarToolReady: false } as const;

describe('F at the gate of a farm', () => {
  // Everybody starts with the axe in hand, and the hint said "[F] Open farm gate" while F swung it.
  it.each(['axe', 'pickaxe'])('opens it with the %s in hand', kind => {
    expect(items.get(`item:${kind}`)).toBeDefined();
    expect(swingKeyOpensGate(swingKeyIntent(intent), false, items.get(`item:${kind}`))).toBe(true);
  });
  it('still chops the tree beside it, mends at an anvil and digs a cellar wall', () => {
    const axe = items.get('item:axe');
    expect(swingKeyOpensGate(swingKeyIntent({ ...intent, resourceTargeted: true }), true, axe)).toBe(false);
    expect(swingKeyOpensGate(swingKeyIntent({ ...intent, anvilRepairReady: true }), false, axe)).toBe(false);
    expect(swingKeyOpensGate(swingKeyIntent({ ...intent, cellarWallInReach: true, cellarToolReady: true }), false, axe)).toBe(false);
  });
  it('is asked before the swing, and with the words of the place', () => {
    const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
    expect(source.indexOf('if (swingGate !== null)')).toBeLessThan(source.indexOf("if (swingIntent === 'swing')"));
    expect(source).toContain('`[F] ${FARM_WAY_WORDS[nextFarmWay(farmGate.way)].offer}`');
  });
});
