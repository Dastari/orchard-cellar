import { mapRegionAt, type MapRegion } from '@orchard/sim';

/** So many tiles away from the border one has really arrived. */
export const REGION_DEPTH = 3;
/** Narrow land has no such depth: after so many tiles in it one has arrived too. */
export const REGION_STEPS = 10;
/** A name that has just been shown does not come again. */
export const REGION_QUIET_MS = 60_000;

/** A name to show: the land one has walked into, and above it what it belongs to. */
export interface RegionArrival { readonly id: string; readonly title: string; readonly above?: string; readonly at: number }
export interface RegionHere { /** What the place is called on the screen; nothing while the map has no names. */ readonly title?: string; readonly arrival: RegionArrival | null }

interface Land { readonly region: MapRegion | null; readonly place: MapRegion | null }

/** Follows one player over the named land. A border is crossed when one stands well behind it, so walking along it changes nothing. */
export class RegionWalk {
  #regions: readonly MapRegion[] | null = null; #land: Land | null = null; #x = NaN; #y = NaN; #steps = 0; #title: string | undefined; #arrival: RegionArrival | null = null;
  readonly #shown = new Map<string, number>();

  /** `water`: whether the tile is open water. Cheap between two tiles, so it may be asked in every frame. */
  step(regions: readonly MapRegion[], tileX: number, tileY: number, water: () => boolean, now: number): RegionHere {
    if (regions.length === 0) { this.#regions = null; this.#land = null; this.#title = undefined; this.#arrival = null; return { arrival: null }; }
    const painted = regions !== this.#regions; if (painted || tileX !== this.#x || tileY !== this.#y) this.#walk(regions, tileX, tileY, water, now, painted);
    return { ...(this.#title === undefined ? {} : { title: this.#title }), arrival: this.#arrival };
  }

  #walk(regions: readonly MapRegion[], tileX: number, tileY: number, water: () => boolean, now: number, painted: boolean): void {
    const at = (x: number, y: number): Land => ({ region: mapRegionAt(regions, x, y, 'region'), place: mapRegionAt(regions, x, y, 'place') });
    // Somebody who arrives by ship, stone or door is there at once.
    const old = this.#land, jumped = Math.abs(tileX - this.#x) > 8 || Math.abs(tileY - this.#y) > 8, land = at(tileX, tileY); this.#regions = regions; this.#x = tileX; this.#y = tileY;
    if (old === null) { this.#settle(regions, land, water); return; }
    const same = land.region?.id === old.region?.id && land.place?.id === old.place?.id;
    if (same) { this.#steps = 0; if (painted) this.#settle(regions, land, water); return; }
    if (!jumped && !painted && ++this.#steps < REGION_STEPS) {
      // The side one came from is still near: the region for a region, the place for a place.
      const left = land.region?.id !== old.region?.id ? (near: Land) => near.region?.id === old.region?.id : (near: Land) => near.place?.id === old.place?.id;
      for (const [dx, dy] of [[REGION_DEPTH, 0], [-REGION_DEPTH, 0], [0, REGION_DEPTH], [0, -REGION_DEPTH]] as const) if (left(at(tileX + dx, tileY + dy))) return;
    }
    this.#settle(regions, land, water); if (painted && !jumped) return;
    const entered = land.place !== null && land.place.id !== old.place?.id ? land.place : land.region !== null && land.region.id !== old.region?.id ? land.region : null; if (entered === null) return;
    const last = this.#shown.get(entered.id); if (last !== undefined && now - last < REGION_QUIET_MS) return;
    this.#shown.set(entered.id, now); if (land.region !== null) this.#shown.set(land.region.id, now);
    const above = regions.find(({ id }) => id === entered.parentId)?.name; this.#arrival = { id: entered.id, title: entered.name, at: now, ...(above ? { above } : {}) };
  }
  #settle(regions: readonly MapRegion[], land: Land, water: () => boolean): void {
    this.#regions = regions; this.#land = land; this.#steps = 0; this.#title = land.place?.name ?? land.region?.name ?? (water() ? 'The sea' : 'Unnamed land');
  }
}
