import { describe, expect, it } from 'vitest';
import type { ContentRegistry, GeneratedSurvivalResource } from '@orchard/sim';
import { decodeWorldChunk } from '@orchard/sim/world-chunk';
import type { ChunkAuthoritySource } from './chunk-authority-dispatch.js';
import { LAND, land, quiet } from './lands.fixture.js';
import { isLandResourceId, landMapId, landPublicationRefusal, landResourceId, LandRuntimes, planLandResources } from './lands.js';

function source(made: ReturnType<typeof land>, revision: number, reads = { shadow: 0 }): Omit<ChunkAuthoritySource, 'liveMap'> {
  return { shadow: () => { reads.shadow += 1; return { revision, mapId: landMapId(made.manifest.spaceId), contentHash: 'content', manifestJson: JSON.stringify(made.manifest) }; },
    registryContentHash: () => 'content', traversalPolicyActive: () => false, readBlob: (hash) => made.blobs.get(hash) };
}
const head = (revision: number, contentHash = 'a') => ({ revision, contentHash });

describe('lands beside the island', () => {
  it('serves the ground of a land from its own publication and reads the manifest once for each', () => {
    const lands = new LandRuntimes({ logger: quiet }), reads = { shadow: 0 }, made = land(7, 2);
    const first = lands.select(LAND, head(1), source(made, 1, reads));
    expect(first?.ground.elevations?.[70]).toBe(2);
    expect(lands.select(LAND, head(1), source(made, 1, reads))).toBe(first);
    expect(reads.shadow).toBe(1);
    expect(lands.select(LAND, head(2), source(land(7, 3), 2, reads))?.ground.elevations?.[70]).toBe(3);
  });

  it('keeps two lands apart', () => {
    const lands = new LandRuntimes({ logger: quiet }), other = { ...LAND, spaceId: 8 };
    const seven = lands.select(LAND, head(1), source(land(7, 2), 1)), eight = lands.select(other, head(1), source(land(8, 5), 1));
    expect([seven?.ground.elevations?.[0], eight?.ground.elevations?.[0]]).toEqual([2, 5]);
    expect(lands.select(LAND, head(1), source(land(7, 2), 1))).toBe(seven);
  });

  it('gives nothing without a publication, for the chunks of another space, for one larger than the land and after one was taken back', () => {
    const lands = new LandRuntimes({ logger: quiet });
    expect(lands.select(LAND, null, source(land(7, 1), 1))).toBeNull();
    expect(lands.select(LAND, head(1), { ...source(land(8, 1), 1), shadow: () => ({ revision: 1, mapId: landMapId(7), contentHash: 'content', manifestJson: JSON.stringify(land(8, 1).manifest) }) })).toBeNull();
    expect(lands.reason(7)).toBe('guard_space');
    expect(lands.select(LAND, head(2), source(land(7, 1, { width: 192, height: 64 }), 2))).toBeNull();
    expect(lands.reason(7)).toBe('guard_size');
    expect(lands.select(LAND, head(3), source(land(7, 1), 3))).not.toBeNull();
    lands.release(7);
    // The same number again with other ground, as after a publication that failed at its end.
    expect(lands.select(LAND, head(3), source(land(7, 6), 3))?.ground.elevations?.[0]).toBe(6);
  });

  it('puts a land together from chunks that were handed in, without reading them again, also after a publication was taken back (BUG-228)', () => {
    const lands = new LandRuntimes({ logger: quiet }), made = land(7, 2), reads: string[] = [];
    const watched = { ...source(made, 1), readBlob: (hash: string) => { reads.push(hash); return made.blobs.get(hash); } };
    const handIn = (to: Parameters<LandRuntimes['handedIn']>[0]) => { for (const bytes of made.blobs.values()) lands.handedIn(to, decodeWorldChunk(bytes), bytes.length); };
    // A chunk of a space that is no land is nobody's.
    handIn(null); expect(lands.reason(7)).toBeNull();
    handIn(LAND); const first = lands.select(LAND, head(1), watched);
    expect(first?.ground.elevations?.[70]).toBe(2); expect(reads).toEqual([]);
    lands.release(7);
    const again = lands.select(LAND, head(1), watched);
    expect(again).not.toBe(first); expect(again?.ground.elevations?.[70]).toBe(2); expect(reads).toEqual([]);
    // The next publication names the same chunk: it is not read for that either.
    expect(lands.select(LAND, head(2), { ...watched, shadow: source(made, 2).shadow })?.ground.elevations?.[70]).toBe(2); expect(reads).toEqual([]);
  });

  it('lets only a space of the content that is a land take chunks', () => {
    const spaces = new Map([['space:far', { spaceId: 7, sizeTiles: 128, generator: 'land' }], ['space:hall', { spaceId: 9, sizeTiles: 32, generator: 'room_plan' }]]) as unknown as ContentRegistry['spaces'];
    const { manifest } = land(7, 0);
    expect(landPublicationRefusal({ spaces }, manifest)).toBeNull();
    for (const spaceId of [0, 9, 11]) expect(landPublicationRefusal({ spaces }, { ...manifest, spaceId })).toBe('chunk_shadow_space_not_supported');
    expect(landPublicationRefusal({ spaces }, { ...manifest, width: 192 })).toBe('land_too_large');
    expect(landPublicationRefusal({ spaces }, null)).toBe('chunk_shadow_space_not_supported');
  });

  it('changes only what a publication changes and never a tree somebody planted', () => {
    const at = (index: number, kind: string, tileX: number) => ({ id: landResourceId(7, index), kind, tileX, tileY: 1 }) as unknown as GeneratedSurvivalResource;
    const row = (index: number, kind: string, tileX: number) => ({ id: BigInt(landResourceId(7, index)), kind, tileX, tileY: 1 });
    const planted = { id: 1n << 49n, kind: 'oak', tileX: 3, tileY: 1 }, elsewhere = { id: BigInt(landResourceId(8, 0)), kind: 'oak', tileX: 3, tileY: 1 };
    const plan = planLandResources(7, [row(0, 'oak', 1), row(1, 'oak', 2), row(2, 'oak', 3), row(3, 'oak', 4), planted, elsewhere],
      [at(0, 'oak', 1), at(1, 'oak', 9), at(2, 'pine', 3), at(5, 'oak', 8)]);
    expect(plan.remove.map(({ id }) => id)).toEqual([row(2, '', 0).id, row(3, '', 0).id]);
    expect(plan.move.map(({ row: { id }, to }) => [id, to.tileX])).toEqual([[row(1, '', 0).id, 9]]);
    expect(plan.add.map(({ id }) => id)).toEqual([at(2, '', 0).id, at(5, '', 0).id]);
    expect([isLandResourceId(7, planted.id), isLandResourceId(8, elsewhere.id), Number.isSafeInteger(landResourceId(9_999, 2 ** 32 - 1))]).toEqual([false, true, true]);
  });
});
