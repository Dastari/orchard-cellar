import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { staffedTownCandidate } from '@orchard/sim/living/towns';
import { decode } from '../../studio/src/tools/living-world/model.js';
import { reviewTown, type TownHead } from '../../studio/src/tools/living-world/publication.js';
import { compileTownRoster } from './town-authority.js';
import { publishTown } from './town-publication.js';

const registry = bootstrapContentRegistry();
function fixture() {
  const draft = decode(JSON.stringify(staffedTownCandidate(registry)));
  const heads: TownHead[] = [];
  const authorized = vi.fn(() => true);
  const snapshot = vi.fn(() => ({ registry, heads }));
  const compareAndSwap = vi.fn((target: string, expected: number | null, revision: number, raw: string) => {
    const current = heads.find((h) => h.town.id === target);
    if ((current?.revision ?? null) !== expected) return false;
    const town = decode(raw).towns[0]!;
    if (current) Object.assign(current, { revision, town });
    else heads.push({ revision, town });
    return true;
  });
  return { draft, heads, tx: { authorized, snapshot, compareAndSwap } };
}

it('compiles both reviewed settlements and retains revision and opaque fields across updates', () => {
  const { draft, heads, tx } = fixture();
  for (const [i, town] of draft.towns.entries()) {
    Object.assign(town.shifts[0]!, { editor: { label: 'custom' } });
    const { raw } = reviewTown(registry, draft, i, null);
    expect(publishTown(town.id, raw, tx)).toBe(1);
    expect(() => publishTown(town.id, raw, tx)).toThrow(/Stale/);
  }
  const compiled = compileTownRoster(registry, {
    ...draft,
    towns: heads.map((h) => h.town),
  });
  expect(compiled).toHaveLength(2);
  for (const c of compiled) {
    const job = c.jobs[0]!;
    expect(c.roster(job.job.start, () => true).find((a) => a.job === job.key)?.member.id).toBe(
      BigInt(job.job.resident),
    );
  }
  const saved = decode(tx.compareAndSwap.mock.calls[1]![3]);
  expect(saved.towns[0]!.shifts[0]).toMatchObject({
    editor: { label: 'custom' },
  });
  const update = reviewTown(registry, saved, 0, null);
  expect(publishTown(saved.towns[0]!.id, update.raw, tx)).toBe(2);
  expect(() => publishTown(saved.towns[0]!.id, update.raw, tx)).toThrow(/Stale/);
});

it('requires authorization before reads and rejects a failed CAS', () => {
  const { draft, tx } = fixture();
  const { raw } = reviewTown(registry, draft, 0, null);
  const id = draft.towns[0]!.id;
  expect(() => publishTown(id, raw)).toThrow(/unavailable/);
  tx.authorized.mockReturnValueOnce(false);
  expect(() => publishTown(id, raw, tx)).toThrow(/unauthorized/);
  expect(tx.snapshot).not.toHaveBeenCalled();
  tx.compareAndSwap.mockReturnValueOnce(false);
  expect(() => publishTown(id, raw, tx)).toThrow(/Stale/);
});

it('rechecks siblings, target, hash, roles, work sites and funding before writing', () => {
  const { draft, heads, tx } = fixture();
  const { raw } = reviewTown(registry, draft, 0, null);
  const id = draft.towns[0]!.id;
  const send = (value: unknown) => publishTown(id, JSON.stringify(value), tx);
  expect(() => send(draft)).toThrow(/Wrong/);
  expect(() => send({ ...JSON.parse(raw), contentHash: 'old' })).toThrow(/Stale/);
  for (const patch of [{ role: ' ' }, { payBronze: 200 }, { relief: ['9999'] }, { end: -1 }]) {
    const input = decode(raw);
    Object.assign(input.towns[0]!.shifts[0]!, patch);
    expect(() => send(input)).toThrow();
  }
  const input = decode(raw);
  input.towns[0]!.sites.find((s) => s.id === 'kitchen')!.tileX = -1;
  expect(() => send(input)).toThrow(/Invalid site/);
  heads.push({ revision: 1, town: { ...draft.towns[0]!, id: 'other' } });
  expect(() => publishTown(id, raw, tx)).toThrow(/Duplicate bed/);
  expect(tx.compareAndSwap).not.toHaveBeenCalled();
});

it('rejects relief across interiors even when the primary worker can reach the station', () => {
  const { draft, tx } = fixture();
  const ward = draft.towns[1]!;
  const input = decode(reviewTown(registry, draft, 1, null).raw);
  const jobs = input.towns[0]!.shifts;
  jobs[0]!.relief = [jobs.pop()!.resident];
  expect(() => publishTown(ward.id, JSON.stringify(input), tx)).toThrow(/commute/);
  expect(tx.compareAndSwap).not.toHaveBeenCalled();
});
