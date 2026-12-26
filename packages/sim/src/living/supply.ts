import { questContentEffects, questContentGoals, questRewardItems } from '../content/quest-definition.js';
import { pageMendMaterials, pageMendTicks, trailBindTicks } from '../grimoire.js';
import type { ContentRegistry } from '../content/registry.js';

type Quantity = { readonly item: string; readonly count: number };
type Method = {
  id: string;
  inputs: readonly Quantity[];
  outputs: readonly Quantity[];
  station?: string;
  ticks?: number;
  fuelOptions?: readonly string[];
  knowledge?: boolean;
  skill?: { skillNode: string; minimumRank: number };
};
type Source = { kind: 'loot' | 'encounter' | 'quest-grant' | 'quest-resource' | 'quest-reward' | 'fruit' | 'seed-roll' | 'hive' | 'pump' | 'bed' | 'animal' | 'shop' | 'starter' | 'spell' | 'town' | 'bench'; id: string };
type Evidence = { sources: Source[]; producedBy: string[]; usedBy: string[] };

function disposition(tags: readonly string[], evidence: Evidence) {
  if (tags.includes('item.prototype')) return 'dormant';
  if (tags.includes('material.pending_source')) return 'pending-source';
  if (!evidence.producedBy.length && !evidence.sources.length) return 'unclassified';
  if (tags.some(t => ['item.document', 'item.quest', 'item.guardian_seal', 'item.quest_unique'].includes(t))) return 'restricted';
  return 'ordinary';
}

// Each method owns one batch. Multiple output items reference that same batch.
// A source records registry evidence only. Access, stock and roll success are conditional.
// Tools and tests stop at an item that nobody can get yet. The running world only looks a trace up in it and goes on:
// an item published before its first source may not stop everybody's step.
export function supplyGraph(registry: ContentRegistry, { incomplete = false }: { readonly incomplete?: boolean } = {}) {
  const evidence = new Map<string, Evidence>();
  for (const item of registry.items.values()) {
    if (!item.retired) evidence.set(item.id, { sources: [], producedBy: [], usedBy: [] });
  }
  const methods = new Map<string, Method>();
  function lookup(id: string) {
    const found = evidence.get(id);
    if (!found) throw new Error('Missing active item ' + id);
    return found;
  }
  function source(item: string, kind: Source['kind'], id: string) {
    const { sources } = lookup(item);
    if (!sources.some(s => s.kind === kind && s.id === id)) sources.push({ kind, id });
  }
  function method(batch: Method) {
    if (methods.has(batch.id)) throw new Error('Duplicate method ' + batch.id);
    methods.set(batch.id, batch);
    for (const input of batch.inputs) lookup(input.item).usedBy.push(batch.id);
    for (const fuel of batch.fuelOptions ?? []) lookup(fuel).usedBy.push(batch.id);
    for (const output of batch.outputs) lookup(output.item).producedBy.push(batch.id);
  }
  // The public trail describes how the pages are restored and bound. Where each one
  // turns up, and the clues on it, belong to the world alone.
  for (const trail of registry.spellTrails.values()) {
    if (trail.retired) continue;
    const station = 'station.bookbinding';
    for (const page of trail.pages) {
      const parts = page.halves ?? [page.fadedItem ?? page.sealedItem ?? page.item];
      for (const item of parts) source(item, 'spell', trail.id);
      if (page.state === 'whole') continue;
      const mend = page.state !== 'sealed';
      method({
        id: `${trail.id}:${page.number}`,
        inputs: [...parts.map(item => ({ item, count: 1 })), ...pageMendMaterials(page)],
        outputs: [{ item: page.item, count: 1 }],
        ...(mend && { station, ticks: pageMendTicks(page) }),
      });
    }
    method({
      id: trail.id, station, ticks: trailBindTicks(trail),
      inputs: [...trail.pages.map(({ item }) => ({ item, count: 1 })), ...trail.binding.materials],
      outputs: [{ item: trail.chapter, count: 1 }],
    });
  }
  for (const r of registry.recipes.values()) {
    if (r.retired) continue;
    const ingredients = new Map<string, number>();
    const add = (id: string, count: number) => ingredients.set(id, (ingredients.get(id) ?? 0) + count);
    if (r.recipeKind === 'shaped') {
      for (const item of r.pattern.flat()) if (item) add(item, 1);
    } else for (const input of r.inputs) add(input.item, input.count);
    method({ id: r.id, inputs: Array.from(ingredients, ([item, count]) => ({ item, count })), outputs: [r.output],
      ...(r.stationRequirement && { station: r.stationRequirement.objectTag }),
      ...(r.skillRequirement && { skill: r.skillRequirement }), knowledge: r.requiresKnowledge === true });
  }
  for (const p of registry.processes.values()) {
    if (!p.retired) method({ id: p.id, inputs: [p.input, ...(p.moreInputs ?? [])], outputs: p.outputs, station: p.stationTag, ticks: p.ticksPerUnit,
      ...(p.fuelPolicy && { fuelOptions: p.fuelPolicy.acceptedItems }) });
  }
  for (const crop of registry.crops.values()) {
    if (!crop.retired) method({ id: crop.id, inputs: [{ item: crop.seedItem, count: 1 }],
      outputs: [{ item: crop.harvestItem, count: crop.harvestQuantity }], ticks: Number(crop.growthTicks) });
  }
  for (const table of registry.loots.values()) {
    if (table.retired) continue;
    for (const group of table.groups) for (const { target } of group.entries) {
      if ('item' in target && target.max > 0) source(target.item, 'loot', table.id);
    }
  }
  for (const r of registry.resources.values()) {
    if (r.retired) continue;
    if (r.fruitHarvest) source(r.fruitHarvest.item, 'fruit', r.id);
    if (r.seedItem) source(r.seedItem, 'seed-roll', r.id);
  }
  for (const object of registry.objects.values()) {
    const beehive = object.retired ? undefined : object.components.farming?.beehive;
    if (beehive) source(beehive.produce, 'hive', object.id);
    const crystalBed = object.retired ? undefined : object.components.farming?.crystalBed;
    if (crystalBed) source(crystalBed.produce, 'bed', object.id);
  }
  for (const machine of registry.machines.values()) {
    if (!machine.retired && machine.engine.type === 'pump') source(machine.engine.makes, 'pump', machine.id);
  }
  for (const creature of registry.creatures.values()) {
    if (!creature.retired && creature.husbandry?.produce) source(creature.husbandry.produce, 'animal', creature.id);
    if (!creature.retired && creature.livestock) source(creature.livestock.gives.item, 'animal', creature.id);
  }
  for (const e of registry.encounters.values()) {
    if (!e.retired) for (const drop of e.reward.drops) if (drop.chanceBasisPoints > 0) source(drop.item, 'encounter', e.id);
  }
  // The undead of the delve leave a little; the server rolls it (`findDelveEssence`).
  // What an enemy leaves wherever it is met: maps and zones place it, not only the camps above.
  for (const enemy of registry.enemies.values()) if (!enemy.retired) for (const drop of enemy.drops ?? []) if (drop.chanceBasisPoints > 0) source(drop.item, 'encounter', enemy.id);
  if (evidence.has('item:arcane_essence')) source('item:arcane_essence', 'encounter', 'enemy:rogue_skeleton');
  // One deep cellar wall in four (`cellarWallHoldsQuartz`).
  if (evidence.has('item:quartz')) source('item:quartz', 'loot', 'cellar_wall');
  // Mark turns an empty memory stone into the stone of a land; its last journey wears it out (`memory-stones.ts` of the world).
  for (const item of registry.items.values()) if (!item.retired && item.tags.includes('magic.marked_stone')) source(item.id, 'spell', 'spell:mark');
  // Mixed by hand at the Alchemy Bench; what goes in is known to the server alone (`alchemy.ts` of the world).
  for (const item of registry.items.values()) if (!item.retired && (item.tags.includes('alchemy.mixture') || item.tags.includes('alchemy.waste'))) source(item.id, 'bench', 'object:alchemy_bench');
  // A key hangs in a house of the town and is only ever found there.
  for (const law of registry.townLaws.values()) if (!law.retired) for (const good of law.goods) if (good.opens !== undefined) source(good.item, 'town', law.id);
  for (const q of registry.quests.values()) {
    if (q.retired) continue;
    for (const { goal } of questContentGoals(q)) {
      if (goal.kind === 'statistic' && goal.ownResource) source(goal.ownResource.item, 'quest-resource', q.id);
      if (goal.kind === 'collect') for (const { item } of goal.items) lookup(item).usedBy.push(q.id);
    }
    for (const { effect } of questContentEffects(q)) if (effect.kind === 'giveItems') for (const { item } of effect.items) source(item, 'quest-grant', q.id);
    for (const item of questRewardItems(q)) source(item, 'quest-reward', q.id);
  }
  for (const shop of registry.shops.values()) {
    if (!shop.retired) for (const offer of shop.offers) source(offer.item, 'shop', shop.id);
  }
  for (const loadout of registry.loadouts.values()) {
    if (!loadout.retired && loadout.role === 'new_player') {
      for (const entry of loadout.entries) source(entry.item, 'starter', loadout.id);
    }
  }
  const residents = [...registry.npcs.values()].filter(n => !n.retired && !n.mount).map(n => {
    const exchange = n.commerce?.recipeExchange;
    if (exchange) lookup(exchange.payment.item).usedBy.push(n.id + '/recipe-exchange');
    const orders = n.commerce?.villageOrders ?? [];
    for (const order of orders) lookup(order.item).usedBy.push(n.id + '/' + order.id);
    return { id: n.id, runtimeId: n.runtimeId, name: n.displayName, home: n.home, routine: n.ai.kind,
      role: n.runtimeKind ?? n.id.slice(4), shop: n.shop, orders: orders.map(o => o.id) };
  });
  const items = Array.from(evidence, ([id, row]) => ({
    id, disposition: disposition(registry.items.get(id)!.tags, row), ...row,
  }));
  const missing = items.filter(item => item.disposition === 'unclassified');
  if (missing.length && !incomplete) throw new Error('Unclassified items: ' + missing.map(i => i.id).join(', '));
  return { version: 1, contentHash: registry.contentHash, residents, items, methods: [...methods.values()] };
}

export type SupplyGraph = ReturnType<typeof supplyGraph>;

// Explore every alternate upstream method once, including loops without a starter.
// The result is a subgraph, not a claim that all prerequisites are obtainable.
export function traceSupply(graph: SupplyGraph, target: string) {
  const byId = new Map(graph.items.map(i => [i.id, i]));
  const methods = new Map(graph.methods.map(m => [m.id, m]));
  const seen = new Set<string>();
  const batches = new Set<string>();
  const pending = [target];
  while (pending.length) {
    const id = pending.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const item = byId.get(id);
    if (!item) throw new Error('Unknown item ' + id);
    for (const key of item.producedBy) {
      if (batches.has(key)) continue;
      const batch = methods.get(key);
      if (!batch) throw new Error('Unknown method ' + key);
      batches.add(key);
      for (const input of batch.inputs) pending.push(input.item);
      for (const fuel of batch.fuelOptions ?? []) pending.push(fuel);
    }
  }
  return { target, items: [...seen].map(id => byId.get(id)!), methods: [...batches].map(id => methods.get(id)!) };
}

// Optimistic material closure. Every input is required but any accepted fuel works.
// This is a lower bound on gaps. Station, skill, season and access checks come later.
export function materialGaps(graph: SupplyGraph, includeShops: boolean) {
  const active = graph.items.filter(i => i.disposition === 'ordinary' || i.disposition === 'restricted');
  const supplied = new Set(active.filter(i => i.sources.some(s => includeShops || s.kind !== 'shop')).map(i => i.id));
  let before;
  do {
    before = supplied.size;
    for (const method of graph.methods) {
      if (!method.inputs.every(q => supplied.has(q.item))) continue;
      if (method.fuelOptions && !method.fuelOptions.some(id => supplied.has(id))) continue;
      for (const output of method.outputs) supplied.add(output.item);
    }
  } while (supplied.size !== before);
  return active.filter(i => !supplied.has(i.id)).map(i => i.id);
}
