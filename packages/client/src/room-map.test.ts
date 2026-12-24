import { expect, it } from 'vitest';
import { spaceTerrain } from '@orchard/engine/space-terrain';
import { CELLAR_SIZE_TILES, spaceDefinitionFor, TOPSIDE_SPACE_ID, type SpaceDefinition } from '@orchard/sim';
import { roomMap } from './room-map.js';
import { delvePlace } from './delve-ground.js';

const room = (over: Partial<SpaceDefinition>) => ({ ...spaceDefinitionFor(TOPSIDE_SPACE_ID)!, spaceId: 30_002, homesteadSite: undefined, ...over }) as SpaceDefinition;
const colours = (space: SpaceDefinition) => {
  const terrain = spaceTerrain(space, 1, 1), map = roomMap(space, terrain)!;
  return { map, terrain, at: (blocked: boolean) => [...terrain.blocked].flatMap((cell, i) =>
    (cell !== 0) === blocked ? [map.color(i % terrain.width, Math.floor(i / terrain.width))] : []) };
};

it('paints a home and a cellar as floor inside dark walls, with no sea around them', () => {
  const [home, cellar] = [room({ generator: 'residence', environment: 'indoor', sizeTiles: 16, residenceExpansionRank: 0 }),
    room({ generator: 'cellar', environment: 'underground', sizeTiles: CELLAR_SIZE_TILES })].map(colours);
  for (const { map, at, terrain } of [home!, cellar!]) {
    const floor = new Set(at(false)), rock = new Set(at(true));
    expect([floor.size, rock.size]).toEqual([1, 1]);
    expect(rock).not.toEqual(floor);
    for (const [x, y] of [[-1, 4], [4, -1], [terrain.width, 4], [4, terrain.height + 9]] as const) expect(rock.has(map.color(x, y))).toBe(true);
  }
  expect(home!.at(false)[0]).not.toBe(cellar!.at(false)[0]);
});

it('leaves the open land its own colours, and the Delve its own floor', () => {
  const ground = { width: 2, height: 2, blocked: new Uint8Array(4) };
  expect(roomMap(room({ environment: 'outdoor' }), ground)).toBeNull();
  const delve = roomMap(room({ environment: 'underground', sizeTiles: 2,
    rogueRoom: { seed: 1, roomNumber: 1, roomKind: 'combat', theme: 'cave' } as never }), ground)!;
  expect([delve.color(1, 1), delve.color(2, 1)]).toEqual([delvePlace('cave').floor, delvePlace('cave').rock]);
});
