import { describe, expect, it } from 'vitest';
import {
  bootstrapMachineCatalogue, createWorks, emptyMachine, machineObstacles, shareLayout, shareStates, writeWorks, type Works,
} from '@orchard/sim/automation';
import { WorkshopSource, type WorkshopRows } from './workshop-source.js';

const machines = bootstrapMachineCatalogue(), spaceId = 10002;
function workshop(): Works {
  const works = createWorks('owner', 100);
  works.revision = 3;
  works.machines = (['hand_mill', 'press', 'belt_straight'] as const).map((kind, i) => emptyMachine({ id: i + 1, kind, spaceId, tileX: 5 + i * 2, tileY: 3, direction: 'east' }));
  works.machines[1]!.input = [{ kind: 'apple', count: 4 }];
  return works;
}
const visited = (works: Works, role = 'visitor'): WorkshopRows => ({
  visited: { spaceId, revision: works.revision, automated: true, role, layoutJson: shareLayout(works) },
  machines: [...shareStates(works, machines)].map(([id, stateJson]) => ({ spaceId, id, stateJson })),
});

describe('the workshop where the player is', () => {
  it('is the same place for its owner and for a visitor: what stands there and what blocks the way', () => {
    const works = workshop();
    const own = new WorkshopSource(), visit = new WorkshopSource();
    const mine = own.read({ own: { spaceId, stateJson: writeWorks(works), automated: true } }, 'owner', machines, 100)!;
    const theirs = visit.read(visited(works), 'owner', machines, 100)!;
    expect([mine.role, theirs.role]).toEqual(['owner', 'visitor']);
    const seen = ({ works: { machines: all } }: typeof mine) => all.map(({ id, kind, tileX, tileY, direction, input }) => ({ id, kind, tileX, tileY, direction, input }));
    expect(seen(theirs)).toEqual(seen(mine));
    expect(own.standing(mine, machines)).toMatchObject({ key: visit.standing(theirs, machines).key, obstacles: visit.standing(theirs, machines).obstacles });
    expect(visit.standing(theirs, machines).obstacles).toEqual(machineObstacles(works.machines, machines));
  });
  it('is read again when a row changes and not with every frame', () => {
    const works = workshop(), rows = visited(works), source = new WorkshopSource();
    const first = source.read(rows, 'owner', machines, 100)!.works, stood = source.standing(source.read(rows, 'owner', machines, 100), machines);
    expect(source.read(visited(works), 'owner', machines, 101)!.works).toBe(first);
    works.machines[1]!.input = [{ kind: 'apple', count: 9 }];
    const later = source.read(visited(works), 'owner', machines, 101)!;
    expect(later.works.machines[1]!.input).toEqual([{ kind: 'apple', count: 9 }]);
    // New goods move no walls.
    expect(source.standing(later, machines).obstacles).toBe(stood.obstacles);
    works.machines.pop(); works.machines.pop(); works.revision++;
    expect(source.standing(source.read(visited(works), 'owner', machines, 102), machines).key).not.toBe(stood.key);
  });
  it('trusts no role it does not know, and nothing about another place', () => {
    const works = workshop(), source = new WorkshopSource();
    for (const [role, read] of [['worker', 'worker'], ['builder', 'builder'], ['owner', 'visitor'], ['king', 'visitor']] as const)
      expect(source.read(visited(works, role), 'owner', machines, 100)!.role).toBe(read);
    const rows = visited(works);
    expect(source.read({ ...rows, machines: [...rows.machines!].map((row) => ({ ...row, spaceId: 1 })) }, 'owner', machines, 100)!.works.machines[1]!.input).toEqual([]);
    expect(source.read({}, 'owner', machines, 100)).toBeNull();
    expect(source.standing(null, machines).obstacles).toEqual([]);
  });
});
