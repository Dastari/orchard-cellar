import type { ContentRegistry } from '@orchard/sim';
import { roomAt, type RoomPlan } from '@orchard/sim/room-plan';
import { newRoomAt } from '@orchard/sim/room-dark';
import { roomPlanForSpace } from '@orchard/sim/room-plan-space';
import { darkRooms, drawRoomCover, type DarkRooms } from '@orchard/engine/room-dark';

/** What somebody sees in a place whose rooms stay dark until they have been in them (wiki: Roadmap/Dark Rooms). */
export interface RoomsShown extends DarkRooms {
  readonly spaceId: number;
  /** Differs for each set of known rooms. */
  readonly key: string;
  /** Whether the small map shows a tile: known floor, or the wall right beside it. */
  readonly mapped: (tileX: number, tileY: number) => boolean;
  /** How far something that stands here has come out of the dark, 0 to 1. */
  readonly appeared: (x: number, y: number) => number;
}
export interface RoomSightFrame {
  readonly identity: string | null; readonly registry: ContentRegistry; readonly spaceId: number;
  /** The foot of the player, in pixels. */
  readonly x: number; readonly y: number;
  /** What the world remembers. */
  readonly remembered: readonly { readonly spaceId: number; readonly rooms: readonly string[] }[];
  readonly now: number;
  /** No fading. */
  readonly calm: boolean;
}
const FADE_MS = 450, MAP_REACH = 12;

/** Joins what the world remembers with the room the player has just stepped into, so nobody waits for the server in the dark. */
export class RoomSight {
  private place = '';
  private plan?: RoomPlan;
  private entered = new Set<string>();
  private shown?: RoomsShown;
  private before?: DarkRooms;
  private since = 0;
  private previousIdentity: string | null = null;
  private previousSpace = -1;
  private previousRooms: RoomSightFrame['remembered'] = [];

  update({ identity, registry, spaceId, x, y, remembered, now, calm }: RoomSightFrame): RoomsShown | undefined {
    // The server can send the new room and the arrival in the same update. Use the
    // memory from before the crossing to distinguish a first visit from a return.
    const crossing = identity !== null && this.previousIdentity === identity && this.previousSpace !== spaceId;
    const prior = this.previousRooms;
    this.previousRooms = remembered;
    this.previousIdentity = identity;
    this.previousSpace = spaceId;
    const found = roomPlanForSpace(registry, spaceId), plan = found?.plan;
    // Where one sees only what the eye reaches, whole rooms never open at once; see `line-of-sight.ts`.
    if (plan?.dark !== true || found?.sight === 'full') { this.place = ''; this.shown = this.before = undefined; return undefined; }
    const place = `${identity}:${spaceId}`, moved = place !== this.place || plan !== this.plan;
    if (place !== this.place) this.entered = new Set();
    this.place = place; this.plan = plan;
    for (const row of remembered) if (row.spaceId === spaceId) for (const room of row.rooms) this.entered.add(room);
    const room = newRoomAt(plan, this.entered, x, y);
    if (room !== null) this.entered.add(room);
    if (calm || now - this.since >= FADE_MS) this.before = undefined;
    const known = plan.rooms.filter(({ id }) => this.entered.has(id)).map(({ id }) => id), key = `${place}:${known.join()}`;
    if (!moved && key === this.shown?.key) return this.shown;
    this.before = moved || calm ? undefined : this.shown; this.since = now;
    if (crossing && !calm) {
      const before = new Set(prior.find(row => row.spaceId === spaceId)?.rooms);
      if (newRoomAt(plan, before, x, y) !== null) this.before = darkRooms(plan, before);
    }
    const dark = darkRooms(plan, new Set(known)), before = this.before, parts = new Set<unknown>([...dark.plan.rooms, ...dark.plan.doors]);
    const floor = (px: number, py: number) => { const part = roomAt(plan, px, py); return part !== undefined && parts.has(part); };
    return this.shown = { ...dark, spaceId, key,
      mapped: (tileX, tileY) => [0, -MAP_REACH, MAP_REACH].some(down => [0, -MAP_REACH, MAP_REACH].some(right => floor(tileX * 16 + 8 + right, tileY * 16 + 8 + down))),
      appeared: (px, py) => before !== undefined && before === this.before && before.hides(px, py) ? this.gone : 1 };
  }
  private now = 0;
  private get gone(): number { return this.before === undefined ? 1 : Math.min(1, Math.max(0, (this.now - this.since) / FADE_MS)); }
  /** Lays the dark over the ground, before anything that stands is drawn. */
  draw(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, now: number): void {
    this.now = now;
    if (this.shown === undefined) return;
    drawRoomCover(context, this.shown.cover, cameraX, cameraY, scale);
    if (this.before !== undefined) drawRoomCover(context, this.before.cover, cameraX, cameraY, scale, 1 - this.gone);
  }
}
