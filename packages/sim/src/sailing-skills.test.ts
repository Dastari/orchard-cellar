import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { movePlayerAtSpeedPermille } from './movement.js';
import {
  LANTERN_WATCH_TILES, boatSpeedPermille, movePlayerMounted, regionHasCoast, sailingSkillEffects, stowedCapacity,
} from './sailing-skills.js';
import { shipCargoCapacity } from './ship-cargo.js';
import type { CollisionMap, PlayerState } from './state.js';
import { USUAL_TRAVEL_PACE as pace, mountedPermille } from './travel-pace.js';

const registry = bootstrapContentRegistry();
const east = [1, 0] as const, calm = { legs: 0, trim: 0 };
const sea: CollisionMap = { width: 400, height: 400, blocked: new Uint8Array(160_000) };
const sail = (kind: string, permille: number, steps = 400) => {
  let player: PlayerState = { position: { x: 10_000, y: 10_000 }, facing: 'right', moving: false, location: 'estate' };
  for (let step = 0; step < steps; step += 1) player = movePlayerMounted(player, 'right', sea, kind, permille, pace);
  return player.position.x - 10_000;
};

describe('sailing skills', () => {
  it.each([[0, 1000], [1, 1050], [3, 1150]])('Sea Legs rank %i: every boat sails at %i thousandths', (legs, permille) => {
    for (const kind of ['boat', 'orchard_sloop']) {
      expect(boatSpeedPermille({ ...calm, legs }, kind, east, 'right')).toBe(permille);
      expect(sail(kind, permille) / sail(kind, 1000)).toBeCloseTo(permille / 1000, 2);
    }
    expect(boatSpeedPermille({ ...calm, legs }, 'boat', east, null)).toBe(1000);
  });

  it('rows faster than anybody walks and slower than any ship sails, and matches the replay of the client', () => {
    let walker: PlayerState = { position: { x: 10_000, y: 10_000 }, facing: 'right', moving: false, location: 'estate' };
    for (let step = 0; step < 400; step += 1) walker = movePlayerAtSpeedPermille(walker, 'right', sea, pace.walk);
    const walked = walker.position.x - 10_000;
    expect(sail('boat', 1000) / walked).toBeCloseTo(1.6, 2);
    expect(sail('horse', 1000) / walked).toBeCloseTo(1.943, 2);
    expect(sail('orchard_sloop', 1000) / walked).toBeCloseTo(2.571, 2);

    for (const permille of [1000, 1050, 1100, 1150]) {
      let world: PlayerState = { position: { x: 10_000, y: 10_000 }, facing: 'right', moving: false, location: 'estate' };
      let replay = world;
      const recordedPermille = mountedPermille(pace, 'boat', permille);
      for (let step = 0; step < 120; step += 1) {
        world = movePlayerMounted(world, 'right', sea, 'boat', permille, pace);
        replay = movePlayerAtSpeedPermille(replay, 'right', sea, recordedPermille);
      }
      expect(replay.position).toEqual(world.position);
    }
  });

  it.each([[0, 1000], [1, 1040], [3, 1120]])('Sail Trim rank %i: wind from the side, only for the boat with a sail', (trim, permille) => {
    const skills = { ...calm, trim };
    for (const side of ['up', 'down', 'upLeft', 'downRight'] as const) expect(boatSpeedPermille(skills, 'orchard_sloop', east, side)).toBe(permille);
    for (const along of ['left', 'right'] as const) expect(boatSpeedPermille(skills, 'orchard_sloop', east, along)).toBe(1000);
    expect(boatSpeedPermille(skills, 'boat', east, 'up')).toBe(1000);
  });

  it.each([[0, 8, 16], [1, 10, 18], [3, 14, 22]])('Stowage rank %i: a rowing boat holds %i stacks and a sloop %i', (rank, boat, sloop) => {
    expect(stowedCapacity(shipCargoCapacity('boat'), rank)).toBe(boat);
    expect(stowedCapacity(shipCargoCapacity('orchard_sloop'), rank)).toBe(sloop);
    expect(stowedCapacity(0, rank)).toBe(0);
  });

  it('reads its ranks from the trained nodes', () => {
    expect(sailingSkillEffects(registry, {})).toEqual({ legs: 0, trim: 0, pilot: false, stowage: 0, lantern: 0 });
    expect(sailingSkillEffects(registry, { sail_legs: 3, sail_trim: 1, sail_pilot: 1, sail_stowage: 2, sail_lantern: 3, sail_deep: 1 }))
      .toEqual({ legs: 3, trim: 1, pilot: true, stowage: 2, lantern: 3 });
    expect(LANTERN_WATCH_TILES * 3).toBe(6);
  });

  it('knows a coast by open sea and land in the same region', () => {
    const map = (x: number) => (x < 40 ? 'water' : 'meadow') as 'water';
    expect(regionHasCoast(33, 5, map)).toBe(true);
    expect(regionHasCoast(5, 5, map)).toBe(false);
    expect(regionHasCoast(70, 5, map)).toBe(false);
    expect(regionHasCoast(5, 5, () => undefined)).toBe(false);
  });
});
