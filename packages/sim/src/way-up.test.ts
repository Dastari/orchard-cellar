import { describe, expect, it } from 'vitest';
import { validateMapDocument } from './map-compiler.js';
import type { MapDocumentV2 } from './map-document.js';
import type { MapDocumentV3 } from './map-document-v3.js';
import { applyMapEdit } from './map-editing.js';
import { movePlayer, PLAYER_HITBOX_FOOT_OFFSET as FOOT } from './movement.js';
import { stepNpcTowardPoint, type WanderingNpcState } from './npc.js';
import { TILE_SIZE_FIXED as TILE, type CollisionMap, type Direction, type PlayerState } from './state.js';
import { rampPlacementFindings, terrainStairAt, terrainStairFlights, terrainTransitionValid, type TerrainTransition } from './terrain-elevation.js';
import { terrainPlaneCollisionBytesForElevationGrid } from './terrain-plane-collision.js';
import { createEmptyMapDocument } from './terrain-lab.js';
import { terrainPlacementRefusal } from './terrain-placement.js';
import { surveyTerrain } from './terrain-survey.js';
import { USUAL_TRAVEL_PACE } from './travel-pace.js';
import { stepFollowingWildlife, type AmbientWildlifeState } from './wildlife.js';
import { planRamp, planTrail, windingLine, type WayMap, type WayPlan, type WayRefusal, type WayTile } from './way-up.js';

const SIZE = 60;
/** A hill `high` steps high with a sheer front whose foot is row 40; terraces: one step for every row, or for every four rows. */
const hill = (high: number, terrace = 0) => (x: number, y: number): number => x < 4 || x > 55 || y < 3 || y >= 40 ? 0 : terrace === 0 ? high : Math.min(high, 1 + Math.floor((39 - y) / terrace));
interface Land extends WayMap { readonly transitions: readonly TerrainTransition[] }
const land = (elevationAt: WayMap['elevationAt']): Land => ({ width: SIZE, height: SIZE, elevationAt, transitions: [] });
function build(before: Land, plan: WayPlan | WayRefusal): Land {
  if ('refused' in plan) throw new Error(JSON.stringify(plan));
  const changed = new Map(plan.cells.map(({ tileX, tileY, elevation }) => [`${tileX},${tileY}`, elevation]));
  return { ...before, elevationAt: (x, y) => changed.get(`${x},${y}`) ?? before.elevationAt(x, y), transitions: [...before.transitions, ...plan.transitions] };
}
function collision({ elevationAt, transitions }: Land): CollisionMap {
  const elevations = Int16Array.from({ length: SIZE * SIZE }, (_, at) => elevationAt(at % SIZE, Math.floor(at / SIZE)));
  return { width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE), elevations, terrainTransitions: transitions, terrainMinimumElevation: 0,
    terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(SIZE, SIZE, elevations, transitions, 'stone_1') };
}
type Point = { readonly x: number; readonly y: number };
const middle = ({ tileX, tileY }: WayTile): Point => ({ x: tileX * TILE + TILE / 2, y: tileY * TILE + TILE / 2 + FOOT });
const tileOf = ({ x, y }: Point): string => `${Math.floor(x / TILE)},${Math.floor((y - FOOT) / TILE)}`;
const player = (position: Point, way: Direction, map: CollisionMap): Point => movePlayer({ position, facing: way, moving: true, location: 'overworld' } as unknown as PlayerState, way, map).position;
/** Follows the tiles as a player would, pressing towards the next one. Gives the tile reached. */
function follow(map: CollisionMap, line: readonly WayTile[]): string {
  let position = middle(line[0]!);
  for (const tile of line.slice(1)) for (let tick = 0; tick < 400; tick += 1) {
    const goal = middle(tile), dx = goal.x - position.x, dy = goal.y - position.y;
    if (Math.abs(dx) < TILE / 8 && Math.abs(dy) < TILE / 8) break;
    position = player(position, Math.abs(dx) >= TILE / 8 ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up', map);
  }
  return tileOf(position);
}
const column = (tileX: number, from: number, to: number): WayTile[] => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => ({ tileX, tileY: from + Math.sign(to - from) * i }));
const survey = ({ elevationAt, transitions }: Land) => surveyTerrain({ width: SIZE, height: SIZE, biomeAt: () => 'grassland', elevationAt, transitions })
  .filter(({ kind }) => ['stair_off_straight_cliff', 'trail_off_its_ledge', 'cliff_too_thin'].includes(kind));
function documentOf({ elevationAt, transitions }: Land): MapDocumentV2 {
  const empty = createEmptyMapDocument({ id: 'way-up', title: 'Way up', width: SIZE, height: SIZE }), cells: Record<string, { elevation: number }> = {};
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (elevationAt(x, y) !== 0) cells[`${x},${y}`] = { elevation: elevationAt(x, y) };
  return { ...empty, cells, transitions };
}
const refusal = (...places: readonly [Land, Land]) => terrainPlacementRefusal(...places.map((place) => ({ ...documentOf(place), schemaVersion: 3 })) as unknown as [MapDocumentV3, MapDocumentV3]);
const aboutWays = (document: MapDocumentV2) => validateMapDocument(document).filter(({ code }) => /transition|stair|footprint|thin/u.test(code));

describe('a ramp', () => {
  const sizes = [1, 2].flatMap((width) => [1, 2, 3, 4].flatMap((steps) => [0, 1, 4].map((terrace) => ({ width, steps, terrace }))));
  // Terraces one row deep are a stair of cliffs and no straight edge; only the sheer wall and wide terraces take a ramp.
  it.each(sizes.filter(({ terrace, steps }) => terrace !== 1 && (terrace === 0 || steps > 1)))('$width wide over $steps steps (terrace $terrace) carries everybody up and down', ({ width, steps, terrace }) => {
    let place = land(hill(steps, terrace)), climbed = 0;
    for (let y = 40; climbed < steps; y = terrace === 0 ? 0 : y - terrace) { const plan = planRamp(place, { tileX: 20, tileY: y }, width); place = build(place, plan); climbed += terrace === 0 ? steps : 1; }
    const map = collision(place), top = 39 - (terrace === 0 ? steps : terrace * steps) - 1, up = column(20, 44, top);
    expect(place.elevationAt(20, top)).toBe(steps);
    expect(follow(map, up)).toBe(`20,${top}`);
    expect(follow(map, [...up].reverse())).toBe('20,44');
    // Beside it the wall is closed as ever.
    expect(follow(map, column(24, 44, top))).toBe('24,40');
    const goal = middle({ tileX: 20, tileY: top });
    let enemy: Point = middle({ tileX: 20, tileY: 44 }), animal = enemy;
    for (let tick = 0; tick < 3_000; tick += 1) {
      const npc = { id: 1n, position: enemy, home: enemy, facing: 'up', moving: true, wanderDirection: null, nextDecisionTick: 0 } as unknown as WanderingNpcState;
      enemy = stepNpcTowardPoint(npc, goal, tick, map, 0).position;
      const friend = { x: goal.x, y: Math.max(goal.y, animal.y - 3 * TILE) };
      animal = stepFollowingWildlife({ id: 1n, position: animal, home: animal, facing: 'up', moving: true, activity: 'up', nextDecisionTick: 10_000 } as unknown as AmbientWildlifeState, { authorityTick: tick, collision: map, friend, pace: USUAL_TRAVEL_PACE }).position;
    }
    expect(Math.floor((enemy.y - FOOT) / TILE)).toBeLessThanOrEqual(top + 1);
    expect(Math.floor((animal.y - FOOT) / TILE)).toBeLessThanOrEqual(top + 3);
    expect(survey(place)).toEqual([]);
    expect(aboutWays(documentOf(place))).toEqual([]);
  });

  it('cuts one row for each step but the last into a sheer hill', () => {
    const plan = planRamp(land(hill(3)), { tileX: 20, tileY: 40 });
    expect(plan).toMatchObject({ cells: [{ tileX: 20, tileY: 39, elevation: 1 }, { tileX: 20, tileY: 38, elevation: 2 }] });
    expect((plan as WayPlan).transitions.map(({ contourLevel, lowerTileY, upperTileY }) => [contourLevel, lowerTileY, upperTileY])).toEqual([[1, 40, 39], [2, 39, 38], [3, 38, 37]]);
  });

  it('does not let anybody off its sides', () => {
    const map = collision(build(land(hill(3)), planRamp(land(hill(3)), { tileX: 20, tileY: 40 })));
    for (const row of [39, 38]) for (const [way, beside] of [['left', 19], ['right', 21]] as const) {
      let position = middle({ tileX: 20, tileY: row });
      for (let tick = 0; tick < 60; tick += 1) position = player(position, way, map);
      expect(tileOf(position)).not.toBe(`${beside},${row}`);
    }
  });

  it('says why it cannot be', () => {
    const at = (high: number, tileX: number, tileY = 40, width = 1) => planRamp(land(hill(high)), { tileX, tileY }, width);
    expect(at(5, 20)).toEqual({ refused: 'ramp_too_high' });
    expect(at(1, 20, 40, 3)).toEqual({ refused: 'width' });
    expect(at(1, 20, 45)).toEqual({ refused: 'no_cliff' });
    expect(at(1, 5)).toEqual({ refused: 'ramp_beside_corner' });
    expect(at(1, 4)).toEqual({ refused: 'ramp_beside_cliff_end' });
    expect(planRamp(land((x, y) => y === 39 ? 1 : 0), { tileX: 20, tileY: 40 })).toEqual({ refused: 'ramp_cliff_too_shallow' });
  });

  it('is refused by the map check where a hand put it wrong', () => {
    const steps = [1, 2, 3].map((x): TerrainTransition => ({ contourLevel: 1, kind: 'slope', direction: 'up', look: 'ramp', lowerTileX: 20 + x, lowerTileY: 40, upperTileX: 20 + x, upperTileY: 39 }));
    expect(aboutWays(documentOf({ ...land(hill(1)), transitions: steps })).map(({ code }) => code)).toEqual(['transition_bank_width_unavailable']);
    expect(aboutWays(documentOf({ ...land(hill(1)), transitions: [{ contourLevel: 1, kind: 'slope', direction: 'up', lowerTileX: 21, lowerTileY: 40, upperTileX: 21, upperTileY: 39 }] })).map(({ code }) => code)).toEqual(['transition_bank_width_unavailable']);
    expect(terrainTransitionValid({ ...steps[0]!, kind: 'stairs' })).toBe(false);
    expect(terrainTransitionValid({ ...steps[0]!, long: 4 })).toBe(false);
  });

  it('takes the place of the stairs that stood there', () => {
    const stairs = [20, 21].map((x): TerrainTransition => ({ contourLevel: 1, kind: 'slope', direction: 'up', lowerTileX: x, lowerTileY: 40, upperTileX: x, upperTileY: 39 }));
    const before = documentOf({ ...land(hill(1)), transitions: stairs }), plan = planRamp(land(hill(1)), { tileX: 20, tileY: 40 }, 2) as WayPlan;
    const { document } = applyMapEdit(before, { kind: 'add_transitions', transitions: plan.transitions });
    expect(document.transitions).toEqual(plan.transitions);
    expect(applyMapEdit(document, { kind: 'add_transitions', transitions: plan.transitions }).document).toBe(document);
  });
});

describe('a trail', () => {
  const winding = (high: number, width = 3, long = 4, across = 13) => {
    const line = windingLine({ tileX: 20, tileY: 40 }, { steps: high, across, width, long });
    return { line, place: build(land(hill(high)), planTrail(land(hill(high)), line, { width, long })) };
  };
  it.each([1, 2, 3, 5, 8].flatMap((high) => [[2, 2], [2, 4], [3, 4], [3, 6]].map(([width, long]) => ({ high, width: width!, long: long! }))))('winds up a sheer wall of $high steps ($width deep, $long long) and down again', ({ high, width, long }) => {
    const { line: front, place } = winding(high, width, long), map = collision(place), line = front.map(({ tileX, tileY }) => ({ tileX, tileY: tileY - 1 })), end = line.at(-1)!;
    expect(rampPlacementFindings(place.transitions, place.elevationAt)).toEqual([]);
    expect(place.elevationAt(end.tileX, end.tileY)).toBe(high);
    expect(follow(map, line)).toBe(`${end.tileX},${end.tileY}`);
    expect(follow(map, [...line].reverse())).toBe('20,39');
    expect(survey(place)).toEqual([]);
    expect(aboutWays(documentOf(place))).toEqual([]);
    expect(refusal(land(hill(high)), place)).toBeNull();
  });

  it('is refused where nobody could walk it, and at cliffs that are not painted', () => {
    const { place } = winding(2), first = place.transitions[0]!, before = land(place.elevationAt), documentWith = (transitions: readonly TerrainTransition[]) => ({ ...place, transitions });
    // One lane alone is too narrow; a step on level ground joins nothing.
    expect(refusal(before, documentWith([first]))).toMatchObject({ code: 'transition_trail_too_narrow' });
    expect(refusal(before, documentWith([{ ...first, lowerTileX: 8, upperTileX: 9, lowerTileY: 50, upperTileY: 50 }]))).not.toBeNull();
    const red = documentOf(place), cells = Object.fromEntries(Object.entries(red.cells).map(([at, cell]) => [at, { ...cell, cliffFamily: 'volcanic' }]));
    expect(new Set(aboutWays({ ...red, cells } as MapDocumentV2).map(({ code }) => code))).toEqual(new Set(['transition_trail_art_unavailable']));
  });

  it('lifts the feet evenly, without a hop', () => {
    const { line, place } = winding(5), flights = terrainStairFlights(place.transitions);
    const lift = (x: number, y: number): number => {
      const tileX = Math.floor(x / 16), tileY = Math.floor(y / 16), stair = terrainStairAt(flights, x, y, tileX, tileY);
      return stair === null ? place.elevationAt(tileX, tileY) : stair.flight.bottomLevel + stair.progress;
    };
    let before = 0, steepest = 0;
    for (const [at, tile] of line.entries()) {
      const next = line[at + 1]; if (next === undefined) break;
      for (let i = 0; i < 16; i += 1) {
        const now = lift(tile.tileX * 16 + 8 + (next.tileX - tile.tileX) * i, tile.tileY * 16 + 8 + (next.tileY - tile.tileY) * i);
        steepest = Math.max(steepest, Math.abs(now - before)); before = now;
      }
    }
    expect(steepest).toBeLessThanOrEqual(1 / 64 + 1e-9);
    expect(before).toBeCloseTo(5, 5);
  });

  it('leaves sheer walls between its ledges', () => {
    const { place } = winding(8); let highest = 0;
    for (let y = 4; y < 40; y += 1) highest = Math.max(highest, place.elevationAt(26, y) - place.elevationAt(26, y + 1));
    expect(highest).toBeGreaterThanOrEqual(3);
  });

  it('says why it cannot be', () => {
    const place = land(hill(3)), row = (from: number, to: number, y: number): WayTile[] => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => ({ tileX: from + Math.sign(to - from) * i, tileY: y }));
    expect(planTrail(place, [...row(20, 27, 40), ...column(27, 39, 36)])).toEqual({ refused: 'trail_too_short', needs: 8 });
    expect(planTrail(place, [{ tileX: 20, tileY: 40 }, { tileX: 22, tileY: 40 }])).toEqual({ refused: 'trail_not_connected' });
    expect(planTrail(place, row(20, 30, 44))).toEqual({ refused: 'no_cliff' });
    expect(planTrail(place, column(20, 38, 42))).toEqual({ refused: 'trail_goes_down' });
    expect(planTrail(place, row(20, 30, 40), { width: 1 })).toEqual({ refused: 'width' });
    expect(planTrail(place, [...row(20, 34, 40), { tileX: 34, tileY: 39 }, ...row(33, 20, 39), ...column(20, 38, 30)])).toEqual({ refused: 'trail_crosses_itself' });
  });
});
