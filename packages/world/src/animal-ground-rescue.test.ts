import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  bootstrapContentRegistry,
  positionCollides,
  TILE_SIZE_FIXED,
  type CollisionMap,
} from '@orchard/sim';
import {
  buildObstacleBuckets,
  isLandAnimalNeedingDryGround,
  localCollisionFor,
  planAnimalGroundRescue,
} from './animal-ground-rescue.js';

const registry = bootstrapContentRegistry();
const center = (tileX: number, tileY: number) => ({
  x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
  y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
});

function makeMap(width: number, height: number, biomeAt: (x: number, y: number) => string): CollisionMap {
  const blocked = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const b = biomeAt(x, y);
      blocked[y * width + x] = b === 'water' || b === 'freshwater' || b === 'oasis_water' || b === 'cliff' ? 1 : 0;
    }
  }
  return { width, height, blocked, obstacles: [] };
}

describe('BUG-224 land animal ground rescue', () => {
  it('selects land animals and resting mounts while leaving boats, ridden mounts, swimmers, fliers, and villagers alone', () => {
    const excluded = new Set([99n]);
    expect(isLandAnimalNeedingDryGround({ id: 1n, kind: 'pig', rider: undefined }, registry, 'pig', excluded)).toBe(true);
    expect(isLandAnimalNeedingDryGround({ id: 2n, kind: 'sheep', rider: undefined }, registry, 'sheep', excluded)).toBe(true);
    expect(isLandAnimalNeedingDryGround({ id: 3n, kind: 'snail', rider: undefined }, registry, 'snail', excluded)).toBe(true);
    expect(isLandAnimalNeedingDryGround({ id: 4n, kind: 'horse', rider: undefined }, registry, undefined, excluded)).toBe(true);
    expect(isLandAnimalNeedingDryGround({ id: 5n, kind: 'horse', rider: 'alice' }, registry, undefined, excluded)).toBe(false);
    expect(isLandAnimalNeedingDryGround({ id: 6n, kind: 'boat', rider: undefined }, registry, undefined, excluded)).toBe(false);
    expect(isLandAnimalNeedingDryGround({ id: 7n, kind: 'orchard_sloop', rider: undefined }, registry, undefined, excluded)).toBe(false);
    for (const swimmerOrAir of ['duck', 'goose', 'swan', 'capybara', 'frog', 'butterfly', 'bee']) {
      expect(isLandAnimalNeedingDryGround({ id: 10n, kind: swimmerOrAir, rider: undefined }, registry, swimmerOrAir, excluded), swimmerOrAir).toBe(false);
    }
    // Villager with a day plan or non-wildlife NPC (no wildlife profile, no mount)
    expect(isLandAnimalNeedingDryGround({ id: 7n, kind: 'fisherman_fin', rider: undefined }, registry, undefined, excluded)).toBe(false);
    expect(isLandAnimalNeedingDryGround({ id: 99n, kind: 'pig', rider: undefined }, registry, 'pig', excluded)).toBe(false);
  });

  it('rescues a pig standing in a river onto the nearest dry bank on its home side, without touching healthy animals', () => {
    // Vertical river on columns 10..12
    const biome = (x: number) => (x >= 10 && x <= 12 ? 'freshwater' : 'plains');
    const ground = makeMap(24, 24, biome);

    const healthy = { ...center(6, 10), homeX: center(6, 10).x, homeY: center(6, 10).y };
    expect(planAnimalGroundRescue(healthy, ground, biome)).toBeNull();

    // Pig in the middle of the river (11, 10), home on the west bank (6, 10)
    const pigInRiver = { ...center(11, 10), homeX: center(6, 10).x, homeY: center(6, 10).y };
    const rescue = planAnimalGroundRescue(pigInRiver, ground, biome);
    expect(rescue).not.toBeNull();
    expect(rescue!.movedPosition).toBe(true);
    expect(rescue!.movedHome).toBe(false);
    // West bank tile (9, 10) ties distance with east bank (13, 10) and wins tie-break toward west home (6, 10)
    expect(Math.floor(rescue!.x / TILE_SIZE_FIXED)).toBe(9);
    expect(Math.floor(rescue!.y / TILE_SIZE_FIXED)).toBe(10);
    expect(rescue!.homeX).toBe(pigInRiver.homeX);
    expect(positionCollides({ x: rescue!.x, y: rescue!.y }, ground)).toBe(false);
  });

  it('moves only the home when an animal is on dry ground but a river covers its home, keeping home on the same bank', () => {
    const biome = (_x: number, y: number) => (y >= 10 && y <= 12 ? 'freshwater' : 'plains');
    const ground = makeMap(24, 24, biome);

    // Snail stands on north bank (10, 9), home is in river (10, 11)
    const snail = { ...center(10, 9), homeX: center(10, 11).x, homeY: center(10, 11).y };
    const rescue = planAnimalGroundRescue(snail, ground, biome);
    expect(rescue).not.toBeNull();
    expect(rescue!.movedPosition).toBe(false);
    expect(rescue!.movedHome).toBe(true);
    expect(rescue!.x).toBe(snail.x);
    expect(rescue!.y).toBe(snail.y);
    expect(Math.floor(rescue!.homeX / TILE_SIZE_FIXED)).toBe(10);
    expect(Math.floor(rescue!.homeY / TILE_SIZE_FIXED)).toBe(9);
  });

  it('rescues both position and home when a resting horse stands in freshwater with its home there', () => {
    const biome = (x: number) => (x >= 10 && x <= 11 ? 'freshwater' : 'plains');
    const ground = makeMap(24, 24, biome);
    const horse = { ...center(10, 10), homeX: center(10, 10).x, homeY: center(10, 10).y };
    const rescue = planAnimalGroundRescue(horse, ground, biome);
    expect(rescue).not.toBeNull();
    expect(rescue!.movedPosition).toBe(true);
    expect(rescue!.movedHome).toBe(true);
    expect(rescue!.x).toBe(rescue!.homeX);
    expect(rescue!.y).toBe(rescue!.homeY);
    expect(Math.floor(rescue!.x / TILE_SIZE_FIXED)).toBe(9);
  });

  it('never jumps across open sea onto another island and respects obstacle collision', () => {
    // Ocean on x = 8..10; narrow strip of blocked cliff on x = 7; dry land on x = 6 (same land) and x = 11 (other side of sea)
    const biome = (x: number) => (x >= 8 && x <= 10 ? 'water' : x === 7 ? 'cliff' : 'plains');
    const base = makeMap(24, 24, biome);
    const obstacle = {
      left: 6 * TILE_SIZE_FIXED,
      right: 7 * TILE_SIZE_FIXED - 1,
      top: 10 * TILE_SIZE_FIXED,
      bottom: 11 * TILE_SIZE_FIXED - 1,
    };
    const buckets = buildObstacleBuckets([obstacle]);
    const stranded = { ...center(7, 10), homeX: center(7, 10).x, homeY: center(7, 10).y };
    const local = localCollisionFor(base, buckets, [stranded], 8);
    const rescue = planAnimalGroundRescue(stranded, local, biome, 12);
    expect(rescue).not.toBeNull();
    // Must stay west of the ocean (<= 6) and avoid the solid obstacle at (6, 10)
    expect(Math.floor(rescue!.x / TILE_SIZE_FIXED)).toBeLessThanOrEqual(6);
    expect(positionCollides({ x: rescue!.x, y: rescue!.y }, local)).toBe(false);
  });

  it('needs every wall of the island: with the walls near the players only, a sheep in a far house passes for free (BUG-290)', () => {
    const open = makeMap(24, 24, () => 'plains');
    const house = { left: 8 * TILE_SIZE_FIXED, right: 13 * TILE_SIZE_FIXED - 1, top: 10 * TILE_SIZE_FIXED, bottom: 12 * TILE_SIZE_FIXED - 1 };
    const home = center(8, 8), sheep = { x: 9.8 * TILE_SIZE_FIXED, y: 12.27 * TILE_SIZE_FIXED, homeX: home.x, homeY: home.y };
    expect(planAnimalGroundRescue(sheep, open)).toBeNull();
    const whole = localCollisionFor(open, buildObstacleBuckets([house]), [sheep], 8), rescue = planAnimalGroundRescue(sheep, whole);
    expect(rescue?.movedPosition).toBe(true); expect(positionCollides({ x: rescue!.x, y: rescue!.y }, whole)).toBe(false);
    const world = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), from = world.indexOf('function rescueTopsideLandAnimalsOnce('), body = world.slice(from, world.indexOf('\n}', from));
    expect(body).toContain('collisionForSpace(ctx, TOPSIDE_SPACE_ID, undefined, undefined, runtime)'); expect(body).not.toContain('cachedGround');
  });
});
