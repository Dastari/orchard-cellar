import { terrainIndexAt, terrainProjectedDepthAtFoot, terrainProjectedDepthForElevation } from '@orchard/engine';
import { TILE_SIZE_PIXELS, type MapPoint } from '@orchard/sim';
import { ui, type UiElement, type UiPoint, type UiRect, type UiStyle } from '@orchard/ui/studio';
import { clipPaintSide, drawPaintTiles } from '../map/paint-overlays.js';
import type { StudioFrameApp } from './app.js';
import type { Person } from './people-session.js';
import { drawPersonStanding, FEET, type PersonStanding, type RoomCamera } from './room-picture.js';

/** What the board on the right of the page covers. */
const BOARD = 212;
interface Look { at: MapPoint; zoom: number }
/** The place where somebody stands, as large as the page allows: the main island as it is, or the room as it is in the game. Pressing puts the
 * person there, holding them carries them, holding anything else moves the view, and the wheel goes nearer. */
export class PeopleStage {
  #looks = new Map<string, Look>(); #bounds: UiRect | null = null; #held: { readonly from: UiPoint; readonly look: Look; readonly person: boolean; went: boolean } | null = null; #hover: MapPoint | null = null;
  constructor(readonly app: StudioFrameApp, readonly put: (tile: MapPoint) => void) {}
  /** Forgets where it looked, so the next picture has the person in the middle. */
  reset(): void { this.#looks.clear(); }

  #terrain() { const session = this.app.map?.session; return session === undefined ? null : session.renderer.inspectionTerrain(session.model.terrainIdentity()); }
  #look(person: Person, bounds: UiRect): Look {
    const { home } = person, key = `${person.id} ${home.spaceId}`, known = this.#looks.get(key); if (known) return known;
    const board = BOARD * this.app.root.scale, { rooms } = this.app, whole = home.spaceId === 0 ? null : rooms.whole(home.spaceId, { ...bounds, width: Math.max(1, bounds.width - board) }, 6), size = rooms.bounds(home.spaceId), step = (whole?.zoom ?? 1) * TILE_SIZE_PIXELS;
    // The room stands in the middle, and moves aside only as far as the board would cover it.
    const aside = size ? Math.max(0, Math.min(board / 2, (size.right - size.left) / 2 * step - (bounds.width / 2 - board))) / step : 0;
    const made = whole ? { zoom: whole.zoom, at: { tileX: (whole.x + Math.max(1, bounds.width - board) / 2 / whole.zoom) / TILE_SIZE_PIXELS + aside, tileY: (whole.y + bounds.height / 2 / whole.zoom) / TILE_SIZE_PIXELS } } : { at: { tileX: home.tileX + .5, tileY: home.tileY + .5 }, zoom: 3 };
    // A room whose content is still on its way is looked at again.
    if (whole || home.spaceId === 0) this.#looks.set(key, made); return made;
  }
  #camera(look: Look, bounds: UiRect): RoomCamera { return this.app.rooms.around(bounds, look.at, look.zoom); }
  /** The tile under a point, on the height it lies. */
  #tile(person: Person, point: UiPoint): MapPoint | null {
    const bounds = this.#bounds; if (!bounds) return null; const camera = this.#camera(this.#look(person, bounds), bounds), x = (point.x - bounds.x) / camera.zoom + camera.x, y = (point.y - bounds.y) / camera.zoom + camera.y, tileX = Math.floor(x / TILE_SIZE_PIXELS), flat = { tileX, tileY: Math.floor(y / TILE_SIZE_PIXELS) }, terrain = person.home.spaceId === 0 ? this.#terrain() : null;
    if (!terrain) return flat;
    // High ground is drawn farther up than it lies, and covers what is behind it.
    for (let down = 12; down >= 0; down--) { const tileY = flat.tileY + down, index = terrainIndexAt(terrain, tileX, tileY); if (index < 0 || index >= terrain.elevations.length) continue; if (Math.floor((y + terrainProjectedDepthForElevation(terrain, terrain.elevations[index]!)) / TILE_SIZE_PIXELS) === tileY) return { tileX, tileY }; }
    return flat;
  }
  /** Whether the ground of the island, or a thing on it, keeps people away. */
  blocked(tile: MapPoint): boolean { const terrain = this.#terrain(); return (terrain !== null && Boolean(terrain.blocked[terrainIndexAt(terrain, tile.tileX, tile.tileY)])) || this.app.map?.session.thingUnder(tile) !== null; }

  /** The island or a room around somebody, with everybody who belongs there. */
  draw(context: CanvasRenderingContext2D, bounds: UiRect, person: Person, look: { readonly at: MapPoint; readonly zoom: number }, others: readonly PersonStanding[], ghost: MapPoint | null, still = false): void {
    const { app } = this, map = app.map!, camera = this.#camera({ ...look }, bounds), { home, facing } = person, me: PersonStanding = { person, facing, at: ghost ?? home, key: person.id }, inside = home.spaceId !== 0, terrain = inside ? null : this.#terrain(), marks = { viewport: bounds, camera, terrain };
    if (inside) app.rooms.draw(context, bounds, home.spaceId, camera, [...others, me]);
    else {
      const { document } = map.session; app.controller.liveAdapter()?.setMapViewport?.({ spaceId: 0, mapWidthTiles: document.width, mapHeightTiles: document.height, cameraX: camera.x, cameraY: camera.y, zoom: camera.zoom, viewportWidth: bounds.width, viewportHeight: bounds.height });
      map.drawStill(context, bounds, look.at, look.zoom, person.runtimeId);
      const x = (me.at.tileX + .5) * TILE_SIZE_PIXELS, y = me.at.tileY * TILE_SIZE_PIXELS + FEET, lift = terrain ? terrainProjectedDepthAtFoot(terrain, x, y) : 0;
      clipPaintSide(context, bounds, () => { context.translate(bounds.x, bounds.y - lift * camera.zoom); drawPersonStanding(context, name => app.pictures.asset(name), me, camera); });
    }
    if (still) return; if (this.#hover && !this.#held) drawPaintTiles(context, marks, [this.#hover], 'hand', { dash: true });
    drawPaintTiles(context, marks, [me.at], 'hand');
  }
  /** The place as a picture that is only looked at. */
  still(person: Person, others: readonly PersonStanding[], layout: UiStyle): UiElement {
    const { app } = this, nothing = () => undefined; return ui.studio.stage({ id: 'people.still', label: `Where ${person.displayName} stands`, coordinateScale: app.root.scale, layout, hand: { press: () => false, drag: nothing, release: nothing, cancel: nothing }, render: (context, bounds) => { if (app.art) this.draw(context, bounds, person, { at: { tileX: person.home.tileX + .5, tileY: person.home.tileY }, zoom: Math.max(2, Math.floor(bounds.height / 90)) }, others, null, true); } });
  }
  /** `others`: who else belongs into the room. Null for `person`'s hand: it can only be looked at. */
  page(person: Person, others: readonly PersonStanding[], writable: boolean, layout?: UiStyle): UiElement {
    const { app } = this, redraw = () => app.root.invalidate();
    return ui.studio.stage({ id: 'people.stage', label: `Where ${person.displayName} stands`, coordinateScale: app.root.scale, ...(layout ? { layout } : {}),
      render: (context, bounds) => { this.#bounds = bounds; if (bounds.width < 1 || !app.art) return; this.draw(context, bounds, person, this.#look(person, bounds), others, this.#held?.person && this.#held.went ? this.#hover : null); },
      hand: {
        press: (point, keys) => { const bounds = this.#bounds; if (!bounds || keys.button > 1) return false; const tile = this.#tile(person, point), { home } = person, mine = writable && keys.button === 0 && tile !== null && tile.tileX === home.tileX && (tile.tileY === home.tileY || tile.tileY === home.tileY - 1); this.#held = { from: point, look: { ...this.#look(person, bounds) }, person: mine, went: false }; return true; },
        drag: point => { const held = this.#held, bounds = this.#bounds; if (!held || !bounds) return; if (!held.went && Math.hypot(point.x - held.from.x, point.y - held.from.y) < 8) return; held.went = true;
          if (held.person) this.#hover = this.#tile(person, point); else { const look = this.#look(person, bounds), step = held.look.zoom * TILE_SIZE_PIXELS; look.at = { tileX: held.look.at.tileX - (point.x - held.from.x) / step, tileY: held.look.at.tileY - (point.y - held.from.y) / step }; } redraw(); },
        release: point => { const held = this.#held; this.#held = null; if (!held) return; const tile = this.#tile(person, point); if (writable && tile && held.person === held.went) this.put(tile); redraw(); },
        cancel: () => { const held = this.#held, bounds = this.#bounds; if (held && bounds && !held.person) Object.assign(this.#look(person, bounds), held.look); this.#held = null; redraw(); },
        hover: point => { const tile = point === null ? null : this.#tile(person, point); if (tile?.tileX === this.#hover?.tileX && tile?.tileY === this.#hover?.tileY) return; this.#hover = tile; redraw(); },
        wheel: (point, deltaY) => { const bounds = this.#bounds; if (!bounds) return; const look = this.#look(person, bounds), zoom = Math.max(1, Math.min(8, look.zoom + (deltaY > 0 ? -1 : 1))); if (zoom === look.zoom) return;
          // What is under the pointer stays under it.
          const x = (point.x - bounds.x - bounds.width / 2) / TILE_SIZE_PIXELS, y = (point.y - bounds.y - bounds.height / 2) / TILE_SIZE_PIXELS; look.at = { tileX: look.at.tileX + x / look.zoom - x / zoom, tileY: look.at.tileY + y / look.zoom - y / zoom }; look.zoom = zoom; redraw(); },
      } });
  }
}
