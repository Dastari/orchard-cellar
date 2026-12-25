import { ROGUE_ROOM_SIZE_TILES as SIZE, type RogueTilePoint } from './roguelike.js';
import { delveSealMark } from './delve-traps.js';
import { DELVE_STEP, generateDelveRoom, isDelveRoomKind, isDelveTheme, type DelveFixture, type DelveRoomLayout } from './delve-rooms.js';

/** What has changed in a room since it was new: one number for each fixture, by its id. Kept as `3=1,7=0`. */
export type DelveMarks = readonly number[];

const at = (x: number, y: number): number => y * SIZE + x;

export function readDelveMarks(layout: Pick<DelveRoomLayout, 'fixtures'>, text: string): DelveMarks {
  const marks = layout.fixtures.map((fixture) => fixture.initial);
  if (text === '') return marks;
  for (const part of text.split(',')) {
    const [id = '', value = ''] = part.split('=');
    if (/^\d{1,3}$/u.test(id) && /^\d{1,4}$/u.test(value) && Number(id) < marks.length) marks[Number(id)] = Number(value);
  }
  return marks;
}
export function writeDelveMarks(layout: Pick<DelveRoomLayout, 'fixtures'>, marks: DelveMarks): string {
  return layout.fixtures.flatMap((fixture) => marks[fixture.id] === fixture.initial ? [] : [`${fixture.id}=${marks[fixture.id]}`]).join(',');
}

/** The marks of a guardian's hall when it has got up `times` times: as many seals glow, from this tick on. */
export function delveSealsLit(layout: Pick<DelveRoomLayout, 'fixtures'>, marks: DelveMarks, times: number, tick: bigint): DelveMarks {
  const next = [...marks];
  for (const [index, { id }] of layout.fixtures.filter((fixture) => fixture.kind === 'seal').entries()) next[id] = index >= times ? 0 : next[id] === 0 ? delveSealMark(tick) : next[id]!;
  return next;
}

/** Which of the two channels of a water room is full: 3 the southern one, 4 the northern one. */
export function delveFullChannel(layout: Pick<DelveRoomLayout, 'fixtures'>, marks: DelveMarks): 3 | 4 {
  const valve = layout.fixtures.find((fixture) => fixture.kind === 'valve');
  return valve !== undefined && marks[valve.id] === 1 ? 4 : 3;
}

/** Everything nobody walks through as the room stands now. */
export function delveBlocked(layout: DelveRoomLayout, marks: DelveMarks): Uint8Array {
  const blocked = layout.blocked.slice();
  for (const fixture of layout.fixtures) {
    if (fixture.kind === 'block') blocked[marks[fixture.id]!] = 1;
    else if (fixture.solid && !(fixture.kind === 'gate' && marks[fixture.id] === 1)) blocked[at(fixture.tileX, fixture.tileY)] = 1;
  }
  if (layout.puzzle === 'water') {
    const full = delveFullChannel(layout, marks);
    for (let index = 0; index < blocked.length; index += 1) if (layout.liquid[index] === full) blocked[index] = 1;
  }
  return blocked;
}

export interface DelveRoomNow { readonly layout: DelveRoomLayout; readonly marks: DelveMarks; readonly blocked: Uint8Array }
let roomNow: { readonly key: string; readonly room: DelveRoomNow } | null = null;
/** The room of a space as it stands now, or null for a room of the older kind, which has no marks. */
export function delveRoomNow(space: { readonly seed?: number | undefined; readonly roomNumber?: number | undefined; readonly roomKind?: string | undefined; readonly theme?: string | undefined; readonly marks?: string | undefined } | null | undefined): DelveRoomNow | null {
  if (space?.marks === undefined || space.seed === undefined || space.roomNumber === undefined || !isDelveRoomKind(space.roomKind) || !isDelveTheme(space.theme)) return null;
  const key = `${space.seed}:${space.roomNumber}:${space.roomKind}:${space.theme}:${space.marks}`;
  if (roomNow?.key === key) return roomNow.room;
  const layout = generateDelveRoom(space.seed, space.roomNumber, space.roomKind, space.theme), marks = readDelveMarks(layout, space.marks);
  const room = { layout, marks, blocked: delveBlocked(layout, marks) };
  roomNow = { key, room };
  return room;
}

export interface DelveBeam { /** Tiles the light passes, the lamp first. */ readonly path: readonly RogueTilePoint[]; readonly eye: boolean }
/** The way of the light through a mirror room. */
export function delveBeam(layout: DelveRoomLayout, marks: DelveMarks): DelveBeam | null {
  if (layout.puzzle !== 'mirrors') return null;
  const lamp = layout.fixtures.find((fixture) => fixture.kind === 'lamp')!;
  let [dx, dy] = DELVE_STEP[lamp.facing];
  let x = lamp.tileX, y = lamp.tileY;
  const path: RogueTilePoint[] = [{ tileX: x, tileY: y }];
  for (let step = 0; step < SIZE * 4; step += 1) {
    x += dx; y += dy;
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || layout.elevations[at(x, y)] === 1) return { path, eye: false };
    path.push({ tileX: x, tileY: y });
    const met = layout.fixtures.find((fixture) => fixture.solid && fixture.tileX === x && fixture.tileY === y);
    if (met === undefined) continue;
    if (met.kind === 'eye') return { path, eye: true };
    if (met.kind !== 'mirror') return { path, eye: false };
    // A slash turns east to north, a backslash turns east to south.
    [dx, dy] = marks[met.id] === 0 ? [-dy, -dx] : [dy, dx];
  }
  return { path, eye: false };
}

/** Whether what the room asks for is done. A room without a riddle has nothing to do. */
export function delveSolved(layout: DelveRoomLayout, marks: DelveMarks): boolean {
  switch (layout.puzzle) {
    case 'levers': return layout.fixtures.every((fixture) => fixture.kind !== 'lamp' || marks[fixture.id] === 1);
    case 'weights': {
      const stones = new Set(layout.fixtures.filter((fixture) => fixture.kind === 'block').map((fixture) => marks[fixture.id]));
      return layout.fixtures.every((fixture) => fixture.kind !== 'plate' || stones.has(at(fixture.tileX, fixture.tileY)));
    }
    case 'mirrors': return delveBeam(layout, marks)!.eye;
    default: return true;
  }
}

/** The tile a fixture is on now. Stones wander. */
export function delveFixtureTile(fixture: DelveFixture, marks: DelveMarks): RogueTilePoint {
  if (fixture.kind !== 'block') return fixture;
  const cell = marks[fixture.id]!;
  return { tileX: cell % SIZE, tileY: Math.floor(cell / SIZE) };
}

/** Whether there is anything to do at this fixture now. */
export function delveFixtureUsable(layout: DelveRoomLayout, marks: DelveMarks, fixture: DelveFixture): boolean {
  switch (fixture.kind) {
    case 'lever': case 'mirror': case 'reset': return !gateOpen(layout, marks);
    case 'block': return !gateOpen(layout, marks);
    case 'valve': return true;
    case 'gate': return marks[fixture.id] === 0;
    case 'chest': return marks[fixture.id] === 0;
    case 'vein': return marks[fixture.id]! > 0;
    default: return false;
  }
}
const gateOpen = (layout: DelveRoomLayout, marks: DelveMarks): boolean => layout.fixtures.some((fixture) => fixture.kind === 'gate' && marks[fixture.id] === 1);

export type DelveUseRefusal = 'delve_nothing_there' | 'delve_too_far' | 'delve_stuck' | 'delve_somebody_there';
export type DelveUse =
  | { readonly refusal: DelveUseRefusal }
  | { readonly refusal: null; readonly marks: DelveMarks; /** What it was besides a turn or a push. */ readonly event: 'turned' | 'opened' | 'chest' | 'ore' | 'forced' };

/** Somebody on `from` uses a fixture. `people` are the tiles everybody in the room stands on. */
export function useDelveFixture(layout: DelveRoomLayout, marks: DelveMarks, id: number, from: RogueTilePoint, people: readonly RogueTilePoint[]): DelveUse {
  const fixture = layout.fixtures[id];
  if (fixture === undefined || !delveFixtureUsable(layout, marks, fixture)) return { refusal: 'delve_nothing_there' };
  const tile = delveFixtureTile(fixture, marks), next = [...marks];
  const dx = tile.tileX - from.tileX, dy = tile.tileY - from.tileY;
  if (Math.max(Math.abs(dx), Math.abs(dy)) > 1) return { refusal: 'delve_too_far' };
  const taken = (x: number, y: number): boolean => people.some((person) => person.tileX === x && person.tileY === y);
  switch (fixture.kind) {
    case 'lever': {
      const lamps = layout.fixtures.filter((other) => other.kind === 'lamp');
      for (const turn of [fixture.beat, (fixture.beat + 1) % lamps.length]) next[lamps[turn]!.id] = 1 - next[lamps[turn]!.id]!;
      next[id] = 1 - next[id]!;
      break;
    }
    case 'mirror': next[id] = 1 - next[id]!; break;
    case 'valve': {
      const filling = delveFullChannel(layout, marks) === 3 ? 4 : 3;
      if (people.some((person) => layout.liquid[at(person.tileX, person.tileY)] === filling)) return { refusal: 'delve_somebody_there' };
      for (const other of layout.fixtures) if (other.kind === 'valve') next[other.id] = 1 - next[other.id]!;
      break;
    }
    case 'reset': {
      const homes = layout.fixtures.filter((other) => other.kind === 'block');
      if (homes.some((block) => taken(block.tileX, block.tileY))) return { refusal: 'delve_somebody_there' };
      for (const block of homes) next[block.id] = block.initial;
      break;
    }
    case 'block': {
      if (Math.abs(dx) + Math.abs(dy) !== 1) return { refusal: 'delve_stuck' };
      const x = tile.tileX + dx, y = tile.tileY + dy;
      if (layout.hidden[at(x, y)] === 1 || delveBlocked(layout, marks)[at(x, y)] === 1) return { refusal: 'delve_stuck' };
      if (taken(x, y)) return { refusal: 'delve_somebody_there' };
      next[id] = at(x, y);
      break;
    }
    case 'chest': next[id] = 1; return { refusal: null, marks: next, event: 'chest' };
    case 'vein': next[id] = next[id]! - 1; return { refusal: null, marks: next, event: 'ore' };
    case 'gate':
      for (const other of layout.fixtures) if (other.kind === 'gate') next[other.id] = 1;
      return { refusal: null, marks: next, event: 'forced' };
    default: return { refusal: 'delve_nothing_there' };
  }
  if (layout.puzzle !== null && layout.puzzle !== 'water' && delveSolved(layout, next)) {
    for (const other of layout.fixtures) if (other.kind === 'gate') next[other.id] = 1;
    return { refusal: null, marks: next, event: 'opened' };
  }
  return { refusal: null, marks: next, event: 'turned' };
}
