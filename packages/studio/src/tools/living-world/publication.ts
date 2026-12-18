import type { ContentRegistry } from '@orchard/sim';
import { decode, rehearse, timeline, validate, type Draft, type DraftTown } from './model.js';

export interface TownPackage {
  version: 1;
  contentHash: string;
  town: DraftTown;
  /** null means create only. Never infer a revision from the current server head. */
  expectedRevision: number | null;
}

export interface TownHead {
  revision: number;
  town: DraftTown;
}

/** Implement inside the approved server transaction after permission checks.
 * Read the target and sibling towns in that transaction, then persist only
 * the returned town with compare-and-swap. Never trust a client rehearsal. */
export function verifyTownPackage(
  registry: ContentRegistry,
  target: string,
  input: TownPackage,
  head: TownHead | null,
  siblings: DraftTown[],
) {
  if (input.town.id !== target || (head && head.town.id !== target)) throw Error('Wrong town');
  if (
    (head?.revision ?? null) !== input.expectedRevision ||
    (head && (!Number.isSafeInteger(head.revision) || head.revision < 0))
  )
    throw Error('Stale town revision');
  const plan = decode(
    JSON.stringify({
      version: input.version,
      contentHash: input.contentHash,
      towns: [input.town],
    }),
  );
  plan.towns.push(...siblings);
  const notes = rehearse(registry, plan, 0, 1, true);
  const town = plan.towns[0]!;
  for (const service of town.services) {
    for (const span of timeline(town, service)) {
      if (!span.worker) notes.push('Service gap · ' + service.id + ' · ' + span.start + '–' + span.end);
    }
  }
  return { town, notes };
}

export function reviewTown(registry: ContentRegistry, draft: Draft, index: number, base: TownHead | null) {
  validate(registry, draft);
  const town = draft.towns[index]!;
  const proposal: TownPackage = {
    version: 1,
    contentHash: draft.contentHash,
    town,
    expectedRevision: base?.revision ?? null,
  };
  const { notes } = verifyTownPackage(
    registry,
    town.id,
    proposal,
    base,
    draft.towns.filter((t) => t !== town),
  );
  const changes = Object.entries(town).flatMap(([field, value]) => {
    const before = base?.town[field as keyof DraftTown];
    if (JSON.stringify(before) === JSON.stringify(value)) return [];
    return [field + ' · ' + (base ? JSON.stringify(before) + ' → ' : '') + JSON.stringify(value)];
  });
  return { raw: JSON.stringify(proposal), notes, changes };
}
