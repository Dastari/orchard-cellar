import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { digGroundAt } from './digging.js';

const LEGEND: Record<string, string> = { '.': 'plains', b: 'beach', d: 'desert', w: 'freshwater', s: 'water', o: 'oasis_water', p: 'paving' };
const ground = (rows: readonly string[]) => (x: number, y: number) =>
  digGroundAt((tileX, tileY) => LEGEND[rows[tileY]?.[tileX] ?? ''] ?? null, x, y);

describe('shovel digging', () => {
  it('finds sand on beaches and in the desert, and nothing in grass or paving', () => {
    const at = ground(['bd.p']);
    expect([0, 1, 2, 3].map((x) => at(x, 0))).toEqual(['sand', 'sand', null, null]);
  });

  it('finds clay only in the shallow edge of fresh water', () => {
    const at = ground(['.......', '.wwwww.', '.wwwww.', '.wwwww.', '.......']);
    expect(at(1, 1)).toBe('clay');
    expect(at(3, 1)).toBe('clay');
    expect(at(3, 2)).toBeNull();
    expect(ground(['do'])(1, 0)).toBe('clay');
    expect(ground(['bs'])(1, 0)).toBeNull();
    expect(ground(['sw'])(1, 0)).toBeNull();
    expect(at(-1, -1)).toBeNull();
  });

  it('gives every shovel, and only shovels, the digging role and a drop for each ground', () => {
    const registry = bootstrapContentRegistry();
    const diggers = [...registry.items.values()].filter(({ tags }) => tags.includes('tool.dig'));
    expect(diggers.map(({ id }) => id).sort()).toEqual(['copper_', 'gold_', 'iron_', '', 'silver_', 'stone_'].map((kind) => `item:${kind}shovel`)
      .concat('item:shovel_round', 'item:spade_tulip').sort());
    for (const { tool, equip } of diggers) {
      expect(tool?.specialization).toBe('mining');
      expect(equip?.avatarAction).toBeTruthy();
    }
    for (const kind of ['sand', 'clay'] as const) {
      expect(registry.loots.get(`loot:dig_${kind}`)?.groups[0]?.entries[0]?.target).toEqual({ item: `item:${kind}`, min: 2, max: 2 });
    }
  });
});
