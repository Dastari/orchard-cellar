import { expect, it } from 'vitest';
import { activeSurvivalLandmarks, bootstrapContentRegistry, createLiveIslandMapDocument, createMapPrefabDocument, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { topsideAuthoredFixture, topsideFixtureRow } from '../packages/client/src/topside-map-records.fixture.js';
import { assertMapRecordsReach } from './materialize-world-chunks.js';

// Static world S4e: the publish pipeline (S5b plan and publish) refuses a map whose
// prefabs and lights could reach past the client's chunk window margin.
it('refuses to materialize a map whose content could reach past the chunk window margin', () => {
  const registry = bootstrapContentRegistry();
  const base = createLiveIslandMapDocument({ landmarks: activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID) });
  expect(() => assertMapRecordsReach(topsideFixtureRow(base, 'reach-bootstrap'), registry)).not.toThrow();
  expect(() => assertMapRecordsReach(topsideFixtureRow(topsideAuthoredFixture(registry), 'reach-authored'), registry)).not.toThrow();
  const hall = { ...createMapPrefabDocument({ id: 'hall', title: 'Hall', width: 24, height: 2 }), pivot: { tileX: 0, tileY: 0 },
    cells: [{ id: 'far', tileX: 23, tileY: 0, elevation: 0, collisionMask: 1 }] };
  expect(() => assertMapRecordsReach(topsideFixtureRow({ ...base, prefabs: [hall] }, 'reach-hall'), registry))
    .toThrow(/^Map records reach exceeds the chunk window margin: prefab 24 \+ light \d+ \+ view \d+ > 32 tiles$/u);
  // The same house fits at its own size and not at twice that size: the objects on the map decide.
  const house = { ...hall, id: 'house', cells: [{ ...hall.cells[0]!, tileX: 9 }] };
  const at = (scale: 1 | 2) => ({ ...base, prefabs: [house], objects: [{ id: 'house-1', prefabId: 'house', prefabRevision: house.revision, tileX: 300, tileY: 300, elevation: 0, layer: 'objects' as const,
    quarterTurns: 0 as const, flipX: false, scale, enabled: true }] });
  expect(() => assertMapRecordsReach(topsideFixtureRow(at(1), 'reach-house'), registry)).not.toThrow();
  expect(() => assertMapRecordsReach(topsideFixtureRow(at(2), 'reach-house-2'), registry)).toThrow(/prefab 19 \+ light/u);
}, 60_000);
