import { describe, expect, it } from 'vitest';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, writeWorks } from '@orchard/sim/automation';
import { visitorLayout, visitorMachines, workshopObstacles } from './workshop-visitors.js';

const machines = bootstrapMachineCatalogue();
function row(tiles: readonly (readonly [kind: string, tileX: number])[], spaceId = 7) {
  const works = createWorks('owner');
  works.revision = tiles.length;
  works.machines = tiles.map(([kind, tileX], i) => ({ ...emptyMachine({ id: i + 1, kind, spaceId, tileX, tileY: 3, direction: 'east' }), input: [{ kind: 'wood', count: 1 }] }));
  return { spaceId, stateJson: writeWorks(works) };
}

describe('what is sent about somebody else’s workshop', () => {
  it('sends belts as far as a screen shows, and machines a little further', () => {
    const far = row([['belt_straight', 5], ['belt_straight', 40], ['belt_straight', 60], ['press', 60], ['press', 100]]);
    const near = (chunkX: number) => visitorMachines(far, machines, { chunkX, chunkY: 0 }).map(({ id }) => id);
    expect(near(0)).toEqual([1, 2, 4]);
    expect(near(3)).toEqual([2, 3, 4, 5]);
    // The layout is small and has everything: people walk around machines they have not come near to yet.
    expect((JSON.parse(visitorLayout(far, machines).layoutJson) as { m: unknown[] }).m).toHaveLength(5);
  });
  it('always answers from the row it is asked for', () => {
    expect(workshopObstacles(row([['press', 5]]), machines)).toHaveLength(1);
    expect(workshopObstacles(row([['press', 5], ['press', 8]]), machines)).toHaveLength(2);
    expect(workshopObstacles(row([['belt_straight', 5]]), machines)).toEqual([]);
    expect(workshopObstacles(row([['press', 5]], 8), machines)).toHaveLength(1);
    expect(workshopObstacles(null, machines)).toEqual([]);
    expect(visitorMachines(null, machines, { chunkX: 0, chunkY: 0 })).toEqual([]);
    for (let spaceId = 100; spaceId < 200; spaceId++) expect(workshopObstacles(row([['press', spaceId]], spaceId), machines)[0]!.left).toBe((spaceId * 16 + 1) * 16);
  });
});
