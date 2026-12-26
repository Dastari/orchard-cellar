import shore from '../../packages/assets/content/south-shore.json' with { type: 'json' };
import type { PersonAct, PersonWork } from '../../packages/sim/src/content/people-life-definition.js';
import { settlements, type Settlement } from './shore-places.js';
import { QUAY } from './north-quay.js';

type Shift = readonly [hour: number, x: number, y: number, act?: PersonAct];
// First draws and hours in Roadmap/Northern Lands/Hubs/The South Shore People and Quests.
// Stops are in the working yard, including the sheltered side of the door at night.
function resident(job: string, name: string, place: Settlement | 'quay', work: PersonWork, ...hours: Shift[]) {
  const [x, y] = place === 'quay' ? [QUAY.tileX, QUAY.tileY] : settlements[place];
  const id = 'npc:shore_' + job;
  const row = shore.find((r) => r.id === id && r.kind === 'npc')!;
  const { kind, schemaVersion, actorAsset, runtimeId, runtimeKind, traversalAbilities, outfit, facing, ai, health, dialogue } = row;
  const rounds = hours.map(([from, dx, dy, act = 'work'], index) => ({
    from,
    to: hours[(index + 1) % hours.length]![0],
    act,
    stayTicks: 600,
    stops: [{ tileX: x + dx, tileY: y + dy }],
  }));
  const home = rounds.find((r) => r.act === 'sleep')!.stops[0]!;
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
    home: { spaceId: 1, ...home },
    rounds,
    work: { act: work },
    dialogue: dialogue!,
  };
}

export const shorePeople = [
  resident('harbour_master', 'Ginesa', 'quay', 'write', [6, -2, 8, 'stand'], [8, 0, 0], [18, 1, 2, 'sit'], [23, 1, -2, 'sleep']),
  resident('innkeeper', 'Agustin', 'quay', 'stir', [5, -8, -1], [11, -9, -1], [15, -9, -1, 'sit'], [16, -9, -1], [22, -9, -2, 'sleep']),
  resident('stable_keeper', 'Damian', 'quay', 'feed', [5, 13, 2], [9, 11, 1], [17, 12, 4, 'stand'], [20, 10, -2, 'sleep']),
  resident('head_drover', 'Bethia', 'drovers', 'guard', [5, 11, 2], [7, 6, -3], [12, 0, 4, 'talk'], [21, -5, 0], [22, -10, -3, 'sleep']),
  resident(
    'camp_cook',
    'Nicol',
    'drovers',
    'stir',
    [4, -7, 2],
    [6, -3, 4],
    [8, -7, 2],
    [12, -3, 4],
    [14, -7, 2],
    [19, -3, 4],
    [21, -3, -6, 'sleep'],
  ),
  resident('young_drover', 'Wilham', 'drovers', 'feed', [6, 6, 2], [11, 3, 4, 'eat'], [13, 6, 4, 'sit'], [19, 4, -6, 'sleep']),
  resident('mill_elder', 'Surette', 'mill', 'write', [5, 3, 3], [12, -5, 3, 'eat'], [13, -7, 0], [16, -2, -1, 'sit'], [21, -2, -1, 'sleep']),
  resident(
    'mill_younger',
    'Therese',
    'mill',
    'carry',
    [6, -7, 3],
    [9, 4, 0],
    [12, -4, 3, 'eat'],
    [14, 0, 1],
    [18, 0, -1, 'sit'],
    [22, 0, -1, 'sleep'],
  ),
  resident('wreck_captain', 'Bernardino', 'wreck', 'write', [0, 0, 0, 'stand'], [12, -6, 4], [14, 0, 0, 'stand'], [20, 0, -1, 'sleep']),
  resident('bosun', 'Brianda', 'wreck', 'hammer', [5, -3, -1], [8, 1, -1], [17, 4, 0], [19, -7, 4, 'play'], [23, 12, 2, 'sleep']),
  resident('ferryman', 'Oliver', 'ferry', 'guard', [6, -4, 0], [12, 4, 1, 'eat'], [13, -4, 0], [20, 1, -2, 'sleep']),
  resident('shepherd', 'Gilbert', 'shepherd', 'feed', [6, 1, -1], [12, 0, 0, 'sit'], [14, -1, 1], [19, 1, -1], [21, -3, 0, 'sleep']),
  resident('digger', 'Ninian', 'digger', 'dig', [6, 1, -2], [12, 0, 0, 'eat'], [13, 1, -2], [18, 0, 0, 'stand'], [21, -2, -1, 'sleep']),
];
