import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  mapDocumentSemanticHash, parseMapDocumentV3, resolvedMapBiomeAt, surveyMapDocument, terrainPlacementRefusal,
  type MapDocumentV3,
} from '../packages/sim/src/index.js';
import { mapMaterialChoices } from '../packages/studio/src/tools/map/material-palette.js';
import { OFFLINE_TERRAIN_AUTHORING_PALETTE } from '../packages/studio/src/tools/map/terrain-authoring-palette.js';
import { PAINT_SETS } from '../packages/studio/src/tools/paint/sets.js';
import { boatReport } from './boat-ways.js';
import { CLIFF, GEOLOGY, ISLAND, PAVING, readCinderGround, REEF_FOAM, tileOf } from './cinderwake/ground.js';
import { buildHarbour } from './cinderwake/harbour.js';
import { type ArtEntry, mendCinderwake } from './cinderwake/mend.js';
import { createClimbChecker, newPockets, onFoot, onFootFrom, onFootFromBoatShores, type OnFoot } from './cinderwake/on-foot.js';
import { buildPath } from './cinderwake/path.js';
import { ashShore, buildPlace, foundersGate } from './cinderwake/places.js';
import { buildShores, SECLUDED_SHORE_START, SHORE_GOALS, SHORE_THINGS } from './cinderwake/shores.js';
import { buildStacks, STACK_MARK, STACK_PIECES } from './cinderwake/stacks.js';
import { cliffSheet, surveyCinderwake } from './cinderwake/survey.js';

const ART: ArtEntry[] = [CLIFF, GEOLOGY, PAVING, 'tile_cf_cinder_flow_shelf'].map((name, i) => ({ assetId: i + 1, name }));
const artOf = (piece: string): ArtEntry => ({ assetId: 200, name: `prop_cinder_${piece}` });
const faults = (map: MapDocumentV3) => [...surveyCinderwake(map, cliffSheet()), ...surveyMapDocument(map, ISLAND)].map(({ kind, tiles }) => `${kind} at ${tiles[0]!.join()}`);

let base: MapDocumentV3, shoresOnly: MapDocumentV3, stacksOnly: MapDocumentV3, both: MapDocumentV3;
let beforeFoot: OnFoot, afterFoot: OnFoot;
let replacedCount = 0;

beforeAll(() => {
  const today = mendCinderwake(parseMapDocumentV3(gunzipSync(readFileSync(new URL('./cinderwake/before.json.gz', import.meta.url))).toString()), ART, 'art').document;
  const gated = [foundersGate(), ashShore()].reduce((map, place) => buildPlace(map, place, artOf, ART, 'art').document, today);
  base = buildPath(buildHarbour(gated, artOf, 'art').document).document;
  shoresOnly = buildShores(base, artOf, ART, 'art').document;
  const stacked = buildStacks(base, artOf, 'art');
  stacksOnly = stacked.document;
  replacedCount = stacked.replaced;
  both = buildStacks(shoresOnly, artOf, 'art').document;
  beforeFoot = onFoot(base);
  afterFoot = onFoot(both);
}, 180_000);

describe('Cinderwake black sand shores and grey basalt sea stacks', () => {
  it('exposes black_beach in Studio material palette and ground paint sets', () => {
    const palette = mapMaterialChoices(OFFLINE_TERRAIN_AUTHORING_PALETTE);
    const choice = palette.find(c => c.id === 'biome-black_beach');
    expect(choice).toBeDefined();
    expect(choice!.patch.surface).toBe('sand');
    expect(choice!.patch.cliffFamily).toBe('volcanic');
    const paint = PAINT_SETS.find(set => set.id === 'blackbeach');
    expect(paint).toBeDefined();
    expect(paint!.lay(0)).toEqual({ kind: 'ground', biome: 'black_beach', surface: 'sand' });
  });

  it('commutes cleanly: shores then stacks equals stacks then shores', () => {
    const reverse = buildShores(stacksOnly, artOf, ART, 'art').document;
    expect(mapDocumentSemanticHash(reverse)).toBe(mapDocumentSemanticHash(both));
    expect(() => buildShores(shoresOnly, artOf, ART, 'art')).toThrow('already built');
    expect(() => buildStacks(stacksOnly, artOf, 'art')).toThrow('already built');
  });

  it('makes both shores flat black sand at sea height with boat access, loses no reachable tiles, and passes placement rules both ways', () => {
    const boatReached = onFootFromBoatShores(both).reached;
    expect([...beforeFoot.reached].filter(at => !afterFoot.reached.has(at) && !boatReached.has(at) && afterFoot.stand(...tileOf(at)))).toEqual([]);
    expect(newPockets(beforeFoot, afterFoot, boatReached)).toEqual([]);
    expect(terrainPlacementRefusal(base, both)).toBeNull();
    expect(terrainPlacementRefusal(both, base)).toBeNull();
    // Every black sand tile lies at elevation 0 with surface 'sand'.
    const sandCells = Object.entries(both.cells).filter(([, c]) => c.biome === 'black_beach');
    expect(sandCells.length).toBeGreaterThan(100);
    for (const [at, cell] of sandCells) {
      expect(cell.elevation ?? 0, at).toBe(0);
      expect(cell.surface, at).toBe('sand');
    }
    // Both shores are reachable from water-adjacent black sand (boat landings).
    for (const { at, what } of SHORE_GOALS) expect(afterFoot.reached.has(at.join()), what).toBe(true);
    expect(boatReached.has('626,156')).toBe(true);
    expect(boatReached.has(SECLUDED_SHORE_START.join())).toBe(true);
    // Placed beach props stand on black_beach, sea stacks stand on water.
    for (const { art, at: [x, y] } of SHORE_THINGS) {
      expect(resolvedMapBiomeAt(both, x, y), `${art} at ${x},${y}`).toBe(art.startsWith('sea_stack_') ? 'water' : 'black_beach');
    }
  });

  it('proves by walking, climbing up to 6 steps, and climbing with a rope that nobody reaches behind the Founders gate without passing it', () => {
    const ground = readCinderGround(both);
    const west = onFootFrom(both, [[626, 156]]);
    const east = onFootFrom(both, [SECLUDED_SHORE_START]);
    // West shore opens no new ground outside the black sand, its level-1 coastal headlands, and the raised level-3 gate flank (738..739, 116..118).
    const wonNonSand = [...west.reached].filter(at => !beforeFoot.reached.has(at) && both.cells[at]?.biome !== 'black_beach');
    for (const at of wonNonSand) {
      const [x, y] = tileOf(at);
      const inShoreBox = (x >= 618 && x <= 636 && y >= 145 && y <= 165) || (x >= 771 && x <= 786 && y >= 156 && y <= 176);
      const inGateFlank = x >= 737 && x <= 739 && y >= 115 && y <= 119;
      expect(inShoreBox || inGateFlank, at).toBe(true);
      if (inShoreBox) expect(ground.level(x, y), at).toBeLessThanOrEqual(1);
    }
    // Every Founders' gate goal stays reachable from the dock when the gate is open.
    for (const { at, what } of foundersGate().goals) expect(afterFoot.reached.has(at.join()), what).toBe(true);
    // East shore is completely enclosed by cliffs on foot: it never reaches the upper island or dock component.
    expect(east.reached.size).toBeGreaterThan(20);
    expect([...east.reached].every(at => both.cells[at]?.biome === 'black_beach')).toBe(true);
    expect([...east.reached].some(at => afterFoot.reached.has(at))).toBe(false);
    // With the Founders' gate line shut (the bridge/moat band y = 125..128 across x = 705..736), neither shore can reach
    // the gate yard, keep door, behind the keep, or caldera lava lake shore — by walking, by climbing walls of up to
    // 6 steps without a rope, or with a climbing rope (up to 8 steps).
    const gateLineShut = (x: number, y: number) => y >= 125 && y <= 128 && x >= 705 && x <= 736;
    const behindGateTargets = ['721,116', '721,112', '721,102', '721,88'];
    const climber = createClimbChecker(both);
    for (const [label, starts] of [['west', [[626, 156]] as const], ['east', [SECLUDED_SHORE_START] as const]] as const) {
      const walk = onFootFrom(both, starts, gateLineShut).reached;
      const climb6 = climber.reach(starts, { maxClimbSteps: 6, climbingRope: false, stop: gateLineShut });
      const rope = climber.reach(starts, { maxClimbSteps: 6, climbingRope: true, stop: gateLineShut });
      for (const target of behindGateTargets) {
        expect(walk.has(target), `${label} walk reached ${target}`).toBe(false);
        expect(climb6.has(target), `${label} climb6 reached ${target}`).toBe(false);
        expect(rope.has(target), `${label} rope reached ${target}`).toBe(false);
      }
    }
  }, 180_000);

  it('replaces all ~105 old sea stacks with grey basalt stacks (foam-free columns on dry rock islets), removes every old blue surf ring, and keeps ship ways and ground clean', () => {
    expect(replacedCount).toBeGreaterThanOrEqual(100);
    expect(replacedCount).toBeLessThanOrEqual(110);
    const prefabs = new Map(both.prefabs.map(p => [p.id, p]));
    const leftOld = both.objects.filter(o => (prefabs.get(o.prefabId)?.placements ?? []).some(p => p.assetName === REEF_FOAM || p.assetName === 'prop_cf_cinder_skerries'));
    expect(leftOld).toEqual([]);
    const replacedObjs = both.objects.filter(o => o.id.startsWith(STACK_MARK));
    const usedStacks = new Set(replacedObjs.flatMap(o => (prefabs.get(o.prefabId)?.placements ?? []).map(p => p.assetName)));
    for (const piece of STACK_PIECES) expect(usedStacks.has(piece), piece).toBe(true);
    // Every replaced stack standing on dry rock uses foam-free basalt columns; every water stack uses a sea_stack piece.
    for (const obj of replacedObjs) {
      const names = (prefabs.get(obj.prefabId)?.placements ?? []).map(p => p.assetName);
      const onWater = resolvedMapBiomeAt(both, obj.tileX, obj.tileY) === 'water';
      if (onWater) expect(names.every(n => n.startsWith('prop_cinder_sea_stack_')), `${obj.id} on water`).toBe(true);
      else expect(names.every(n => n.startsWith('prop_cinder_columns_')), `${obj.id} on dry rock`).toBe(true);
    }
    // Boat ways stay open around Cinderwake.
    const near = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }) => tileX >= ISLAND.minX && tileX <= ISLAND.maxX && tileY >= ISLAND.minY && tileY <= ISLAND.maxY;
    expect(boatReport(both).faults.filter(near)).toEqual([]);
    // Zero new terrain faults.
    const oldFaults = new Set(faults(base));
    expect(faults(both).filter(fault => !oldFaults.has(fault))).toEqual([]);
  }, 180_000);
});
