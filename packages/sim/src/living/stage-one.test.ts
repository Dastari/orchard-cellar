import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { materialGaps, supplyGraph, traceSupply } from './supply.js';
import { innFixture, overnightRoute, validateTownPlan, type Town } from './towns.js';

const registry = bootstrapContentRegistry();

describe('Living World supply evidence', () => {
  const graph = supplyGraph(registry);
  it('classifies the bootstrap catalogue without dropping residents or inventing sources', () => {
    expect(graph.items).toHaveLength(1643);
    expect(graph.methods).toHaveLength(1323);
    expect(graph.residents).toHaveLength(63);
    expect(graph.residents.find(r => r.id === 'npc:fisherman_fin')?.routine).toBe('fishing_cycle');
    expect(graph.items.filter(i => i.disposition === 'pending-source')).toHaveLength(7);
    expect(graph.items.filter(i => i.disposition === 'dormant')).toHaveLength(7);
    expect(graph.items.find(i => i.id === 'item:homestead_deed')?.disposition).toBe('restricted');
    expect(materialGaps(graph, true)).not.toContain('item:field_map');
    expect(graph.items.find(i => i.id === 'item:river_heart')?.sources).toEqual([{ kind: 'encounter', id: 'enemy:river_giant' }]);
    expect(materialGaps(graph, true)).toEqual([]);
    expect(materialGaps(graph, false)).toContain('item:carrot_seeds');
  });

  it('traces the ink and the faded leaf through the press to the bound chapter', () => {
    const supply = traceSupply(graph, 'item:kindle_chapter');
    expect(supply.items.map(item => item.id)).toEqual(expect.arrayContaining(['item:ink', 'item:kindle_page_2_faded', 'item:kindle_page_2']));
    expect(supply.methods.find(method => method.id === 'spell_trail:kindle:2')).toMatchObject({
      station: 'station.bookbinding', outputs: [{ item: 'item:kindle_page_2', count: 1 }],
    });
  });

  it('shows alternate ways to obtain supper and upstream farm deliveries', () => {
    const fish = traceSupply(graph, 'item:cooked_fish');
    expect(fish.methods).toMatchObject([
      // Every fish of the seasons can be cooked too.
      { id: 'process:cook_bream' }, { id: 'process:cook_burbot' }, { id: 'process:cook_carp' }, { id: 'process:cook_eel' },
      { id: 'process:cook_fish', ticks: 800, fuelOptions: ['item:coal', 'item:wood', 'item:plank'] },
      { id: 'process:cook_perch' }, { id: 'process:cook_pike' }, { id: 'process:cook_sturgeon' }, { id: 'process:cook_trout' },
      { id: 'recipe:planks' },
      // A crate gives back the planks that were packed into it, and is tied with a rope.
      { id: 'recipe:unpack_plank_crate' },
      { id: 'process:mill_planks' },
      { id: 'process:saw_planks' },
      { id: 'process:pack_plank_crate' },
      { id: 'recipe:rope' },
      { id: 'recipe:rope_walk_rope' },
      { id: 'recipe:spin_string' },
      { id: 'recipe:string' },
      { id: 'process:spin_string' },
    ]);
    expect(graph.items.find(({ id }) => id === 'item:water')?.sources).toEqual([{ kind: 'pump', id: 'machine:water_pump' }]);
    expect(fish.items[0]?.sources).toContainEqual({ kind: 'shop', id: 'shop:willow_cook' });
    expect(fish.items.find(item => item.id === 'item:raw_fish')?.sources).toContainEqual({ kind: 'loot', id: 'loot:fishing_pool' });
    const carrots = traceSupply(graph, 'item:preserved_carrot');
    expect(carrots.methods.map(m => m.id)).toEqual(['process:preserve_carrot', 'crop:carrot']);
    expect(carrots.items[2]?.sources).toContainEqual({ kind: 'shop', id: 'shop:farmer_supplies' });
    expect(carrots.items[0]?.usedBy).toContain('npc:willow_cook/pantry_carrots');
    expect(() => traceSupply(graph, 'item:unknown')).toThrow('Unknown item');
  });

  it('counts repeated pattern cells and preserves co-products as one batch', () => {
    expect(graph.methods.find(m => m.id === 'recipe:anvil')?.inputs).toEqual([{ item: 'item:iron_bar', count: 7 }]);
    const press = graph.methods.filter(m => m.id === 'process:press_apple');
    expect(press).toHaveLength(1);
    expect(press[0]?.outputs.map(o => o.item)).toEqual(['item:must', 'item:pomace']);
    expect(press[0]?.inputs).toEqual([{ item: 'item:apple', count: 1 }]);
  });

  it('rejects a new orphan and dangling material references', () => {
    const items = new Map(registry.items);
    items.set('item:unknown', { ...items.get('item:carrot')!, id: 'item:unknown' });
    expect(() => supplyGraph({ ...registry, items })).toThrow('Unclassified items: item:unknown');
    items.delete('item:raw_fish');
    expect(() => supplyGraph({ ...registry, items })).toThrow('Missing active item item:raw_fish');
  });

  it('keeps a closed material cycle unreachable until a source exists', () => {
    const items = ['a','b'].map(id => ({ id, sources: [], producedBy: [id], usedBy: [], disposition: 'ordinary' as const }));
    const cycle = { ...graph, items, methods: ['a','b'].map(id => ({ id,
      inputs: [{ item: id === 'a' ? 'b' : 'a', count: 1 }], outputs: [{ item: id, count: 1 }] })) };
    expect(materialGaps(cycle, true)).toEqual(['a','b']);
    expect(traceSupply(cycle, 'a').methods).toHaveLength(2);
  });
});

describe('Living World people and places', () => {
  it('preserves both legacy homes while walking separate inn routes from entry to bed to exit', () => {
    const plan = innFixture(registry);
    const before = structuredClone(plan);
    const homes = [...registry.npcs.values()].map(n => ({ ...n.home }));
    const [willow, control] = plan.towns;
    expect(willow!.sites.find(s => s.id === 'landing')).toMatchObject({ spaceId: 0, tileX: 204, tileY: 400 });
    expect(willow!.services[0]!.id).toBe(control!.services[0]!.id);
    expect(willow!.budgetBronze).not.toBe(control!.budgetBronze);
    const nights = willow!.residents.map(r => overnightRoute(registry, plan, willow!.id, r.runtimeId));
    expect(new Set(nights.map(n => n.bed)).size).toBe(2);
    for (const n of nights) {
      expect(n.inbound[0]).toEqual({ tileX: n.enter.toTileX, tileY: n.enter.toTileY });
      expect(n.inbound.at(-1)).toEqual(n.outbound[0]);
      expect(n.outbound.at(-1)).toEqual({ tileX: n.exit.fromTileX, tileY: n.exit.fromTileY });
      expect(n.sleepTick).toBeLessThan(n.wakeTick);
      for (const path of [n.inbound, n.outbound]) {
        for (const [i, p] of path.slice(1).entries()) {
          expect(Math.abs(path[i]!.tileX - p.tileX) + Math.abs(path[i]!.tileY - p.tileY)).toBe(1);
        }
      }
    }
    expect(plan).toEqual(before);
    expect([...registry.npcs.values()].map(n => n.home)).toEqual(homes);
    expect(() => overnightRoute(registry, plan, 'control', nights[0]!.runtimeId)).toThrow('outside town');
  });

  const invalid: [string, (town: Town) => void, string][] = [
    ['double booking', t => { t.residents[1]!.room = t.residents[0]!.room; }, 'Duplicate bed assignment'],
    ['aliased bed', t => { t.rooms[1]!.bed = t.rooms[0]!.bed; }, 'Duplicate bed'],
    ['duplicate actor', t => { t.residents[1]!.runtimeId = t.residents[0]!.runtimeId; }, 'Duplicate or unknown resident'],
    ['missing room', t => { t.residents[0]!.room = 'missing'; }, 'Invalid home'],
    ['wrong door', t => { t.routes[0]!.exitPortal = t.routes[0]!.enterPortal; }, 'Invalid portal pair'],
    ['unmapped site', t => { t.sites[0]!.tileX = -1; }, 'Invalid site'],
    ['unknown action', t => { t.services[0]!.action = 'missing'; }, 'Invalid service'],
    ['closed service', t => { t.services[0]!.end = 1; }, 'Invalid hours'],
    ['outside hours', t => { t.shifts[0]!.start = 0; }, 'Invalid shift'],
    ['overlap', t => { t.shifts.push(t.shifts[0]!); }, 'Invalid shift'],
    ['fractional wage', t => { t.shifts[0]!.payBronze = 0.5; }, 'Invalid bronze'],
    ['unfunded shift', t => { t.budgetBronze = 29; }, 'Unfunded shifts'],
  ];
  it.each(invalid)('rejects %s', (_, edit, message) => {
    const plan = innFixture(registry);
    edit(plan.towns[0]!);
    expect(() => validateTownPlan(registry, plan)).toThrow(message);
  });
  it('fails closed on a different content revision', () => {
    expect(() => validateTownPlan(registry, { ...innFixture(registry), contentHash: 'old' })).toThrow('Stale town plan');
  });
});
