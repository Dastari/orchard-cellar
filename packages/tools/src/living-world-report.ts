import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { materialGaps, supplyGraph, traceSupply } from '@orchard/sim/living/supply';
import { innFixture, overnightRoute, validateTownPlan } from '@orchard/sim/living/towns';

const registry = bootstrapContentRegistry();
const graph = supplyGraph(registry);
const plan = innFixture(registry);
validateTownPlan(registry, plan);
const nights = plan.towns.flatMap(t => t.residents.map(r => overnightRoute(registry, plan, t.id, r.runtimeId)));
const items = process.argv.slice(2);
const traces = (items.length ? items : ['item:cooked_fish', 'item:preserved_carrot']).map(id => traceSupply(graph, id));
console.log(JSON.stringify({
  source: 'offline bootstrap registry', graph, plan, nights, traces,
  materialGaps: { withShops: materialGaps(graph, true), withoutShops: materialGaps(graph, false) },
}, null, 2));
