import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRows, buildContentRegistry } from '@orchard/sim';
import { memoryStoneNote, showMemoryStones, uiDurabilityFraction } from './item-durability.js';
import { OverworldUi } from './overworld-ui.js';
import { paintLookSlotOver } from './kit/components/slot-look.js';

const registry = buildContentRegistry(bootstrapContentRows()).registry;
const tools = ['axe', 'hoe', 'pickaxe', 'shovel'].flatMap(tool => (
  ['', 'stone_', 'copper_', 'gold_', 'silver_', 'iron_'].map(material => `${material}${tool}`)
));

describe('authored inventory durability', () => {
  it('shows full, worn and broken durability for every material tool', () => {
    expect(tools).toHaveLength(24);
    for (const tool of tools) {
      const maximum = registry.items.get(`item:${tool}`)!.durability!.max;
      expect(uiDurabilityFraction(tool, undefined, registry), tool).toBe(1);
      expect(uiDurabilityFraction(tool, maximum, registry), tool).toBe(1);
      expect(uiDurabilityFraction(tool, maximum - 1, registry), tool).toBeCloseTo((maximum - 1) / maximum);
      expect(uiDurabilityFraction(tool, 0, registry), tool).toBe(0);
    }
    expect(uiDurabilityFraction('wood', 10, registry)).toBeNull();
  });

  it('shows the journeys of a memory stone, not the number of its place', () => {
    expect(uiDurabilityFraction('memory_stone', 4, registry)).toBeCloseTo(.4);
    showMemoryStones({ journeys: number => number === 41 ? 3 : null, note: (kind, number) => `${kind} ${number}` });
    try { expect(uiDurabilityFraction('memory_stone_ash', 41, registry)).toBeCloseTo(.3); expect(memoryStoneNote('memory_stone_ash', 41)).toBe('memory_stone_ash 41'); } finally { showMemoryStones({ journeys: () => null, note: () => null }); }
  });

  it('uses active maxima and never revives durability removed from authored content', () => {
    const source = registry.items.get('item:iron_axe')!;
    const authored = { ...registry, items: new Map(registry.items) };
    authored.items.set('item:iron_axe', { ...source, durability: { ...source.durability!, max: 1000 } });
    expect(uiDurabilityFraction('iron_axe', 250, authored)).toBe(0.25);
    const { durability: _removed, ...inert } = registry.items.get('item:axe')!;
    void _removed;
    authored.items.set('item:axe', inert);
    expect(uiDurabilityFraction('axe', 100, authored)).toBeNull();
  });

  it('draws broken indicators for all 24 tools, on a slot and on the legacy window', () => {
    const context = {
      fillStyle: '', fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), setTransform: vi.fn(),
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    };
    const rect = { x: 0, y: 0, width: 28, height: 31 };
    for (const itemKind of tools) {
      context.fillRect.mockClear();
      OverworldUi.prototype['drawDurabilityBar'].call(
        { model: { contentRegistry: registry } } as unknown as OverworldUi,
        context as unknown as CanvasRenderingContext2D, rect, itemKind, 0,
      );
      expect(context.fillRect, itemKind).toHaveBeenCalledTimes(2);
      context.fillRect.mockClear();
      // A broken tool: the empty bar and the sign of a broken thing.
      const wear = uiDurabilityFraction(itemKind, 0, registry); expect(wear, itemKind).toBe(0);
      paintLookSlotOver(context as unknown as CanvasRenderingContext2D, rect, { quality: 'common', hasItem: true, wear });
      const broken = context.fillRect.mock.calls.length; context.fillRect.mockClear();
      paintLookSlotOver(context as unknown as CanvasRenderingContext2D, rect, { quality: 'common', hasItem: true, wear: .5 });
      expect(broken, itemKind).toBeGreaterThan(context.fillRect.mock.calls.length);
    }
  });
});
