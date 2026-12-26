import { SightCover } from '@orchard/engine/sight-cover';
import { terrainContactWorldYForPlayer } from '@orchard/engine/terrain-sampling';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import type { ContentRegistry } from '@orchard/sim';
import type { RoomPlan } from '@orchard/sim/room-plan';
import { unknownRoomAt } from '@orchard/sim/room-dark';
import { roomPlanForSpace } from '@orchard/sim/room-plan-space';
import { lookAround, roomPlanSightGround, sightOf, sightShutters, type SightBox, type SightFan, type SightGround } from '@orchard/sim/sight-field';
import type { OverworldView } from './net/overworld-connection.js';
import type { RoomsShown } from './room-sight.js';

/**
 * What the player sees from where they stand, in places whose `sight` is `soft` or `full` (wiki: Decisions/World-D6). Everywhere
 * else this gives nothing back and nothing changes.
 */
export interface InSight {
  readonly spaceId: number;
  readonly mode: 'soft' | 'full';
  /** For whoever lives and moves: hidden while out of sight. */
  readonly rooms: Pick<RoomsShown, 'spaceId' | 'hides'>;
  /** For what stands still: hidden until seen once. */
  readonly still: Pick<RoomsShown, 'spaceId' | 'hides'>;
  /** Whether the small map shows a tile. */
  readonly mapped: (tileX: number, tileY: number) => boolean;
  /** Differs when the small map does. */
  readonly key: string;
}
export interface LineOfSightFrame {
  readonly identity: string | null; readonly registry: ContentRegistry; readonly spaceId: number;
  /** The foot of the player, in pixels. */
  readonly x: number; readonly y: number;
  /** The doors that are shut. */
  readonly doors: readonly SightBox[];
  /** Rooms of a `dark` plan nobody has been in stay hidden as well. */
  readonly dark: RoomsShown | undefined;
  /** What the world remembers. */
  readonly remembered: readonly { readonly spaceId: number; readonly rooms: readonly string[] }[];
  readonly now: number;
  /** No fading. */
  readonly calm: boolean;
}
/** `STEP`: how many pixels somebody walks before the look is worked out again. The edges of the dark are softer than that. */
const DOOR_MS = 260, STEP = 1.5, WIDE_THING = 12;
/** What a thing that stands still calls itself in the queue of the painter. All others live, move or fly. */
const STILL = /^(room-thing|room-fitting|placeable|chest|resource|crop|surface|surface-item|object|instance-decoration|hive|rail|portal|homestead|ground|farm)/u;

/** People are kept by a point a little below their shoes, which lies in the wall when they stand against it. What lies on the floor is kept by the floor. */
const livingShare = (fan: SightFan, x: number, y: number): number => Math.max(sightOf(fan, x, y), sightOf(fan, x, terrainContactWorldYForPlayer(y)));

/** A door swings: its bar grows from one end, so the dark behind it closes like a curtain. */
interface Door { readonly box: SightBox; from: number; to: number; since: number }
const barred = (door: Door, now: number): number => door.from + (door.to - door.from) * Math.min(1, Math.max(0, (now - door.since) / DOOR_MS));
function partOf([left, top, right, bottom]: SightBox, share: number): SightBox {
  return right - left > bottom - top ? [left, top, left + (right - left) * share, bottom] : [left, top, right, top + (bottom - top) * share];
}

/** Looks the doors up only when somebody has touched a placed thing. */
export class ShutDoors {
  private rows?: OverworldView['placeables'];
  private revision?: OverworldView['placeables']['revision'];
  private spaceId = -1;
  private registry?: ContentRegistry;
  private boxes: readonly SightBox[] = [];
  of({ placeables, content: { registry } }: Pick<OverworldView, 'placeables' | 'content'>, spaceId: number): readonly SightBox[] {
    if (placeables === this.rows && placeables.revision === this.revision && spaceId === this.spaceId && registry === this.registry) return this.boxes;
    this.rows = placeables; this.revision = placeables.revision; this.spaceId = spaceId; this.registry = registry;
    return this.boxes = (roomPlanForSpace(registry, spaceId)?.sight ?? 'off') === 'off' ? [] : sightShutters(registry, [...placeables].filter(row => row.spaceId === spaceId && row.carriedBy === undefined));
  }
}

export class LineOfSight {
  private place = '';
  private plan?: RoomPlan;
  private registry?: ContentRegistry;
  private ground?: SightGround;
  private cover?: SightCover;
  private fan?: SightFan;
  private shown?: InSight;
  private doors = new Map<string, Door>();
  private bars = '';
  private dark?: RoomsShown;
  private walked = new Set<string>();
  private recalled = new Set<string>();
  private revision = -1;

  update({ identity, registry, spaceId, x, y, doors, dark, remembered, now, calm }: LineOfSightFrame): InSight | undefined {
    const found = roomPlanForSpace(registry, spaceId);
    if (found === null || found.sight === 'off') { this.place = ''; this.shown = this.cover = this.fan = undefined; return undefined; }
    const { plan, sight: mode } = found, place = `${identity}:${spaceId}:${mode}`, arrived = place !== this.place || plan !== this.plan || registry !== this.registry;
    if (arrived) {
      this.place = place; this.plan = plan; this.registry = registry; this.shown = this.fan = undefined;
      this.ground = roomPlanSightGround(registry, plan, found.sizeTiles); this.cover = new SightCover(plan, this.ground, mode);
      this.doors = new Map(); this.walked = new Set(); this.recalled = new Set();
    }
    const cover = this.cover!, before = this.fan;
    if (mode === 'full') {
      const room = unknownRoomAt(plan, this.walked, x, y);
      if (room !== null) this.walked.add(room);
      // Rooms of an earlier day come back whole. The one somebody walks into now opens by their own eyes.
      const back = remembered.flatMap(row => row.spaceId === spaceId ? row.rooms.filter(id => !this.recalled.has(id) && !this.walked.has(id)) : []);
      if (back.length > 0) { for (const id of back) this.recalled.add(id); cover.recall(back); }
    }
    const bars = this.swing(doors, now, arrived || calm), barKey = bars.join('|');
    if (before === undefined || Math.abs(before.x - x) >= STEP || Math.abs(before.y - y) >= STEP || barKey !== this.bars) {
      this.bars = barKey; this.fan = lookAround(this.ground!, bars, x, y); cover.look(this.fan, barKey);
    }
    if (this.shown !== undefined && this.fan === before && dark === this.dark && cover.revision === this.revision) return this.shown;
    const fan = this.fan!, unknown = cover.revision !== this.revision || dark !== this.dark || this.shown === undefined;
    this.revision = cover.revision; this.dark = dark;
    const kept = !unknown ? this.shown!.still : { spaceId, hides: (px: number, py: number) => dark?.hides(px, py) === true || !cover.near(px, py) };
    return this.shown = {
      spaceId, mode, still: kept, key: `${place}:${cover.tilesSeen}`,
      rooms: { spaceId, hides: (px, py) => dark?.hides(px, py) === true || livingShare(fan, px, py) <= 0 },
      mapped: (tileX, tileY) => cover.mapped(tileX, tileY),
    };
  }

  private swing(shut: readonly SightBox[], now: number, atOnce: boolean): readonly SightBox[] {
    if (shut.length === 0 && this.doors.size === 0) return [];
    const keys = new Set<string>();
    for (const box of shut) {
      const key = box.join(), door = this.doors.get(key); keys.add(key);
      if (door === undefined) this.doors.set(key, { box, from: atOnce ? 1 : 0, to: 1, since: now });
      else if (door.to === 0) { door.from = barred(door, now); door.to = 1; door.since = now; }
    }
    const bars: SightBox[] = [];
    for (const [key, door] of this.doors) {
      if (!keys.has(key) && door.to === 1) { door.from = atOnce ? 0 : barred(door, now); door.to = 0; door.since = now; }
      const share = barred(door, now);
      if (share > 0) bars.push(partOf(door.box, share)); else if (door.to === 0) this.doors.delete(key);
    }
    return bars;
  }

  /** How much of something shows that stands at a foot point. */
  private share(x: number, y: number, still: boolean): number { return this.fan === undefined ? 1 : still ? sightOf(this.fan, x, y, WIDE_THING) : livingShare(this.fan, x, y); }

  /**
   * Parts the sorted queue. `under` stands still and is out of sight, in part at least, or lies flat: it is drawn first and the dark is
   * laid over it, with its floor. `over` is what is in sight. Somebody on the edge of the dark is drawn faintly, and nobody at all behind it.
   */
  part(items: readonly WorldDepthItem[], context: CanvasRenderingContext2D): { readonly under: readonly WorldDepthItem[]; readonly over: readonly WorldDepthItem[] } {
    const cover = this.cover;
    if (this.shown === undefined || cover === undefined) return { under: [], over: items };
    const under: WorldDepthItem[] = [], over: WorldDepthItem[] = [];
    for (const item of items) {
      if (item.place === undefined) { over.push(item); continue; }
      if (item.lies === true || item.depthPhase === 'surface') { under.push(item); continue; }
      const x = item.place.x, y = item.footY + item.place.projection, still = STILL.test(item.debugTie ?? String(item.tie)), share = this.share(x, y, still);
      if (still && share < 1) under.push(item);
      if (share >= 1) over.push(item);
      else if (share > 0) over.push({ ...item, draw: () => { const before = context.globalAlpha; context.globalAlpha = before * share; try { item.draw(); } finally { context.globalAlpha = before; } } });
    }
    return { under, over };
  }
  /** Lays the dark over the ground and what is remembered. */
  draw(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, width: number, height: number): void {
    if (this.shown !== undefined) this.cover?.draw(context, cameraX, cameraY, scale, width, height);
  }
}
