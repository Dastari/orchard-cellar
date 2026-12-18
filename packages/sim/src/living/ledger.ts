// Town carriage. Each bin holds one commodity. The issuer retains title
// throughout transit. IDs (including demand and request IDs) are local to a town.
interface Bin {
  id: string;
  item: string;
  units: number;
  capacity: number;
  blocked: boolean;
}

interface Account {
  id: string;
  bronze: number;
  carryLimit: number;
  municipalFleet?: boolean;
}

interface Terms {
  payer: string;
  source: string;
  destination: string;
  quantity: number;
  wage: number;
}

interface Attempt {
  worker: string;
  generation: number;
}

export interface DeliveryReceipt extends Attempt, Terms {
  town: string;
  job: string;
  item: string;
  tick: number;
}

type Phase = 'offered' | 'assigned' | 'carrying' | 'returning' | 'queued' | 'cancelled' | 'settled';

interface Job extends Terms {
  id: string;
  phase: Phase;
  generation: number;
  worker: string | null;
  expires: number | null;
  receipt: DeliveryReceipt | null;
}

export interface DeliveryLedger {
  town: string;
  tick: number;
  bins: Bin[];
  accounts: Account[];
  jobs: Job[];
  requests: { id: string; digest: string; receipt: DeliveryReceipt | null }[];
}

export type DeliveryCommand = { town: string; request: string } & (
  | { kind: 'advance' }
  | { kind: 'access'; bin: string; blocked: boolean }
  | ({ job: string } & (
    | ({ kind: 'offer' } & Terms)
    | { kind: 'cancel' | 'reoffer'; generation: number }
    | ({ kind: 'claim' | 'renew'; expires: number } & Attempt)
    | ({ kind: 'pickup' | 'deliver' | 'return'; site: string } & Attempt)
  ))
);

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}

function amount(value: number, minimum = 0): number {
  check(Number.isSafeInteger(value) && value >= minimum, 'invalid amount or tick');
  return value;
}

function local<T extends { id: string }>(rows: T[], id: string): T {
  const row = rows.find(entry => entry.id === id);
  check(row, 'unknown local ID');
  return row;
}

// The module runtime has no browser structuredClone. Rows contain only scalar fields and receipts.
function copyLedger(state: DeliveryLedger): DeliveryLedger {
  return { ...state, bins: state.bins.map(b => ({ ...b })), accounts: state.accounts.map(a => ({ ...a })),
    jobs: state.jobs.map(j => ({ ...j, receipt: j.receipt && { ...j.receipt } })),
    requests: state.requests.map(r => ({ ...r, receipt: r.receipt && { ...r.receipt } })) };
}

export function createDeliveryLedger(town: string, bins: Bin[], accounts: Account[]): DeliveryLedger {
  check(town.trim(), 'missing town');
  for (const rows of [bins, accounts]) {
    check(new Set(rows.map(row => row.id)).size === rows.length && rows.every(row => row.id.trim()), 'invalid local ID');
  }
  for (const bin of bins) {
    check(bin.item.trim() && amount(bin.units) <= amount(bin.capacity), 'invalid bin');
  }
  for (const account of accounts) {
    amount(account.bronze);
    amount(account.carryLimit);
  }
  return copyLedger({ town, bins, accounts, tick: 0, jobs: [], requests: [] });
}

// Derive holds from live jobs so cancellation cannot leave detached reservations.
// A departing lot keeps its old space until receipt, guaranteeing a return slot.
function reserve(state: DeliveryLedger, terms: Terms) {
  const source = local(state.bins, terms.source);
  const sink = local(state.bins, terms.destination);
  check(source !== sink && source.item === sink.item, 'incompatible bins');
  check(!sink.blocked, 'blocked destination');
  let funds = local(state.accounts, terms.payer).bronze;
  let stock = source.units;
  let space = sink.capacity - sink.units;
  for (const job of state.jobs) {
    const held = job.phase === 'offered' || job.phase === 'assigned';
    if (held && job.source === source.id) stock -= job.quantity;
    if (held || job.phase === 'carrying') {
      if (job.payer === terms.payer) funds -= job.wage;
      if (job.destination === sink.id) space -= job.quantity;
    }
    if ((job.phase === 'carrying' || job.phase === 'returning') && job.source === sink.id) {
      space -= job.quantity;
    }
  }
  check(funds >= amount(terms.wage, local(state.accounts, terms.payer).municipalFleet ? 0 : 1), 'insufficient funds');
  check(stock >= amount(terms.quantity, 1), 'insufficient stock');
  check(space >= terms.quantity, 'full destination');
}

function release(job: Job, phase: 'cancelled' | 'queued') {
  job.phase = phase;
  job.worker = null;
  job.expires = null;
  job.generation = amount(job.generation + 1);
}

function recover(job: Job) {
  job.phase = 'returning';
  job.expires = null;
  job.generation = amount(job.generation + 1);
}

function execute(state: DeliveryLedger, command: DeliveryCommand): DeliveryReceipt | null {
  if (command.kind === 'advance') return null;
  if (command.kind === 'access') {
    local(state.bins, command.bin).blocked = command.blocked;
    return null;
  }
  check(command.job.trim(), 'missing demand ID');
  if (command.kind === 'offer') {
    const { payer, source, destination, quantity, wage } = command;
    const terms = { payer, source, destination, quantity, wage };
    const existing = state.jobs.find(job => job.id === command.job);
    if (existing) {
      check(existing.payer === payer && existing.source === source && existing.destination === destination
        && existing.quantity === quantity && existing.wage === wage, 'changed demand');
      return existing.receipt;
    }
    reserve(state, terms);
    state.jobs.push({ ...terms, id: command.job, phase: 'offered', generation: 1, worker: null, expires: null, receipt: null });
    return null;
  }

  const job = local(state.jobs, command.job);
  check(job.generation === command.generation, 'stale generation');
  if (command.kind === 'reoffer') {
    check(job.phase === 'queued', 'not queued');
    reserve(state, job);
    job.phase = 'offered';
    return null;
  }
  if (command.kind === 'cancel') {
    check(!['cancelled', 'settled', 'returning'].includes(job.phase), 'cannot cancel');
    if (job.phase === 'carrying') recover(job);
    else release(job, 'cancelled');
    return null;
  }
  if (command.kind === 'claim') {
    check(job.phase === 'offered', 'already claimed or closed');
    check(command.worker !== job.payer && local(state.accounts, command.worker).carryLimit >= job.quantity, 'ineligible worker');
    check(!state.jobs.some(other => other.worker === command.worker), 'busy worker');
    check(amount(command.expires) > state.tick, 'expired lease');
    job.worker = command.worker;
    job.expires = command.expires;
    job.phase = 'assigned';
    return null;
  }

  check('worker' in command, 'unknown action');
  if (command.kind === 'deliver' && job.receipt) {
    check(command.worker === job.receipt.worker && command.site === job.destination, 'receipt mismatch');
    return job.receipt;
  }
  check(job.worker === command.worker, 'wrong worker');
  if (command.kind === 'renew') {
    check(job.expires !== null && amount(command.expires) > job.expires, 'invalid renewal');
    job.expires = command.expires;
    return null;
  }
  check('site' in command, 'missing site');
  const bin = local(state.bins, command.site);
  check(!bin.blocked, 'blocked site');
  if (command.kind === 'pickup') {
    check(job.phase === 'assigned' && bin.id === job.source, 'invalid pickup');
    bin.units = amount(bin.units - job.quantity);
    job.phase = 'carrying';
    return null;
  }
  check(amount(bin.units + job.quantity) <= bin.capacity, 'full bin');
  if (command.kind === 'return') {
    check(job.phase === 'returning' && bin.id === job.source, 'invalid return');
    bin.units += job.quantity;
    release(job, 'cancelled');
    return null;
  }
  check(command.kind === 'deliver' && job.phase === 'carrying' && bin.id === job.destination, 'invalid delivery');
  const payer = local(state.accounts, job.payer);
  const worker = local(state.accounts, command.worker);
  payer.bronze = amount(payer.bronze - job.wage);
  worker.bronze = amount(worker.bronze + job.wage);
  bin.units += job.quantity;
  job.phase = 'settled';
  job.worker = null;
  job.expires = null;
  job.receipt = {
    town: state.town, job: job.id, generation: job.generation, tick: state.tick,
    payer: payer.id, worker: worker.id, source: job.source, destination: bin.id,
    item: bin.item, quantity: job.quantity, wage: job.wage,
  };
  return job.receipt;
}

/** Apply to a private snapshot. Commit the returned state only on success.
 * Tick is authority time, outside the flat request payload. Replay never rewinds
 * the clock. Use advance to persist expiry independently of rejected commands. */
export function applyDelivery(input: DeliveryLedger, tick: number, command: DeliveryCommand) {
  check(command.town === input.town && command.request.trim(), 'invalid town or request');
  const digest = JSON.stringify(command, Object.keys(command).sort());
  const prior = input.requests.find(row => row.id === command.request);
  if (prior) {
    check(prior.digest === digest, 'request ID reused');
    return { state: input, receipt: prior.receipt };
  }
  const state = copyLedger(input);
  state.tick = amount(tick, input.tick);
  for (const job of state.jobs) {
    if (job.expires === null || job.expires > tick) continue;
    if (job.phase === 'assigned') release(job, 'queued');
    else recover(job);
  }
  const receipt = execute(state, command);
  state.requests.push({ id: command.request, digest, receipt });
  return { state, receipt };
}
