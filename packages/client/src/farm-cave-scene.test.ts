import { expect, it } from 'vitest';
import type { PointLight } from '@orchard/engine/lighting';
import { spaceTerrain, terrainWithCellarExcavations } from '@orchard/engine/space-terrain';
import { instanceSpaceDefinitionFor } from '@orchard/sim/spaces';
import { farmCaveScenery } from '@orchard/sim/cave-systems';
import { paintFarmCave } from './farm-cave-scene.js';

it('lights the growths, drops hanging scenery with its wall and keeps an old cellar clear', () => {
  const cellar = (caveSeed: number) => spaceTerrain(instanceSpaceDefinitionFor(30_001, {
    spaceId: 10_000, residenceSpaceId: 30_000, caveSeed,
  })!, 95, 1);
  const scene = (terrain: ReturnType<typeof cellar>) => {
    const queued: string[] = [], lights: PointLight[] = [];
    paintFarmCave(terrain, {} as CanvasRenderingContext2D, 0, 0, 1,
      { left: 0, top: 0, right: terrain.width * 16, bottom: terrain.height * 16 },
      (_, __, item) => queued.push(String(item.tie)), lights);
    return { queued, lights };
  };
  expect(scene(cellar(0))).toEqual({ queued: [], lights: [] });
  const terrain = cellar(22);
  const { pieces } = farmCaveScenery(terrain.delveGround!.farm!);
  const { queued, lights } = scene(terrain);
  expect(queued.length).toBe(pieces.length);
  expect(lights.length).toBe(pieces.filter(p => p.kind === 'crystal' || p.kind === 'glowcap').length);
  const hanging = pieces.find(p => p.kind === 'stalactite')!;
  const tie = `farm-cave:stalactite:${hanging.tileX}:${hanging.tileY}`;
  expect(queued).toContain(tie);
  const after = scene(terrainWithCellarExcavations(terrain, [hanging], 1));
  expect(after.queued).not.toContain(tie);
  expect(after.lights).toEqual(lights);
});
