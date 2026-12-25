import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { buildContentRegistry } from '../content/registry.js';
import { advanceVillageOrderProgress, EMPTY_VILLAGE_ORDER_PROGRESS, villageOrderRewards } from '../village-order-milestones.js';
import { farmProduction, productionStock, type ProductionOptions, type ProductionState } from './production.js';

const registry = bootstrapContentRegistry();
const { create, apply, trace } = farmProduction(registry);
const town = 'willowharbour';
const owner = 'player:1';
const worker = registry.npcs.get('npc:willow_resident_farmer')!.runtimeId;
const cook = registry.npcs.get('npc:willow_cook')!.runtimeId;
const progress = ['carrot', 'potato', 'preserved_carrot'].reduce(
  (p, item) => advanceVillageOrderProgress(registry, p, item), EMPTY_VILLAGE_ORDER_PROGRESS);
const options: ProductionOptions = {
  owner, town, employees: [worker, cook], knowledge: { [cook]: villageOrderRewards(registry, progress, []) },
  bronze: 50, wage: 10, threshold: 0, target: 2, capacity: 4, seeds: { carrot: 2, potato: 1 },
};
const player = { town, resident: owner };
const lunch = { town, resident: cook, request: 'first', kind: 'cook' } as const;
const serve = { town, resident: cook, request: 'serve', kind: 'serve' } as const;
const attempt = { town, job: 'lunch/first', worker, generation: 1 };
const delivery = { ...attempt, request: 'deliver', kind: 'deliver', site: 'inn:pantry' } as const;
const units = (s: ProductionState, id: string) => productionStock(s).bins.find(b => b.bin === id)!.units;

function plant(policy = options) {
  const carrots = apply(create(policy), 0, { ...player, request: 'c', kind: 'plant', crop: 'carrot', count: 2 });
  return apply(carrots, 0, { ...player, request: 'p', kind: 'plant', crop: 'potato', count: 1 });
}
function harvest(policy = options) {
  const carrots = apply(plant(policy), 18000, { ...player, request: 'hc', kind: 'harvest', crop: 'carrot' });
  return apply(carrots, 18000, { ...player, request: 'hp', kind: 'harvest', crop: 'potato' });
}
const seal = { ...player, request: 'seal', kind: 'seal', quantity: 4 } as const;
const open = { ...player, request: 'open', kind: 'open' } as const;
function ready(policy = options) {
  return apply(apply(harvest(policy), 18000, seal), 54000, open);
}
function pickup(carrier = worker) {
  const offered = apply(ready(), 54001, lunch);
  const claim = { ...attempt, worker: carrier, request: 'claim', kind: 'claim', expires: 55000 } as const;
  const assigned = apply(offered, 54002, claim);
  return apply(assigned, 54003, { ...attempt, worker: carrier, request: 'pickup', kind: 'pickup', site: 'farm:lunch' });
}

describe('farm to inn', () => {
  it('goes on with an item that was published before anybody can get it, and keeps the crop in the ground', () => {
    const items = new Map(registry.items).set('item:unknown', { ...registry.items.get('item:carrot')!, id: 'item:unknown' });
    const later = farmProduction({ ...registry, items }), crop = { ...player, request: 'c', kind: 'plant', crop: 'carrot', count: 2 } as const;
    expect(later.trace).toEqual(trace);
    // A crop planted before the item came goes on after it.
    expect(later.apply(apply(create(options), 0, crop), 0, { ...crop, request: 'p', crop: 'potato', count: 1 })).toEqual(plant());
  });
  it('resumes after unrelated content updates but keeps active batches pinned to their production rules', () => {
    function edit(id: string, patch: Record<string, unknown>) {
      const next = buildContentRegistry([...registry.definitions.values()].map(def => ({
        id: def.id, kind: def.kind, json: def.id === id ? { ...def, ...patch } : def,
      })));
      expect(next.report.valid).toBe(true);
      expect(next.registry.contentHash).not.toBe(registry.contentHash);
      return farmProduction(next.registry);
    }
    const saved: ProductionState = JSON.parse(JSON.stringify(plant()));
    const command = { ...player, request: 'resume', kind: 'harvest', crop: 'potato' } as const;
    const unrelated = edit('item:raw_fish', { displayName: 'Fresh fish' });
    const legacy = { ...saved };
    delete legacy.productionHash;
    expect(() => unrelated.apply(legacy, 18000, command)).toThrow('invalid context');
    const upgraded = apply(legacy, 18000, command);
    expect(upgraded.productionHash).toBe(saved.productionHash);
    expect(unrelated.apply(upgraded, 18001, command)).toBe(upgraded);
    const harvested = unrelated.apply(saved, 18000, command);
    expect(units(harvested, 'item:potato')).toBe(3);
    expect(unrelated.apply(harvested, 18001, command)).toBe(harvested);
    const changed = edit('crop:potato', { harvestQuantity: 4 });
    expect(() => changed.apply(saved, 18000, command)).toThrow('invalid context');
    expect(units(saved, 'item:potato')).toBe(0);
  });

  it('requires real seed sources, growth, a full minimum barrel batch and learned recipe', () => {
    for (const crop of ['carrot', 'potato']) {
      expect(trace.items.find(i => i.id === 'item:' + crop + '_seeds')?.sources.some(s => s.kind === 'shop')).toBe(true);
    }
    expect(() => apply(plant(), 17999, { ...player, request: 'early', kind: 'harvest', crop: 'carrot' })).toThrow('immature');
    const raw = harvest();
    expect(units(raw, 'item:carrot')).toBe(4);
    expect(units(raw, 'item:potato')).toBe(3);
    expect(() => apply(raw, 18000, { ...seal, quantity: 3 })).toThrow('invalid batch');
    expect(() => apply(raw, 18000, lunch)).toThrow('missing item:preserved_carrot');
    expect(() => apply(apply(raw, 18000, seal), 53999, open)).toThrow('not ready');
    expect(() => apply(ready(), 54000, { ...lunch, resident: owner })).toThrow('not learned');
    expect(() => plant({ ...options, seeds: { carrot: 1, potato: 1 } })).toThrow('missing item:carrot_seeds');
  });

  it.each([worker, owner])('resumes a haul by %s, pays once and serves once', carrier => {
    const carrying = pickup(carrier);
    expect(() => apply(carrying, 54004, serve)).toThrow('missing item:pantry_lunch');
    const deliver = { ...delivery, worker: carrier };
    const finish = (s: ProductionState) => apply(apply(s, 54100, deliver), 54101, serve);
    const end = finish(JSON.parse(JSON.stringify(carrying)));
    expect(end).toEqual(finish(carrying));
    expect(apply(apply(end, 54102, deliver), 54103, serve)).toBe(end);
    expect(end.ledger.accounts.map(a => a.bronze)).toEqual(carrier === owner ? [40, 10, 0, 0] : [40, 0, 10, 0]);
    expect(units(end, 'item:potato')).toBe(2);
    expect(units(end, 'item:preserved_carrot')).toBe(3);
    expect(units(end, 'inn:pantry')).toBe(0);
    const stock = productionStock(end);
    expect(stock.deliveries).toMatchObject([{ town, resident: carrier, job: attempt.job, bin: 'inn:pantry',
      item: 'item:pantry_lunch', tick: 54100, quantity: 1, wage: 10 }]);
    expect(stock.receipts.at(-1)).toMatchObject({ town, resident: cook, tick: 54101, restoreCenti: 3600 });
  });

  it('counts inbound stock and automatically reorders after service', () => {
    const next = apply(pickup(), 54004, { ...lunch, request: 'second' });
    expect(next.ledger.jobs).toHaveLength(1);
    const served = apply(apply(next, 54100, delivery), 54101, serve);
    expect(served.ledger.jobs.map(j => j.phase)).toEqual(['settled', 'offered']);
    expect(() => apply(served, 54102, { ...serve, town: 'elsewhere' })).toThrow('invalid context');
    expect(() => apply(served, 54102, { ...lunch, request: 'serve' })).toThrow('reused');
  });

  it('returns a cancelled lot without pay and rejects stale delivery', () => {
    const cancelled = apply(pickup(), 54004, { town, job: attempt.job, generation: 1, kind: 'cancel', request: 'stop' });
    expect(() => apply(cancelled, 54100, delivery)).toThrow('stale');
    const returned = apply(cancelled, 54101, { ...attempt, generation: 2, kind: 'return', request: 'return', site: 'farm:lunch' });
    expect(units(returned, 'farm:lunch')).toBe(1);
    expect(returned.ledger.accounts[0]?.bronze).toBe(50);
    expect(productionStock(returned).deliveries).toEqual([]);
  });

  it('reserves return space while in transit and keeps blocked deliveries unpaid', () => {
    const carrying = pickup();
    // Simulate a full dispatch shelf before departure, with three other lunches still on it.
    carrying.ledger.bins.find(b => b.id === 'farm:lunch')!.units = 3;
    expect(() => apply(carrying, 54004, { ...lunch, request: 'extra' })).toThrow('full farm:lunch');
    const blocked = apply(carrying, 54005, { kind: 'access', town, request: 'close', bin: 'inn:pantry', blocked: true });
    expect(() => apply(blocked, 54100, delivery)).toThrow('blocked');
    expect(blocked.ledger.accounts[0]?.bronze).toBe(50);
    const expired = apply(blocked, 55000, { town, kind: 'advance', request: 'timeout' });
    const returned = apply(expired, 55001, { ...attempt, generation: 2, kind: 'return', request: 'back', site: 'farm:lunch' });
    expect(units(returned, 'farm:lunch')).toBe(4);
  });

  it('fills to the configured target without offering excess production', () => {
    const first = apply(ready({ ...options, threshold: 1 }), 54001, lunch);
    const second = apply(first, 54002, { ...lunch, request: 'second' });
    const third = apply(second, 54003, { ...lunch, request: 'third' });
    expect(third.ledger.jobs.map(j => j.id)).toEqual(['lunch/first', 'lunch/second']);
    expect(() => apply(third, 54004, { ...lunch, request: 'fourth' })).toThrow('missing item:potato');
    expect(units(third, 'item:preserved_carrot')).toBe(1);
  });

  it('keeps unfunded meals in stock and rejects overflow atomically', () => {
    const stock = apply(ready({ ...options, bronze: 9 }), 54001, lunch);
    expect(stock.shortage).toBe('insufficient funds');
    expect(stock.ledger.jobs).toHaveLength(0);
    expect(units(stock, 'farm:lunch')).toBe(1);
    const small = plant({ ...options, capacity: 3 });
    expect(() => apply(small, 18000, { ...player, request: 'hc', kind: 'harvest', crop: 'carrot' })).toThrow('full');
    expect(small.plots).toHaveLength(2);
  });
});

it('works out the way from farm to inn once for a set of content', () => {
  expect(farmProduction(registry)).toBe(farmProduction(registry));
  expect(farmProduction({ ...registry })).not.toBe(farmProduction(registry));
});
