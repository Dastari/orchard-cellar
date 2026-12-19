import { AUTHORITY_HZ, AUTHORITY_TICKS_PER_DAY as day, type ContentRegistry } from '@orchard/sim';
import { spendable } from '@orchard/sim/living/production';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { household, transfer } from './economy.js';
import type { WorldReducerContext } from './index.js';
import type { InnState } from './inn-orders.js';
import { residentAttending, residentRoster } from './residents.js';
import { townServiceWorker } from './town-authority.js';

// These three contracts settle against actual outputs in economy.ts.
const piecework = new Set(['resident_farmer', 'cook', 'resident_reader']);
const wage = 8;
const town = 'willowharbour';
const slotsPerDay = day / AUTHORITY_HZ;
type Credit = { household: string; samples: number; paid: number };
type Employer = {
  role: string;
  opening: number;
  bronze: number;
  funded: boolean;
  credits: Credit[];
};
export type ResidentPayroll = {
  lastSlot: number;
  employers: Employer[];
  // Absent on opening-warrant saves. Establish a baseline without treating
  // the existing till as sales or issuing a second opening grant.
  capital?: Record<'inn' | 'merchant' | 'farm', number>;
  nextPost?: number;
};
// Transient server observation only. No bigint or runtime context in the save.
export type ShiftSample = { calendar: bigint; workers: Map<string, bigint> };

export function sampleResidentShifts(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  calendar: bigint,
  islandAvailable: boolean,
): ShiftSample {
  const workers = new Map<string, bigint>();
  for (const p of residentRoster(registry)) {
    if (piecework.has(p.role)) continue;
    // Fin's casting loop uses fishing activities in place of 'working'.
    const worker =
      p.role === 'fisherman_fin' && residentAttending(ctx, registry, p.id, calendar)
        ? p.id
        : townServiceWorker(ctx, registry, p.role, calendar);
    if (worker === undefined) continue;
    const npc = ctx.db.world_npc.id.find(worker);
    if (
      npc &&
      npc.wanderDirection !== 'fish_rest' &&
      npc.rider === undefined &&
      (islandAvailable || npc.spaceId !== 0)
    )
      workers.set(p.role, worker);
  }
  return { calendar, workers };
}

const rosters = new WeakMap<ContentRegistry, ReturnType<typeof payrollRoster>>();
function payrollRoster(registry: ContentRegistry) {
  const homes = villageHousing(registry);
  const members = new Map(homes.assignments.map((a) => [BigInt(a.runtimeId), a.household]));
  const posts = residentRoster(registry).filter((p) => !piecework.has(p.role) && p.home && members.has(p.id));
  return { members, posts };
}

function open(s: InnState, roles: string[]): ResidentPayroll {
  // One opening warrant per post from uncommitted inn cash, at most two
  // shifts each. Keep the next kitchen batch and posted purchases covered.
  const purchases = s.economy!.orders.reduce((n, o) => n + (o.business === 'inn' ? o.budgetBronze : 0), 0);
  const free = Math.max(0, spendable(s.fish, 'inn') - purchases - 12);
  const opening = Math.min(2, Math.floor(free / (roles.length * wage))) * wage;
  const employers = roles.map((role) => {
    const employer: Employer = {
      role,
      opening,
      bronze: 0,
      funded: false,
      credits: [],
    };
    if (opening) transfer(s.fish.accounts[0]!, employer, opening);
    return employer;
  });
  return { lastSlot: -1, employers };
}

// Close the previous trading period once, before the new day's attendance.
// Meals, tea, care and wholesale transactions credit these tills. Measure
// raw balances so releasing a delivery hold or expiring a bid earns nothing.
// Carry undistributed surplus forward in the till, exposed to operating costs.
function renew(s: InnState, payroll: ResidentPayroll) {
  const e = s.economy!;
  const businesses = [
    ['inn', s.fish, 12 + 8], // kitchen shift and a four-cup kettle
    ['farm', s.farm.ledger, 12], // next production shift
    ['merchant', e.merchant, 8], // replacement fruit
  ] as const;
  const capital = (payroll.capital ??= {
    inn: s.fish.accounts[0]!.bronze,
    farm: s.farm.ledger.accounts.find((a) => a.id === 'farm')!.bronze,
    merchant: e.merchant.accounts[0]!.bronze,
  });
  const tills = businesses.map(([id, ledger, reserve]) => {
    const account = ledger.accounts.find((a) => a.id === id)!;
    capital[id] = Math.min(capital[id], account.bronze);
    const purchases = e.orders.reduce((n, o) => n + (o.business === id ? o.budgetBronze : 0), 0);
    const free = spendable(ledger, id) - purchases - reserve;
    return {
      account,
      available: Math.max(0, Math.min(free, account.bronze - capital[id])),
    };
  });

  // Pool only enough for complete shifts. A short day resumes at the first
  // unfunded post, including across restarts. Unworked warrants stay put.
  const posts = payroll.employers;
  const start = payroll.nextPost ?? 0;
  for (let offset = 0; offset < posts.length; offset++) {
    const index = (start + offset) % posts.length;
    const post = posts[index]!;
    let need = wage - post.bronze;
    if (need <= 0) continue;
    if (tills.reduce((sum, t) => sum + t.available, 0) < need) {
      payroll.nextPost = index;
      break;
    }
    for (const till of tills) {
      const amount = Math.min(need, till.available);
      if (!amount) continue;
      transfer(till.account, post, amount);
      till.available -= amount;
      need -= amount;
    }
    payroll.nextPost = (index + 1) % posts.length;
  }
}

// Called on advanceEconomy's private copy before review. One observation per
// calendar second even when staffing changes trigger additional polls. Missing
// slots never earn credit. Keep fractional progress with the actual worker.
export function settleResidentShifts(s: InnState, registry: ContentRegistry, sample: ShiftSample) {
  const e = s.economy!;
  if (s.fish.town !== town || e.merchant.town !== town || sample.calendar < 0n)
    throw Error('Invalid resident payroll');
  const slot = Number(sample.calendar / BigInt(AUTHORITY_HZ));
  if (!Number.isSafeInteger(slot)) throw Error('Invalid payroll clock');
  if (e.payroll && slot <= e.payroll.lastSlot) return;
  const roster = rosters.get(registry) ?? payrollRoster(registry);
  rosters.set(registry, roster);
  if (!roster.posts.length) return;
  const payroll = (e.payroll ??= open(
    s,
    roster.posts.map((p) => p.role),
  ));
  if (Math.floor(slot / slotsPerDay) > Math.floor(payroll.lastSlot / slotsPerDay)) {
    renew(s, payroll);
    for (const employer of payroll.employers) {
      employer.credits = [];
      employer.funded = employer.bronze >= wage;
    }
  }
  payroll.lastSlot = slot;
  const time = Number(sample.calendar % BigInt(day));
  const busy = new Set<bigint>();
  for (const { role, start, end } of roster.posts) {
    if (time < start || time >= end) continue;
    const employer = payroll.employers.find((b) => b.role === role);
    const worker = sample.workers.get(role);
    if (!employer?.funded || worker === undefined || busy.has(worker)) continue;
    const id = roster.members.get(worker);
    if (!id) continue;
    busy.add(worker);
    let credit = employer.credits.find((c) => c.household === id);
    if (!credit) {
      credit = { household: id, samples: 0, paid: 0 };
      employer.credits.push(credit);
    }
    const slots = Math.ceil(end / AUTHORITY_HZ) - Math.floor(start / AUTHORITY_HZ);
    const due = Math.floor((++credit.samples * wage) / slots) - credit.paid;
    if (!due) continue;
    const wallet = household(e, id);
    transfer(employer, wallet, due);
    wallet.earned += due;
    credit.paid += due;
  }
}

export function residentPayrollStatus(s: InnState) {
  const short = s.economy?.payroll?.employers
    .filter((b) => !b.funded)
    .map((b) => b.role.replaceAll('_', ' '));
  return short?.length ? 'Underfunded shifts (need ' + wage + ' bronze each) · ' + short.join(', ') : '';
}
