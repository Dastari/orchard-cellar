import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY as day,
  dayProgressAtClockTime,
  TILE_SIZE_FIXED,
  type ContentRegistry,
} from '@orchard/sim';
import { spendable } from '@orchard/sim/living/production';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { household, transfer } from './economy.js';
import type { WorldReducerContext } from './index.js';
import type { InnState } from './inn-orders.js';
import { residentAttending, residentRoster } from './residents.js';
import { townServiceWorker } from './town-authority.js';

// These contracts earn output fees in economy.ts. Once staples trade,
// they also share the proceeds for attended garden, kitchen and porter time.
const piecework = new Set(['resident_farmer', 'cook', 'resident_reader']);
/** Three pay tranches per slow day (06:00, 11:30, 16:00) for 24 bronze/day total (World-D4). */
const trancheWage = 8;
const warrantCap = trancheWage * 2;
const dailyWage = 24;
const town = 'willowharbour';
const slotsPerDay = day / AUTHORITY_HZ;
const trancheStarts = [
  0,
  Math.round((dayProgressAtClockTime(11, 30) * day) / AUTHORITY_HZ),
  Math.round((dayProgressAtClockTime(16, 0) * day) / AUTHORITY_HZ),
] as const;

function payPeriod(slot: number): number {
  if (slot < 0) return -1;
  const d = Math.floor(slot / slotsPerDay);
  const s = slot % slotsPerDay;
  const sub = s >= trancheStarts[2] ? 2 : s >= trancheStarts[1] ? 1 : 0;
  return d * 3 + sub;
}
type Credit = { household: string; samples: number; paid: number };
type Employer = {
  role: string;
  opening: number;
  bronze: number;
  funded: boolean;
  // Numerators of earned fractions, scoped to this post and actual worker.
  fractions?: Record<string, number>;
  credits: Credit[];
};
export type ResidentPayroll = {
  lastSlot: number;
  employers: Employer[];
  // Absent on opening-warrant saves. Establish a baseline without treating
  // the existing till as sales or issuing a second opening grant.
  capital?: Record<'inn' | 'merchant' | 'farm', number>;
  nextPost?: number;
  staples?: { sold: number; remaining: number; credits: (Credit & { role: string })[] };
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
  const villagers = payrollOf(registry).members;
  for (const p of residentRoster(registry)) {
    // People of other houses, such as a guild, are not on the books of the inn.
    if (piecework.has(p.role) || !villagers.has(p.id)) continue;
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

const tileDistance = (ax: number, ay: number, bx: number, by: number) =>
  Math.abs(ax - bx) + Math.abs(ay - by);

function commuteTiles(p: ReturnType<typeof residentRoster>[number]) {
  const home = p.home;
  if (!home || p.post.spaceId === home.position.spaceId) return 0;
  const destX = home.duty ? home.duty.enter.fromTileX : Math.floor(p.post.x / TILE_SIZE_FIXED);
  const destY = home.duty ? home.duty.enter.fromTileY : Math.floor(p.post.y / TILE_SIZE_FIXED);
  if (home.ferry) {
    const { from, to } = home.ferry.outbound;
    return (
      tileDistance(
        home.exit.toTileX,
        home.exit.toTileY,
        Math.floor(from.x / TILE_SIZE_FIXED),
        Math.floor(from.y / TILE_SIZE_FIXED),
      ) +
      tileDistance(Math.floor(to.x / TILE_SIZE_FIXED), Math.floor(to.y / TILE_SIZE_FIXED), destX, destY)
    );
  }
  return tileDistance(home.exit.toTileX, home.exit.toTileY, destX, destY);
}

const rosters = new WeakMap<ContentRegistry, ReturnType<typeof payrollRoster>>();
function payrollRoster(registry: ContentRegistry) {
  const homes = villageHousing(registry);
  const members = new Map(homes.assignments.map((a) => [BigInt(a.runtimeId), a.household]));
  const posts = residentRoster(registry).filter((p) => !piecework.has(p.role) && p.home && members.has(p.id));
  // Exclude the fire tender's six-hour gap between duties on the split shift,
  // and account for mandatory outdoor/ferry commute distance capped at half
  // the active shift so every post still requires sustained attendance.
  const shifts = posts.map((p) => {
    const pause = p.role === 'marlow' && p.start === 0 ? day / 4 : 0;
    const slots = Math.ceil(p.end / AUTHORITY_HZ) - Math.floor(p.start / AUTHORITY_HZ);
    const active = slots - Math.floor(pause / AUTHORITY_HZ);
    const commute = Math.min(Math.floor(active / 2), commuteTiles(p));
    return { ...p, workSlots: active - commute };
  });
  return {
    members,
    posts: shifts,
    suppliers: residentRoster(registry).filter((p) => piecework.has(p.role)),
  };
}

function payrollOf(registry: ContentRegistry) {
  const roster = rosters.get(registry) ?? payrollRoster(registry);
  rosters.set(registry, roster);
  return roster;
}

function open(s: InnState, roles: string[]): ResidentPayroll {
  // One opening warrant per post from uncommitted inn cash, at most two
  // shifts each. Keep the next kitchen batch and posted purchases covered.
  const e = s.economy!;
  const purchases = e.orders.reduce((n, o) => n + (o.business === 'inn' ? o.budgetBronze : 0), 0);
  const free = Math.max(0, spendable(s.fish, 'inn') - purchases - 12);
  const opening = Math.min(2, Math.floor(free / (roles.length * trancheWage))) * trancheWage;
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
  return {
    lastSlot: -1,
    employers,
    capital: {
      inn: s.fish.accounts[0]!.bronze,
      farm: s.farm.ledger.accounts.find((a) => a.id === 'farm')!.bronze,
      merchant: e.merchant.accounts[0]!.bronze,
    },
  };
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
    let need = Math.min(trancheWage, Math.max(0, warrantCap - post.bronze));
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

// A substitute can work posts of different lengths. Never combine the
// samples from one post with the denominator of another.
function accrue(credit: Credit, start: number, end: number) {
  const slots = Math.ceil(end / AUTHORITY_HZ) - Math.floor(start / AUTHORITY_HZ);
  return Math.floor((++credit.samples * dailyWage) / slots) - credit.paid;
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
  const roster = payrollOf(registry);
  if (!roster.posts.length) return;
  const payroll = (e.payroll ??= open(
    s,
    roster.posts.map((p) => p.role),
  ));
  const newDay = Math.floor(slot / slotsPerDay) > Math.floor(payroll.lastSlot / slotsPerDay);
  if (payPeriod(slot) > payPeriod(payroll.lastSlot)) {
    renew(s, payroll);
    // At most one third of the last period's actual sales. This is a
    // ceiling, not escrow. Orders and operating cash remain senior.
    if (e.provisions?.sold) {
      const sold = e.provisions.sold;
      const added = Math.floor((sold - (payroll.staples?.sold ?? 0)) / 3);
      payroll.staples = {
        sold,
        remaining: (newDay ? 0 : (payroll.staples?.remaining ?? 0)) + added,
        credits: newDay ? [] : (payroll.staples?.credits ?? []),
      };
    }
    for (const employer of payroll.employers) {
      if (newDay) {
        employer.credits = [];
        employer.funded = employer.bronze >= trancheWage;
      } else if (employer.bronze >= trancheWage) {
        employer.funded = true;
      }
    }
  }
  payroll.lastSlot = slot;
  const time = Number(sample.calendar % BigInt(day));
  const busy = new Set<bigint>();
  for (const { role, start, end, workSlots } of roster.posts) {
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
    // Only whole coins move. Carry sub-coin work through midnight, even
    // if the next shift has a different substitute. Older saves have only
    // today's samples, so recover their fractional part on first use.
    const fractions = (employer.fractions ??= {});
    const progress = (fractions[id] ?? (credit.samples * dailyWage) % workSlots) + dailyWage;
    credit.samples++;
    fractions[id] = progress % workSlots;
    if (progress < workSlots) continue;
    // Relief workers may cover the break or bring their own fractions.
    // Together they can draw at most one daily wage (24b across 3 tranches, never more than the warrant holds).
    if (employer.credits.reduce((sum, c) => sum + c.paid, 0) >= dailyWage || employer.bronze < 1) continue;
    const wallet = household(e, id);
    transfer(employer, wallet, 1);
    wallet.earned++;
    credit.paid++;
  }
  const pool = payroll.staples;
  if (!pool || pool.remaining < 1) return;
  for (const { role, start, end } of roster.suppliers) {
    const worker = sample.workers.get(role);
    if (worker === undefined || busy.has(worker) || time < start || time >= end) continue;
    const id = roster.members.get(worker);
    if (!id) continue;
    busy.add(worker);
    let credit = pool.credits.find((c) => c.household === id && c.role === role);
    if (!credit) {
      credit = { role, household: id, samples: 0, paid: 0 };
      pool.credits.push(credit);
    }
    const due = accrue(credit, start, end);
    if (due < 1) continue;
    const orders = e.orders.reduce((n, o) => n + (o.business === 'inn' ? o.budgetBronze : 0), 0);
    const amount = Math.min(due, pool.remaining, spendable(s.fish, 'inn') - orders - 20);
    if (amount < 1) continue;
    const wallet = household(e, id);
    transfer(s.fish.accounts[0]!, wallet, amount);
    wallet.earned += amount;
    credit.paid += amount;
    pool.remaining -= amount;
  }
}

export function residentPayrollStatus(s: InnState) {
  const short = s.economy?.payroll?.employers
    .filter((b) => !b.funded)
    .map((b) => b.role.replaceAll('_', ' '));
  return short?.length ? 'Underfunded shifts (need ' + trancheWage + ' bronze each) · ' + short.join(', ') : '';
}
