import { bedFor } from './shore-rooms.js';
import shore from '../../packages/assets/content/south-shore.json' with { type: 'json' };
import type { PersonAct, PersonRound, PersonWork } from '../../packages/sim/src/content/people-life-definition.js';
import { settlements, type Settlement } from './shore-places.js';
import { QUAY } from './north-quay.js';

type Shift = readonly [hour: number, x: number, y: number, act?: Exclude<PersonAct, 'sleep'>] | readonly [bedtime: number];
// First draws and hours in Roadmap/Northern Lands/Hubs/The South Shore People and Quests.
// Home marks the outdoor door. The sleeping stop is on the floor at the foot of the bed.
function resident(job: string, name: string, place: Settlement | 'quay', work: PersonWork, ...hours: Shift[]) {
  const [x, y] = place === 'quay' ? [QUAY.tileX, QUAY.tileY] : settlements[place];
  const id = 'npc:shore_' + job;
  const row = shore.find((r) => r.id === id && r.kind === 'npc')!;
  const { kind, schemaVersion, actorAsset, runtimeId, runtimeKind, traversalAbilities, outfit, facing, ai, health, dialogue } = row;
  const bed = bedFor(job);
  const rounds: PersonRound[] = hours.map((shift, index) => {
    const [from, dx = 0, dy = 0, action] = shift;
    const act: PersonAct = shift.length === 1 ? 'sleep' : (action ?? 'work');
    return {
      from,
      to: hours[(index + 1) % hours.length]![0],
      act,
      stayTicks: 600,
      ...(act === 'sleep' ? { spaceId: bed.spaceId, stops: [bed.stop] } : { stops: [{ tileX: x + dx, tileY: y + dy }] }),
    };
  });
  return {
    id,
    kind,
    schemaVersion,
    actorAsset,
    runtimeId,
    runtimeKind,
    traversalAbilities,
    outfit,
    facing,
    ai,
    health,
    displayName: name,
    shortName: name,
    home: { spaceId: 1, ...bed.door },
    rounds,
    work: { act: work },
    dialogue: dialogue!,
  };
}

export const shorePeople = [
  resident('harbour_master', 'Ginesa', 'quay', 'write', [6, -2, 8, 'stand'], [8, 0, 0], [18, -5, 4, 'stand'], [23]),
  resident('innkeeper', 'Agustin', 'quay', 'stir', [5, -8, -1], [11, -9, -1], [15, -9, -1, 'sit'], [16, -9, -1], [22]),
  resident('stable_keeper', 'Damian', 'quay', 'feed', [5, 13, 2], [9, 11, 1], [17, 12, 4, 'stand'], [20]),
  resident('head_drover', 'Bethia', 'drovers', 'guard', [5, 11, 2], [7, 6, -3], [12, 0, 4, 'talk'], [21, -5, 0], [22]),
  resident('camp_cook', 'Nicol', 'drovers', 'stir', [4, -7, 2], [6, -3, 4], [8, -7, 2], [12, -3, 4], [14, -7, 2], [19, -3, 4], [21]),
  resident('young_drover', 'Wilham', 'drovers', 'feed', [6, 6, 2], [11, 3, 4, 'eat'], [13, 6, 4, 'sit'], [19]),
  resident('mill_elder', 'Surette', 'mill', 'write', [5, 3, 3], [12, -5, 3, 'eat'], [13, -7, 0], [16, -2, -1, 'sit'], [21]),
  resident('mill_younger', 'Therese', 'mill', 'carry', [6, -7, 3], [9, 4, 0], [12, -4, 3, 'eat'], [14, 0, 1], [18, 0, -1, 'sit'], [22]),
  resident('wreck_captain', 'Bernardino', 'wreck', 'write', [0, 0, 0, 'stand'], [12, -6, 4], [14, 0, 0, 'stand'], [20]),
  resident('bosun', 'Brianda', 'wreck', 'hammer', [5, -3, -1], [8, 1, -1], [17, 4, 0], [19, -7, 4, 'play'], [23]),
  resident('ferryman', 'Oliver', 'ferry', 'guard', [6, -4, 0], [12, 4, 1, 'eat'], [13, -4, 0], [20]),
  resident('shepherd', 'Gilbert', 'shepherd', 'feed', [6, 1, -1], [12, 0, 0, 'sit'], [14, -1, 1], [19, 1, -1], [21]),
  resident('digger', 'Ninian', 'digger', 'dig', [6, 1, -2], [12, 0, 0, 'eat'], [13, 1, -2], [18, 0, 0, 'stand'], [21]),
];
