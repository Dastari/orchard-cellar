import { drawAuthoredOverworldObject, drawOverworldItem, terrainIndexAt, terrainProjectedDepthAtFoot, terrainProjectedDepthForElevation, type TerrainArray } from '@orchard/engine';
import { createPortalView, PORTAL_MIDDLE, PORTAL_SIZE, PortalArt } from '@orchard/engine/portal-art';
import { withRedrawnArt } from '@orchard/engine/world-detail';
import { TILE_SIZE_PIXELS, type Direction, type MapPoint } from '@orchard/sim';
import type { QuestShownThing } from '@orchard/sim/quest-engine';
import { selectAtlasFrame, ui, type UiElement, type UiPoint, type UiRect } from '@orchard/ui/studio';
import { clipPaintSide, drawPaintTiles, paintTileCorner } from '../map/paint-overlays.js';
import type { SceneFigure, SceneStill } from '../quests/scene-play.js';
import type { ScenePlace } from '../quests/scene-way.js';
import type { StudioFrameApp } from './app.js';
import { drawPersonStanding, type RoomCamera } from './room-picture.js';

/** What the page wants to see on the place of its scene. */
export interface SceneSight {
  readonly spaceId: number; readonly middle: MapPoint; readonly still: SceneStill | null;
  /** Everybody who can appear, faintly where nobody shows them now. */ readonly faint: readonly SceneFigure[];
  /** Ways that somebody walks in the moment that is open; one of them can be the one that is changed. */ readonly ways: readonly { readonly from: ScenePlace; readonly to: ScenePlace; readonly chosen: boolean }[];
  /** The tile that a press moves. */ readonly mark?: ScenePlace; /** How near the player has to come. */ readonly near?: { readonly at: ScenePlace; readonly tiles: number };
  readonly names: readonly { readonly text: string; readonly at: ScenePlace; readonly chosen: boolean }[];
}
interface Look { at: MapPoint; zoom: number }
const PORTAL_IDS = 9_000;
/** The colour of a scene's dark, as the night of the game has it. */
const NIGHT = [22, 26, 58] as const;

/** The real place with the scene on it, as large as the page allows. Pressing puts what is chosen there, holding moves the view, and the wheel goes nearer. */
export class QuestSceneStage {
  readonly #looks = new Map<string, Look>(); #bounds: UiRect | null = null; #key = ''; #hover: MapPoint | null = null; #held: { readonly from: UiPoint; readonly at: MapPoint; went: boolean } | null = null;
  readonly #portals = new PortalArt(); #dark: HTMLCanvasElement | null = null; #camera: RoomCamera | null = null;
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
  /** The dark of the scene lies over everything but what gives light. */
  #dusk(context: CanvasRenderingContext2D, bounds: UiRect, still: SceneStill, camera: RoomCamera, terrain: TerrainArray | null): void {
    const share = 1 - still.light / 100; if (share <= .01) return; const canvas = this.#dark ??= document.createElement('canvas'), part = 4, width = Math.max(1, Math.ceil(bounds.width / part)), height = Math.max(1, Math.ceil(bounds.height / part)); if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const ink = canvas.getContext('2d')!, tone = NIGHT.map(value => Math.round(255 + (value - 255) * share)); ink.globalCompositeOperation = 'source-over'; ink.fillStyle = `rgb(${tone.join()})`; ink.fillRect(0, 0, width, height); ink.globalCompositeOperation = 'lighter';
    const shine = (tileX: number, tileY: number, up: number, tiles: number, colour: string) => { const x = (tileX + .5) * TILE_SIZE_PIXELS, foot = (tileY + 1) * TILE_SIZE_PIXELS, lift = terrain ? terrainProjectedDepthAtFoot(terrain, x, foot - 2) : 0, cx = (x - camera.x) * camera.zoom / part, cy = (foot - up - lift - camera.y) * camera.zoom / part, r = tiles * TILE_SIZE_PIXELS * camera.zoom / part, glow = ink.createRadialGradient(cx, cy, 0, cx, cy, r); glow.addColorStop(0, `rgba(${colour},${.85 * share})`); glow.addColorStop(.45, `rgba(${colour},${.4 * share})`); glow.addColorStop(1, `rgba(${colour},0)`); ink.fillStyle = glow; ink.fillRect(0, 0, width, height); };
    for (const { entry, tileX, tileY, lit } of still.figures) if (lit && entry.kind === 'thing') shine(tileX, tileY, 20, 5, '255,214,150'); for (const { tileX, tileY } of still.doors) shine(tileX, tileY, PORTAL_MIDDLE, 5.5, '190,240,235');
    context.save(); context.globalCompositeOperation = 'multiply'; context.imageSmoothingEnabled = true; context.drawImage(canvas, 0, 0, width, height, bounds.x, bounds.y, bounds.width, bounds.height); context.restore();
  }
  #door(context: CanvasRenderingContext2D, door: SceneStill['doors'][number], index: number, camera: RoomCamera, terrain: TerrainArray | null): void {
    // The page can jump about in time, so a door is painted for the very moment that is shown.
    const view = createPortalView(PORTAL_IDS + index), x = (door.tileX + .5) * TILE_SIZE_PIXELS, y = (door.tileY + 1) * TILE_SIZE_PIXELS - 2, lift = terrain ? terrainProjectedDepthAtFoot(terrain, x, y) : 0; Object.assign(view, { tick: door.age, begun: -100, opened: 0, closes: door.age + door.left }); this.#portals.clear(); this.#portals.beginFrame();
    const canvas = this.#portals.door(view, camera.zoom > 1 ? 2 : 1); if (!canvas) return; context.save(); context.imageSmoothingEnabled = false; context.drawImage(canvas, Math.round((x - camera.x - PORTAL_SIZE.footX) * camera.zoom), Math.round((y - lift - camera.y - PORTAL_SIZE.footY) * camera.zoom), PORTAL_SIZE.width * camera.zoom, PORTAL_SIZE.height * camera.zoom); context.restore();
  }
  /** Footprints from where somebody stands to where they go. */
  #way(context: CanvasRenderingContext2D, bounds: UiRect, { from, to, chosen }: SceneSight['ways'][number], camera: RoomCamera, terrain: TerrainArray | null): void {
    const view = { viewport: bounds, camera, terrain }, middle = (at: ScenePlace) => { const { x, y, size } = paintTileCorner(view, at.tileX, at.tileY); return { x: x + size / 2, y: y + size * .7 }; }, a = middle(from), b = middle(to), long = Math.hypot(b.x - a.x, b.y - a.y); if (long < 4) return; const ux = (b.x - a.x) / long, uy = (b.y - a.y) / long, size = chosen ? 4 : 3;
    clipPaintSide(context, bounds, () => {
      for (const [grow, ink] of [[2, '#1b1120'], [0, chosen ? '#ffd35a' : '#fff0cd']] as const) {
        context.fillStyle = ink; for (let at = 14; at < long - 16; at += 13) { const x = Math.round(a.x + ux * at), y = Math.round(a.y + uy * at); context.fillRect(x - size / 2 - grow, y - size / 2 - grow, size + grow * 2, size + grow * 2); }
        const tip = size * 2.6 + grow, back = tip * 1.1; context.beginPath(); context.moveTo(b.x + ux * grow, b.y + uy * grow); context.lineTo(b.x - ux * back - uy * tip * .8, b.y - uy * back + ux * tip * .8); context.lineTo(b.x - ux * back + uy * tip * .8, b.y - uy * back - ux * tip * .8); context.closePath(); context.fill();
      }
    });
  }

  /** `room` is the part of the stage that no window covers. */
  page(sight: () => SceneSight, room: (bounds: UiRect) => UiRect, writable: boolean): UiElement {
    const { app } = this, redraw = () => app.root.invalidate(), spot = (at: ScenePlace, up: number) => { const bounds = this.#bounds, camera = this.#camera; if (!bounds || !camera) return { x: -999, y: -999 }; const terrain = sight().spaceId === 0 ? this.#terrain() : null, x = (at.tileX + .5) * TILE_SIZE_PIXELS, y = (at.tileY + 1) * TILE_SIZE_PIXELS, lift = terrain ? terrainProjectedDepthAtFoot(terrain, x, y - 2) : 0; return { x: bounds.x + (x - camera.x) * camera.zoom, y: bounds.y + (y - lift - up - camera.y) * camera.zoom }; };
    return ui.studio.stage({ id: 'scene.stage', label: 'The place of the scene', coordinateScale: app.root.scale, layout: { position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 } },
      render: (context, bounds) => {
        this.#bounds = bounds; if (bounds.width < 1 || !app.art || !app.map) return; const now = sight(), free = room(bounds), look = this.#look(now, free), at = this.#middle(look, bounds, free), camera = this.#camera = app.rooms.around(bounds, at, look.zoom), inside = now.spaceId !== 0, terrain = inside ? null : this.#terrain(), view = { viewport: bounds, camera, terrain };
        if (inside) app.rooms.draw(context, bounds, now.spaceId, camera); else { const { document } = app.map.session; app.controller.liveAdapter()?.setMapViewport?.({ spaceId: 0, mapWidthTiles: document.width, mapHeightTiles: document.height, cameraX: camera.x, cameraY: camera.y, zoom: camera.zoom, viewportWidth: bounds.width, viewportHeight: bounds.height }); app.map.drawStill(context, bounds, at, look.zoom); }
        if (now.near) { const { at: spot, tiles } = now.near, ring: MapPoint[] = []; for (let dy = -tiles; dy <= tiles; dy += 1) for (let dx = -tiles; dx <= tiles; dx += 1) if (Math.hypot(dx, dy) <= tiles + .3) ring.push({ tileX: spot.tileX + dx, tileY: spot.tileY + dy }); drawPaintTiles(context, view, ring, 'known', { dash: true }); }
        clipPaintSide(context, bounds, () => {
          context.translate(bounds.x, bounds.y); const { still } = now, stand = [...now.faint.map(figure => ({ figure, faint: true })), ...(still?.figures ?? []).map(figure => ({ figure, faint: false }))].sort((a, b) => a.figure.tileY - b.figure.tileY);
          for (const { figure, faint } of stand) { context.save(); if (faint) context.globalAlpha = .5; this.#figure(context, figure, camera, terrain); context.restore(); }
          context.translate(-bounds.x, -bounds.y); if (still) this.#dusk(context, bounds, still, camera, terrain); context.translate(bounds.x, bounds.y);
          still?.doors.forEach((door, index) => { this.#door(context, door, index, camera, terrain); for (const figure of still.figures) if (figure.tileY > door.tileY - .5 && Math.hypot(figure.tileX - door.tileX, figure.tileY - door.tileY) < 1.5) this.#figure(context, figure, camera, terrain); });
        });
        for (const way of now.ways) this.#way(context, bounds, way, camera, terrain);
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
