import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { placedKind } from '../packages/studio/src/world-chunks/server-reference.js';
import { assertServerMirrorFragments, SERVER_MIRRORED_FRAGMENTS, serverMirroredFragments } from './world-chunk-server-reference.js';

/** Cheap guard (no world generation): the oracle hand-mirrors these server
 * fragments, so any edit to them must fail here until reviewed and re-pinned. */
describe('world chunk server oracle mirror guard', () => {
  const source = readFileSync(new URL('../packages/world/src/index.ts', import.meta.url), 'utf8');

  it('pins every hand-mirrored server fragment', () => {
    expect(Object.keys(serverMirroredFragments(source)).sort()).toEqual(Object.keys(SERVER_MIRRORED_FRAGMENTS).sort());
    expect(() => assertServerMirrorFragments(source)).not.toThrow();
  });

  it('names the kind of a tree as the server does', () => {
    const body = ts.transpile(`${source.slice(source.indexOf('function placedLiveIslandResources('), source.indexOf('\n}\n', source.indexOf('function placedLiveIslandResources(')))}\n}`, { target: ts.ScriptTarget.ES2022 });
    const generated = [{ id: 1, kind: 'tree_oak', tileX: 3, tileY: 4 }, { id: 2, kind: 'tree_oak', tileX: 5, tileY: 4 }, { id: 3, kind: 'tree_birch', tileX: 7, tileY: 4 }];
    const resourcePlacements = [{ id: '1', originTileX: 3, originTileY: 4, tileX: 3, tileY: 4, originKind: 'tree_oak', kind: 'tree_spruce' }, { id: '2', originTileX: 5, originTileY: 4, tileX: 6, tileY: 4 }];
    const server = new Function('liveIslandGeneratedResources', 'islandFarmPlots', 'contentRegistry', 'farmPlotOver', `${body};return placedLiveIslandResources;`)(() => generated, () => [], () => ({}), () => null) as (ctx: null, runtime: unknown) => { readonly desired: ReadonlyMap<bigint, (typeof generated)[number]> };
    const placements = new Map(resourcePlacements.map(placement => [placement.id, placement])), { desired } = server(null, { staticView: { resourcePlacements } });
    expect(generated.map(({ id }) => desired.get(BigInt(id))!.kind)).toEqual(['tree_spruce', 'tree_oak', 'tree_birch']);
    expect(generated.map(resource => placedKind(resource, placements))).toEqual(['tree_spruce', 'tree_oak', 'tree_birch']);
  });

  it('fails closed when a mirrored fragment changes or disappears', () => {
    const fragments = serverMirroredFragments(source);
    const edits: readonly (readonly [string, string, string])[] = [
      ['collisionForSpace:ground-composition', "'ground',\n    placeables,", "'ground',\n    [],"],
      ['waterCollisionForSpace:water-composition', "'water', [], instanceForSpace(ctx, spaceId)", "'water', [], null"],
      ['liveMapCollisionForSpace', 'composeLiveIslandCollision(base, runtime, medium, chunkScope)', 'composeLiveIslandCollision(base, runtime, medium)'],
      ['placedLiveIslandResources', 'tileX: placement.tileX, tileY: placement.tileY', 'tileX: placement.originTileX, tileY: placement.tileY'],
      ['reconcileGeneratedSurvivalResources:placed', 'const { placements, desired } = placedLiveIslandResources(ctx, liveMapRuntime);',
        'const { placements, desired } = placedLiveIslandResources(ctx, null);'],
      ['reconcileGeneratedSurvivalResources:orphan-keep', 'if (placements.has(existing.id)) continue;', ''],
      ['generatedWorldResourceRow', 'activationOrdinal: resource.activationOrdinal ?? 0,', 'activationOrdinal: resource.activationOrdinal ?? 0, variant: resource.variant,'],
    ];
    for (const [key, from, to] of edits) {
      expect(source.split(from).length, key).toBe(2);
      expect(fragments[key]!.includes(from.replace(/\s+/gu, ' ')), key).toBe(true);
      expect(() => assertServerMirrorFragments(source.replace(from, to)), key).toThrow(new RegExp(`drifted[\\s\\S]*${key}`, 'u'));
    }
    expect(() => assertServerMirrorFragments(source.replace('function generatedWorldResourceRow(', 'function generatedWorldResourceRowV2('))).toThrow(/generatedWorldResourceRow/u);
  });
});
