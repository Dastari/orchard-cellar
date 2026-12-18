import type { ContentRegistry } from '@orchard/sim';
import type { ProductionTown } from '@orchard/sim/living/towns';
import { decode, rehearse, timeline, validate, type Draft } from './model.js';

export type TownPackage = Draft & { expectedRevision: number | null };
export interface TownHead {
  revision: number;
  town: ProductionTown;
}

export function verifyTownPackage(
  registry: ContentRegistry,
  target: string,
  input: TownPackage,
  head: TownHead | null,
  siblings: ProductionTown[],
) {
  if (
    input.version !== 2 ||
    !Array.isArray(input.towns) ||
    input.towns.length !== 1 ||
    input.towns[0]?.id !== target ||
    (head && head.town.id !== target)
  )
    throw Error('Wrong town or package version');
  if (
    (head?.revision ?? null) !== input.expectedRevision ||
    (head && (!Number.isSafeInteger(head.revision) || head.revision < 0))
  )
    throw Error('Stale town revision');
  const plan = decode(
    JSON.stringify({
      version: 2,
      contentHash: input.contentHash,
      towns: [...input.towns, ...siblings],
    }),
  );
  return { town: plan.towns[0]!, plan, notes: reviewNotes(registry, plan) };
}

function reviewNotes(registry: ContentRegistry, plan: Draft) {
  return plan.towns.flatMap((t, i) => {
    const lines = rehearse(registry, plan, i, 1, true);
    for (const service of t.services) {
      for (const span of timeline(t, service)) {
        if (!span.worker) lines.push('Service gap · ' + service.id + ' · ' + span.start + '–' + span.end);
      }
    }
    return [t.id, ...lines];
  });
}

export function reviewTown(registry: ContentRegistry, draft: Draft, index: number, base: TownHead | null) {
  validate(registry, draft);
  const town = draft.towns[index]!;
  const proposal: TownPackage = {
    ...draft,
    towns: [town],
    expectedRevision:
      draft.expectedRevision === undefined ? (base?.revision ?? null) : draft.expectedRevision,
  };
  if (base && (base.town.id !== town.id || base.revision !== proposal.expectedRevision))
    throw Error('Stale town revision');
  const raw = JSON.stringify(proposal);
  decode(raw);
  const notes = reviewNotes(registry, draft);
  const changes = Object.entries(town).flatMap(([field, value]) => {
    const before = base?.town[field as keyof ProductionTown];
    if (JSON.stringify(before) === JSON.stringify(value)) return [];
    return [field + ' · ' + (base ? JSON.stringify(before) + ' → ' : '') + JSON.stringify(value)];
  });
  return { raw, notes, changes };
}

// A successful reducer submission alone does not prove the revision is still ours.
export function readTownRevision(target: string, raw: string, submitted?: string) {
  if (!raw) throw Error('No shared revision for this town.');
  const saved = decode(raw);
  if (saved.towns.length !== 1 || saved.towns[0]?.id !== target || !saved.expectedRevision)
    throw Error('Unexpected town revision.');
  if (submitted) {
    const proposal = decode(submitted);
    const expectedRevision = (proposal.expectedRevision ?? 0) + 1;
    if (JSON.stringify({ ...proposal, expectedRevision }) !== JSON.stringify(saved))
      throw Error('Shared revision changed. Fetch the latest copy before editing.');
  }
  return { revision: saved.expectedRevision, town: saved.towns[0], raw };
}
