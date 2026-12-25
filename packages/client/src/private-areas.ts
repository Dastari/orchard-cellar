import type { WorldDepthItem } from '@orchard/engine/renderer';
import { areaEdges, areaNotice, areaOpensAt, closedAreasAt, closedDoor, FIXED_UNITS_PER_PIXEL, hasPrivateAreas, PLAYER_HITBOX_FOOT_OFFSET, roomAreaEdges, roomPlanForSpace, TILE_SIZE_PIXELS as TILE, TOPSIDE_SPACE_ID,
  type AreaEdge, type ContentRegistry, type MapRegion, type PrivateAreaDefinition, type Vec2Fixed, type Welcome } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import { paintPrivateBoard, paintPrivateLine, PRIVATE_BOARD, type UiPrivateSignModel } from '@orchard/ui/game';
import type { PrivateAreasView } from '@orchard/world-bindings/types';

/**
 * Where one should not be, on this screen: the board on a closed door, the line on the floor of a private part, the words under the prompt and the
 * sign while one is inside. The world decides; this only shows it, with the same rules, before one steps in.
 */
export type PrivateAreasRecord = PrivateAreasView;
export interface AreaView {
  readonly registry: ContentRegistry; readonly spaceId: number; /** Of the game day. */ readonly hour: number; readonly tick: number;
  readonly regions: () => readonly MapRegion[]; /** Where the player stands; null while nobody is there. */ readonly position: Vec2Fixed | null; /** Up on a deck. */ readonly up: boolean;
  /** Whether one can stand on a tile of the land. */ readonly stands: (tileX: number, tileY: number) => boolean;
}
export interface AreaDoor { readonly toSpace: number; readonly fromSpace: number; readonly fromTileX: number; readonly fromTileY: number }
export interface AreaScene {
  readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number; readonly inSight: (x: number, y: number) => boolean;
  /** How high the ground is drawn there. */ readonly projectY: (x: number, y: number) => number;
  /** Flat on the floor, under everybody, or standing against a wall. */ readonly enqueue: (kind: 'floor' | 'wall', x: number, y: number, item: Pick<WorldDepthItem, 'tie' | 'draw'>) => void;
}
interface Line extends AreaEdge { readonly area: PrivateAreaDefinition }

/** The line shows within so many pixels, and is whole one tile nearer. */
const SHOWN = 3 * TILE + 8, WHOLE = 2 * TILE + 8;
/** So near one reads what lies behind it. */
const READ = 20;
/** The part of the land around the player in which lines are looked for. */
const AROUND = 5;
const titleOf = (area: PrivateAreaDefinition, hour: number): string => `${areaOpensAt(area, hour) !== null ? 'Closed' : area.minds === 'guards' ? 'Guards only' : 'Private'}: ${area.name}`;
/** The middle of the feet in pixels, as the world looks at it. */
const feet = ({ x, y }: Vec2Fixed): { readonly x: number; readonly y: number } => ({ x: x / FIXED_UNITS_PER_PIXEL, y: (y - PLAYER_HITBOX_FOOT_OFFSET - 1) / FIXED_UNITS_PER_PIXEL });
const away = ({ left, top, right, bottom }: AreaEdge, x: number, y: number): number => Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));

export class PrivateAreas {
  private cut: { readonly key: string; readonly registry: ContentRegistry; readonly lines: readonly Line[] } | undefined;
  private time: { readonly due: bigint; readonly span: number } | undefined;
  constructor(private readonly host: { readonly own: () => PrivateAreasRecord | undefined; readonly eye: (seen: boolean) => LoadedAsset | undefined; readonly person: (id: bigint) => string | undefined }) {}

  /** Before the world has spoken nothing is said to be closed. */
  private welcome(): Welcome { const own = this.host.own(); return { everywhere: own?.everywhere ?? true, areas: new Set(own?.welcome ?? []) }; }
  /** What the prompt at a door says under "Enter". */
  door({ registry, hour }: AreaView, { toSpace }: Pick<AreaDoor, 'toSpace'>): string | null { const area = closedDoor(registry, toSpace, hour, this.welcome()); return area === null ? null : areaNotice(area, hour); }
  /** Inside already, as this screen sees it. */
  private inside(view: AreaView): boolean {
    if (view.position === null || !hasPrivateAreas(view.registry, view.spaceId)) return false;
    const { x, y } = feet(view.position); return closedAreasAt(view.registry, view.regions(), { spaceId: view.spaceId, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL, deck: view.up }, view.hour, this.welcome()).length > 0;
  }
  /** What the prompt says before one steps over a line. Behind it the sign speaks, so that the same words never stand on the screen twice. */
  line(view: AreaView): string | null {
    if (view.position === null || this.host.own()?.area || this.inside(view)) return null;
    const { x, y } = feet(view.position), near = this.lines(view).map(line => ({ line, far: away(line, x, y) })).filter(({ far }) => far <= READ).sort((a, b) => a.far - b.far)[0];
    if (near === undefined) return null;
    const { area } = near.line, opens = areaOpensAt(area, view.hour); return opens === null ? titleOf(area, view.hour) : `${area.name[0]!.toUpperCase()}${area.name.slice(1)}: closed, opens at ${opens}`;
  }
  /** The sign while the world counts one as inside. */
  sign(view: AreaView): UiPrivateSignModel | null {
    const own = this.host.own(), area = own?.area ? view.registry.privateAreas.get(own.area as PrivateAreaDefinition['id']) : undefined; if (own === undefined || area === undefined) return null;
    const place = titleOf(area, view.hour), who = own.seenBy === 0n ? undefined : this.host.person(own.seenBy), eye = (seen: boolean) => { const look = this.host.eye(seen); return look === undefined ? {} : { eye: look }; };
    if (own.dueTick !== 0n && this.time?.due !== own.dueTick) this.time = { due: own.dueTick, span: Math.max(1, Number(own.dueTick) - view.tick) };
    const left = own.dueTick === 0n ? {} : { left: Math.max(0, Math.min(1, (Number(own.dueTick) - view.tick) / this.time!.span)) };
    switch (own.stage) {
      case 'closing': return { place, says: areaOpensAt(area, view.hour) === null ? 'Time to go' : 'They are closing. Time to go', seen: false, ...left };
      case 'asked': return { place, says: `${who ?? 'Somebody'} sees you. Please leave`, seen: true, ...eye(true), ...left };
      case 'called': return { place, says: 'A guard is looking for you', seen: true, ...eye(true) };
      default: return { place, says: 'Nobody has seen you', seen: false, ...eye(false) };
    }
  }
  /** All lines of the room, or of the land around the player. */
  private lines(view: AreaView): readonly Line[] {
    const { registry, spaceId, hour, position, up } = view; if (position === null || !hasPrivateAreas(registry, spaceId)) return [];
    const welcome = this.welcome(); if (welcome.everywhere) return [];
    const room = roomPlanForSpace(registry, spaceId), at = feet(position), tileX = Math.floor(at.x / TILE), tileY = Math.floor(at.y / TILE), key = `${spaceId}:${hour}:${[...welcome.areas].join()}${room === null ? `:${tileX}:${tileY}:${up}` : ''}`;
    if (this.cut?.key === key && this.cut.registry === registry) return this.cut.lines;
    const regions = view.regions(), areaAt = (x: number, y: number) => closedAreasAt(registry, regions, { spaceId, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL, deck: up }, hour, welcome, 0)[0];
    const edges = room !== null ? roomAreaEdges(registry, spaceId, room.plan, room.sizeTiles, hour, welcome) : spaceId !== TOPSIDE_SPACE_ID ? [] : (() => {
      const left = (tileX - AROUND) * TILE, top = (tileY - AROUND) * TILE, size = (AROUND * 2 + 1) * TILE;
      return areaEdges(size, size, TILE, (x, y) => view.stands(Math.floor((left + x) / TILE), Math.floor((top + y) / TILE)), (x, y) => areaAt(left + x, top + y) !== undefined)
        .map(edge => ({ left: edge.left + left, right: edge.right + left, top: edge.top + top, bottom: edge.bottom + top }));
    })();
    const lines = edges.flatMap(edge => {
      const x = (edge.left + edge.right) / 2, y = (edge.top + edge.bottom) / 2, along = edge.top === edge.bottom, area = along ? areaAt(x, y - 2) ?? areaAt(x, y + 2) : areaAt(x - 2, y) ?? areaAt(x + 2, y);
      return area === undefined ? [] : [{ ...edge, area }];
    });
    this.cut = { key, registry, lines }; return lines;
  }

  /** The boards on closed doors, and the lines near the player. */
  enqueue(view: AreaView, doors: Iterable<AreaDoor>, scene: AreaScene): void {
    const { context, cameraX, cameraY, scale, projectY } = scene, at = (x: number, y: number) => ({ x: Math.round((x - cameraX) * scale), y: Math.round((projectY(x, y) - cameraY) * scale) });
    if (view.registry.spaces.size > 0 && view.registry.privateAreas.size > 0) for (const door of doors) {
      const x = door.fromTileX * TILE + TILE / 2, y = door.fromTileY * TILE; if (door.fromSpace !== view.spaceId || roomPlanForSpace(view.registry, view.spaceId) !== null || !scene.inSight(x, y) || this.door(view, door) === null) continue;
      const foot = at(x, y); scene.enqueue('wall', x, y + 1, { tie: `private-board:${door.fromTileX}:${door.fromTileY}`, draw: () => { paintPrivateBoard(context, foot.x - PRIVATE_BOARD.width / 2 * scale, foot.y - (PRIVATE_BOARD.height + 4) * scale, scale); } });
    }
    if (view.position === null) return;
    const own = feet(view.position);
    for (const [index, line] of this.lines(view).entries()) {
      const far = away(line, own.x, own.y); if (far >= SHOWN) continue;
      const from = at(line.left, line.top), to = at(line.right, line.bottom), strength = Math.min(1, (SHOWN - far) / (SHOWN - WHOLE));
      scene.enqueue('floor', (line.left + line.right) / 2, (line.top + line.bottom) / 2, { tie: `private-line:${index}`, draw: () => { context.save(); context.globalAlpha *= strength; paintPrivateLine(context, from, to, scale); context.restore(); } });
    }
  }
}
