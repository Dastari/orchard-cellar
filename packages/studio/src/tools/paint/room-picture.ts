import { drawAuthoredOverworldObject, GroundChunkCache, sortWorldDepthItems, terrainForSpace, type OverworldArt, type TerrainArray, type WorldDepthItem } from '@orchard/engine';
import { enqueueHearthInteriorFurniture } from '@orchard/engine/hearth-interior-scene';
import { enqueueHearthLobbyFurniture } from '@orchard/engine/hearth-lobby-scene';
import { drawPlayerFigure } from '@orchard/engine/player-figure';
import { enqueueRoomThings } from '@orchard/engine/room-things';
import { withRedrawnArt } from '@orchard/engine/world-detail';
import { FIXED_UNITS_PER_PIXEL, PLAYER_HITBOX_FOOT_OFFSET, TILE_SIZE_PIXELS, type ContentRegistry, type Direction, type MapPoint, type NpcContentDefinition, type SpaceContentDefinition } from '@orchard/sim';
import { hearthInteriorForSpace } from '@orchard/sim/hearth-interiors';
import { selectAtlasFrame, type LoadedAsset, type UiRect } from '@orchard/ui/studio';
import { actorPose, facesLeft, outfitLook, wardrobeArt } from '@orchard/ui/wardrobe';
import { clipPaintSide, drawPaintVoid, type PaintView } from '../map/paint-overlays.js';
import { roomPlanBounds } from './rooms-stage.js';

/** The world puts the feet of a person this far below the middle of their tile. */
export const FEET = TILE_SIZE_PIXELS / 2 + PLAYER_HITBOX_FOOT_OFFSET / FIXED_UNITS_PER_PIXEL;
export type RoomCamera = PaintView['camera'];
/** Somebody who stands in a picture of the world. */
export interface PersonStanding { readonly person: Pick<NpcContentDefinition, 'actorAsset' | 'outfit'>; readonly facing: Direction; readonly at: MapPoint; readonly key: string }

/** One person as the game shows them, with their feet on this point of the world. False: their art is still on its way. */
export function drawPersonStanding(context: CanvasRenderingContext2D, assets: (name: string) => LoadedAsset | undefined, standing: PersonStanding, camera: RoomCamera): boolean {
  let drawn = false; withRedrawnArt(context, camera.zoom, () => { drawn = standPerson(context, assets, standing, camera); }); return drawn;
}
function standPerson(context: CanvasRenderingContext2D, assets: (name: string) => LoadedAsset | undefined, { person, facing, at }: PersonStanding, camera: RoomCamera): boolean {
  const x = (at.tileX + .5) * TILE_SIZE_PIXELS, y = at.tileY * TILE_SIZE_PIXELS + FEET, left = facesLeft(facing);
  if (person.outfit) { const look = outfitLook(person.outfit); return drawPlayerFigure(context, look, actorPose(look, { facing, moving: false, frame: 0 }, wardrobeArt.wardrobe), left, { x, y, cameraX: camera.x, cameraY: camera.y, zoom: camera.zoom }) !== undefined; }
  const asset = assets(person.actorAsset); if (!asset) return false;
  const side = facing === 'left' ? 'right' : facing, pose = selectAtlasFrame(asset.metadata, `idle_${side}`, 0) ? `idle_${side}` : selectAtlasFrame(asset.metadata, 'idle_down', 0) ? 'idle_down' : 'idle';
  if (!left || pose !== 'idle_right') return drawAuthoredOverworldObject(context, asset, pose, 0, x, y, camera.x, camera.y, camera.zoom);
  const middle = (x - camera.x) * camera.zoom; context.save(); context.translate(middle * 2, 0); context.scale(-1, 1);
  const drawn = drawAuthoredOverworldObject(context, asset, pose, 0, x, y, camera.x, camera.y, camera.zoom); context.restore(); return drawn;
}

interface Room { readonly registry: ContentRegistry; readonly space: SpaceContentDefinition; readonly terrain: TerrainArray; readonly ground: GroundChunkCache; readonly bounds: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } }
/** The rooms of the world as they look in the game: floor, walls, windows and furniture, at any size. */
export class RoomPictures {
  readonly #rooms = new Map<number, Room>();
  /** `assets` finds the drawings of people. */
  constructor(readonly art: () => OverworldArt | null, readonly registry: () => ContentRegistry | null, readonly assets: (name: string) => LoadedAsset | undefined) {}

  #room(spaceId: number): Room | null {
    const registry = this.registry(); if (!registry) return null; const known = this.#rooms.get(spaceId); if (known?.registry === registry) return known;
    const space = [...registry.spaces.values()].find(entry => entry.spaceId === spaceId && entry.retired !== true); if (!space) return null;
    // A room that has not changed keeps its picture when other content does.
    if (known?.space === space) { const room = { ...known, registry }; this.#rooms.set(spaceId, room); return room; }
    const rooms = hearthInteriorForSpace(registry, spaceId)?.rooms ?? [], walls = 3;
    const bounds = rooms.length === 0 ? { left: 0, top: 0, right: space.sizeTiles, bottom: space.sizeTiles }
      : { left: Math.min(...rooms.map(([l]) => l)) - 1, top: Math.min(...rooms.map(([, t]) => t)) - walls, right: Math.max(...rooms.map(([, , r]) => r)) + 2, bottom: Math.max(...rooms.map(([, , , b]) => b)) + 2 };
    const room: Room = { registry, space, terrain: terrainForSpace(space, 1, 1, registry), ground: new GroundChunkCache(), bounds }; this.#rooms.set(spaceId, room); return room;
  }
  /** The tiles that hold the room with its walls. */
  bounds(spaceId: number): Room['bounds'] | null { return this.#room(spaceId)?.bounds ?? null; }
  /** The house from the outside of one wall to that of the other, in pixels of the art. Beyond it there is nothing to see. */
  walls(spaceId: number): Room['bounds'] | null {
    const room = this.#room(spaceId); if (!room) return null; const plan = room.space.roomPlan !== undefined, { left, top, right, bottom } = plan ? roomPlanBounds(room.space) : room.bounds;
    return plan ? { left: left + 19, top: top + 19, right: right - 19, bottom: bottom - 19 } : { left: (left + .5) * TILE_SIZE_PIXELS, top: top * TILE_SIZE_PIXELS, right: (right - .5) * TILE_SIZE_PIXELS, bottom: (bottom - .5) * TILE_SIZE_PIXELS };
  }
  /** Looks at the whole room, in steps that keep its pixels even. */
  whole(spaceId: number, viewport: UiRect, most = 8): RoomCamera | null {
    const bounds = this.bounds(spaceId); if (!bounds) return null; const wide = (bounds.right - bounds.left) * TILE_SIZE_PIXELS, tall = (bounds.bottom - bounds.top) * TILE_SIZE_PIXELS, zoom = Math.max(1, Math.min(most, Math.floor(Math.min(viewport.width / wide, viewport.height / tall) * 1.06)));
    return this.around(viewport, { tileX: (bounds.left + bounds.right) / 2, tileY: (bounds.top + bounds.bottom) / 2 }, zoom);
  }
  /** Looks at one place, in the middle of the picture. */
  around(viewport: UiRect, at: MapPoint, zoom: number): RoomCamera { return { zoom, x: Math.round(at.tileX * TILE_SIZE_PIXELS - viewport.width / 2 / zoom), y: Math.round(at.tileY * TILE_SIZE_PIXELS - viewport.height / 2 / zoom) }; }
  /** The same look, moved so that no more than needed of what lies outside the walls is seen. */
  inside(spaceId: number, viewport: UiRect, camera: RoomCamera): RoomCamera {
    const walls = this.walls(spaceId); if (!walls) return camera; const { zoom } = camera;
    const kept = (at: number, from: number, to: number, seen: number) => Math.round(to - from <= seen ? (from + to - seen) / 2 : Math.max(from, Math.min(to - seen, at)));
    return { zoom, x: kept(camera.x, walls.left, walls.right, viewport.width / zoom), y: kept(camera.y, walls.top, walls.bottom, viewport.height / zoom) };
  }
  /** The middle of the part of a house that holds this tile. */
  middle(spaceId: number, { tileX, tileY }: MapPoint): MapPoint {
    const registry = this.registry(), part = registry && hearthInteriorForSpace(registry, spaceId)?.rooms.find(([l, t, r, b]) => tileX >= l && tileX <= r && tileY >= t - 1 && tileY <= b); return part ? { tileX: (part[0] + part[2] + 1) / 2, tileY: tileY + 1 } : { tileX: tileX + .5, tileY: tileY + 1 };
  }
  /** Whether everything was here to draw it. */
  draw(context: CanvasRenderingContext2D, viewport: UiRect, spaceId: number, camera: RoomCamera, people: readonly PersonStanding[] = []): boolean {
    const art = this.art(), room = this.#room(spaceId); drawPaintVoid(context, viewport); if (!art || !room) return false;
    let ready = true; const items: WorldDepthItem[] = [], add = (_x: number, _y: number, item: WorldDepthItem) => { items.push(item); };
    clipPaintSide(context, viewport, () => { withRedrawnArt(context, camera.zoom, () => {
      context.translate(viewport.x, viewport.y);
      room.ground.draw(context, art, room.terrain, camera.x, camera.y, camera.zoom, viewport.width, viewport.height);
      if (room.space.roomPlan) enqueueRoomThings(room.registry, room.space.roomPlan, { context, cameraX: camera.x, cameraY: camera.y, scale: camera.zoom, now: 0, night: false, visible: { left: camera.x, top: camera.y, right: camera.x + viewport.width / camera.zoom, bottom: camera.y + viewport.height / camera.zoom }, enqueue: add });
      else if (room.space.hearthLobby) enqueueHearthLobbyFurniture(context, art, room.registry, camera.x, camera.y, camera.zoom, add);
      else enqueueHearthInteriorFurniture(context, art, room.registry, spaceId, camera.x, camera.y, camera.zoom, add);
      for (const standing of people) items.push({ footY: standing.at.tileY * TILE_SIZE_PIXELS + FEET, elevationLayer: 0, depthPhase: 'entity', tie: standing.key, draw: () => { if (!drawPersonStanding(context, this.assets, standing, camera)) ready = false; } });
      for (const item of sortWorldDepthItems(items)) item.draw();
    }); });
    return ready;
  }
  /** What marks need to stand on this room. */
  view(viewport: UiRect, camera: RoomCamera): PaintView { return { viewport, camera, terrain: null }; }
}
