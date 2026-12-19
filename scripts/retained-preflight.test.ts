import { expect, it } from 'vitest';
import {
  bootstrapContentRegistry,
  createEmptyMapDocument,
  migrateMapDocumentV2,
  liveMapHeadSource,
} from '@orchard/sim';
import { candidateRegistry } from './second-town.js';
import { heads, clearance, parity, preflight, type Snapshot } from './retained-preflight.js';

const row = { key: 'one', digest: 'a'.repeat(64) };
const before: Snapshot = {
  mapRevision: 15,
  mapHash: 'old',
  contentRevision: 1,
  contentHash: 'old',
  authorityTick: '9007199254740993',
  dayOffset: '-12',
  npcs: [row, { ...row, key: 'two' }],
  deliveries: [row],
  households: [row],
  equipment: [row],
  resources: [
    { id: '297486', kind: 'tree_spruce', tileX: 461, tileY: 357, depleted: false },
    { id: '298316', kind: 'tree_oak', tileX: 459, tileY: 358, depleted: true },
    { id: '300827', kind: 'tree_birch', tileX: 474, tileY: 361, depleted: false },
  ],
  privateCells: [],
  builtCells: [],
};
const map = { width: 512, height: 512, blocked: new Uint8Array(512 * 512) };
const suppressed = new Set(before.resources.map((r) => 'resource-' + r.id));
function check(state: Snapshot, mask = suppressed) {
  return clearance(map, [{ tileX: 461, tileY: 357 }], mask, state);
}
it('retains rows independent of ordering and detects tick loss above MAX_SAFE_INTEGER', () => {
  const after = structuredClone(before);
  after.resources.reverse();
  after.npcs.reverse();
  expect(parity(before, after)).toEqual([]);
  after.authorityTick = '9007199254740992';
  expect(parity(before, after)).toEqual(['clock']);
  after.npcs = [row, row];
  expect(parity(before, after)).toContain('npcs');
});
it.each(['npcs', 'deliveries', 'households', 'equipment'] as const)(
  'rejects missing and changed %s',
  (name) => {
    const after = structuredClone(before);
    after[name][0] = { ...row, digest: 'b'.repeat(64) };
    expect(parity(before, after)).toEqual([name]);
    after[name].pop();
    expect(parity(before, after)).toEqual([name]);
  },
);
it('requires the reviewed map', () => expect(() => preflight('{}', before, before)).toThrow(/reviewed/));
it('checks stored trees before applying the exact suppressions', () => {
  expect(check(before)).toEqual([]);
  expect(check(before, new Set())).toContain('suppression');
  const after = structuredClone(before);
  after.resources[1]!.tileX++;
  expect(check(after)).toContain('suppression');
  after.resources.pop();
  expect(check(after)).toContain('suppression');
});
it('protects against regrowth on a landing', () => {
  const after = structuredClone(before);
  after.resources.push({ ...after.resources[1]!, id: '10', tileX: 460, tileY: 362 });
  expect(check(after)).toContain('resources');
});
it.each(['builtCells', 'privateCells'] as const)(
  'checks %s on foundations, doors, landings and routes',
  (name) => {
    for (const [tileX, tileY] of [
      [461, 357],
      [474, 361],
      [460, 362],
    ] as const)
      expect(check({ ...before, [name]: [{ tileX, tileY }] })).toContain(name);
    const wall = Array.from({ length: 512 }, (_, tileY) => ({ tileX: 470, tileY }));
    expect(check({ ...before, [name]: wall })).toContain('routes');
  },
);

it('pins both heads and requires exactly one publication of each', () => {
  const doc = migrateMapDocumentV2(
    createEmptyMapDocument({ id: 'fixture', title: 'Fixture', width: 16, height: 12 }),
  );
  const old = liveMapHeadSource(doc, 15);
  const next = liveMapHeadSource(doc, 16);
  const start = { ...before, mapHash: old.contentHash, contentHash: bootstrapContentRegistry().contentHash };
  const end = {
    ...before,
    mapRevision: 16,
    mapHash: next.contentHash,
    contentRevision: 2,
    contentHash: candidateRegistry().contentHash,
  };
  expect(heads(old.document, next.document, start, end)).toEqual([]);
  expect(heads(old.document, next.document, start, { ...end, mapHash: 'wrong', contentRevision: 3 })).toEqual(
    ['map', 'content'],
  );
  expect(heads(old.document, next.document, { ...start, contentHash: 'wrong' }, end)).toEqual(['content']);
});
