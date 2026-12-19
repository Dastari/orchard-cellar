import type { ContentRegistry } from '@orchard/sim';
import { decode, limit, validate } from '../../studio/src/tools/living-world/model.js';
import { verifyTownPackage, type TownHead } from '../../studio/src/tools/living-world/publication.js';
import { compileTownRoster } from './town-authority.js';

/**
 * Bind these operations to ONE synchronous, serializable reducer transaction.
 * Authorization uses the authenticated caller and target, never payload claims.
 * Read every published town including the target. Throw on incomplete reads.
 * CAS stores only the reviewed single-town JSON (including opaque extensions)
 * and its new revision. Null means insert only. Throwing must roll back.
 * No binding is installed by default. This stages data, never activates a roster.
 */
export interface TownPublicationTransaction {
  authorized(target: string): boolean;
  snapshot(): { registry: ContentRegistry; heads: TownHead[] };
  compareAndSwap(target: string, expected: number | null, revision: number, raw: string): boolean;
}

export function publishTown(target: string, raw: string, tx?: TownPublicationTransaction) {
  if (!tx || tx.authorized(target) !== true) throw Error('Town publication unavailable or unauthorized');
  if (typeof raw !== 'string' || raw.length > limit) throw Error('Invalid town payload');
  const input = JSON.parse(raw);
  const { registry, heads } = tx.snapshot();
  const head = heads.find((row) => row.town.id === target) ?? null;
  const siblings = heads.filter((row) => row !== head).map((row) => row.town);
  const { plan, town } = verifyTownPackage(registry, target, input, head, siblings);
  compileTownRoster(registry, plan);
  const expected = head?.revision ?? null;
  const revision = (expected ?? 0) + 1;
  if (!Number.isSafeInteger(revision)) throw Error('Town revision exhausted');
  const stored = JSON.stringify({
    ...input,
    towns: [town],
    expectedRevision: revision,
  });
  if (stored.length > limit) throw Error('Town package too large');
  if (tx.compareAndSwap(target, expected, revision, stored) !== true) throw Error('Stale town revision');
  return revision;
}

export type StoredTown = { town: string; revision: number; raw: string };

// Reject legacy upgrades and mismatched metadata before compiling a durable
// snapshot. Studio's decoder also checks extension sections and payload limits.
export function storedTownPackage(registry: ContentRegistry, row: StoredTown) {
  if (
    !Number.isSafeInteger(row.revision) ||
    row.revision < 1 ||
    row.revision > 0xffff_ffff ||
    row.raw.length > limit ||
    JSON.parse(row.raw).version !== 2
  )
    throw Error('Invalid stored town');
  const plan = decode(row.raw);
  if (plan.expectedRevision !== row.revision || plan.towns.length !== 1 || plan.towns[0]!.id !== row.town)
    throw Error('Inconsistent stored town');
  validate(registry, plan);
  return plan;
}
