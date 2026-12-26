import type { WorldDepthItem } from '@orchard/engine/renderer';
import { answerTo, areaNotice, areaOpensTo, besideThread, closedAreasAt, closedDoor, deckTileKey, FIXED_UNITS_PER_PIXEL, hasPrivateAreas, landAreaEdges, PLAYER_HITBOX_FOOT_OFFSET, roomAreaEdges, roomPlanForSpace, TILE_SIZE_FIXED, TILE_SIZE_PIXELS as TILE, TOPSIDE_SPACE_ID,
  type AreaEdge, type AreaThread, type CollisionMap, type ContentRegistry, type LandAreaEdge, type MapRegion, type PrivateAreaDefinition, type Vec2Fixed, type Welcome } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import { paintDoorThread, paintPrivateBoard, paintPrivateLine, PRIVATE_BOARD, type UiPrivateKind, type UiPrivateNoteModel, type UiPrivateSignModel } from '@orchard/ui/game';
import type { PrivateAreasView } from '@orchard/world-bindings/types';

/**
 * Where one should not be, on this screen: the board on a closed door, the line on the floor of a private part, the words under the prompt and the
 * sign while one is inside. The world decides; this only shows it, with the same rules, before one steps in.
 */
export type PrivateAreasRecord = PrivateAreasView;
export interface AreaView {
  readonly registry: ContentRegistry; readonly spaceId: number; /** Of the game day. */ readonly hour: number; readonly tick: number;
  readonly regions: () => readonly MapRegion[]; /** Where the player stands; null while nobody is there. */ readonly position: Vec2Fixed | null; /** Up on a deck. */ readonly up: boolean;
  /** The land as the player meets it, with its decks. From a boat there are none: it goes below them. */ readonly ground: CollisionMap;
}
export interface AreaDoor { readonly toSpace: number; readonly fromSpace: number; readonly fromTileX: number; readonly fromTileY: number }
export interface AreaScene {
  readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number; readonly inSight: (x: number, y: number) => boolean;
  /** How far the ground is lifted there on the screen, or the deck over it. */ readonly lift: (x: number, y: number, up: boolean) => number;
  /** Flat on the floor, under everybody, or standing against a wall. What is drawn is lifted already. */ readonly enqueue: (kind: 'floor' | 'wall', x: number, y: number, item: Pick<WorldDepthItem, 'tie' | 'draw'>, up: boolean) => void;
}
interface Line extends LandAreaEdge<PrivateAreaDefinition> { /** Its mark lies in the middle of it. */ readonly palm: boolean }

/** What a red line says, at a door and on the floor. */
const ATTACKED = 'You will be attacked here';
/** The line shows within so many pixels, and is whole one tile nearer. */
const SHOWN = 3 * TILE + 8, WHOLE = 2 * TILE + 8;
/** So near one reads what lies behind it. */
const READ = 20;
/** So far apart lie the palms of a line with many bends. */
const PALMS = 3 * TILE;
/** The part of the land around the player in which lines are looked for. */
const AROUND = 5;
const titleOf = (area: PrivateAreaDefinition, opens: number | null): string => `${opens !== null ? 'Closed' : area.minds === 'guards' ? 'Guards only' : 'Private'}: ${area.name}`;
/** The middle of the feet in pixels, as the world looks at it. */
const feet = ({ x, y }: Vec2Fixed): { readonly x: number; readonly y: number } => ({ x: x / FIXED_UNITS_PER_PIXEL, y: (y - PLAYER_HITBOX_FOOT_OFFSET - 1) / FIXED_UNITS_PER_PIXEL });
/** One palm for each stretch of a line, on its longest pieces first, and not one at each bend. */
function withPalms(edges: readonly LandAreaEdge<PrivateAreaDefinition>[]): readonly Line[] {
  const length = ({ left, top, right, bottom }: AreaEdge): number => right - left + bottom - top, palms: { readonly x: number; readonly y: number }[] = [], chosen = new Set<AreaEdge>();
  for (const edge of [...edges].sort((a, b) => length(b) - length(a))) {
    const x = (edge.left + edge.right) / 2, y = (edge.top + edge.bottom) / 2; if (palms.some(palm => Math.hypot(palm.x - x, palm.y - y) < PALMS)) continue;
    palms.push({ x, y }); chosen.add(edge);
  }
  return edges.map(edge => ({ ...edge, palm: chosen.has(edge) }));
}
const away = ({ left, top, right, bottom }: AreaEdge, x: number, y: number): number => Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));

export class PrivateAreas {
  private cut: { readonly key: string; readonly registry: ContentRegistry; readonly blocked: CollisionMap['blocked']; readonly lines: readonly Line[] } | undefined;
  private time: { readonly due: bigint; readonly span: number } | undefined;
  constructor(private readonly host: { readonly own: () => PrivateAreasRecord | undefined; readonly eye: (seen: boolean) => LoadedAsset | undefined; readonly person: (id: bigint) => string | undefined }) {}

  /** Before the world has spoken nothing is said to be closed. */
  private welcome(): Welcome { const own = this.host.own(); return { everywhere: own?.everywhere ?? true, newcomer: own?.newcomer ?? false, areas: new Set(own?.welcome), blocked: new Set(own?.blocked), gentle: new Set(own?.gentle) }; }
  /** Which line an area has for this player, and which mark. */
  private kind(area: PrivateAreaDefinition): UiPrivateKind { return answerTo(area, this.welcome()) === 'strike' ? 'attacked' : 'asked'; }
  private opens(area: PrivateAreaDefinition, hour: number): number | null { return areaOpensTo(area, hour, this.welcome()); }
  /** What the prompt at a door says under "Enter". */
  door({ registry, hour }: AreaView, { toSpace }: Pick<AreaDoor, 'toSpace'>): UiPrivateNoteModel | null {
    const area = closedDoor(registry, toSpace, hour, this.welcome()); if (area === null) return null;
    const kind = this.kind(area); return { kind, words: kind === 'attacked' ? ATTACKED : areaNotice(area, this.opens(area, hour)) };
  }
  /** Somebody has seen one where one should not be. Until that is over nobody has a friendly word to spare. */
  noticed(): boolean { return ['asked', 'called', 'thrown', 'struck'].includes(this.host.own()?.stage ?? ''); }
  /** The area in which one is already, as this screen sees it. */
  private inside(view: AreaView): PrivateAreaDefinition | undefined {
    if (view.position === null || !hasPrivateAreas(view.registry, view.spaceId)) return undefined;
    const { x, y } = feet(view.position); return closedAreasAt(view.registry, view.regions(), { spaceId: view.spaceId, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL, deck: view.up }, view.hour, this.welcome())[0];
  }
  /** What the prompt says before one steps over a line. Behind it the sign speaks, so that the same words never stand on the screen twice; only a red line is told of there, too. */
  line(view: AreaView): UiPrivateNoteModel | null {
    if (view.position === null) return null;
    const inside = this.inside(view); if (inside !== undefined ? this.kind(inside) === 'attacked' : this.host.own()?.area) return null;
    const { x, y } = feet(view.position), thread = this.thread(view); if (thread !== null && inside === undefined && besideThread(thread, { x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL })) return { kind: 'asked', words: 'A thread in the door frame. Step over it low' };
    const near = this.lines(view).filter(({ area }) => inside === undefined || this.kind(area) === 'attacked').map(line => ({ line, far: away(line, x, y) })).filter(({ far }) => far <= READ).sort((a, b) => a.far - b.far)[0];
    if (near === undefined) return null;
    const { area } = near.line, kind = this.kind(area), opens = this.opens(area, view.hour);
    return { kind, words: kind === 'attacked' ? `${ATTACKED}: ${area.name}` : opens === null ? titleOf(area, opens) : `${area.name[0]!.toUpperCase()}${area.name.slice(1)}: closed, opens at ${opens}` };
  }
  /** A thread one has found, in this room. */
  private thread({ registry, spaceId }: AreaView): AreaThread | null {
    const id = this.host.own()?.thread, area = id ? registry.privateAreas.get(id as PrivateAreaDefinition['id']) : undefined, place = area?.places[0];
    return area?.thread !== undefined && place !== undefined && 'space' in place && registry.spaces.get(place.space)?.spaceId === spaceId ? area.thread : null;
  }
  /** The sign while the world counts one as inside. */
  sign(view: AreaView): UiPrivateSignModel | null {
    const own = this.host.own(), area = own?.area ? view.registry.privateAreas.get(own.area as PrivateAreaDefinition['id']) : undefined; if (own === undefined || area === undefined) return null;
    const kind = this.kind(area), opens = this.opens(area, view.hour), red = kind === 'attacked', place = red ? `Attacked on sight: ${area.name}` : titleOf(area, opens), who = own.seenBy === 0n ? undefined : this.host.person(own.seenBy), eye = (seen: boolean) => { const look = this.host.eye(seen); return look === undefined ? {} : { eye: look }; };
    if (own.dueTick !== 0n && this.time?.due !== own.dueTick) this.time = { due: own.dueTick, span: Math.max(1, Number(own.dueTick) - view.tick) };
    const left = own.dueTick === 0n ? {} : { left: Math.max(0, Math.min(1, (Number(own.dueTick) - view.tick) / this.time!.span)) };
    switch (own.stage) {
      case 'closing': return { kind, place, says: opens === null ? 'Time to go' : 'They are closing. Time to go', seen: false, ...left };
      case 'asked': return { kind, place, says: `${who ?? 'Somebody'} sees you. Please leave`, seen: true, ...eye(true), ...left };
      case 'called': return { kind, place, says: 'A guard is looking for you', seen: true, ...eye(true) };
      case 'thrown': return { kind, place, says: `${who ?? 'Somebody'} is coming to take you out`, seen: true, ...eye(true) };
      case 'struck': return { kind, place, says: 'They are after you. Get out', seen: true, ...eye(true) };
      default: return { kind, place, says: red ? 'Nobody has seen you yet' : 'Nobody has seen you', seen: false, ...eye(false) };
    }
  }
  /** All lines of the room, or of the land around the player, on the level they are on. */
  private lines(view: AreaView): readonly Line[] {
    const { registry, spaceId, hour, position, up, ground } = view; if (position === null || !hasPrivateAreas(registry, spaceId)) return [];
    const welcome = this.welcome(); if (welcome.everywhere) return [];
    const room = roomPlanForSpace(registry, spaceId), at = feet(position), tileX = Math.floor(at.x / TILE), tileY = Math.floor(at.y / TILE), key = `${spaceId}:${hour}:${up}:${welcome.newcomer}:${[welcome.areas, welcome.blocked, welcome.gentle].map(ids => [...ids ?? []].join()).join(';')}${room === null ? `:${tileX}:${tileY}` : ''}`;
    if (this.cut?.key === key && this.cut.registry === registry && this.cut.blocked === ground.blocked) return this.cut.lines;
    const regions = view.regions(), closed = (x: number, y: number, deck: boolean) => closedAreasAt(registry, regions, { spaceId, x: (x + .5) * TILE_SIZE_FIXED, y: (y + .5) * TILE_SIZE_FIXED, deck }, hour, welcome, 0)[0];
    const lines = withPalms(room !== null ? roomAreaEdges(registry, spaceId, room.plan, room.sizeTiles, hour, welcome, up).map(edge => ({ ...edge, up, side: 1 as const }))
      : spaceId !== TOPSIDE_SPACE_ID ? [] : landAreaEdges(ground, { tileX, tileY }, up, AROUND, closed, area => this.kind(area) === 'attacked'));
    this.cut = { key, registry, blocked: ground.blocked, lines }; return lines;
  }

  /** The boards on closed doors, and the lines near the player. */
  enqueue(view: AreaView, doors: Iterable<AreaDoor>, scene: AreaScene): void {
    const { context, cameraX, cameraY, scale, lift } = scene;
    /** A point on the screen, as high as the floor at the second point. */
    const at = (x: number, y: number, floorX: number, floorY: number, up: boolean) => ({ x: Math.round((x - cameraX) * scale), y: Math.round((y - lift(floorX, floorY, up) - cameraY) * scale) });
    if (view.registry.spaces.size > 0 && view.registry.privateAreas.size > 0) for (const door of doors) {
      const x = door.fromTileX * TILE + TILE / 2, y = door.fromTileY * TILE, note = this.door(view, door); if (door.fromSpace !== view.spaceId || roomPlanForSpace(view.registry, view.spaceId) !== null || !scene.inSight(x, y) || note === null) continue;
      const up = view.ground.decks?.doors.has(deckTileKey(door.fromTileX, door.fromTileY)) === true, foot = at(x, y, x, y + 1, up);
      scene.enqueue('wall', x, y + 1, { tie: `private-board:${door.fromTileX}:${door.fromTileY}`, draw: () => { paintPrivateBoard(context, foot.x - PRIVATE_BOARD.width / 2 * scale, foot.y - (PRIVATE_BOARD.height + 4) * scale, scale, note.kind); } }, up);
    }
    if (view.position === null) return;
    const own = feet(view.position), thread = this.thread(view);
    if (thread !== null) {
      const [left, top, right, bottom] = thread, x = (left + right) / 2, y = Math.max(top, bottom), from = at(left, top, x, y, false), to = at(right, bottom, x, y, false);
      scene.enqueue('floor', x, y, { tie: 'door-thread', draw: () => paintDoorThread(context, from, to, scale) }, false);
    }
    for (const [index, line] of this.lines(view).entries()) {
      const far = away(line, own.x, own.y); if (far >= SHOWN) continue;
      const strength = Math.min(1, (SHOWN - far) / (SHOWN - WHOLE)), { up, side } = line, kind = this.kind(line.area), along = line.top === line.bottom, middle = (line.top + line.bottom) / 2;
      // High ground and decks are laid row by row, and each row covers what was painted before it. So a line that goes down the map is a piece in each row.
      for (let top = line.top; top < line.bottom || (along && top === line.top); top = (Math.floor(top / TILE) + 1) * TILE) {
        const bottom = along ? line.bottom : Math.min(line.bottom, (Math.floor(top / TILE) + 1) * TILE), [floorTop, floorBottom] = along ? [top + side, top + side] : [top + 1, bottom], [floorLeft, floorRight] = along ? [line.left + 1, line.right - 1] : [line.left + side, line.right + side];
        const from = at(line.left, top, floorLeft, floorTop, up), to = at(line.right, bottom, floorRight, floorBottom, up), palm = line.palm && (along || (middle >= top && middle < bottom));
        scene.enqueue('floor', (floorLeft + floorRight) / 2, floorBottom, { tie: `private-line:${index}:${top}`, draw: () => { context.save(); context.globalAlpha *= strength; paintPrivateLine(context, from, to, scale, palm, kind); context.restore(); } }, up);
      }
    }
  }
}
