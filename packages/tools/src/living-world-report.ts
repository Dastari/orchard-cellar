import { rehearseSupper } from '@orchard/sim/living/supper';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { materialGaps, supplyGraph, traceSupply } from '@orchard/sim/living/supply';
import { rehearseOvernight } from '@orchard/sim/living/overnight';
import { innFixture, overnightRoute, validateTownPlan } from '@orchard/sim/living/towns';

const registry = bootstrapContentRegistry();
const graph = supplyGraph(registry);
const plan = innFixture(registry);
validateTownPlan(registry, plan);
const nights = plan.towns.flatMap(t => t.residents.map(r => overnightRoute(registry, plan, t.id, r.runtimeId)));
// Give the slowest resident enough time to reach their bed before lights out.
const bedtime = Math.min(...nights.map(n => n.sleepTick));
const dawn = Math.max(...nights.map(n => n.wakeTick));
const start = bedtime - Math.max(...nights.map(n => n.inbound.length)) - 1;
const finish = dawn + Math.max(...nights.map(n => n.outbound.length));
const claims = nights.map(({ runtimeId, bed }) =>
  ({ kind: 'check-in', runtimeId, bed, tick: start, generation: 0 } as const));
const checkIn = rehearseOvernight(registry, plan, claims, start);
const sleeping = rehearseOvernight(registry, plan, [], bedtime, checkIn.save);
const waking = rehearseOvernight(registry, plan, [], dawn, sleeping.save);
const returned = rehearseOvernight(registry, plan, [], finish, waking.save);
const overnight = [checkIn, sleeping, waking, returned].map(({ tick, residents, occupancy }) =>
  ({ tick, residents, occupancy }));

const supper = (['normal', 'tired', 'blocked', 'interrupted'] as const).map(s => rehearseSupper(registry, plan, s));
const items = process.argv.slice(2);
const traces = (items.length ? items : ['item:cooked_fish', 'item:preserved_carrot']).map(id => traceSupply(graph, id));
console.log(JSON.stringify({
  source: 'offline bootstrap registry', graph, plan, nights, overnight, supper, traces,
  materialGaps: { withShops: materialGaps(graph, true), withoutShops: materialGaps(graph, false) },
}, null, 2));
