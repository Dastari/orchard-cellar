import data from './sea-streams.json' with { type: 'json' };
import { headingBetween, headingOf, wrapHeading, type StreamWind } from './sailing.js';
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';

/**
 * Wind streams (wiki Roadmap/Oceans, Decisions/Vision-D3): fixed roads on the open sea where the wind always blows the same way, whatever the weather. A
 * ship that goes with one gains speed (sailing.ts). Rowing boats and engines do not care. World and client ask for each step of a ship, so what comes out
 * is a whole number, and only sums, products, quotients and roots go in, which are the same everywhere.
 */
export interface SeaStreamData {
  readonly id: string; readonly name: string;
  /** Tiles from the middle to the edge. */ readonly halfWidth: number;
  /** Map tiles, in the order the wind blows. */ readonly line: readonly (readonly [x: number, y: number])[];
}
interface Leg { readonly x: number; readonly y: number; readonly wayX: number; readonly wayY: number; readonly long: number; readonly heading: number }
export interface SeaStream extends SeaStreamData {
  readonly legs: readonly Leg[];
  /** Fixed units: beyond this box there is nothing of the stream. */ readonly left: number; readonly top: number; readonly right: number; readonly bottom: number;
}
/** Over so many tiles at its edge a stream fades in, and over so many a bend is spread. */
const FADE = 4, BEND = 6, FULL = 1_000;

export function buildSeaStreams(streams: readonly SeaStreamData[]): readonly SeaStream[] {
  return streams.map(stream => {
    const { id, halfWidth, line } = stream, points = line.map(([x, y]) => [Math.round(x * TILE_SIZE_FIXED), Math.round(y * TILE_SIZE_FIXED)] as const);
    const legs = points.slice(1).map(([x, y], at): Leg => {
      const [fromX, fromY] = points[at]!, wayX = x - fromX, wayY = y - fromY;
      return { x: fromX, y: fromY, wayX, wayY, long: wayX * wayX + wayY * wayY, heading: headingOf(wayX, wayY) };
    });
    if (legs.length === 0 || legs.some(({ long }) => !(long > 0)) || !(halfWidth > FADE)) throw new Error(`sea_stream_invalid:${id}`);
    const xs = points.map(([x]) => x), ys = points.map(([, y]) => y), reach = halfWidth * TILE_SIZE_FIXED;
    return Object.freeze({ ...stream, legs, left: Math.min(...xs) - reach, top: Math.min(...ys) - reach, right: Math.max(...xs) + reach, bottom: Math.max(...ys) + reach });
  });
}
/** The streams round the home island. */
export const LIVE_ISLAND_STREAMS: readonly SeaStream[] = buildSeaStreams(data as unknown as readonly SeaStreamData[]);

export interface StreamHere extends StreamWind { readonly stream: SeaStream }

/** The stream at a place in fixed units, or null. */
export function streamAt(streams: readonly SeaStream[], { x, y }: Vec2Fixed): StreamHere | null {
  let best: StreamHere | null = null;
  for (const stream of streams) {
    if (x <= stream.left || x >= stream.right || y <= stream.top || y >= stream.bottom) continue;
    const { legs } = stream, ways = legs.map(leg => {
      const along = Math.max(0, Math.min(leg.long, (x - leg.x) * leg.wayX + (y - leg.y) * leg.wayY)) / leg.long, dx = x - leg.x - leg.wayX * along, dy = y - leg.y - leg.wayY * along;
      return Math.sqrt(dx * dx + dy * dy);
    });
    let near = 0;
    ways.forEach((way, at) => { if (way < ways[near]!) near = at; });
    const part = Math.min(FULL, Math.trunc((stream.halfWidth * TILE_SIZE_FIXED - ways[near]!) * FULL / (FADE * TILE_SIZE_FIXED)));
    if (part <= (best?.part ?? 0)) continue;
    // In a bend the nearer neighbour pulls the heading over, halfway where both are equally far, so that it turns without a jump.
    const { heading } = legs[near]!, before = ways[near - 1] ?? Infinity, after = ways[near + 1] ?? Infinity, other = before < after ? near - 1 : near + 1;
    const pull = Math.max(0, FULL - Math.trunc((Math.min(before, after) - ways[near]!) * FULL / (BEND * TILE_SIZE_FIXED)));
    best = { stream, part, heading: pull === 0 ? heading : wrapHeading(heading + Math.trunc(headingBetween(heading, legs[other]!.heading) * pull / (2 * FULL))) };
  }
  return best;
}
/** For `SailingWeather.streams` on the home island. */
export const liveIslandStreams = (place: Vec2Fixed): StreamWind | null => streamAt(LIVE_ISLAND_STREAMS, place);
