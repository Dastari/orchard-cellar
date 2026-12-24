import { drawAuthoredOverworldObject, drawOverworldItem, terrainIndexAt, terrainProjectedDepthAtFoot, terrainProjectedDepthForElevation, type TerrainArray } from '@orchard/engine';
import { PortalArt } from '@orchard/engine/portal-art';
import { SceneScreenPainter } from '@orchard/engine/scene-screen';
import { withRedrawnArt } from '@orchard/engine/world-detail';
import { TILE_SIZE_PIXELS, type Direction, type MapPoint } from '@orchard/sim';
import type { QuestShownThing } from '@orchard/sim/quest-engine';
import { selectAtlasFrame, ui, type UiElement, type UiPoint, type UiRect } from '@orchard/ui/studio';
import { clipPaintSide, drawPaintTiles } from '../map/paint-overlays.js';
import { drawSceneDoor, drawSceneDusk, drawSceneEffects, drawSceneFaint, drawSceneWay, sceneCamera, type SceneWalk } from '../map/scene-overlays.js';
import type { SceneFigure, SceneStill } from '../quests/scene-play.js';
import type { ScenePlace } from '../quests/scene-way.js';
import type { StudioFrameApp } from './app.js';
import { drawPersonStanding, type RoomCamera } from './room-picture.js';

/** What the page wants to see on the place of its scene. */
export interface SceneSight {
  readonly spaceId: number; readonly middle: MapPoint; readonly still: SceneStill | null;
  /** Everybody who can appear, faintly where nobody shows them now. */ readonly faint: readonly SceneFigure[];
  /** Ways that somebody walks in the moment that is open; one of them can be the one that is changed. */ readonly ways: readonly SceneWalk[];
  /** The tile that a press moves. */ readonly mark?: ScenePlace; /** How near the player has to come. */ readonly near?: { readonly at: ScenePlace; readonly tiles: number };
  readonly names: readonly { readonly text: string; readonly at: ScenePlace; readonly chosen: boolean }[];
}
interface Look { at: MapPoint; zoom: number }

/** The real place with the scene on it, as large as the page allows. Pressing puts what is chosen there, holding moves the view, and the wheel goes nearer. */
export class QuestSceneStage {
  readonly #looks = new Map<string, Look>(); #bounds: UiRect | null = null; #key = ''; #hover: MapPoint | null = null; #held: { readonly from: UiPoint; readonly at: MapPoint; went: boolean } | null = null;
  readonly #portals = new PortalArt(); readonly #screen = new SceneScreenPainter(); #dark: HTMLCanvasElement | null = null; #camera: RoomCamera | null = null;
  constructor(readonly app: StudioFrameApp, readonly put: (tile: MapPoint) => void) {}
  reset(): void { this.#looks.clear(); }

  #terrain(): TerrainArray | null { const { session } = this.app.map!; return session.renderer.inspectionTerrain(session.model.terrainIdentity()); }
  /** What it looks at stands in the middle of the part that nothing covers. */
  #middle({ at, zoom }: Look, bounds: UiRect, room: UiRect): MapPoint { const step = zoom * TILE_SIZE_PIXELS; return { tileX: at.tileX + (bounds.x + bounds.width / 2 - room.x - room.width / 2) / step, tileY: at.tileY + (bounds.y + bounds.height / 2 - room.y - room.height / 2) / step }; }
  #look(sight: SceneSight, room: UiRect): Look {
    this.#key = `${sight.spaceId}`; const known = this.#looks.get(this.#key); if (known) return known; const zoom = Math.max(2, Math.min(6, Math.floor(Math.min(room.width / 15, room.height / 8.5) / TILE_SIZE_PIXELS)));
    const made = { zoom, at: { tileX: sight.middle.tileX + .5, tileY: sight.middle.tileY - .2 } }; this.#looks.set(this.#key, made); return made;
  }
  #tile(spaceId: number, point: UiPoint): MapPoint | null {
    const bounds = this.#bounds, camera = this.#camera; if (!bounds || !camera) return null; const y = (point.y - bounds.y) / camera.zoom + camera.y, tileX = Math.floor(((point.x - bounds.x) / camera.zoom + camera.x) / TILE_SIZE_PIXELS), flat = { tileX, tileY: Math.floor(y / TILE_SIZE_PIXELS) }, terrain = spaceId === 0 ? this.#terrain() : null; if (!terrain) return flat;
    // High ground is drawn farther up than it lies, and covers what is behind it.
    for (let down = 12; down >= 0; down--) { const tileY = flat.tileY + down, index = terrainIndexAt(terrain, tileX, tileY); if (index >= 0 && index < terrain.elevations.length && Math.floor((y + terrainProjectedDepthForElevation(terrain, terrain.elevations[index]!)) / TILE_SIZE_PIXELS) === tileY) return { tileX, tileY }; }
    return flat;
  }
  /** Whether nobody can stand there. */
  blocked(spaceId: number, tile: ScenePlace): boolean { const terrain = spaceId === 0 ? this.#terrain() : null; return terrain !== null && (Boolean(terrain.blocked[terrainIndexAt(terrain, Math.round(tile.tileX), Math.round(tile.tileY))]) || this.app.map!.session.thingUnder({ tileX: Math.round(tile.tileX), tileY: Math.round(tile.tileY) }) !== null); }

  // ---------- drawing ----------
  #thing(context: CanvasRenderingContext2D, look: QuestShownThing['look'], figure: SceneFigure, x: number, y: number, camera: RoomCamera): void {
    const { app } = this; if ('item' in look) { const art = app.map!.session.renderer.terrainArt(app.art!); if (art) drawOverworldItem(context, art, look.item.slice(5), x, y - 4, 0, camera.x, camera.y, camera.zoom); return; }
    const sprite = app.registry?.objects.get(look.object)?.components.sprite, asset = sprite && 'asset' in sprite && typeof sprite.asset === 'string' ? app.pictures.asset(sprite.asset) : undefined; if (!asset || !sprite) return;
    const by = 'animationByState' in sprite ? sprite.animationByState as Readonly<Record<string, string>> | undefined : undefined, group = (figure.lit && by?.['lit']) || (figure.open && by?.['open']) || by?.['default'] || 'base';
    drawAuthoredOverworldObject(context, asset, selectAtlasFrame(asset.metadata, group, 0) ? group : 'base', 0, x, y, camera.x, camera.y, camera.zoom);
  }
  #figure(context: CanvasRenderingContext2D, figure: SceneFigure, camera: RoomCamera, terrain: TerrainArray | null): void {
    const { entry } = figure, x = (figure.tileX + .5) * TILE_SIZE_PIXELS, y = (figure.tileY + 1) * TILE_SIZE_PIXELS, lift = terrain ? terrainProjectedDepthAtFoot(terrain, x, y - 2) : 0; context.save(); context.translate(0, -lift * camera.zoom);
    if (entry.kind === 'person') drawPersonStanding(context, name => this.app.pictures.asset(name), { person: { actorAsset: '', outfit: entry.outfit } as never, facing: figure.facing as Direction, at: figure, key: entry.id }, camera);
    else withRedrawnArt(context, camera.zoom, () => this.#thing(context, entry.look, figure, x, y, camera)); context.restore();
  }
  /** `room` is the part of the stage that no window covers, `seen` the picture as the player has it: all that lies above the line. */
  page(sight: () => SceneSight, room: (bounds: UiRect) => UiRect, writable: boolean, seen: (bounds: UiRect) => UiRect = room): UiElement {
    const { app } = this, redraw = () => app.root.invalidate(), spot = (at: ScenePlace, up: number) => { const bounds = this.#bounds, camera = this.#camera; if (!bounds || !camera) return { x: -999, y: -999 }; const terrain = sight().spaceId === 0 ? this.#terrain() : null, x = (at.tileX + .5) * TILE_SIZE_PIXELS, y = (at.tileY + 1) * TILE_SIZE_PIXELS, lift = terrain ? terrainProjectedDepthAtFoot(terrain, x, y - 2) : 0; return { x: bounds.x + (x - camera.x) * camera.zoom, y: bounds.y + (y - lift - up - camera.y) * camera.zoom }; };
    return ui.studio.stage({ id: 'scene.stage', label: 'The place of the scene', coordinateScale: app.root.scale, layout: { position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 } },
      render: (context, bounds) => {
        this.#bounds = bounds; if (bounds.width < 1 || !app.art || !app.map) return; const now = sight(), free = room(bounds), look = this.#look(now, free), at = this.#middle(sceneCamera(look, now.still), bounds, free), camera = this.#camera = app.rooms.around(bounds, at, look.zoom), inside = now.spaceId !== 0, terrain = inside ? null : this.#terrain(), view = { viewport: bounds, camera, terrain };
        if (inside) app.rooms.draw(context, bounds, now.spaceId, camera); else { const { document } = app.map.session; app.controller.liveAdapter()?.setMapViewport?.({ spaceId: 0, mapWidthTiles: document.width, mapHeightTiles: document.height, cameraX: camera.x, cameraY: camera.y, zoom: camera.zoom, viewportWidth: bounds.width, viewportHeight: bounds.height }); app.map.drawStill(context, bounds, at, look.zoom); }
        if (now.near) { const { at: spot, tiles } = now.near, ring: MapPoint[] = []; for (let dy = -tiles; dy <= tiles; dy += 1) for (let dx = -tiles; dx <= tiles; dx += 1) if (Math.hypot(dx, dy) <= tiles + .3) ring.push({ tileX: spot.tileX + dx, tileY: spot.tileY + dy }); drawPaintTiles(context, view, ring, 'known', { dash: true }); }
        clipPaintSide(context, bounds, () => {
          context.translate(bounds.x, bounds.y); const { still } = now, stand = [...now.faint.map(figure => ({ figure, faint: true })), ...(still?.figures ?? []).map(figure => ({ figure, faint: false }))].sort((a, b) => a.figure.tileY - b.figure.tileY);
          for (const { figure, faint } of stand) { drawSceneFaint(context, faint, () => this.#figure(context, figure, camera, terrain)); }
          context.translate(-bounds.x, -bounds.y); if (still) drawSceneDusk(context, view, still, this.#dark ??= document.createElement('canvas')); context.translate(bounds.x, bounds.y);
          still?.doors.forEach((door, index) => { drawSceneDoor(context, view, door, index, this.#portals); for (const figure of still.figures) if (figure.tileY > door.tileY - .5 && Math.hypot(figure.tileX - door.tileX, figure.tileY - door.tileY) < 1.5) this.#figure(context, figure, camera, terrain); });
        });
        if (now.still?.screen) drawSceneEffects(context, view, seen(bounds), now.still, now.still.screen, this.#screen);
        for (const way of now.ways) drawSceneWay(context, view, way);
        if (now.mark) drawPaintTiles(context, view, [{ tileX: Math.round(now.mark.tileX), tileY: Math.round(now.mark.tileY) }], this.blocked(now.spaceId, now.mark) ? 'fault' : 'hand'); if (writable && now.mark && this.#hover && !this.#held) drawPaintTiles(context, view, [this.#hover], 'hand', { dash: true });
      },
      names: () => sight().names.map(({ text, at, chosen }) => ({ text, at: spot(at, -5), chosen })),
      said: () => { const { still } = sight(); return (still?.said ?? []).flatMap(({ who, text }) => { const figure = still!.figures.find(({ entry }) => entry.id === who); return figure ? [{ text, at: spot(figure, 30) }] : []; }); },
      hand: {
        press: (point, keys) => { const look = this.#looks.get(this.#key); if (!look || keys.button > 1) return false; this.#held = { from: point, at: look.at, went: false }; return true; },
        drag: point => { const held = this.#held, look = this.#looks.get(this.#key); if (!held || !look || (!held.went && Math.hypot(point.x - held.from.x, point.y - held.from.y) < 8)) return; held.went = true; const step = look.zoom * TILE_SIZE_PIXELS; look.at = { tileX: held.at.tileX - (point.x - held.from.x) / step, tileY: held.at.tileY - (point.y - held.from.y) / step }; redraw(); },
        release: point => { const held = this.#held; this.#held = null; if (!held || held.went) return; const now = sight(), tile = this.#tile(now.spaceId, point); if (writable && tile && now.mark) this.put(tile); redraw(); },
        cancel: () => { const held = this.#held, look = this.#looks.get(this.#key); if (held && look) look.at = held.at; this.#held = null; redraw(); },
        hover: point => { const tile = point === null ? null : this.#tile(sight().spaceId, point); if (tile?.tileX === this.#hover?.tileX && tile?.tileY === this.#hover?.tileY) return; this.#hover = tile; redraw(); },
        wheel: (point, deltaY) => {
          const look = this.#looks.get(this.#key), bounds = this.#bounds; if (!look || !bounds) return; const zoom = Math.max(1, Math.min(8, look.zoom + (deltaY > 0 ? -1 : 1))); if (zoom === look.zoom) return;
          // What is under the pointer stays under it.
          const free = room(bounds), x = (point.x - free.x - free.width / 2) / TILE_SIZE_PIXELS, y = (point.y - free.y - free.height / 2) / TILE_SIZE_PIXELS; look.at = { tileX: look.at.tileX + x / look.zoom - x / zoom, tileY: look.at.tileY + y / look.zoom - y / zoom }; look.zoom = zoom; redraw();
        },
      } });
  }
}
