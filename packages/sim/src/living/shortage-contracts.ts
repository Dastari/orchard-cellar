export type Work = 'delivery' | 'gathering' | 'manufacturing' | 'construction';
export type Worker = { kind: 'player' | 'npc'; id: string };
export type Design = { kind: 'recipe' | 'blueprint'; id: string };
export interface Shortage {
  shortageId: string;
  town: string;
  business: string;
  issuer: string;
  destination: string;
  kind: Work;
  item: string;
  quantity: number;
  budgetBronze: number;
  deadlineTick: number;
  unlock: Design | null;
}

export interface Contract extends Shortage {
  revision: number;
  phase: 'open' | 'claimed' | 'settled' | 'expired' | 'cancelled';
  worker: Worker | null;
  acceptedTick: number | null;
  updatedTick: number;
}
export interface Reply {
  shortageId: string;
  revision: number;
  action: 'accept' | 'cancel' | 'complete' | 'pickup' | 'return';
}
export interface Offer extends Shortage {
  pickupSite?: string;
  /** Freight may include a second item in equal quantity. */
  freight?: { deliveryMinutes: number; also?: string; next?: { tileX: number; tileY: number } };
  revision: number;
  status: 'open' | 'yours' | 'taken' | 'returning';
  actions: Reply['action'][];
}

export function sameWorker(a: Worker | null, b: Worker) {
  return a?.id === b.id && a.kind === b.kind;
}

export function presentContract(
  row: Contract,
  viewer: Worker,
  tick: number,
  eligible: boolean,
): Offer | null {
  if (tick >= row.deadlineTick || (row.phase !== 'open' && row.phase !== 'claimed')) return null;
  const { worker, phase } = row;
  const status = phase === 'open' ? 'open' : sameWorker(worker, viewer) ? 'yours' : 'taken';
  return {
    shortageId: row.shortageId,
    town: row.town,
    business: row.business,
    issuer: row.issuer,
    destination: row.destination,
    kind: row.kind,
    item: row.item,
    quantity: row.quantity,
    budgetBronze: row.budgetBronze,
    deadlineTick: row.deadlineTick,
    unlock: row.unlock,
    revision: row.revision,
    status,
    actions: status === 'yours' ? ['complete', 'cancel'] : status === 'open' && eligible ? ['accept'] : [],
  };
}

// Supplied by authoritative gather, production, build and delivery handlers, never a client reply.
export interface Evidence {
  receiptId: string;
  shortageId: string;
  worker: Worker;
  town: string;
  business: string;
  destination: string;
  item: string;
  quantity: number;
  kind: Work;
  tick: number;
}

function requireValid(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}
function natural(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

// The source owns the occurrence ID (including town and demand cycle). Refreshes cannot
// change accepted terms. A subsequent shortage needs a new source occurrence.
export function openContract(terms: Shortage, tick: number): Contract {
  requireValid(
    [terms.shortageId, terms.town, terms.business, terms.issuer, terms.destination, terms.item].every((id) =>
      id.trim(),
    ) &&
      natural(tick) &&
      natural(terms.deadlineTick) &&
      terms.deadlineTick > tick &&
      natural(terms.quantity) &&
      terms.quantity > 0 &&
      natural(terms.budgetBronze) &&
      terms.budgetBronze > 0,
    'Invalid shortage',
  );
  return {
    ...terms,
    revision: 1,
    phase: 'open',
    worker: null,
    acceptedTick: null,
    updatedTick: tick,
  };
}

export function transition(
  row: Contract,
  reply: Reply,
  tick: number,
  actor: Worker,
  eligible: boolean,
  evidence?: Evidence,
): Contract {
  requireValid(
    reply.shortageId === row.shortageId &&
      reply.revision === row.revision &&
      natural(tick) &&
      tick >= row.updatedTick &&
      tick < row.deadlineTick,
    'Stale contract',
  );
  const next = { ...row, revision: row.revision + 1, updatedTick: tick };
  if (reply.action === 'accept') {
    requireValid(row.phase === 'open' && eligible && actor.id.trim(), 'Unavailable');
    return {
      ...next,
      phase: 'claimed',
      worker: { ...actor },
      acceptedTick: tick,
    };
  }
  requireValid(row.phase === 'claimed' && sameWorker(row.worker, actor), 'Not your claim');
  if (reply.action === 'cancel') return { ...next, phase: 'cancelled' };
  requireValid(
    reply.action === 'complete' &&
      evidence?.receiptId.trim() &&
      sameWorker(evidence.worker, actor) &&
      natural(evidence.tick) &&
      evidence.tick >= row.acceptedTick! &&
      evidence.tick <= tick &&
      evidence.shortageId === row.shortageId &&
      evidence.town === row.town &&
      evidence.business === row.business &&
      evidence.destination === row.destination &&
      evidence.kind === row.kind &&
      evidence.item === row.item &&
      evidence.quantity === row.quantity,
    'Missing or mismatched task receipt',
  );
  return { ...next, phase: 'settled' };
}

// Preserve the old human-readable notice and reducer signature. Only the
// personalized projection belongs in this suffix, never ledger or claim rows.
export const contractMarker = '\n[Willowharbour work v1] ';
export interface WorkBoard {
  offers: Offer[];
}

export function workAction(reply: Reply) {
  return 'work/' + reply.action + '/' + reply.shortageId;
}

// Keep fish on the original verbs, including the staffed kitchen guard.
export const fishActions: Record<Reply['action'], string> = {
  accept: 'accept',
  pickup: 'dispatch',
  complete: 'receipt',
  cancel: 'refuse',
  return: 'return',
};
