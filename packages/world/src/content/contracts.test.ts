import { describe, expect, it } from 'vitest';
import { bootstrapContentRows, buildContentRegistry, contentDefinitionRowsHash } from '@orchard/sim';
import {
  ContentAuthorityError,
  MAX_CONTENT_UPSERTS_PER_PUBLISH,
  assertContentRevision,
  contentMutationDisposition,
  normalizedContentRequest,
  planContentPublication,
  type ContentChangeSetInput,
  type StoredContentDefinition,
} from './contracts.js';

/** Main-thread processor time: a busy machine cannot spend this budget for us, as it can with a wall clock. */
const cpuMs = (): number => { const { user, system } = process.threadCpuUsage(); return (user + system) / 1_000; };

function storedBootstrap(): readonly StoredContentDefinition[] {
  return bootstrapContentRows().map((row) => ({
    id: row.id,
    kind: row.kind,
    slug: row.slug ?? '',
    revision: 1n,
    hash: 'bootstrap',
    json: row.json as string,
  }));
}

function input(overrides: Partial<ContentChangeSetInput> = {}): ContentChangeSetInput {
  const wood = JSON.parse(storedBootstrap().find(({ id }) => id === 'item:wood')!.json) as Record<string, unknown>;
  return {
    packId: 'live',
    expectedRevision: 1n,
    clientMutationId: 'studio-test-1',
    upserts: JSON.stringify([{ id: 'item:wood', kind: 'item', json: JSON.stringify({ ...wood, displayName: 'Oak Wood' }) }]),
    deletes: '[]',
    note: 'Rename wood',
    ...overrides,
  };
}

describe('content publication contracts', () => {
  it('hashes the exact persisted pack while preserving untouched legacy JSON and fingerprints', () => {
    const current = storedBootstrap().map((row) => {
      if (row.id !== 'item:plank') return row;
      const original = JSON.parse(row.json) as Record<string, unknown>;
      delete original['onUse'];
      original['futureMetadata'] = { note: 'preserve this exact durable row' };
      const legacy = { ...row, revision: 7n, json: JSON.stringify(original, null, 2) };
      return { ...legacy, hash: contentDefinitionRowsHash([legacy]) };
    });
    const before = current.find(({ id }) => id === 'item:plank')!;
    const plan = planContentPublication(current, 8n, input());
    expect(plan.definitions.find(({ id }) => id === before.id)).toEqual(before);
    expect(plan.upserts.map(({ id }) => id)).toEqual(['item:wood']);
    expect(plan.upserts[0]?.hash).toBe(contentDefinitionRowsHash(plan.upserts));
    const persisted = new Map(current.map((row) => [row.id, row]));
    for (const id of plan.deletes) persisted.delete(id);
    for (const row of plan.upserts) persisted.set(row.id, row);
    expect(plan.contentHash).toBe(contentDefinitionRowsHash([...persisted.values()]));
    expect(plan.registry.contentHash).toBe(buildContentRegistry([...persisted.values()]).registry.contentHash);
    expect(plan.contentHash).not.toBe(plan.registry.contentHash);
  });

  it('builds a validated whole-registry change with a reversible inverse', () => {
    const current = storedBootstrap();
    const plan = planContentPublication(current, 2n, input());
    expect(plan.definitionCount).toBe(current.length);
    expect(JSON.parse(plan.upserts[0]!.json)).toMatchObject({ id: 'item:wood', displayName: 'Oak Wood' });
    expect(plan.upserts[0]!.revision).toBe(2n);
    const inverse = JSON.parse(plan.inverseChangeSetJson) as {
      upserts: Array<{ id: string; json: string }>;
      deletes: string[];
    };
    expect(inverse.deletes).toEqual([]);
    expect(JSON.parse(inverse.upserts[0]!.json)).toMatchObject({ id: 'item:wood', displayName: 'Wood' });
  });

  it('rejects duplicate changes and a deletion which would leave dangling references', () => {
    expect(() => normalizedContentRequest(input({
      deletes: JSON.stringify(['item:wood']),
    }))).toThrowError(new ContentAuthorityError('duplicate_content_change'));
    expect(() => planContentPublication(storedBootstrap(), 2n, input({
      upserts: '[]',
      deletes: JSON.stringify(['item:wood']),
    }))).toThrow(/content_validation_failed:unresolved_reference/u);
  });

  it('refuses a newly published client-only frame restriction but never an existing one (BUG-047)', () => {
    // A deny list on frame:chest's backpack pane (bound to the player's own backpack) would be client-only.
    const chestWithSelfRule = () => {
      const chest = JSON.parse(storedBootstrap().find(({ id }) => id === 'frame:chest')!.json) as {
        panes: { id: string; restriction?: unknown }[];
      };
      return JSON.stringify({ ...chest, panes: chest.panes.map((pane) => pane.id === 'backpack'
        ? { ...pane, restriction: { rejectedItems: ['item:apple'] } } : pane) });
    };
    // Publishing it is refused, and nothing is planned.
    expect(() => planContentPublication(storedBootstrap(), 2n, input({
      upserts: JSON.stringify([{ id: 'frame:chest', kind: 'frame', json: chestWithSelfRule() }]),
      note: 'Deny apples in the chest window backpack',
    }))).toThrowError(new ContentAuthorityError('content_validation_failed:invalid_frame'));
    // A head that already carries it (published before this rule) still accepts unrelated publications.
    const current = storedBootstrap().map((row) => row.id === 'frame:chest' ? { ...row, json: chestWithSelfRule() } : row);
    const plan = planContentPublication(current, 2n, input());
    expect(plan.upserts.map(({ id }) => id)).toEqual(['item:wood']);
    expect(plan.definitions.find(({ id }) => id === 'frame:chest')?.json).toBe(chestWithSelfRule());

    const chestUpsert = (json: string) => input({
      upserts: JSON.stringify([{ id: 'frame:chest', kind: 'frame', json }]),
      note: 'Touch the chest window',
    });
    // Re-upserting that existing row unchanged (byte-identical or merely reformatted) is not new authoring.
    expect(planContentPublication(current, 2n, chestUpsert(chestWithSelfRule())).upserts.map(({ id }) => id))
      .toEqual(['frame:chest']);
    const reformatted = JSON.stringify(JSON.parse(chestWithSelfRule()), null, 2);
    expect(planContentPublication(current, 2n, chestUpsert(reformatted)).upserts.map(({ id }) => id))
      .toEqual(['frame:chest']);
    // Editing it is: the author must remove the client-only rule to change the frame.
    const retitled = JSON.stringify({ ...JSON.parse(chestWithSelfRule()) as object, title: 'OAK CHEST' });
    expect(() => planContentPublication(current, 2n, chestUpsert(retitled)))
      .toThrowError(new ContentAuthorityError('content_validation_failed:invalid_frame'));
  });

  it('never refuses a restore over rows that predate an authoring rule (BUG-047 review)', () => {
    // Revision 2 removed a client-only rule from frame:chest; restoring revision 1 re-applies the older
    // row through the stored inverse, which must stay possible as the rollback safety valve.
    const chest = JSON.parse(storedBootstrap().find(({ id }) => id === 'frame:chest')!.json) as {
      panes: { id: string; restriction?: unknown }[];
    };
    const older = JSON.stringify({ ...chest, panes: chest.panes.map((pane) => pane.id === 'backpack'
      ? { ...pane, restriction: { rejectedItems: ['item:apple'] } } : pane) });
    const restore = input({
      expectedRevision: 2n,
      clientMutationId: 'studio-restore-1',
      upserts: JSON.stringify([{ id: 'frame:chest', kind: 'frame', json: older }]),
      note: 'Restore revision 1',
    });
    const plan = planContentPublication(storedBootstrap(), 3n, restore, { restore: true });
    expect(plan.upserts.map(({ id }) => id)).toEqual(['frame:chest']);
    expect(JSON.parse(plan.upserts[0]!.json)).toMatchObject({ panes: expect.arrayContaining([
      expect.objectContaining({ id: 'backpack', restriction: { rejectedItems: ['item:apple'] } }),
    ]) });
    // The same change submitted as a new publication is authoring, and is refused.
    expect(() => planContentPublication(storedBootstrap(), 3n, restore))
      .toThrowError(new ContentAuthorityError('content_validation_failed:invalid_frame'));
  });

  it('canonicalizes ordering for stable retry fingerprints', () => {
    const left = normalizedContentRequest(input({
      upserts: JSON.stringify([
        { id: 'item:z', kind: 'item', json: '{}' },
        { id: 'item:a', kind: 'item', json: '{}' },
      ]),
      deletes: JSON.stringify(['shop:z', 'shop:a']),
    }));
    const right = normalizedContentRequest(input({
      upserts: JSON.stringify([
        { id: 'item:a', kind: 'item', json: '{}' },
        { id: 'item:z', kind: 'item', json: '{}' },
      ]),
      deletes: JSON.stringify(['shop:a', 'shop:z']),
    }));
    expect(right.requestHash).toBe(left.requestHash);
    expect(right.changeSetJson).toBe(left.changeSetJson);
  });

  it('enforces compare-and-swap and distinguishes replay from mutation-id reuse', () => {
    expect(() => assertContentRevision(4n, 3n)).toThrowError(new ContentAuthorityError('content_revision_conflict'));
    expect(contentMutationDisposition([{ requestHash: 'same' }], 'same')).toBe('replay');
    expect(() => contentMutationDisposition([{ requestHash: 'old' }], 'changed'))
      .toThrowError(new ContentAuthorityError('content_mutation_id_reused'));
  });

  it('validates a 500-row publish as one bounded registry build', () => {
    const base = storedBootstrap();
    const source = JSON.parse(base.find(({ id }) => id === 'item:wood')!.json) as Record<string, unknown>;
    const upserts = Array.from({ length: 500 }, (_, index) => {
      const slug = `load_fixture_${String(index).padStart(3, '0')}`;
      const id = `item:${slug}`;
      return { id, kind: 'item', json: JSON.stringify({ ...source, id, displayName: `Load Fixture ${index}` }) };
    });
    const timed = (rows: typeof upserts) => {
      const startedAt = cpuMs();
      const plan = planContentPublication(base, 2n, input({ clientMutationId: `studio-load-${rows.length}`, upserts: JSON.stringify(rows) }));
      return { plan, ms: cpuMs() - startedAt };
    };
    timed(upserts.slice(0, 1)); // the first one also warms the code up
    const one = Math.min(...[0, 1, 2].map(() => timed(upserts.slice(0, 1)).ms)), all = [0, 1].map(() => timed(upserts));
    expect(all[0]!.plan.definitionCount).toBe(base.length + 500);
    // A publication builds the registry once, however many rows it brings. A build for each row, or for each
    // handful, takes many times as long. Measured against one row on the same machine: the pack keeps growing.
    expect(Math.min(...all.map(({ ms }) => ms))).toBeLessThan(one * 3);
  });

  it('takes the whole pack of the game in one publication, with room to grow, and not without end', () => {
    const base = storedBootstrap(), whole = (rows: readonly StoredContentDefinition[]) => normalizedContentRequest(input({ upserts: JSON.stringify(rows.map(({ id, kind, json }) => ({ id, kind, json }))) }));
    expect(base.length * 1.2).toBeLessThan(MAX_CONTENT_UPSERTS_PER_PUBLISH);
    expect(whole(base).changeSet.upserts).toHaveLength(base.length);
    const more = Array.from({ length: MAX_CONTENT_UPSERTS_PER_PUBLISH + 1 }, (_, index) => ({ ...base[0]!, id: `item:more_${index}` }));
    expect(() => whole(more)).toThrow('content_upsert_limit');
  });
});
