import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  applyMapDocumentDelta, bootstrapContentRegistry, CombatRegionPolicy, createMapDocumentDelta, isClockLampAsset, madeWayOf, mapDocumentSemanticHash, objectBounds,
  parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3,
} from '../packages/sim/src/index.js';
import {
  ASHGUARD_DOOR, ASHGUARD_DOORSTEP, ASHGUARD_GOALS, ASHGUARD_HALL, ASHGUARD_MARK, ASHGUARD_PIECES, ASHGUARD_SAFE_GROUND, ASHGUARD_THINGS, buildAshguard, inAshguardGround, isAshguardYard,
} from './cinderwake/ashguard.js';
import { CLIFF, GEOLOGY, ISLAND, PAVING, tileOf } from './cinderwake/ground.js';
import { buildHarbour } from './cinderwake/harbour.js';
import { type ArtEntry, mendCinderwake } from './cinderwake/mend.js';
import { createClimbChecker, newPockets, onFoot, type OnFoot } from './cinderwake/on-foot.js';
import { buildPath } from './cinderwake/path.js';
import { ashShore, buildPlace, foundersGate } from './cinderwake/places.js';
import { cliffSheet, surveyCinderwake } from './cinderwake/survey.js';
import { islandDoorTiles, wayBackFrom } from './map-change-make.js';

const ART: ArtEntry[] = [CLIFF, GEOLOGY, PAVING, 'tile_cf_cinder_flow_shelf'].map((name, i) => ({ assetId: i + 1, name }));
const artOf = (piece: string): ArtEntry => ({ assetId: 200, name: `prop_cinder_${piece}` }), named = (name: string): ArtEntry => ({ assetId: 300, name });
const registry = bootstrapContentRegistry(), build = (map: MapDocumentV3, tables: Parameters<typeof buildAshguard>[1] = {}) => buildAshguard(map, tables, registry, named, 'art');
const faults = (map: MapDocumentV3) => [...surveyCinderwake(map, cliffSheet()), ...surveyMapDocument(map, ISLAND)].map(({ kind, tiles }) => `${kind} at ${tiles[0]!.join()}`);
/** The first tiles of the bridge behind the torches: the only way on from the harbour. */
const upperGate = (x: number, y: number): boolean => x === 681 && y >= 170 && y <= 182;

let base: MapDocumentV3, target: MapDocumentV3, before: OnFoot, after: OnFoot;
beforeAll(() => {
  const today = mendCinderwake(parseMapDocumentV3(gunzipSync(readFileSync(new URL('./cinderwake/before.json.gz', import.meta.url))).toString()), ART, 'art').document;
  const gated = [foundersGate(), ashShore()].reduce((map, place) => buildPlace(map, place, artOf, ART, 'art').document, today), paths = buildPath(buildHarbour(gated, artOf, 'art').document).document;
  // The old file has no regions of its own; these two are those of the live map.
  base = parseMapDocumentV3(JSON.stringify({ ...paths, combatRegions: [
    { id: 'cinderwake', spaceId: 0, policy: 'hostile', minX: 608, minY: 48, maxX: 799, maxY: 239 },
    { id: 'cinderwake-landing', spaceId: 0, policy: 'sanctuary', minX: 634, minY: 192, maxX: 668, maxY: 224, parentId: 'cinderwake' },
  ] }));
  target = parseMapDocumentV3(JSON.stringify(build(base).document));
  before = onFoot(base); after = onFoot(target);
}, 180_000);

describe('the Ashguard hall in Quench', () => {
  it('stands on level ash, can be undone, and makes no new fault in the ground', () => {
    expect(terrainPlacementRefusal(base, target)).toBeNull();
    expect(terrainPlacementRefusal(target, base)).toBeNull();
    expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(target, createMapDocumentDelta(target, base))))).toBe(mapDocumentSemanticHash(base));
    const old = new Set(faults(base));
    expect(faults(target).filter(fault => !old.has(fault))).toEqual([]);
    expect(target.objects.filter(({ id }) => id.startsWith(ASHGUARD_MARK))).toHaveLength(ASHGUARD_THINGS.length);
    expect(new Set(target.objects.filter(({ id }) => id.startsWith(ASHGUARD_MARK)).map(({ elevation }) => elevation))).toEqual(new Set([1]));
    expect(() => build(target)).toThrow('already built');
  });

  it('lets everybody walk to the door, the board, the ring and on over the bridge, and shuts nobody in', () => {
    for (const { at, what } of ASHGUARD_GOALS) expect(after.reached.has(at.join()), what).toBe(true);
    expect(newPockets(before, after, new Set())).toEqual([]);
    // Whatever cannot be reached any more is under a thing that was built.
    expect([...before.reached].filter(at => !after.reached.has(at) && after.stand(...tileOf(at)))).toEqual([]);
    const space = registry.spaces.get('space:ashguard_hall')!, enter = space.portals!.find(({ portalKind }) => portalKind === 'ashguard_hall_enter')!, exit = space.portals!.find(({ portalKind }) => portalKind === 'ashguard_hall_exit')!;
    expect([enter.fromTileX, enter.fromTileY]).toEqual(ASHGUARD_DOOR);
    expect([exit.toTileX, exit.toTileY]).toEqual(ASHGUARD_DOORSTEP);
    expect([ASHGUARD_DOOR[0], ASHGUARD_DOOR[1] - 1]).toEqual(ASHGUARD_HALL);
  });

  it('makes the town safe up to the upper gate and not one tile further', () => {
    const was = new CombatRegionPolicy(base.combatRegions!), now = new CombatRegionPolicy(target.combatRegions!), at = (tileX: number, tileY: number) => ({ spaceId: 0, tileX, tileY });
    const changed: string[] = [];
    for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) if (was.allowsHostileDamage(at(x, y)) !== now.allowsHostileDamage(at(x, y))) changed.push(`${x},${y}`);
    expect(changed).toHaveLength((680 - 646 + 1) * (191 - 153 + 1));
    expect(changed.every(tile => tileOf(tile)[0] <= 680)).toBe(true);
    for (let y = 150; y <= 180; y += 1) for (let x = 655; x <= 684; x += 1) if (inAshguardGround(x, y)) expect(now.allowsHostileDamage(at(x, y)), `${x},${y}`).toBe(false);
    // The bridge begins behind the torches at 680: danger, and no shot over the line in either direction.
    for (const y of [175, 176, 177]) {
      expect(now.regionAt(at(680, y))?.id).toBe(ASHGUARD_SAFE_GROUND.id); expect(now.regionAt(at(681, y))?.policy).toBe('hostile');
      expect(now.allowsHostileSegment(at(679.5, y), at(683.5, y))).toBe(false); expect(now.allowsHostileSegment(at(683.5, y), at(679.5, y))).toBe(false);
    }
    // From the boat to the hall nobody leaves the safe ground, and the ferry still finds its own.
    expect(now.regionAt(at(656, 192))?.id).toBe('cinderwake-landing'); expect(now.regionAt(at(656, 191))?.id).toBe(ASHGUARD_SAFE_GROUND.id);
    for (const { id, tileX, tileY, radiusTiles } of registry.encounters.values()) {
      const nearX = Math.max(ASHGUARD_SAFE_GROUND.minX, Math.min(tileX, ASHGUARD_SAFE_GROUND.maxX)), nearY = Math.max(ASHGUARD_SAFE_GROUND.minY, Math.min(tileY, ASHGUARD_SAFE_GROUND.maxY));
      expect(Math.hypot(tileX - nearX, tileY - nearY), id).toBeGreaterThan(radiusTiles);
    }
  });

  it('opens no way past the upper gate, not even for somebody who climbs or has a rope', () => {
    const start = [[ISLAND.arrival.tileX, ISLAND.arrival.tileY]] as const;
    for (const climbingRope of [false, true]) {
      const reach = (map: MapDocumentV3) => createClimbChecker(map).reach(start, { maxClimbSteps: 6, climbingRope, stop: upperGate }), was = reach(base), now = reach(target);
      expect(was.size).toBeGreaterThan(1_000);
      // Only where a plant stood before.
      expect([...now].filter(at => !was.has(at) && !inAshguardGround(...tileOf(at))), climbingRope ? 'with a rope' : 'without a rope').toEqual([]);
    }
  }, 180_000);

  it('leaves the road to the gate as it is and paves up to where the ash glows', () => {
    for (const at of ['668,177', '672,176', '676,176', '678,175']) expect(target.cells[at]?.parts, at).toEqual(base.cells[at]?.parts);
    expect(madeWayOf(target.cells['671,173']?.parts)).not.toBeNull();
    expect(isAshguardYard(679, 173)).toBe(false);
  });

  it('takes plants and loose things away, and refuses where somebody has settled or something else stands', () => {
    const built = build(base, { world_resource: [{ id: 77, kind: 'loose_stone', tileX: 671, tileY: 173, spaceId: 0 }, { id: 78, kind: 'loose_stone', tileX: 650, tileY: 173, spaceId: 0 }] });
    expect(built.document.generatedSuppressions).toContain('resource-77'); expect(built.document.generatedSuppressions).not.toContain('resource-78');
    expect(built.dropped.length).toBeGreaterThan(5);
    expect(() => build(base, { world_placeable: [{ id: 5, kind: 'workbench', tileX: 671, tileY: 173, spaceId: 0 }] })).toThrow('settled');
    const plant = base.objects.find(({ id }) => id === built.dropped[0])!, tower = { ...base.prefabs.find(({ id }) => id === plant.prefabId)!, id: 'tower' };
    const wrong = { ...base, prefabs: [...base.prefabs, { ...tower, placements: tower.placements.map(part => ({ ...part, assetName: 'prop_cf_cinder_tower' })) }], objects: [...base.objects, { ...plant, id: 'a-tower', prefabId: 'tower' }] };
    expect(() => build(wrong)).toThrow('a-tower stands on the ground');
  });

  it('has feet for every solid piece and lamps that follow the clock', () => {
    for (const piece of ASHGUARD_PIECES) if (piece !== 'prop_ashguard_ring_floor') expect(objectBounds(piece)?.solid, piece).toBe(true);
    for (const lamp of ['building_ashguard_hall', 'prop_ashguard_notices', 'prop_ashguard_brazier', 'prop_ashguard_lantern', 'prop_ashguard_ring_1', 'prop_ashguard_ring_8']) expect(isClockLampAsset(lamp), lamp).toBe(true);
  });

  it('goes back to the map from before, but for a plant on the door: whoever is inside must get out', () => {
    const { dropped } = build(base), doors = islandDoorTiles(registry.spaces), plants = dropped.map(id => base.objects.find(one => one.id === id)!), onDoors = plants.filter(one => doors.has(`${one.tileX},${one.tileY}`)), [plant, other] = plants.filter(one => !onDoors.includes(one));
    expect(doors.has(ASHGUARD_DOOR.join())).toBe(true); expect(doors.has(`${ASHGUARD_DOOR[0]},${ASHGUARD_DOOR[1] + 1}`)).toBe(true);
    const grown = { ...base, objects: base.objects.map(one => one === plant ? { ...one, tileX: ASHGUARD_DOOR[0], tileY: ASHGUARD_DOOR[1] } : one) }, back = wayBackFrom(build(grown).document, grown, doors), there = new Set(back.objects.map(({ id }) => id));
    expect(there.has(plant!.id)).toBe(false); expect(there.has(other!.id)).toBe(true); expect(grown.objects.filter(({ id }) => !there.has(id)).map(({ id }) => id).sort()).toEqual([plant!, ...onDoors].map(({ id }) => id).sort());
    // A thing that was never taken away is nobody's business.
    expect(wayBackFrom(grown, grown, doors)).toBe(grown);
  });
});
