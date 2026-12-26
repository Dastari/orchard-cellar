import { expect, it } from 'vitest';
import { AUTHORITY_HZ as hz, AUTHORITY_TICKS_PER_DAY as day, bootstrapContentRegistry } from '@orchard/sim';
import { advanceEconomy, openInn, purchaseHouseholdDrink, type InnState } from './inn-orders.js';
import { consumeTea, household, quoteSupplies, transfer } from './economy.js';
import { residentPayrollStatus, settleResidentShifts } from './resident-payroll.js';
import { buyStaple, tendProvisions } from './resident-provisions.js';
import { residentRoster } from './residents.js';
import { steepTicks } from './tea-supply.js';

const registry = bootstrapContentRegistry();
const town = 'willowharbour';
const workers = new Map(residentRoster(registry).map((p) => [p.role, p.id]));
const restart = (s: InnState): InnState => JSON.parse(JSON.stringify(s));
function audit(s: InnState) {
  const e = s.economy!;
  const accounts = [
    ...s.fish.accounts,
    ...s.farm.ledger.accounts,
    ...e.merchant.accounts,
    ...e.households,
    ...e.payroll!.employers,
  ];
  expect(accounts.every((a) => Number.isSafeInteger(a.bronze) && a.bronze >= 0)).toBe(true);
  expect(accounts.reduce((sum, a) => sum + a.bronze, 0)).toBe(550);
}

it('rotates scarce trading proceeds across every post over 40 days, including a missed shift and replay', () => {
  function run(reload: boolean) {
    let s = advanceEconomy(registry, openInn(registry), {
      town,
      tick: 0,
      revision: 0,
    });
    const paid = new Map<string, number>();
    for (let d = 0; d < 40; d++) {
      const tick = d * day;
      const attending = d === 6 ? new Map<string, bigint>() : workers;
      for (let t = tick; t < tick + day - 2 * steepTicks; t += hz) {
        const boundary = residentRoster(registry).find((p) => p.start > t - tick && p.start < t - tick + hz);
        const sample = {
          calendar: BigInt(boundary ? tick + boundary.start : t),
          workers: attending,
        };
        settleResidentShifts(s, registry, sample);
        if (reload && t === tick + Math.floor(day / (2 * hz)) * hz) {
          s = restart(s);
          settleResidentShifts(s, registry, sample);
        }
      }
      const posts = s.economy!.payroll!.employers;
      expect(posts).toHaveLength(13);
      // Day 0 spends both opening tranches (16b/post) across the 46-min day, depleting on day 1.
      if (d === 1 || d === 39) expect(posts.every((p) => !p.funded)).toBe(true);
      if (d === 6) expect(posts.some((p) => p.funded)).toBe(true);
      for (const p of posts) {
        if (!p.funded || d === 6) expect(p.credits).toEqual([]);
        else {
          expect(
            p.credits.map((c) => c.paid),
            p.role,
          ).toEqual([d === 0 ? 16 : 8]);
          if (d >= 3) paid.set(p.role, (paid.get(p.role) ?? 0) + 1);
        }
      }
      audit(s);
      // Twelve finite fruit lots. The buyers spend their actual shift wages.
      if (d < 36 && d % 3 === 2) {
        const evening = tick + day - 2 * steepTicks;
        for (const t of [evening + 1, evening + 1 + steepTicks]) {
          s = advanceEconomy(registry, s, {
            town,
            tick: t,
            revision: s.revision,
            kitchen: 'cook',
          });
        }
        for (let n = 0; n < 4; n++) {
          const buyer = [...s.economy!.households].sort((a, b) => b.bronze - a.bronze)[0]!;
          s = purchaseHouseholdDrink(registry, s, {
            town,
            tick: evening + steepTicks + 2 + n,
            revision: s.revision,
            household: buyer.id,
          }).state;
          audit(s);
        }
      }
    }
    expect(s.teaSupply).toMatchObject({ apple: 0, pear: 0 });
    expect(s.economy!.households.reduce((n, h) => n + (h.drinks ?? 0), 0)).toBe(48);
    expect(paid.size).toBe(13);
    const counts = [...paid.values()];
    const shifts = 2 * paid.size + counts.reduce((sum, count) => sum + count, 0);
    expect(s.economy!.households.reduce((n, h) => n + h.earned, 0)).toBe(8 * shifts);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    return s;
  }
  expect(run(true)).toEqual(run(false));
});

it('adopts legacy tills once and keeps sales behind freight, operating cash and posted orders', () => {
  const s = advanceEconomy(registry, openInn(registry), { town, tick: 0, revision: 0 });
  const e = s.economy!;
  const inn = s.fish.accounts[0]!;
  transfer(inn, household(e, 'buyer'), inn.bronze - 50);
  const poll = (d: number) => settleResidentShifts(s, registry, { calendar: BigInt(d * day), workers });
  poll(0);
  const payroll = e.payroll!;
  delete payroll.capital;
  delete payroll.nextPost;
  poll(1);
  expect(payroll.capital).toMatchObject({ inn: 50 });
  expect(payroll.employers.every((p) => !p.opening && !p.funded)).toBe(true);
  s.tea = 2;
  consumeTea(s, 'buyer');
  consumeTea(s, 'buyer');
  const landing = s.fish.bins[0]!;
  landing.units--;
  quoteSupplies(s, 2 * day);
  expect(e.orders.some((o) => o.business === 'inn')).toBe(true);
  expect(s.fish.jobs[0]).toMatchObject({ wage: 30, phase: 'offered' });
  poll(2);
  expect(inn.bronze).toBe(60);
  expect(payroll.employers.every((p) => !p.funded)).toBe(true);
  landing.blocked = true;
  quoteSupplies(s, 3 * day);
  poll(3);
  expect(inn.bronze).toBe(52);
  expect(payroll.employers.filter((p) => p.funded)).toHaveLength(1);
  poll(4);
  expect(inn.bronze).toBe(52);
  audit(s);
});

it('depletes employer funding during a provisions outage and recovers all 13 shifts across restarts', () => {
  let s = advanceEconomy(registry, openInn(registry), { town, tick: 0, revision: 0 });
  const allRoles = residentRoster(registry);
  const shiftWorkers = new Map(allRoles.map((p) => [p.role, p.id]));
  const attendDay = (d: number, reload: boolean) => {
    const tick = d * day;
    for (let t = tick; t < tick + day; t += hz) {
      if (reload && t === tick + day / 2) s = restart(s);
      settleResidentShifts(s, registry, { calendar: BigInt(t), workers: shiftWorkers });
    }
  };
  // Spend opening warrants over days 0..1 with no sales, causing full depletion on day 2.
  attendDay(0, false);
  attendDay(1, false);
  settleResidentShifts(s, registry, { calendar: BigInt(2 * day), workers: shiftWorkers });
  expect(s.economy!.payroll!.employers.every((p) => !p.funded)).toBe(true);
  expect(residentPayrollStatus(s)).toContain('Underfunded shifts');
  audit(s);

  // Restore garden/cistern provisions through attended work and let households spend
  // their earned wages on market-priced fare and basic staples across a cold restart.
  tendProvisions(s.economy!, registry, 2 * day);
  for (let d = 2; d < 12; d++) {
    tendProvisions(s.economy!, registry, d * day + 10);
    let purchaseTick = d * day + 20;
    for (const h of s.economy!.households) {
      for (let i = 0; i < 4; i++) {
        const price = h.bronze >= 7 ? 2 : 1;
        buyStaple(s, h.id, i % 2 === 0 ? 'meal' : 'drink', purchaseTick++, price);
      }
    }
    attendDay(d, d === 6);
    audit(s);
  }
  expect(s.economy!.payroll!.employers.filter((p) => p.funded)).toHaveLength(13);
  expect(residentPayrollStatus(s)).toBe('');
  audit(s);
});
