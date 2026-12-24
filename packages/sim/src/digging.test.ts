import { describe, expect, it } from 'vitest';
import { rollLoot } from './behaviour/handlers/loot.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { digGroundAt } from './digging.js';

const LEGEND: Record<string, string> = { '.': 'plains', b: 'beach', k: 'black_beach', d: 'desert', w: 'freshwater', s: 'water', o: 'oasis_water', p: 'paving' };
const ground = (rows: readonly string[]) => (x: number, y: number) =>
  digGroundAt((tileX, tileY) => LEGEND[rows[tileY]?.[tileX] ?? ''] ?? null, x, y);

describe('shovel digging', () => {
  it('finds sand on beaches and in the desert, and nothing in grass or paving', () => {
    const at = ground(['bdk.p']);
    expect([0, 1, 2, 3, 4].map((x) => at(x, 0))).toEqual(['sand', 'sand', 'sand', null, null]);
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

  it('brings up small amounts of pond slime beside clay from shallow fresh water', () => {
    const registry = bootstrapContentRegistry();
    let slimeDrops = 0;
    const trials = 200;
    for (let i = 0; i < trials; i += 1) {
      const { drops } = rollLoot(registry.loots, { lootId: 'loot:dig_clay', seedParts: [1, 'dig', i, 10, BigInt(i), 'player'] });
      expect(drops.find((d) => d.itemKind === 'clay')?.quantity).toBe(2);
      const slime = drops.find((d) => d.itemKind === 'pond_slime');
      if (slime !== undefined) {
        expect(slime.quantity).toBe(1);
        slimeDrops += 1;
      }
    }
    expect(slimeDrops).toBeGreaterThan(20);
    expect(slimeDrops).toBeLessThan(90);
  });
});
