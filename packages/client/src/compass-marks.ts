import {
  authorityDayProgress, clockMinutesAtDayProgress, isBreadDay, personStopAt, spaceEntrances, TILE_SIZE_FIXED, withinHours, type ContentRegistry, type QuestDefinition,
} from '@orchard/sim';
import type { UiRoundMapMark } from '@orchard/ui/game';

/** A place anywhere in the world. */
export interface CompassPlace { readonly spaceId: number; readonly tileX: number; readonly tileY: number }
type LivePerson = { readonly spaceId: number; readonly x: number; readonly y: number };
type LiveDoor = Parameters<typeof spaceEntrances>[2] extends Iterable<infer Row> ? Row & { readonly toSpace: number } : never;

const tileOf = (row: LivePerson): CompassPlace => ({ spaceId: row.spaceId, tileX: Math.floor(row.x / TILE_SIZE_FIXED), tileY: Math.floor(row.y / TILE_SIZE_FIXED) });
/** What the clock says, for whom and what depends on it. */
export interface CompassClock { readonly authorityTick: bigint; readonly calendarTick: bigint }
const hourOf = ({ calendarTick }: CompassClock): number => Math.floor(clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) / 60);
function personAt(registry: Pick<ContentRegistry, 'npcs'>, id: bigint, live: (id: bigint) => LivePerson | null | undefined, clock: CompassClock): CompassPlace | null {
  const seen = live(id); if (seen) return tileOf(seen);
  if (seen === null) return null;
  const key = id.toString();
  for (const person of registry.npcs.values()) if (person.retired !== true && person.runtimeId === key) {
    // Whoever walks a round is not at their door: the children play outside in the afternoon.
    const now = personStopAt(person, id, clock.authorityTick, hourOf(clock), isBreadDay(clock.calendarTick));
    return now === null ? person.home ?? null : { spaceId: now.spaceId, tileX: now.stop.tileX, tileY: now.stop.tileY };
  }
  return null;
}
/** Where a followed quest wants its player next: its first open goal that has a place, or the giver once all is done.
 * Work that can be done anywhere, like felling trees, has none, and neither has a goal whose hours have not come. */
export function questGoalPlace(
  registry: Pick<ContentRegistry, 'npcs'>, quest: QuestDefinition, complete: boolean, done: (objective: number) => boolean,
  /** Nothing when they are not near enough to be known, and null when they are gone for this player. */ live: (id: bigint) => LivePerson | null | undefined,
  clock: CompassClock,
  /** Whom to speak with when nothing else is left to do. Nobody known: the giver, once all is done. */ next: `npc:${string}` | null = null,
): CompassPlace | null {
  const person = next === null ? undefined : registry.npcs.get(next)?.runtimeId;
  if (complete) return personAt(registry, person === undefined ? quest.giverNpcId : BigInt(person), live, clock);
  for (const [index, goal] of quest.objectives.entries()) {
    if (done(index) || goal.hours !== undefined && !withinHours(hourOf(clock), goal.hours)) continue;
    if (goal.kind === 'location' || goal.kind === 'stay') return tileOf(goal);
    if (goal.kind === 'work') { const place = personAt(registry, goal.npcId, live, clock); if (place) return place; }
    if (goal.kind === 'talk' || goal.kind === 'give') for (const id of goal.npcIds) { const place = personAt(registry, id, live, clock); if (place) return place; }
    const own = quest.world?.personalResource; if (own?.objectiveId === goal.id) return { spaceId: own.spaceId, tileX: own.tileX, tileY: own.tileY };
  }
  return person !== undefined && quest.objectives.every((_, index) => done(index)) ? personAt(registry, BigInt(person), live, clock) : null;
}

export interface CompassView {
  readonly registry: Pick<ContentRegistry, 'spaces'>; readonly here: CompassPlace; readonly outdoors: boolean;
  /** The places of the followed quests, the first one first. */ readonly goals: readonly CompassPlace[];
  readonly home: CompassPlace | null; /** The cross on a treasure map that is in the bag. */ readonly treasure?: CompassPlace | null; readonly doors: Iterable<LiveDoor>;
}
/** What the Pocket Compass points at (UI-D6): the followed quests, the cross on a treasure map, one's own farm, and below ground or indoors the way out. */
export function compassMarks({ registry, here, outdoors, goals, home, treasure, doors }: CompassView): readonly UiRoundMapMark[] {
  const live = [...doors], marks: UiRoundMapMark[] = [];
  const point = (sign: UiRoundMapMark['sign'], place: Omit<CompassPlace, 'spaceId'>): void => {
    const x = place.tileX - here.tileX, y = place.tileY - here.tileY;
    // Whoever stands there needs no arrow, and two marks never lie on one spot.
    if (Math.hypot(x, y) >= 2 && !marks.some(mark => mark.x === x && mark.y === y)) marks.push({ sign, x, y });
  };
  const doorTo = (spaceId: number): Omit<CompassPlace, 'spaceId'> | null => {
    for (const owner of registry.spaces.values()) if (owner.retired !== true) for (const door of owner.portals ?? [])
      if (registry.spaces.get(door.fromSpace)?.spaceId === here.spaceId && registry.spaces.get(door.toSpace)?.spaceId === spaceId) return { tileX: door.fromTileX, tileY: door.fromTileY };
    const row = live.find(door => door.fromSpace === here.spaceId && door.toSpace === spaceId); return row ? { tileX: row.fromTileX, tileY: row.fromTileY } : null;
  };
  for (const goal of goals) { const place = goal.spaceId === here.spaceId ? goal : doorTo(goal.spaceId); if (place) point('quest', place); }
  if (treasure?.spaceId === here.spaceId) point('treasure', treasure);
  if (home?.spaceId === here.spaceId) point('home', home);
  if (!outdoors) {
    const ways = spaceEntrances(registry, here.spaceId, live).filter(door => door.leads === 'outside'), far = (door: { readonly tileX: number; readonly tileY: number }): number => Math.hypot(door.tileX - here.tileX, door.tileY - here.tileY);
    if (ways.length > 0) point('door', ways.reduce((near, door) => far(door) < far(near) ? door : near));
  }
  return marks;
}

type HomeStore = Pick<Storage, 'getItem' | 'setItem'>;
/** The world only sends the farms that lie near. This keeps the place of one's own for the way back. */
export class HomeMemory {
  private key = ''; private place: CompassPlace | null = null;
  constructor(private readonly world: string, private readonly storage: () => HomeStore | undefined) {}
  /** `near` is the own farm while its row is here. */
  at(account: string | null, near: CompassPlace | undefined): CompassPlace | null {
    const key = account === null ? '' : `orchard.home:${this.world}:${account}`;
    if (key !== this.key) { this.key = key; this.place = key === '' ? null : this.read(key); }
    if (near && key !== '' && (near.tileX !== this.place?.tileX || near.tileY !== this.place.tileY || near.spaceId !== this.place.spaceId)) {
      this.place = { spaceId: near.spaceId, tileX: near.tileX, tileY: near.tileY };
      try { this.storage()?.setItem(key, JSON.stringify(this.place)); } catch { /* It is known again after the next visit. */ }
    }
    return this.place;
  }
  private read(key: string): CompassPlace | null {
    try {
      const row = JSON.parse(this.storage()?.getItem(key) ?? 'null') as Partial<CompassPlace> | null;
      return row && [row.spaceId, row.tileX, row.tileY].every(Number.isInteger) ? row as CompassPlace : null;
    } catch { return null; }
  }
}
