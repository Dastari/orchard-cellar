import { expect, it } from 'vitest';
import { AUTHORITY_HZ as hz, AUTHORITY_TICKS_PER_DAY as day, bootstrapContentRegistry, dayProgressAtClockTime, runtimeSpacePortalPlans, type CollisionMap } from '@orchard/sim';
import { changedPace, tickAtCalendar } from '@orchard/sim/calendar-pace';
import { townKey } from '@orchard/sim/living/towns';
import { ferryTownPackage } from '../../sim/src/living/ferry-town.js';
import { activateEconomy } from './economy.js';
import { openInn } from './inn-orders.js';
import { localTable, carryTrade, freightPost, openTrade, tradeOffer, workTrade } from './town-trade.js';
import { compileTownRoster, payAttendance, type Payroll } from './town-authority.js';
import { workNotice, runWorkOrder } from './shortage-board.js';
import type { WorldReducerContext } from './index.js';
import { contractMarker, workAction, type WorkBoard } from '../../sim/src/living/shortage-contracts.js';
import { rentalFerry } from './resident-housing.js';
import { newRoutine, residentStep } from './residents.js';
import { site, type Site } from './resident-route.js';

const registry = bootstrapContentRegistry();
const group = compileTownRoster(registry, ferryTownPackage(registry))[0]!;
const { town, freight } = group;
const route = freight!;
const yard = site(0, route.yard.tileX, route.yard.tileY);
const landing = site(0, route.landing.tileX, route.landing.tileY);
const at = (hour: number) => Math.round(day * dayProgressAtClockTime(hour));
function start() {
  const state = openInn(registry);
  activateEconomy(state);
  state.trade = openTrade(route);
  const payroll: Payroll = {
    revision: group.revision, last: '-1', funded: [], jobs: [],
    businesses: town.businesses.map(b => ({ key: townKey(town.id, 'business', b.id), bronze: b.budgetBronze })),
    wallets: town.residents.map(r => ({ key: townKey(town.id, 'resident', r.runtimeId), bronze: r.walletBronze })),
  };
  return { state, payroll, player: 0 };
}
type Copy = ReturnType<typeof start>;
function balance({ state, payroll, player }: Copy) {
  const t = state.trade!;
  const cash = [...[state.fish, state.farm.ledger, state.economy!.merchant].flatMap(l => l.accounts.map(a => a.bronze)),
    ...state.economy!.households.map(h => h.bronze), ...(state.economy!.payroll?.employers ?? []).map(e => e.bronze),
    ...payroll.businesses.map(b => b.bronze), ...payroll.wallets.map(w => w.bronze), t.advance, t.proceeds, t.fees, player];
  expect(cash.every(n => n >= 0 && Number.isSafeInteger(n))).toBe(true);
  expect(cash.reduce((a,b) => a + b, 0)).toBe(550 + 600 + 6 * 8);
  return cash;
}
const wallet = (p: Payroll, id: string) => p.wallets.find(w => w.key === townKey(town.id, 'resident', id))!;
function sample({ state, payroll }: Copy, tick: number, calendar: number, here?: Site, cook = true) {
  workTrade(registry, state, state.trade!, tick, calendar, payroll.businesses[0]!, wallet(payroll, String(route.porter)),
    () => true, p => p.x === here?.x && p.y === here.y, cook);
}
function act(c: Copy, tick: number, verb: 'accept' | 'pickup' | 'complete' | 'cancel', here: Site, revision = c.state.revision) {
  const ctx = {
    sender: { toHexString: () => 'a' },
    db: { player_village_order_progress: { identity: { find: () => null } }, player_position: { identity: { find: () => here } } },
  } as unknown as WorldReducerContext;
  const { offers }: WorkBoard = JSON.parse(workNotice(ctx, registry, c.state).split(contractMarker)[1]!);
  const job = offers.find(o => o.freight)!;
  expect(job.actions).toContain(verb);
  const action = workAction({ shortageId: job.shortageId, revision: job.revision, action: verb });
  const result = runWorkOrder(ctx, registry, c.state, revision, action,
    { actor: 'a', tick, at: () => false, learned: false, debit: () => { throw Error('sealed load'); } });
  c.state = result.state;
  c.player += result.pay;
  return action;
}

it('keeps a sealed load with its carrier across a missed crossing, a restart and a closed kitchen', () => {
  let c = start();
  sample(c, 0, at(9));
  const end = c.state.trade!.load!.deadline;
  sample(c, end, at(10), yard);
  expect(freightPost(c.state.trade!)).toEqual(landing);
  const ferry = rentalFerry(registry)!;
  const plan = group.roster(at(10), () => true).find(a => a.member.id === route.porter)!.plan;
  const npc = { ...ferry.inbound.from, id: plan.id, health: 100, facing: 'down', moving: false, wanderDirection: 'idle' };
  const map: CollisionMap = { width: 512, height: 512, blocked: new Uint8Array(512 ** 2), elevations: new Int16Array(512 ** 2), obstacles: [] };
  const lookup = (id: number) => {
    const p = runtimeSpacePortalPlans(registry).find(r => r.runtimeId === id);
    return p ? { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId } : null;
  };
  function cross(hour: number, raining: boolean, occupied: boolean) {
    return residentStep({ ...plan, post: landing, trail: route.trail }, npc, newRoutine(plan.id),
      at(hour), at(hour), false, lookup, () => map, () => false, 1, { ferry, raining, ferryBusy: () => occupied });
  }
  for (const hour of [11, 15, 22, 23]) {
    // Storm, occupied landing and the end of the working day all prevent the delivery.
    expect(cross(hour, hour === 11, hour === 15)).not.toMatchObject(landing);
    c = JSON.parse(JSON.stringify(c));
    sample(c, end + at(hour), at(hour), site(0, 408, 317));
    expect(c.state.trade!.receipts).toBe(0);
    expect(c.state.trade!.fees).toBe(60);
    balance(c);
  }
  expect(cross(10, false, false)).toMatchObject(landing);
  sample(c, day + at(10), day + at(10), landing);
  sample(c, day + at(11), day + at(11), landing, false);
  expect(c.state.trade!.kitchen).toEqual({});
  expect(c.state.trade!.receipts).toBe(1);
  expect(c.state.trade!.fees).toBe(30);
  balance(c);
});

it('returns an unclaimed or abandoned waybill unpaid and rejects stale, distant and duplicate handovers', () => {
  const c = start();
  sample(c, 0, at(9));
  act(c, 1, 'accept', landing);
  expect(() => act(c, 2, 'pickup', landing)).toThrow();
  act(c, 3, 'pickup', yard);
  const end = c.state.trade!.load!.deadline;
  expect(tradeOffer(c.state, 'b')!.actions).toEqual([]);
  expect(() => act(c, 4, 'complete', yard)).toThrow();
  expect(() => act(c, end, 'complete', landing)).toThrow();
  sample(c, end, at(15), landing);
  expect(freightPost(c.state.trade!)).toEqual(yard);
  expect(c.player).toBe(0);
  sample(c, end + 1, at(15), yard);
  sample(c, end + 2, at(15), landing);
  sample(c, end + 3, at(15));
  sample(c, end + 60 * hz, at(16));
  const tick = end + 61 * hz;
  act(c, tick, 'accept', landing);
  act(c, tick + 1, 'pickup', landing);
  const receipt = act(c, tick + 2, 'complete', yard);
  expect(() => carryTrade(c.state, receipt, 'a', tick + 3, yard)).toThrow();
  expect(c.player).toBe(30);
  balance(c);
});

it('hands a cancelled load straight to the porter, with no new period of first refusal', () => {
  const c = start();
  sample(c, 0, at(9));
  const accept = act(c, 1, 'accept', landing);
  act(c, 2, 'cancel', landing);
  expect(tradeOffer(c.state, 'a')).toBeNull();
  expect(tradeOffer(c.state, 'b')).toBeNull();
  expect(() => carryTrade(c.state, accept, 'a', 3, landing)).toThrow();
  expect(freightPost(c.state.trade!)).toEqual(yard);
  sample(c, 4, at(9), yard);
  expect(freightPost(c.state.trade!)).toEqual(landing);
  sample(c, 5, at(10), landing);
  expect(c.player).toBe(0);
  expect(c.state.trade!.receipts).toBe(1);
  balance(c);
});

it('keeps the displayed job valid through household purchases but refuses a stale job after a claim', () => {
  const c = start();
  sample(c, 0, at(9));
  const revision = c.state.revision;
  const table = localTable(route, c.payroll, () => c.state);
  for (const activity of ['meal', 'drink'] as const)
    expect(table.consume!({ npcId: route.porter, activity, urgent: false, destination: yard, tick: 1 }).consumed).toBe(true);
  expect(c.state.trade).toMatchObject({ meals: 1, drinks: 1, staples: { meal: 71, drink: 95 } });
  act(c, 60 * hz, 'accept', landing, revision);
  expect(() => act(c, 61 * hz, 'pickup', yard, revision)).toThrow('Order changed');
  act(c, 62 * hz, 'pickup', yard);
  balance(c);
});

it('keeps fruit out of inventory, even with a full bag, disconnect and expiry on the last tick', () => {
  let c = start();
  sample(c, 0, at(9));
  const last = c.state.trade!.load!.deadline - 1;
  act(c, last, 'accept', yard);
  const end = c.state.trade!.load!.deadline;
  expect(end - last).toBe(600 * hz);
  // The test context has no inventory table and refuses every bag debit. Collection
  // must still work. Only the signed waybill can be handed in, never an item stack.
  act(c, last + 1, 'pickup', yard);
  c = JSON.parse(JSON.stringify(c));
  const held = c.state.trade!;
  expect(held.load).toMatchObject({ player: 'a', aboard: true, leg: 'fruit' });
  expect(tradeOffer(c.state, 'a')?.actions).toEqual(['complete']);
  const before = JSON.stringify(held);
  for (const use of ['eat', 'sell', 'drop', 'trade', 'chest']) {
    expect(() => carryTrade(c.state, 'work/' + use + '/' + held.load!.id, 'a', end - 1, yard)).toThrow();
    expect(JSON.stringify(held)).toBe(before);
  }
  sample(c, end, at(15), landing);
  sample(c, end + 1, at(15), landing);
  expect(held.load).toEqual({ id: held.load!.id, leg: 'fruit', resident: true, deadline: end });
  expect(held).toMatchObject({ apple: 0, pear: 0, picked: 1, packed: 1, receipts: 0 });
  expect(c.player).toBe(0);
  balance(c);
});

it('waits for a funded buyer and a working recipe before setting any fruit aside', () => {
  const c = start(), inn = c.state.fish.accounts[0]!;
  const full = inn.bronze;
  inn.bronze = 0;
  sample(c, 0, at(9));
  expect(c.state.trade).toMatchObject({ apple: 2, pear: 2, packed: 0, fees: 0 });
  inn.bronze = full;
  const recipes = new Map(registry.recipes);
  recipes.delete('recipe:orchard_tea');
  workTrade({ ...registry, recipes }, c.state, c.state.trade!, hz, at(10), c.payroll.businesses[0]!,
    wallet(c.payroll, String(route.porter)), () => true, () => false, true);
  expect(tradeOffer(c.state, 'visitor')).toBeNull();
  sample(c, 2 * hz, at(11));
  expect(tradeOffer(c.state, 'visitor')).toMatchObject({ status: 'open', budgetBronze: 30 });
  balance(c);
});

it.each([46, 200].flatMap(minutes => (['all', 'none', 'some'] as const).map(hire => ({ minutes, hire }))))(
  'reconciles 36 days at $minutes minutes with players taking $hire offers', ({ minutes, hire }) => {
  const pace = changedPace(0n, 0n, minutes);
  let c = start();
  let hired = 0, least = Infinity;
  for (let d = 0; d < 36; d++) {
    c = JSON.parse(JSON.stringify(c));
    const { payroll } = c;
    const sampleHour = (hour: number, here?: Site) => {
      const date = d * day + at(hour);
      const tick = Number(tickAtCalendar(pace, BigInt(date)));
      sample(c, tick, date, here);
      return tick;
    };
    // Each worker attends three quarters of the shift. The other quarter earns nothing.
    for (const { job } of group.jobs) {
      const cash = wallet(payroll, job.resident);
      const pay = { ticks: 0, paid: 0 };
      for (let i = 0; i < Math.floor((job.end - job.start) * .75); i++)
        payAttendance(job, pay, payroll.businesses[0]!, cash);
      expect(pay.paid).toBe(3);
    }
    const tick = sampleHour(9);
    if (d % 12 < 9) {
      least = Math.min(least, payroll.businesses[0]!.bronze);
      const open = !!tradeOffer(c.state, 'a');
      if (open) expect(payroll.businesses[0]!.bronze).toBeGreaterThanOrEqual(90);
      if (open && (hire === 'all' || (hire === 'some' && d % 3 === 0))) {
        hired++;
        act(c, tick + 1, 'accept', yard);
        act(c, tick + 2, 'pickup', yard);
        act(c, tick + 80 * hz, 'complete', landing);
      } else {
        sampleHour(11, yard);
        sampleHour(12, landing);
      }
      sampleHour(14);
      const tea = sampleHour(14.5);
      if (hire === 'all' && tradeOffer(c.state, 'a')) {
        hired++;
        act(c, tea + 1, 'accept', landing);
        act(c, tea + 2, 'pickup', landing);
        act(c, tea + 80 * hz, 'complete', yard);
      } else {
        sampleHour(15.75, landing);
        sampleHour(16.75, yard);
      }
      expect(c.state.trade!.cups).toBe(2);
    } else expect(c.state.trade!.load).toBeUndefined();
    const table = localTable(route, payroll, () => c.state);
    for (const r of town.residents) for (const activity of ['meal','drink','meal','drink'] as const)
      expect(table.consume!({ npcId: BigInt(r.runtimeId), tick, destination: yard, activity, urgent: true }).consumed).toBe(true);
    balance(c);
    expect(c.state.trade!.cups).toBe(0);
  }
  expect(c.state.trade).toMatchObject({ packed: 27, receipts: 54, served: 54, meals: 432, drinks: 432 });
  expect(least).toBeGreaterThan(0);
  expect(c.player).toBe(30 * hired);
  const result = { all: [16, 88], some: [9, 309], none: [0, 534] }[hire];
  expect([hired, c.payroll.businesses[0]!.bronze]).toEqual(result);
  if (process.env.ORCHARD_AUTHORITY_BENCH) console.log(minutes, hire, hired, least, balance(c));
});
