/** Live game-faithful renderer for a `room_plan` space (day and night, lamps, dark rooms, and editor overlays). */
import {
  celestialLightingAtTick,
  createLightOcclusionMap,
  GroundChunkCache,
  sortWorldDepthItems,
  terrainForSpace,
  TileLightmap,
  type OverworldArt,
  type TerrainArray,
  type WorldDepthItem,
} from '@orchard/engine';
import { shineLightFields } from '@orchard/engine/light-field';
import { darkRooms, drawRoomCover } from '@orchard/engine/room-dark';
import { enqueueRoomThings, roomAmbient, roomPlanLights } from '@orchard/engine/room-things';
import { enqueueRoomWater } from '@orchard/engine/room-water';
import { roomPlanSightGround } from '@orchard/sim/sight-field';
import { withRedrawnArt } from '@orchard/engine/world-detail';
import { WorldLightingRenderer } from '@orchard/engine/world-lighting-renderer';
import type { ContentRegistry, SpaceContentDefinition } from '@orchard/sim';
import type { UiRect } from '@orchard/ui/studio';
import { clipPaintSide, drawPaintDusk, drawRoomPlanOverlay, type RoomOverlayMark } from '../map/paint-overlays.js';
import type { RoomCamera } from './room-picture.js';

interface CachedRoom {
  readonly space: SpaceContentDefinition;
  readonly registry: ContentRegistry;
  readonly terrain: TerrainArray;
  readonly ground: GroundChunkCache;
  readonly lighting: WorldLightingRenderer;
  readonly lightmap: TileLightmap;
}

const NO_WHEELS: ReadonlySet<string> = new Set();
export type RoomOverlay = RoomOverlayMark;

/** Bounds of a room plan in native pixels, with margin for walls and coping. */
export function roomPlanBounds(space: SpaceContentDefinition): { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } {
  const plan = space.roomPlan;
  if (!plan || plan.rooms.length === 0) return { left: 0, top: 0, right: space.sizeTiles * 16, bottom: space.sizeTiles * 16 };
  const boxes = [
    ...plan.rooms.flatMap(room => room.shapes.map(shape => shape.length === 3
      ? [shape[0] - shape[2], shape[1] - shape[2] - room.height, shape[0] + shape[2], shape[1] + shape[2]] as const
      : [shape[0], shape[1] - room.height, shape[2], shape[3]] as const)),
    ...plan.doors.map(door => door.bounds),
  ];
  return {
    left: Math.min(...boxes.map(b => b[0])) - 24,
    top: Math.min(...boxes.map(b => b[1])) - 24,
    right: Math.max(...boxes.map(b => b[2])) + 24,
    bottom: Math.max(...boxes.map(b => b[3])) + 24,
  };
}

/** Fits the whole room plan into the stage viewport. */
export function fitRoomCamera(space: SpaceContentDefinition, viewport: UiRect): RoomCamera {
  const b = roomPlanBounds(space);
  const wide = Math.max(64, b.right - b.left), tall = Math.max(64, b.bottom - b.top);
  const zoom = Math.max(1, Math.min(4, Math.floor(Math.min(viewport.width / wide, viewport.height / tall) * 2) / 2 || 1));
  return { zoom, x: Math.round((b.left + b.right) / 2 - viewport.width / 2 / zoom), y: Math.round((b.top + b.bottom) / 2 - viewport.height / 2 / zoom) };
}

export class RoomStageRenderer {
  #cached: CachedRoom | null = null;

  #ensure(space: SpaceContentDefinition, registry: ContentRegistry): CachedRoom {
    if (this.#cached?.space === space && this.#cached.registry === registry) return this.#cached;
    const spacesMap = new Map(registry.spaces);
    spacesMap.set(space.id, space);
    const liveRegistry: ContentRegistry = { ...registry, spaces: spacesMap };
    const terrain = terrainForSpace(space, 1, 1, liveRegistry);
    this.#cached = {
      space,
      registry,
      terrain,
      ground: new GroundChunkCache(),
      lighting: new WorldLightingRenderer(terrain),
      lightmap: new TileLightmap(),
    };
    return this.#cached;
  }

  /** Renders the room as the game draws it (day or night, lamps, optional dark-room cover, and editor overlays). */
  draw(
    context: CanvasRenderingContext2D,
    viewport: UiRect,
    art: OverworldArt,
    registry: ContentRegistry,
    space: SpaceContentDefinition,
    camera: RoomCamera,
    options: { readonly night: boolean; readonly previewDark: boolean; readonly now: number; readonly overlay?: RoomOverlay },
  ): void {
    drawPaintDusk(context, viewport, 1);
    const plan = space.roomPlan;
    if (!plan) return;

    const cached = this.#ensure(space, registry);
    const spacesMap = new Map(registry.spaces);
    spacesMap.set(space.id, space);
    const liveRegistry: ContentRegistry = { ...registry, spaces: spacesMap };

    // Dark room preview: show only the room holding the arrival point as seen, hiding all other rooms under black cover.
    const seenIds = new Set<string>();
    if (options.previewDark && plan.dark === true) {
      const arrivalX = plan.arrival[0] * 16 + 8, arrivalY = plan.arrival[1] * 16 + 8;
      const first = plan.rooms.find(room => room.shapes.some(shape => shape.length === 3
        ? Math.hypot(arrivalX - shape[0], arrivalY - shape[1]) <= shape[2]
        : arrivalX >= shape[0] && arrivalX <= shape[2] && arrivalY >= shape[1] && arrivalY <= shape[3]));
      if (first) seenIds.add(first.id);
    }
    const dark = options.previewDark && plan.dark === true ? darkRooms(plan, seenIds) : null;
    const shownPlan = dark?.plan ?? plan;
    const baseAmbient = typeof space.ambient === 'string' ? { r: 173, g: 163, b: 189 } : space.ambient;
    const ambient = options.night
      ? roomAmbient(shownPlan, baseAmbient, true)
      : { r: Math.max(baseAmbient.r, 224), g: Math.max(baseAmbient.g, 222), b: Math.max(baseAmbient.b, 218) };
    const lights = roomPlanLights(shownPlan, ambient, options.night, space.sight === 'full' ? roomPlanSightGround(registry, plan, space.sizeTiles) : undefined);

    clipPaintSide(context, viewport, () => {
      withRedrawnArt(context, camera.zoom, () => {
        context.translate(viewport.x, viewport.y);
        const sky0 = celestialLightingAtTick(0n);
        const off = { intensity: 0, illumination: { r: 0, g: 0, b: 0 } };
        const sky = { ...sky0, diffuse: ambient, combined: ambient, sun: { ...sky0.sun, ...off }, moon: { ...sky0.moon, ...off } };

        if (options.night) {
          cached.lightmap.prepare(
            cached.terrain, camera.x, camera.y, camera.zoom, viewport.width, viewport.height,
            ambient, lights, createLightOcclusionMap(cached.terrain, [], [], [], art.cliff), 'unified', true,
          );
          cached.lighting.begin(sky, [], [], cached.lightmap, camera.x, camera.y, viewport.width / camera.zoom, viewport.height / camera.zoom);
        }

        cached.ground.draw(context, art, cached.terrain, camera.x, camera.y, camera.zoom, viewport.width, viewport.height);

        if (options.night) {
          cached.lighting.compositeGround(context, camera.zoom);
          cached.lighting.compositeFlameGlows(context, lights, camera.zoom);
        }

        if (dark) drawRoomCover(context, dark.cover, camera.x, camera.y, camera.zoom);

        const items: WorldDepthItem[] = [];
        const visible = {
          left: camera.x,
          top: camera.y,
          right: camera.x + viewport.width / camera.zoom,
          bottom: camera.y + viewport.height / camera.zoom,
        };
        enqueueRoomThings(liveRegistry, shownPlan, {
          context,
          cameraX: camera.x,
          cameraY: camera.y,
          scale: camera.zoom,
          now: options.now,
          night: options.night,
          visible,
          enqueue: (_x, _y, item) => { items.push(item); },
        });
        // The wheels stand as they do when nobody has touched them.
        enqueueRoomWater(plan, NO_WHEELS, { context, cameraX: camera.x, cameraY: camera.y, scale: camera.zoom, now: options.now, visible, enqueue: (_x, _y, item) => { items.push(item); } });
        for (const item of sortWorldDepthItems(items)) item.draw();

        if (options.night) shineLightFields(context, lights, camera.x, camera.y, camera.zoom);

        if (options.overlay) drawRoomPlanOverlay(context, space, camera, options.overlay);
      });
    });
  }
}
