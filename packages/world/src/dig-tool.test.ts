import { bootstrapContentRegistry, runtimeToolDefinition, TILE_SIZE_FIXED } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { digToolUseResult } from './world-rules.js';

const registry = bootstrapContentRegistry();
const shovel = runtimeToolDefinition(registry, 'shovel');
const player = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
const dig = (tileX: number, ground: 'sand' | 'clay' | null, occupied = false, tool = shovel) =>
  digToolUseResult(player, player, tileX, 10, ground, occupied, tool);

describe('shovel authority', () => {
  it('digs only within reach and only where the ground holds something', () => {
    expect(dig(11, 'sand')).toBe('ok');
    expect(dig(13, 'sand')).toBe('out_of_range');
    expect(dig(11, null)).toBe('nothing_to_dig');
  });
  it('digs clay out of water that blocks walking, but not sand under an obstacle', () => {
    expect(dig(11, 'clay', true)).toBe('ok');
    expect(dig(11, 'sand', true)).toBe('tile_occupied');
  });
  it('refuses other tools', () => {
    expect(dig(11, 'sand', false, runtimeToolDefinition(registry, 'hoe'))).toBe('wrong_tool');
    expect(dig(11, 'sand', false, null)).toBe('wrong_tool');
  });
});
