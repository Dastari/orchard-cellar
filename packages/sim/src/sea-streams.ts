import { STREAM_FADE, type SeaBeaconData, type SeaBuoyData, type SeaContentDefinition, type SeaGroundData, type SeaLairData, type SeaPoint, type SeaStreamData, type SeaSwellData } from './content/sea-definition.js';
import { headingBetween, headingOf, windHeading, wrapHeading, type SailingWeather, type StreamWind } from './sailing.js';
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';
import { rainForWeatherMode, windVectorForMode, type WeatherMode, type WindDirectionMode } from './weather.js';

/**
 * Wind streams (wiki Roadmap/Oceans, Decisions/Vision-D3): fixed roads on the open sea where the wind always blows the same way, whatever the weather. A
 * ship that goes with one gains speed (sailing.ts). Rowing boats and engines do not care. High waves (`swells`) lie on the sea in the same way. All of it is
 * content (`sea:`). World and client ask for each step of a ship, so what comes out is a whole number, and only sums, products, quotients and roots go in,
 * which are the same everywhere.
 */
interface Leg { readonly x: number; readonly y: number; readonly wayX: number; readonly wayY: number; readonly long: number; readonly heading: number }
interface Road { readonly legs: readonly Leg[]; /** Fixed units: beyond this box there is nothing of it. */ readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface SeaStream extends SeaStreamData, Road {}
export interface SeaSwell extends SeaSwellData, Road {}
/** Over so many tiles a bend is spread. */
const BEND = 6, FULL = 1_000;

function road(id: string, halfWidth: number, line: readonly SeaPoint[]): Road {
  const points = line.map(([x, y]) => [Math.round(x * TILE_SIZE_FIXED), Math.round(y * TILE_SIZE_FIXED)] as const);
  const legs = points.slice(1).map(([x, y], at): Leg => {
    const [fromX, fromY] = points[at]!, wayX = x - fromX, wayY = y - fromY;
    return { x: fromX, y: fromY, wayX, wayY, long: wayX * wayX + wayY * wayY, heading: headingOf(wayX, wayY) };
  });
  if (legs.length === 0 || legs.some(({ long }) => !(long > 0))) throw new Error(`sea_line_invalid:${id}`);
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y), reach = halfWidth * TILE_SIZE_FIXED;
  return { legs, left: Math.min(...xs) - reach, top: Math.min(...ys) - reach, right: Math.max(...xs) + reach, bottom: Math.max(...ys) + reach };
}
const beyond = ({ left, top, right, bottom }: Road, { x, y }: Vec2Fixed): boolean => x <= left || x >= right || y <= top || y >= bottom;
/** How far a place is from each leg, in fixed units. */
const waysTo = ({ legs }: Road, { x, y }: Vec2Fixed): readonly number[] => legs.map(leg => {
  const along = Math.max(0, Math.min(leg.long, (x - leg.x) * leg.wayX + (y - leg.y) * leg.wayY)) / leg.long, dx = x - leg.x - leg.wayX * along, dy = y - leg.y - leg.wayY * along;
  return Math.sqrt(dx * dx + dy * dy);
});
const inside = (halfWidth: number, fade: number, way: number): number => Math.min(FULL, Math.trunc((halfWidth * TILE_SIZE_FIXED - way) * FULL / (fade * TILE_SIZE_FIXED)));

export function buildSeaStreams(streams: readonly SeaStreamData[]): readonly SeaStream[] {
  return streams.map(stream => {
    if (!(stream.halfWidth > STREAM_FADE)) throw new Error(`sea_stream_invalid:${stream.id}`);
    return Object.freeze({ ...stream, ...road(stream.id, stream.halfWidth, stream.line) });
  });
}

export interface StreamHere extends StreamWind { readonly stream: SeaStream }

/** The stream at a place in fixed units, or null. */
export function streamAt(streams: readonly SeaStream[], place: Vec2Fixed): StreamHere | null {
  let best: StreamHere | null = null;
  for (const stream of streams) {
    if (beyond(stream, place)) continue;
    const { legs } = stream, ways = waysTo(stream, place);
    let near = 0;
    ways.forEach((way, at) => { if (way < ways[near]!) near = at; });
    const part = inside(stream.halfWidth, STREAM_FADE, ways[near]!);
    if (part <= (best?.part ?? 0)) continue;
    // In a bend the nearer neighbour pulls the heading over, halfway where both are equally far, so that it turns without a jump.
    const { heading } = legs[near]!, before = ways[near - 1] ?? Infinity, after = ways[near + 1] ?? Infinity, other = before < after ? near - 1 : near + 1;
    const pull = Math.max(0, FULL - Math.trunc((Math.min(before, after) - ways[near]!) * FULL / (BEND * TILE_SIZE_FIXED)));
    best = { stream, part, gain: stream.gain, heading: pull === 0 ? heading : wrapHeading(heading + Math.trunc(headingBetween(heading, legs[other]!.heading) * pull / (2 * FULL))) };
  }
  return best;
}

/** One sea, ready to be asked. Only what is open is in it. */
export interface Sea {
  readonly name: string; readonly streams: readonly SeaStream[]; readonly swells: readonly SeaSwell[]; readonly grounds: readonly SeaGroundData[]; readonly buoys: readonly SeaBuoyData[]; readonly beacons: readonly SeaBeaconData[]; readonly lairs: readonly SeaLairData[];
  readonly streamAt: (place: Vec2Fixed) => StreamHere | null;
  /** Thousandths of the highest waves at a place, on a dry day or in rain and wind. */ readonly swellAt: (place: Vec2Fixed, foul: boolean) => number;
}
export function buildSea({ name, streams, swells, grounds = [], buoys = [], beacons = [], lairs = [] }: Pick<SeaContentDefinition, 'name' | 'streams' | 'swells'> & Partial<Pick<SeaContentDefinition, 'grounds' | 'buoys' | 'beacons' | 'lairs'>>): Sea {
  const roads = buildSeaStreams(streams.filter(({ open }) => open)), waves = swells.filter(({ open }) => open).map(swell => Object.freeze({ ...swell, ...road(swell.id, swell.halfWidth, swell.line) }));
  return Object.freeze({
    name, streams: roads, swells: waves, grounds, buoys, beacons, lairs: lairs.filter(({ open }) => open), streamAt: (place: Vec2Fixed) => roads.length === 0 ? null : streamAt(roads, place),
    swellAt: (place: Vec2Fixed, foul: boolean) => {
      let most = 0;
      for (const swell of waves) if (!beyond(swell, place)) most = Math.max(most, Math.trunc(Math.max(0, inside(swell.halfWidth, swell.fade, Math.min(...waysTo(swell, place)))) * (foul ? swell.foul : swell.fair) / FULL));
      return most;
    },
  });
}

/** What of the content this module needs. */
export interface SeaContent { readonly seas?: ReadonlyMap<string, SeaContentDefinition>; readonly spaces: ReadonlyMap<string, { readonly spaceId: number }> }
const built = new WeakMap<object, Map<number, Sea | null>>();
/** The sea of a space, or null. Built once for each set of content. */
export function seaOf(content: SeaContent, spaceId: number): Sea | null {
  const { seas } = content;
  if (seas === undefined) return null;
  let known = built.get(seas);
  if (known === undefined) built.set(seas, known = new Map());
  let sea = known.get(spaceId);
  if (sea === undefined) {
    const row = [...seas.values()].find(({ space, retired }) => retired !== true && content.spaces.get(space)?.spaceId === spaceId);
    known.set(spaceId, sea = row === undefined ? null : buildSea(row));
  }
  return sea;
}

/** Whether the fish are at this ground now. */
export const groundOpen = ({ seasons, from, until }: Pick<SeaGroundData, 'seasons' | 'from' | 'until'>, { season, hour }: { readonly season: string; readonly hour: number }): boolean =>
  (seasons as readonly string[]).includes(season) && (from < until ? hour >= from && hour < until : hour >= from || hour < until);
/** The creature that hunts at a place in fixed units and at this hour, or null. */
export const lairAt = (sea: Pick<Sea, 'lairs'> | null, { x, y }: Vec2Fixed, hour: number, more = 0): SeaLairData | null =>
  sea?.lairs.find(({ at, radius, from, until }) => ((at[0] + .5) * TILE_SIZE_FIXED - x) ** 2 + ((at[1] + .5) * TILE_SIZE_FIXED - y) ** 2 < ((radius + more) * TILE_SIZE_FIXED) ** 2 && (from < until ? hour >= from && hour < until : hour >= from || hour < until)) ?? null;
/** The ground with fish in it at a place in fixed units, or null. */
export const groundAt = (sea: Pick<Sea, 'grounds'> | null, { x, y }: Vec2Fixed, now: { readonly season: string; readonly hour: number }): SeaGroundData | null =>
  sea?.grounds.find(ground => ((ground.at[0] + .5) * TILE_SIZE_FIXED - x) ** 2 + ((ground.at[1] + .5) * TILE_SIZE_FIXED - y) ** 2 < (ground.radius * TILE_SIZE_FIXED) ** 2 && groundOpen(ground, now)) ?? null;

/** Rain and storm raise the waves. */
export const foulWeather = (mode: WeatherMode, calendarTick: bigint, dayMinutes?: number): boolean => mode === 'wind' || rainForWeatherMode(mode, calendarTick, dayMinutes);
/** All that the sea and the sky do to a ship. The world and the prediction both ask here, by the calendar, which also moves the clouds and the waves one sees. */
export function sailingWeather(sea: Sea | null, mode: WeatherMode, direction: WindDirectionMode, calendarTick: bigint, { legs, trim }: { readonly legs: number; readonly trim: number }, dayMinutes?: number): SailingWeather {
  const wind = windHeading(windVectorForMode(direction, calendarTick, dayMinutes));
  if (sea === null) return { wind, legs, trim };
  const foul = foulWeather(mode, calendarTick, dayMinutes);
  return { wind, legs, trim, ...(sea.streams.length === 0 ? {} : { streams: sea.streamAt }), ...(sea.swells.length === 0 ? {} : { swell: place => sea.swellAt(place, foul) }) };
}
