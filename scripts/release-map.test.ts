import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, mapDocumentSemanticHash, parseMapDocumentV3, activeSurvivalLandmarks, TOPSIDE_SPACE_ID, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { mergeLanes, words } from './release-map/merge.js';
import { LANES, leftOutSteps, RELEASE_STEPS } from './release-map/steps.js';
import { CHANGES, parseOptions } from './willowharbour-village/publish.js';

const landmarks = activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID), parse = (json: string) => parseMapDocumentV3(json, landmarks);
const base = parse(JSON.stringify(createLiveIslandMapDocument()));
const hill = (map: MapDocumentV3, at: string, elevation: number): MapDocumentV3 => parse(JSON.stringify({ ...map, cells: { ...map.cells, [at]: { ...map.cells[at], surface: 'grass', biome: 'meadow', elevation } } }));
const lane = (name: string, map: MapDocumentV3) => ({ name, delta: createMapDocumentDelta(base, map) });

describe('the map of a release', () => {
  it('puts what every lane made onto one map, as if one had followed the other', () => {
    const west = hill(base, '100,400', 1), east = hill(base, '700,100', 1), both = hill(west, '700,100', 1);
    expect(mapDocumentSemanticHash(mergeLanes(base, [lane('west', west), lane('east', east)], parse))).toBe(mapDocumentSemanticHash(both));
    expect([...words(lane('west', west).delta).keys()]).toEqual(['cells 100,400']);
    // Both may bring the same thing, never two things for one place.
    expect(mapDocumentSemanticHash(mergeLanes(base, [lane('west', west), lane('again', west)], parse))).toBe(mapDocumentSemanticHash(west));
    expect(() => mergeLanes(base, [lane('west', west), lane('east', hill(base, '100,400', 2))], parse)).toThrow('west and east both change cells 100,400');
  });

  it('is one change for the world, over every island it touches and with every piece it needs', async () => {
    const { place, also = [], pieces } = CHANGES['release-map'], needed = await pieces();
    expect([place, ...also]).toEqual(LANES.map(one => one.place));
    for (const step of RELEASE_STEPS) for (const piece of await CHANGES[step].pieces()) expect(needed.has(piece), `${step}: ${piece}`).toBe(true);
    expect(parseOptions(['dir', '--host', 'http://127.0.0.1:38461', '--database', 'orchard-test', '--token-file', '/t', '--change', 'release-map']).change).toBe('release-map');
  });

  it('can leave a step out, by its name', () => {
    expect([...leftOutSteps('cinder-woods,ramps')]).toEqual(['cinder-woods', 'ramps']); expect(leftOutSteps(undefined).size).toBe(0);
    expect(() => leftOutSteps('hides')).toThrow('names no step of this release: hides');
  });
});
