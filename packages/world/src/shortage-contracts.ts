import { applyDelivery } from '@orchard/sim/living/ledger';
import { AUTHORITY_HZ, type ContentRegistry } from '@orchard/sim';
import {
  fishActions,
  openContract,
  transition,
  type Contract,
  type Design,
  type Evidence,
  type Offer,
  type Reply,
  type Shortage,
  type Worker,
} from '../../sim/src/living/shortage-contracts.js';
import { runInn, type InnContext, type InnState } from './inn-orders.js';

// All calls run inside one reducer transaction. Throw on a failed debit, write or credit.
// Unlock keys belong to the character across all towns, including ordinary knowledge.
export interface Rewards {
  credit(worker: Worker, bronze: bigint): void;
  reputation(worker: Worker, town: string, points: number): void;
  canLearn(worker: Worker, design: Design): boolean;
  teachOnce(worker: Worker, design: Design): void;
}

function reward(tx: Rewards, worker: Worker, terms: Shortage) {
  tx.credit(worker, BigInt(terms.budgetBronze));
  tx.reputation(worker, terms.town, 1);
  if (worker.kind === 'player' && terms.unlock && tx.canLearn(worker, terms.unlock))
    tx.teachOnce(worker, terms.unlock);
}

export interface ContractTransaction extends Rewards {
  // Retain closed occurrence keys for replay protection.
  find(shortageId: string): Contract | undefined;
  save(row: Contract): void;
  eligible(worker: Worker, row: Contract): boolean;
  // Reserve from business funds once. Consume or refund by shortageId.
  funds(row: Contract, action: 'reserve' | 'consume' | 'refund'): void;
  evidence(row: Contract): Evidence | undefined;
  // Reject previously applied receipts. Commit stock or project progress with the payout.
  applyOnce(receipt: Evidence): void;
}

export function publishShortage(tx: ContractTransaction, terms: Shortage, tick: number) {
  const existing = tx.find(terms.shortageId);
  if (existing) return existing;
  const row = openContract(terms, tick);
  tx.funds(row, 'reserve');
  tx.save(row);
  return row;
}

export function expireContract(tx: ContractTransaction, shortageId: string, tick: number) {
  const row = tx.find(shortageId);
  if (
    !row ||
    !Number.isSafeInteger(tick) ||
    tick < row.deadlineTick ||
    (row.phase !== 'open' && row.phase !== 'claimed')
  )
    return;
  tx.funds(row, 'refund');
  tx.save({
    ...row,
    phase: 'expired',
    revision: row.revision + 1,
    updatedTick: tick,
  });
}

export function replyToContract(tx: ContractTransaction, actor: Worker, reply: Reply, tick: number) {
  const row = tx.find(reply.shortageId);
  if (!row) throw Error('Unknown shortage');
  const receipt = reply.action === 'complete' ? tx.evidence(row) : undefined;
  const next = transition(
    row,
    reply,
    tick,
    actor,
    reply.action === 'accept' && tx.eligible(actor, row),
    receipt,
  );
  if (next.phase === 'settled') {
    tx.funds(row, 'consume');
    tx.applyOnce(receipt!);
    reward(tx, actor, row);
  } else if (next.phase === 'cancelled') tx.funds(row, 'refund');
  tx.save(next);
  return next;
}

// Fish already has a reservation, claim and payment ledger. Project it directly,
// without publishing a second payable contract. Persist the returned InnState with
// rewards and do not credit runInn.pay again. Use the existing player identity hex.
function actorId(worker: Worker) {
  return worker.kind === 'npc' ? 'npc/' + worker.id : worker.id;
}

// Run before projecting a board on checks and reconnect. Advance claimed cargo
// through the normal recovery path. Retire an unclaimed posting before re-review.
export function refreshInnContracts(registry: ContentRegistry, state: InnState, ctx: InnContext) {
  const job = state.fish.jobs[0];
  if (job?.phase === 'offered' && ctx.tick >= state.fish.tick + 600 * AUTHORITY_HZ) {
    const fish = applyDelivery(state.fish, ctx.tick, {
      town: state.fish.town,
      kind: 'cancel',
      job: job.id,
      generation: job.generation,
      request: 'expire/' + state.revision,
    }).state;
    state = { ...state, fish };
  }
  return runInn(registry, state, state.revision, 'check', ctx).state;
}

export function innOffer(
  state: InnState,
  viewer: Worker,
  eligible: boolean,
  unlock: Design | null,
): Offer | null {
  const { fish } = state;
  const job = fish.jobs[0];
  if (!job || !['offered', 'assigned', 'carrying', 'returning'].includes(job.phase)) return null;
  const source = fish.bins.find((b) => b.id === job.source);
  const sink = fish.bins.find((b) => b.id === job.destination);
  const returning = job.phase === 'returning';
  if (
    !source ||
    !sink ||
    (!returning &&
      (sink.capacity - sink.units < job.quantity ||
        (fish.accounts.find((a) => a.id === job.payer)?.bronze ?? 0) < job.wage ||
        (job.phase === 'offered' && source.units < job.quantity)))
  )
    return null;
  const status = returning
    ? 'returning'
    : job.phase === 'offered'
      ? 'open'
      : job.worker === 'porter/' + actorId(viewer)
        ? 'yours'
        : 'taken';
  return {
    shortageId: JSON.stringify([fish.town, job.payer, job.id, job.generation]),
    revision: state.revision,
    town: fish.town,
    business: job.payer,
    issuer: 'npc:willow_cook',
    pickupSite: source.id,
    destination: returning ? source.id : sink.id,
    kind: 'delivery',
    item: source.item,
    quantity: job.quantity,
    budgetBronze: returning ? 0 : job.wage,
    deadlineTick: job.expires ?? fish.tick + 600 * AUTHORITY_HZ,
    unlock: returning ? null : unlock,
    status,
    actions: returning
      ? ['return']
      : status === 'open' && eligible
        ? ['accept']
        : status === 'yours'
          ? [job.phase === 'assigned' ? 'pickup' : 'complete', 'cancel']
          : [],
  };
}

export function applyInnReply(
  registry: ContentRegistry,
  state: InnState,
  reply: Reply,
  ctx: Omit<InnContext, 'actor'> & {
    worker: Worker;
    eligible: boolean;
    unlock: Design | null;
  },
) {
  const offer = innOffer(state, ctx.worker, ctx.eligible, ctx.unlock);
  if (
    !offer ||
    reply.shortageId !== offer.shortageId ||
    reply.revision !== offer.revision ||
    !offer.actions.includes(reply.action) ||
    (reply.action !== 'return' && ctx.tick >= offer.deadlineTick)
  )
    throw Error('Check the current offer');
  const action = fishActions[reply.action];
  const actor = actorId(ctx.worker);
  const result = runInn(registry, state, reply.revision, action, {
    ...ctx,
    actor,
  });
  if (reply.action === 'accept') result.state.fish.jobs[0]!.expires = offer.deadlineTick;
  if (reply.action === 'complete') {
    const receipt = result.state.last;
    const job = state.fish.jobs[0]!;
    if (
      !receipt ||
      receipt.job !== job.id ||
      receipt.generation !== job.generation ||
      receipt.worker !== 'porter/' + actor ||
      receipt.tick !== ctx.tick ||
      receipt.town !== offer.town ||
      receipt.destination !== offer.destination ||
      receipt.item !== offer.item ||
      receipt.quantity !== offer.quantity ||
      receipt.payer !== offer.business ||
      result.pay !== offer.budgetBronze
    )
      throw Error('Missing delivery receipt');
  }
  return { ...result, offer };
}

export function replyToInn(
  registry: ContentRegistry,
  state: InnState,
  reply: Reply,
  ctx: Parameters<typeof applyInnReply>[3],
  tx: Rewards,
) {
  const result = applyInnReply(registry, state, reply, ctx);
  if (reply.action === 'complete') reward(tx, ctx.worker, result.offer);
  return result.state;
}
