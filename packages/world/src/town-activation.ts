import type { ContentRegistry } from '@orchard/sim';
import { compileTownRoster, checkAdditionalTowns } from './town-authority.js';
import { storedTownPackage, type StoredTown } from './town-publication.js';

export type ActiveTown = StoredTown & {
  slot: number;
  generation: number;
  enabled: boolean;
};
type Request = {
  target: string;
  revision: number;
  expectedGeneration: number;
  action: string;
};
type Snapshot = {
  authorized: boolean;
  current: ActiveTown | null;
  staged: StoredTown | null;
  payroll: { town: string; state: string } | null;
};

function compile(registry: ContentRegistry, row: StoredTown) {
  const compiled = compileTownRoster(registry, storedTownPackage(registry, row));
  checkAdditionalTowns(registry, compiled);
  return compiled;
}

// Read and replace slot zero in one authenticated reducer transaction. Retain
// the disabled snapshot and generation so stale requests cannot resurrect it.
export function changeTownActivation(
  registry: ContentRegistry,
  request: Request,
  snapshot: Snapshot,
): ActiveTown {
  if (snapshot.authorized !== true) throw Error('Unauthorized town activation');
  const { current, staged, payroll } = snapshot;
  const { target, revision, expectedGeneration, action } = request;
  if (
    expectedGeneration !== (current?.generation ?? 0) ||
    !Number.isSafeInteger(expectedGeneration) ||
    expectedGeneration < 0 ||
    expectedGeneration >= 0xffff_ffff ||
    (action !== 'deactivate' && expectedGeneration === 0xffff_fffe) ||
    (current && current.slot !== 0)
  )
    throw Error('Stale activation generation');
  const generation = expectedGeneration + 1;
  if (action === 'deactivate') {
    // Emergency stop must work even after the registry or staged head changed.
    if (!current?.enabled || current.town !== target || current.revision !== revision)
      throw Error('Unexpected active town');
    return { ...current, generation, enabled: false };
  }
  if (current?.enabled) throw Error('Deactivate the current town first');
  if (action !== 'activate' && action !== 'resume') throw Error('Unknown town action');
  const row = action === 'activate' ? staged : current;
  if (!row || row.town !== target || row.revision !== revision) throw Error('Stale town revision');
  const [group] = compile(registry, row);
  // Do not reset balances or reinterpret saved shifts on a changed package.
  if (payroll && (payroll.town !== target || JSON.parse(payroll.state).revision !== group!.revision))
    throw Error('Payroll migration required');
  return {
    slot: 0,
    generation,
    enabled: true,
    town: target,
    revision,
    raw: row.raw,
  };
}

// At most one compiled snapshot per immutable registry. Never consult Studio
// staging from the tick. Invalidated content disables only the additional town.
const cache = new WeakMap<
  ContentRegistry,
  {
    row: ActiveTown;
    roster: ReturnType<typeof compileTownRoster> | undefined;
  }
>();
export function activeTownRoster(registry: ContentRegistry, row: ActiveTown | null) {
  if (!row?.enabled || row.slot !== 0) return undefined;
  const saved = cache.get(registry);
  if (
    saved &&
    saved.row.generation === row.generation &&
    saved.row.town === row.town &&
    saved.row.revision === row.revision &&
    saved.row.raw === row.raw
  )
    return saved.roster;
  let roster;
  try {
    roster = compile(registry, row);
  } catch {
    roster = undefined;
  }
  cache.set(registry, { row: { ...row }, roster });
  return roster;
}
