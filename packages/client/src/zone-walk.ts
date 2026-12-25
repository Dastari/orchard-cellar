import type { LevelBalance, ZoneContentDefinition } from '@orchard/sim';
import { REGION_DEPTH, REGION_QUIET_MS, REGION_STEPS, type RegionArrival } from './region-walk.js';

/** The quiet word on entering a zone: its name, its levels, and a sign when they are far above one's own. */
export interface ZoneArrival extends RegionArrival { readonly below: string; readonly danger: boolean }

export const zoneLevelsText = ([lowest, highest]: readonly [number, number]): string => lowest === highest ? `Level ${lowest}` : `Levels ${lowest} to ${highest}`;
/** A zone is dangerous when even the least of what lives there is far above. */
export const zoneIsDangerous = (balance: Pick<LevelBalance, 'far'>, levels: readonly [number, number], own: number): boolean => levels[0] - own >= balance.far;

/** Follows one player over the zones, with the same patience as the names of the land: nothing changes for walking along a border. */
export class ZoneWalk {
  #zone: ZoneContentDefinition | null | undefined; #x = NaN; #y = NaN; #steps = 0; #arrival: ZoneArrival | null = null;
  readonly #shown = new Map<string, number>();

  step(zoneAt: (tileX: number, tileY: number) => ZoneContentDefinition | null, tileX: number, tileY: number, now: number, danger: (zone: ZoneContentDefinition) => boolean): ZoneArrival | null {
    if (tileX === this.#x && tileY === this.#y) return this.#arrival;
    const jumped = Math.abs(tileX - this.#x) > 8 || Math.abs(tileY - this.#y) > 8, here = zoneAt(tileX, tileY), before = this.#zone;
    this.#x = tileX; this.#y = tileY;
    if (here?.id === before?.id && before !== undefined) { this.#steps = 0; return this.#arrival; }
    if (before !== undefined && !jumped && ++this.#steps < REGION_STEPS
      && ([[REGION_DEPTH, 0], [-REGION_DEPTH, 0], [0, REGION_DEPTH], [0, -REGION_DEPTH]] as const).some(([dx, dy]) => zoneAt(tileX + dx, tileY + dy)?.id === before?.id)) return this.#arrival;
    this.#zone = here; this.#steps = 0;
    if (here === null) return this.#arrival;
    const last = this.#shown.get(here.id);
    if (last !== undefined && now - last < REGION_QUIET_MS) return this.#arrival;
    this.#shown.set(here.id, now);
    return this.#arrival = { id: here.id, title: here.name, below: zoneLevelsText(here.levels), danger: danger(here), at: now };
  }
}

/** Land and zone share one place on the screen. Entered in the same moment they are one word, otherwise the later one shows. */
export function joinArrivals(land: RegionArrival | null, zone: ZoneArrival | null): RegionArrival | ZoneArrival | null {
  if (land === null || zone === null) return zone ?? land;
  if (Math.abs(land.at - zone.at) > 2_000) return land.at > zone.at ? land : zone;
  return land.title === zone.title ? { ...zone, at: Math.max(land.at, zone.at) } : { ...zone, title: land.title, above: land.above ?? zone.title, at: Math.max(land.at, zone.at) };
}
