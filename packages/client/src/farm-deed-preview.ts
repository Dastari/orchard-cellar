import type { ContentRegistry } from '@orchard/sim';
import { farmLand, FARM_BLOCK, type FarmLand } from '@orchard/sim/farm-land';
import { farmGroundFromChunks, type FarmChunkSource, type FarmGround } from '@orchard/sim/farm-land-chunks';
import { farmKeepsOff } from '@orchard/sim/farm-places';
import { farmHouseTile } from '@orchard/sim/farm-site';
import { farmPlotNotes } from '@orchard/sim/farm-land-notes';
import { FARM_PLOT, farmPlotRefusal, type FarmPlotPlace, type IslandTile } from '@orchard/sim/farm-land-plots';
import { surveyFarmLand, type FarmLandSurvey } from '@orchard/engine/farm-land-picture';
import type { DeedModel } from '@orchard/ui/deed';
import { farmParcelWords, farmPlotWords, farmRefusalWords } from './farm-deed-words.js';

/**
 * What the deed in the hand says: whether a farm can lie under the pointer, and its land as a surveyor draws it. Whether a place is allowed is known at once.
 * The land takes longer to work out, so it follows when the pointer has come to rest.
 */
export const FARM_DEED_REST_MS = 140;
const KEPT = 24;

export interface FarmDeedAim { readonly plot: FarmPlotPlace; readonly allowed: boolean; readonly deed: DeedModel }
export interface FarmDeedWorld {
  readonly source: FarmChunkSource;
  /** Doors and ferries that only the world knows of, beside what stands on the map. */
  readonly doors: readonly IslandTile[];
  readonly taken: readonly FarmPlotPlace[];
  /** What the deed costs, in gold. */
  readonly gold: number;
  /** The name of the region a tile lies in, or null. */
  readonly region?: (tileX: number, tileY: number) => string | null;
}
interface Entry { readonly aim: FarmDeedAim; readonly ground: FarmGround; readonly since: number; full: FarmDeedAim | null }

/** The plot that lies round the tile the player points at. */
export const farmPlotRound = (tileX: number, tileY: number): FarmPlotPlace => ({ tileX: tileX - (FARM_PLOT >> 1), tileY: tileY - (FARM_PLOT >> 1) });
/** Draws a size of the survey when it is asked for, once. */
export function farmSurveys(land: FarmLand, plot: FarmPlotPlace): (side: number) => FarmLandSurvey {
  const drawn = new Map<number, FarmLandSurvey>();
  return side => {
    let survey = drawn.get(side);
    if (survey === undefined) drawn.set(side, survey = surveyFarmLand(land, plot, side / (FARM_PLOT * FARM_BLOCK)));
    return survey;
  };
}

export class FarmDeedPreview {
  readonly #entries = new Map<string, Entry>();
  #world = '';

  /** Null while a piece of the map round the place is still on its way. Called once a frame while a deed is held. */
  at(tileX: number, tileY: number, world: FarmDeedWorld, now: number): FarmDeedAim | null {
    const stamp = `${world.source.manifest.sourceHash}|${world.gold}|${world.taken.map(plot => `${plot.tileX},${plot.tileY}`).join(';')}`;
    if (stamp !== this.#world) { this.#world = stamp; this.#entries.clear(); }
    const plot = farmPlotRound(tileX, tileY), key = `${plot.tileX},${plot.tileY}`;
    let entry = this.#entries.get(key);
    if (entry === undefined) {
      const ground = farmGroundFromChunks(world.source, plot);
      if (ground === null) return null;
      const refusal = farmPlotRefusal(ground, plot, [...ground.places, ...world.doors], world.taken), allowed = refusal === null;
      entry = { ground, since: now, full: null, aim: { plot, allowed, deed: { place: farmParcelWords(plot, world.region?.(tileX, tileY) ?? null), price: String(world.gold), owner: '', survey: null,
        state: allowed ? 'open' : 'refused', lines: [allowed ? 'The surveyor looks at the land.' : farmRefusalWords(refusal)], brief: [allowed ? 'Looking at the land' : farmRefusalWords(refusal, true)] } } };
      this.#entries.set(key, entry);
      if (this.#entries.size > KEPT) this.#entries.delete(this.#entries.keys().next().value!);
      return entry.aim;
    }
    if (entry.full === null && now - entry.since >= FARM_DEED_REST_MS) {
      const { aim } = entry, land = farmLand(entry.ground, plot.tileX * FARM_BLOCK - 1, plot.tileY * FARM_BLOCK - 1, FARM_PLOT * FARM_BLOCK + 2, FARM_PLOT * FARM_BLOCK + 2);
      const survey = farmSurveys(land, plot);
      // The world asks the same before it founds a farm.
      entry.full = aim.allowed && farmHouseTile(entry.ground, land, plot) === null
        ? { ...aim, allowed: false, deed: { ...aim.deed, state: 'refused', lines: [farmRefusalWords('no_house')], brief: [farmRefusalWords('no_house', true)], survey } }
        : { ...aim, deed: { ...aim.deed, ...(aim.allowed ? farmPlotWords(farmPlotNotes(land, plot, entry.ground)) : {}), survey } };
    }
    return entry.full ?? entry.aim;
  }
}

/** Doors and other farms as the client knows them. A farm of today counts as the plot round its tent. */
export function farmDeedWorld(source: FarmChunkSource, registry: ContentRegistry, portals: Parameters<typeof farmKeepsOff>[1],
  homesteads: Iterable<{ readonly overworldTileX: number; readonly overworldTileY: number }>, gold: number, region?: FarmDeedWorld['region']): FarmDeedWorld {
  return {
    source, gold, ...(region === undefined ? {} : { region }), taken: [...homesteads].map(home => farmPlotRound(home.overworldTileX, home.overworldTileY)),
    doors: farmKeepsOff(registry, portals),
  };
}

const TILE = 16;
/** The line round the plot. Each piece lies on the ground of its own tile, and a side that climbs a cliff goes on over the rock. */
export function drawFarmPlot(context: CanvasRenderingContext2D, { plot, allowed }: Pick<FarmDeedAim, 'plot' | 'allowed'>, projection: (tileX: number, tileY: number) => number, cameraX: number, cameraY: number, scale: number, allowedColour = '#fff3c4'): void {
  const at = (tileX: number, tileY: number): readonly [number, number] => [Math.round((tileX * TILE - cameraX) * scale), Math.round((tileY * TILE - projection(tileX, tileY) - cameraY) * scale)];
  const size = Math.round(TILE * scale), thick = Math.max(1, Math.round(scale));
  context.save();
  for (const [colour, width] of [['rgba(20, 14, 22, 0.55)', thick * 3], [allowed ? allowedColour : '#ff6b5a', thick]] as const) {
    context.fillStyle = colour;
    const inset = (thick * 3 - width) / 2;
    const last = FARM_PLOT - 1;
    for (let n = 0; n < FARM_PLOT; n += 1) {
      for (const [row, down] of [[0, inset], [last, size - width - inset]] as const) {
        const [x, y] = at(plot.tileX + n, plot.tileY + row);
        const from = n === 0 ? inset : 0, to = n === last ? size - inset : size;
        context.fillRect(x + from, y + down, to - from, width);
        if (n === last) continue;
        const next = at(plot.tileX + n + 1, plot.tileY + row)[1];
        if (next !== y) context.fillRect(x + size - (width >> 1), Math.min(y, next) + down, width, Math.abs(next - y) + width);
      }
      for (const [column, along] of [[0, inset], [last, size - width - inset]] as const) {
        const [x, y] = at(plot.tileX + column, plot.tileY + n), from = n === 0 ? y + inset : y, to = n === last ? y + size - inset : at(plot.tileX + column, plot.tileY + n + 1)[1];
        if (to > from) context.fillRect(x + along, from, width, to - from);
      }
    }
  }
  context.restore();
}
