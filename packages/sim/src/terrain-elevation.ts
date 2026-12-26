export const TERRAIN_TRANSITION_KINDS = ['slope', 'stairs', 'ladder', 'rope'] as const;
export type TerrainTransitionKind = typeof TERRAIN_TRANSITION_KINDS[number];

export const TERRAIN_TRANSITION_DIRECTIONS = ['up', 'right', 'down', 'left'] as const;
export type TerrainTransitionDirection = typeof TERRAIN_TRANSITION_DIRECTIONS[number];

/** Shared supported authoring range. Generators may intentionally use a
 * smaller band, but every compiler/editor path accepts this signed range.
 * Fifteen steps up is a mountain of sixteen levels, which the wall painter takes. */
export const TERRAIN_ELEVATION_LIMIT = 15;

/** Every level a map may have, from the deepest pit to the highest summit. A
 * view can show them all at once, so nothing that draws a level may allow fewer. */
export const TERRAIN_LEVEL_COUNT = TERRAIN_ELEVATION_LIMIT * 2 + 1;

/** How many steps one sheer wall may take between two tiles side by side (wiki: Decisions/World-D2). One or two is an ordinary hill, three to
 * five a real barrier, and anything above that a rare showpiece. The rules, the painter and the checks carry walls up to the highest. */
export const TERRAIN_WALL_STEPS = { barrier: 5, highest: 8 } as const;

/** A wide multi-course crossing. The compiler expands this compact source
 * record into ordinary single-contour transitions consumed by movement. */
export interface StairRun {
  readonly x: number;
  readonly y: number;
  readonly direction: TerrainTransitionDirection;
  readonly fromLevel: number;
  readonly toLevel: number;
  /** Defaults to two for documents authored before wide ramp banks. */
  readonly width?: number;
}

/** Natural ways up. Everybody walks on them as on built stairs; they only look different and may stand in other places.
 * ramp: worn into the edge of a cliff, straight up its front, also over several steps at once; it cuts a notch into the hill.
 * trail: runs along a wall and rises one step at a time, spread over `long` level tiles, half of them before the step and half behind it. */
export const TERRAIN_WAY_LOOKS = {
  ramp: { directions: ['up'], narrowest: 1, widest: 2, highest: 4 },
  trail: { directions: ['left', 'right'], narrowest: 2, widest: 6, highest: 1 },
} as const satisfies Readonly<Record<string, { readonly directions: readonly TerrainTransitionDirection[];
  readonly narrowest: number; readonly widest: number; readonly highest: number }>>;
export type TerrainWayLook = keyof typeof TERRAIN_WAY_LOOKS;
export const TRAIL_LONG = 4, TRAIL_LONGS: readonly number[] = [2, 4, 6];

/** Semantic connection across exactly one integer contour. Tilesets choose
 * its art; movement and editor tooling consume these endpoints directly. */
export interface TerrainTransition {
  readonly contourLevel: number;
  readonly kind: TerrainTransitionKind;
  readonly direction: TerrainTransitionDirection;
  readonly lowerTileX: number;
  readonly lowerTileY: number;
  readonly upperTileX: number;
  readonly upperTileY: number;
  /** A natural way up; without it these are built stairs. Only on a slope. */
  readonly look?: TerrainWayLook;
  /** Trails only: tiles over which the step rises, TRAIL_LONG if left out. */
  readonly long?: number;
  /** What an owner built this stair of on their farm. Such a stair may be one tile wide and may run sideways. */
  readonly made?: 'wood' | 'stone';
}

export interface TerrainTransitionLane {
  readonly transition: TerrainTransition;
  readonly endpoint: 'lower' | 'upper';
  readonly laneIndex: number;
  readonly width: number;
  readonly position: 'left' | 'middle' | 'right';
}

const TRANSITION_DIRECTION_DELTA: Readonly<Record<
  TerrainTransitionDirection,
  readonly [deltaX: number, deltaY: number]
>> = {
  up: [0, -1],
  right: [1, 0],
  down: [0, 1],
  left: [-1, 0],
};

export function stairRunValid(run: StairRun): boolean {
  return Number.isInteger(run.x) && Number.isInteger(run.y)
    && Number.isInteger(run.fromLevel) && Number.isInteger(run.toLevel)
    && run.toLevel > run.fromLevel
    && run.fromLevel >= -TERRAIN_ELEVATION_LIMIT
    && run.toLevel <= TERRAIN_ELEVATION_LIMIT
    && (run.width === undefined || (Number.isInteger(run.width) && run.width >= 2))
    && TRANSITION_DIRECTION_DELTA[run.direction] !== undefined;
}

/** Expands both lanes and every crossed contour. Intermediate course tiles
 * carry their matching integer elevations, so the existing movement guard and
 * continuous transition interpolation need no stair-specific branch. */
export function expandStairRun(run: StairRun): readonly TerrainTransition[] {
  if (!stairRunValid(run)) throw new RangeError('Invalid stair run');
  const [deltaX, deltaY] = TRANSITION_DIRECTION_DELTA[run.direction];
  const lateralX = deltaY === 0 ? 0 : 1;
  const lateralY = deltaX === 0 ? 0 : 1;
  const transitions: TerrainTransition[] = [];
  const width = run.width ?? 2;
  for (let course = 0; course < run.toLevel - run.fromLevel; course += 1) {
    for (let lane = 0; lane < width; lane += 1) {
      const lowerTileX = run.x + course * deltaX + lane * lateralX;
      const lowerTileY = run.y + course * deltaY + lane * lateralY;
      transitions.push({
        contourLevel: run.fromLevel + course + 1,
        kind: 'stairs',
        direction: run.direction,
        lowerTileX,
        lowerTileY,
        upperTileX: lowerTileX + deltaX,
        upperTileY: lowerTileY + deltaY,
      });
    }
  }
  return transitions;
}

/** Editor/generator validation: one transition always crosses one adjacent
 * contour edge, directed from its lower anchor to its upper anchor. */
export function terrainTransitionValid(transition: TerrainTransition): boolean {
  if (!Number.isInteger(transition.contourLevel)) return false;
  const delta = TRANSITION_DIRECTION_DELTA[transition.direction];
  if (delta === undefined || !wayLookValid(transition)) return false;
  return Number.isInteger(transition.lowerTileX)
    && Number.isInteger(transition.lowerTileY)
    && Number.isInteger(transition.upperTileX)
    && Number.isInteger(transition.upperTileY)
    && transition.upperTileX - transition.lowerTileX === delta[0]
    && transition.upperTileY - transition.lowerTileY === delta[1];
}

function wayLookValid({ look, long, kind, direction }: TerrainTransition): boolean {
  if (look === undefined) return long === undefined;
  if (!Object.hasOwn(TERRAIN_WAY_LOOKS, look) || kind !== 'slope') return false;
  const directions: readonly TerrainTransitionDirection[] = TERRAIN_WAY_LOOKS[look].directions;
  return directions.includes(direction) && (long === undefined || (look === 'trail' && TRAIL_LONGS.includes(long)));
}

/** Why a north-facing slope or stair run may not sit where it is (owner rule,
 * 2026-09-24): a stair is only cut into a straight run of cliff edge. The same
 * cliff step must continue for two cells on both sides, so neither neighbour is
 * a corner block, and the ground above must be raised too.
 * - `ramp_without_cliff`: no cliff continues on either side (a corridor, a spur,
 *   free-standing stairs).
 * - `ramp_beside_cliff_end`: the cliff stops on one side (a plateau end, a notch).
 * - `ramp_beside_corner`: the neighbouring cell is the corner block.
 * - `ramp_cliff_too_shallow`: the raised ground above is only one row deep.
 * - `ramp_too_high`: a ramp over more steps than a ramp may have.
 * A trail has a rule of its own: it needs level ground before and behind each step (`trail_too_steep`) and room for two (`trail_too_narrow`). */
export type RampPlacementIssue =
  | 'ramp_without_cliff'
  | 'ramp_beside_cliff_end'
  | 'ramp_beside_corner'
  | 'ramp_cliff_too_shallow'
  | 'ramp_too_high'
  | 'trail_too_steep'
  | 'trail_too_narrow';

export interface RampPlacementFinding {
  readonly issue: RampPlacementIssue;
  readonly contourLevel: number;
  /** Lower-left lane of the offending course. */
  readonly tileX: number;
  readonly tileY: number;
  readonly width: number;
}

/** Checks every north-facing slope/stair course against the straight-edge rule, a ramp over several steps as a whole, and every trail.
 * `elevationAt` returns the integer contour level of a cell (outside the map is
 * treated by the caller, typically as the base level). Built stairs in other directions have no
 * art and are refused elsewhere, so they are not reported here. */
export function rampPlacementFindings(
  transitions: readonly TerrainTransition[],
  elevationAt: (tileX: number, tileY: number) => number,
): readonly RampPlacementFinding[] {
  const findings: RampPlacementFinding[] = [];
  for (const bank of northRampBanks(transitions)) {
    const issue = rampBankIssue(bank, elevationAt);
    if (issue) findings.push({ issue, contourLevel: bank.contourLevel,
      tileX: bank.left, tileY: bank.lowerTileY, width: bank.right - bank.left + 1 });
  }
  findings.push(...trailFindings(transitions, elevationAt));
  return findings;
}

function trailFindings(transitions: readonly TerrainTransition[], elevationAt: (tileX: number, tileY: number) => number): RampPlacementFinding[] {
  const trails = transitions.filter(({ look }) => look === 'trail'), place = (t: TerrainTransition, row = t.lowerTileY) => `${t.contourLevel}:${t.direction}:${t.lowerTileX}:${row}`;
  const lanes = new Set(trails.map((t) => place(t)));
  return trails.flatMap((t) => {
    const ahead = t.upperTileX - t.lowerTileX, half = (t.long ?? TRAIL_LONG) / 2, { contourLevel, lowerTileX: tileX, lowerTileY: tileY } = t;
    const level = Array.from({ length: half }, (_, i) => i).every((i) => elevationAt(tileX - ahead * i, tileY) === contourLevel - 1
      && elevationAt(t.upperTileX + ahead * i, tileY) === contourLevel);
    const wide = lanes.has(place(t, tileY - 1)) || lanes.has(place(t, tileY + 1));
    return level && wide ? [] : [{ issue: level ? 'trail_too_narrow' as const : 'trail_too_steep' as const, contourLevel, tileX, tileY, width: 1 }];
  });
}

export interface NorthRampBank {
  readonly kind: TerrainTransitionKind;
  readonly contourLevel: number;
  readonly lowerTileY: number;
  readonly left: number;
  readonly right: number;
  readonly look?: TerrainWayLook;
  /** Steps it climbs in one go, one row of the map each; only a ramp has more than one. `contourLevel` and `lowerTileY` belong to the lowest. */
  readonly steps?: number;
}

export function* northRampBanks(transitions: readonly TerrainTransition[]): Generator<NorthRampBank> {
  const courses = new Map<string, TerrainTransition[]>();
  for (const t of transitions) {
    if (t.direction !== 'up' || (t.kind !== 'slope' && t.kind !== 'stairs')) continue;
    const key = `${t.contourLevel}:${t.kind}:${t.look ?? ''}:${t.lowerTileY}`;
    const course = courses.get(key);
    if (course) course.push(t);
    else courses.set(key, [t]);
  }

  const ramps = new Map<string, NorthRampBank>(), rampKey = (b: NorthRampBank, up: number) => `${b.contourLevel + up}:${b.lowerTileY - up}:${b.left}:${b.right}`;
  for (const course of courses.values()) {
    const xs = [...new Set(course.map((t) => t.lowerTileX))].sort((a, b) => a - b);
    const { contourLevel, lowerTileY, look } = course[0]!;

    // Split into contiguous lane groups (separate banks on one row).
    let start = 0;
    for (let i = 1; i <= xs.length; i += 1) {
      if (i < xs.length && xs[i] === xs[i - 1]! + 1) continue;
      const left = xs[start]!;
      const right = xs[i - 1]!;
      start = i;
      const bank: NorthRampBank = { kind: course[0]!.kind, contourLevel, lowerTileY, left, right, ...(look === undefined ? {} : { look }) };
      if (look === undefined) yield bank;
      else ramps.set(rampKey(bank, 0), bank);
    }
  }
  // The steps of one ramp, from the lowest up.
  for (const lowest of ramps.values()) {
    if (ramps.has(rampKey(lowest, -1))) continue;
    let steps = 1;
    while (ramps.has(rampKey(lowest, steps))) steps += 1;
    yield { ...lowest, steps };
  }
}

/** Report every missing support cell for edit comparisons. The compiler keeps
 * its historical single, highest-priority warning per course. On both sides the
 * ground is as high as the way or higher in every row it climbs through, so a
 * ramp may cut a notch into a sheer wall or go from terrace to terrace. */
export function rampBankIssue(
  { left, right, lowerTileY, contourLevel, look, steps = 1 }: NorthRampBank,
  elevationAt: (x: number, y: number) => number,
  missing?: (x: number, y: number) => void,
): RampPlacementIssue | null {
  if (look !== undefined && steps > TERRAIN_WAY_LOOKS[look].highest) {
    missing?.(left, lowerTileY);
    return 'ramp_too_high';
  }
  const upperTileY = lowerTileY - steps;
  const step = (x: number) => {
    let upper = true;
    for (let up = 1; up <= steps; up += 1) if (elevationAt(x, lowerTileY - up) < contourLevel + up - 1) {
      upper = false;
      missing?.(x, lowerTileY - up);
    }
    const lower = elevationAt(x, lowerTileY) <= contourLevel - 1;
    if (!lower) missing?.(x, lowerTileY);
    return upper && lower;
  };
  const left1 = step(left - 1);
  const right1 = step(right + 1);
  const left2 = step(left - 2);
  const right2 = step(right + 2);
  let shallow = false;
  for (let offset = -2; offset <= right - left + 2; offset += 1) {
    const x = left + offset;
    if (elevationAt(x, upperTileY - 1) < contourLevel + steps - 1) {
      shallow = true;
      missing?.(x, upperTileY - 1);
    }
  }
  if (!left1 && !right1) return 'ramp_without_cliff';
  if (!left1 || !right1) return 'ramp_beside_cliff_end';
  if (!left2 || !right2) return 'ramp_beside_corner';
  return shallow ? 'ramp_cliff_too_shallow' : null;
}

/** Resolves one endpoint inside a contiguous north-facing crossing course.
 * Separate banks on the same row never merge across a missing lane. */
export function terrainTransitionLaneAt(
  transitions: readonly TerrainTransition[],
  contourLevel: number,
  tileX: number,
  tileY: number,
): TerrainTransitionLane | null {
  const transition = transitions.find((candidate) => candidate.contourLevel === contourLevel
    && candidate.direction === 'up'
    && (candidate.kind === 'slope' || candidate.kind === 'stairs')
    && ((candidate.lowerTileX === tileX && candidate.lowerTileY === tileY)
      || (candidate.upperTileX === tileX && candidate.upperTileY === tileY)));
  if (transition === undefined) return null;
  const endpoint = transition.lowerTileX === tileX && transition.lowerTileY === tileY
    ? 'lower' : 'upper';
  const lanes = new Set(transitions.filter((candidate) => (
    candidate.contourLevel === transition.contourLevel
    && candidate.kind === transition.kind
    && candidate.look === transition.look && candidate.made === transition.made
    && candidate.direction === transition.direction
    && candidate.lowerTileY === transition.lowerTileY
    && candidate.upperTileY === transition.upperTileY
  )).map((candidate) => candidate.lowerTileX));
  let minimumX = transition.lowerTileX;
  let maximumX = transition.lowerTileX;
  while (lanes.has(minimumX - 1)) minimumX -= 1;
  while (lanes.has(maximumX + 1)) maximumX += 1;
  const width = maximumX - minimumX + 1;
  // The stairs of a map have no picture one tile wide; a ramp and the stairs of an owner have.
  if (width < 2 && transition.look !== 'ramp' && transition.made === undefined) return null;
  const laneIndex = transition.lowerTileX - minimumX;
  return {
    transition,
    endpoint,
    laneIndex,
    width,
    position: width === 1 ? 'middle' : laneIndex === 0 ? 'left' : laneIndex === width - 1 ? 'right' : 'middle',
  };
}

export function terrainElevationAt(
  elevations: Int16Array | Uint8Array,
  width: number,
  height: number,
  tileX: number,
  tileY: number,
): number {
  if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) return 0;
  return elevations[tileY * width + tileX] ?? 0;
}

export function maximumTerrainElevation(elevations: Int16Array | Uint8Array): number {
  let maximum = Number.NEGATIVE_INFINITY;
  for (const elevation of elevations) maximum = Math.max(maximum, elevation);
  return maximum === Number.NEGATIVE_INFINITY ? 0 : maximum;
}

export function minimumTerrainElevation(elevations: Int16Array | Uint8Array): number {
  let minimum = Number.POSITIVE_INFINITY;
  for (const elevation of elevations) minimum = Math.min(minimum, elevation);
  return minimum === Number.POSITIVE_INFINITY ? 0 : minimum;
}

/** Returns the union of every fully occupied 2x2 block in a contour mask.
 * Every retained cell therefore has both a horizontal and vertical peer. */
export function retainMinimumTerrainFootprint(
  source: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  if (source.length !== width * height) {
    throw new RangeError('Terrain footprint mask dimensions do not match');
  }
  const retained = new Uint8Array(source.length);
  for (let tileY = 0; tileY < height - 1; tileY += 1) {
    for (let tileX = 0; tileX < width - 1; tileX += 1) {
      const topLeft = tileY * width + tileX;
      if (source[topLeft] !== 1 || source[topLeft + 1] !== 1
        || source[topLeft + width] !== 1 || source[topLeft + width + 1] !== 1) continue;
      retained[topLeft] = 1;
      retained[topLeft + 1] = 1;
      retained[topLeft + width] = 1;
      retained[topLeft + width + 1] = 1;
    }
  }
  return retained;
}

/** The scalar painter offset is independent of collision thickness. Outdoor
 * cliffs project one structural tile per logical level; cosmetic foot rows do
 * not add displacement. Interior families may select a different count. */
export function terrainProjectedDepthOffset(
  elevation: number,
  projectedRowsPerLevel: number,
  tilePixels: number,
  baseDatum = 0,
): number {
  if (!Number.isFinite(elevation)) throw new Error('Terrain elevation must be finite');
  if (!Number.isFinite(baseDatum)) throw new Error('Terrain base datum must be finite');
  if (!Number.isInteger(projectedRowsPerLevel) || projectedRowsPerLevel < 0) {
    throw new Error('Projected terrain rows must be non-negative');
  }
  const offset = (elevation - baseDatum) * projectedRowsPerLevel * tilePixels;
  return offset === 0 ? 0 : offset;
}

export function terrainTransitionConnects(
  transition: TerrainTransition,
  fromTileX: number,
  fromTileY: number,
  fromElevation: number,
  toTileX: number,
  toTileY: number,
  toElevation: number,
): boolean {
  if (!terrainTransitionValid(transition)) return false;
  const lowerToUpper = fromTileX === transition.lowerTileX
    && fromTileY === transition.lowerTileY
    && fromElevation === transition.contourLevel - 1
    && toTileX === transition.upperTileX
    && toTileY === transition.upperTileY
    && toElevation === transition.contourLevel;
  const upperToLower = fromTileX === transition.upperTileX
    && fromTileY === transition.upperTileY
    && fromElevation === transition.contourLevel
    && toTileX === transition.lowerTileX
    && toTileY === transition.lowerTileY
    && toElevation === transition.contourLevel - 1;
  return lowerToUpper || upperToLower;
}

/** Tiles and transitions are world coordinates; `elevations` covers the
 * `width` x `height` rectangle whose top-left world tile is (originX, originY)
 * (a whole map leaves the origin at 0; the client's chunk window does not). */
export function terrainWalkingStepAllowed(
  elevations: Int16Array | Uint8Array,
  width: number,
  height: number,
  transitions: readonly TerrainTransition[],
  fromTileX: number,
  fromTileY: number,
  toTileX: number,
  toTileY: number,
  originX = 0,
  originY = 0,
): boolean {
  const fromElevation = terrainElevationAt(elevations, width, height, fromTileX - originX, fromTileY - originY);
  const toElevation = terrainElevationAt(elevations, width, height, toTileX - originX, toTileY - originY);
  if (fromElevation === toElevation) {
    return terrainTransitionLaneStepAllowed(
      transitions,
      fromTileX,
      fromTileY,
      toTileX,
      toTileY,
    );
  }
  return transitions.some((transition) => (
    (transition.kind === 'slope' || transition.kind === 'stairs')
    && terrainTransitionConnects(
      transition,
      fromTileX,
      fromTileY,
      fromElevation,
      toTileX,
      toTileY,
      toElevation,
    )
  ));
}

interface WalkingTransitionEndpoint { readonly transition: TerrainTransition; readonly endpoint: 'lower' | 'upper' }
const walkingEndpointCaches = new WeakMap<readonly TerrainTransition[], ReadonlyMap<number, readonly WalkingTransitionEndpoint[]>>();
const NO_ENDPOINTS: readonly WalkingTransitionEndpoint[] = [];

/** The ends of slopes and stairs on a tile. Every pixel of every step asks, so they are found by tile. Kept per list of transitions; a changed map brings a new list. */
function walkingTransitionEndpointsAt(
  transitions: readonly TerrainTransition[],
  tileX: number,
  tileY: number,
): readonly WalkingTransitionEndpoint[] {
  let byTile = walkingEndpointCaches.get(transitions);
  if (byTile === undefined) {
    const found = new Map<number, WalkingTransitionEndpoint[]>();
    const add = (x: number, y: number, end: WalkingTransitionEndpoint) => {
      const key = stairKey(x, y), ends = found.get(key);
      if (ends === undefined) found.set(key, [end]); else ends.push(end);
    };
    for (const transition of transitions) {
      if (transition.kind !== 'slope' && transition.kind !== 'stairs') continue;
      const { lowerTileX, lowerTileY, upperTileX, upperTileY } = transition;
      add(lowerTileX, lowerTileY, { transition, endpoint: 'lower' });
      if (upperTileX !== lowerTileX || upperTileY !== lowerTileY) add(upperTileX, upperTileY, { transition, endpoint: 'upper' });
    }
    walkingEndpointCaches.set(transitions, byTile = found);
  }
  return byTile.get(stairKey(tileX, tileY)) ?? NO_ENDPOINTS;
}

/** A slope/stair endpoint is a one-way lane through a contour, rather than a
 * magic tile that may be entered from either side. This keeps presentation
 * interpolation and authority in lockstep: actors approach at the low/high
 * end, cross the named contour, and may move between parallel ramp lanes. */
function terrainTransitionLaneStepAllowed(
  transitions: readonly TerrainTransition[],
  fromTileX: number,
  fromTileY: number,
  toTileX: number,
  toTileY: number,
): boolean {
  const fromEndpoints = walkingTransitionEndpointsAt(transitions, fromTileX, fromTileY);
  const toEndpoints = walkingTransitionEndpointsAt(transitions, toTileX, toTileY);
  if (fromEndpoints.length === 0 && toEndpoints.length === 0) return true;

  const endpointAllowsNeighbor = (
    endpoint: typeof fromEndpoints[number],
    neighborX: number,
    neighborY: number,
    neighborEndpoints: typeof toEndpoints,
  ): boolean => {
    const transition = endpoint.transition;
    const delta = TRANSITION_DIRECTION_DELTA[transition.direction];
    const anchorX = endpoint.endpoint === 'lower' ? transition.lowerTileX : transition.upperTileX;
    const anchorY = endpoint.endpoint === 'lower' ? transition.lowerTileY : transition.upperTileY;
    const outsideX = anchorX + (endpoint.endpoint === 'lower' ? -delta[0] : delta[0]);
    const outsideY = anchorY + (endpoint.endpoint === 'lower' ? -delta[1] : delta[1]);
    if (neighborX === outsideX && neighborY === outsideY) return true;
    return neighborEndpoints.some((neighbor) => (
      neighbor.endpoint === endpoint.endpoint
      && neighbor.transition.contourLevel === transition.contourLevel
      && neighbor.transition.direction === transition.direction
    ));
  };

  return fromEndpoints.every((endpoint) => endpointAllowsNeighbor(
    endpoint,
    toTileX,
    toTileY,
    toEndpoints,
  )) && toEndpoints.every((endpoint) => endpointAllowsNeighbor(
    endpoint,
    fromTileX,
    fromTileY,
    fromEndpoints,
  ));
}

const STAIR_TILE_PIXELS = 16;
/** Grass at the top of every stair drawing, above its first step. */
export const STAIR_CREST_PIXELS = 6;

/** One lane of a stair or slope from the ground to the top, as it is drawn: the steps cover the whole bottom tile, every tile
 * between and the top tile up to its strip of grass. Pixels along the way up, measured from the outer edge of the bottom tile. */
export interface TerrainStairFlight {
  readonly direction: TerrainTransitionDirection;
  readonly bottomLevel: number;
  readonly topLevel: number;
  readonly runPixels: number;
  /** World pixel of the first step on the axis of the stair. */
  readonly startPixel: number;
  readonly look?: TerrainWayLook;
}

/** Whole tiles of any map or window, also just outside it. */
export const stairKey = (tileX: number, tileY: number): number => (tileY + 0x8000) * 0x1_0000 + tileX + 0x8000;
const stairFlightCaches = new WeakMap<readonly TerrainTransition[], ReadonlyMap<number, TerrainStairFlight>>();

/** The flight on every tile of a stair. Kept per list of transitions; a changed map brings a new list. */
export function terrainStairFlights(transitions: readonly TerrainTransition[]): ReadonlyMap<number, TerrainStairFlight> {
  const cached = stairFlightCaches.get(transitions);
  if (cached !== undefined) return cached;
  const key = (t: TerrainTransition, level: number, x: number, y: number) => `${level}:${t.kind}:${t.look ?? ''}:${t.direction}:${x}:${y}`;
  const crossings = transitions.filter((t) => (t.kind === 'slope' || t.kind === 'stairs') && terrainTransitionValid(t));
  const walkable = crossings.filter(({ look }) => look !== 'trail');
  const byLower = new Map(walkable.map((t) => [key(t, t.contourLevel, t.lowerTileX, t.lowerTileY), t]));
  const tops = new Set(walkable.map((t) => key(t, t.contourLevel, t.upperTileX, t.upperTileY)));
  const flights = new Map<number, TerrainStairFlight>();
  for (const bottom of walkable) {
    if (tops.has(key(bottom, bottom.contourLevel - 1, bottom.lowerTileX, bottom.lowerTileY))) continue;
    const tiles = [stairKey(bottom.lowerTileX, bottom.lowerTileY)];
    let top = bottom;
    for (let next: TerrainTransition | undefined = bottom; next !== undefined;
      next = byLower.get(key(top, top.contourLevel + 1, top.upperTileX, top.upperTileY))) {
      top = next;
      tiles.push(stairKey(top.upperTileX, top.upperTileY));
    }
    const { direction } = bottom;
    const first = direction === 'up' || direction === 'down' ? bottom.lowerTileY : bottom.lowerTileX;
    const flight: TerrainStairFlight = {
      direction,
      bottomLevel: bottom.contourLevel - 1,
      topLevel: top.contourLevel,
      runPixels: tiles.length * STAIR_TILE_PIXELS - STAIR_CREST_PIXELS,
      startPixel: (direction === 'up' || direction === 'left' ? first + 1 : first) * STAIR_TILE_PIXELS,
    };
    for (const tile of tiles) if (!flights.has(tile)) flights.set(tile, flight);
  }
  // Each step of a trail rises on its own, evenly over the level tiles on both sides of it.
  for (const step of crossings) {
    if (step.look !== 'trail') continue;
    const ahead = step.upperTileX - step.lowerTileX, half = (step.long ?? TRAIL_LONG) / 2, border = Math.max(step.lowerTileX, step.upperTileX);
    const flight: TerrainStairFlight = { direction: step.direction, bottomLevel: step.contourLevel - 1, topLevel: step.contourLevel, look: 'trail',
      runPixels: half * 2 * STAIR_TILE_PIXELS, startPixel: (border - ahead * half) * STAIR_TILE_PIXELS };
    for (let at = 0; at < half * 2; at += 1) {
      const tile = stairKey(step.lowerTileX - ahead * (half - 1 - at), step.lowerTileY);
      if (!flights.has(tile)) flights.set(tile, flight);
    }
  }
  stairFlightCaches.set(transitions, flights);
  return flights;
}

/** The flight of a stair that rises evenly over whole tiles, one level on each: no strip of grass at its top. `start`: its lowest tile. */
export const evenStairFlight = (start: { readonly tileX: number; readonly tileY: number }, direction: TerrainTransitionDirection, tiles: number, topLevel: number): TerrainStairFlight => ({
  direction, bottomLevel: topLevel - tiles, topLevel, runPixels: tiles * STAIR_TILE_PIXELS,
  startPixel: (direction === 'up' ? start.tileY + 1 : direction === 'down' ? start.tileY : direction === 'left' ? start.tileX + 1 : start.tileX) * STAIR_TILE_PIXELS,
});

export function terrainStairFlightAt(flights: ReadonlyMap<number, TerrainStairFlight>, tileX: number, tileY: number): TerrainStairFlight | null {
  return flights.size === 0 ? null : flights.get(stairKey(tileX, tileY)) ?? null;
}

/** The flight whose drawn steps lie under a foot, and how far up it stands (0 to 1). Null off the steps, also on the grass above. */
export function terrainStairAt(
  flights: ReadonlyMap<number, TerrainStairFlight>, footX: number, footY: number, tileX: number, tileY: number,
): { readonly flight: TerrainStairFlight; readonly progress: number } | null {
  const flight = terrainStairFlightAt(flights, tileX, tileY);
  if (flight === null) return null;
  const [deltaX, deltaY] = TRANSITION_DIRECTION_DELTA[flight.direction];
  const along = deltaY === 0 ? (footX - flight.startPixel) * deltaX : (footY - flight.startPixel) * deltaY;
  const progress = along / flight.runPixels;
  return progress > 1 ? null : { flight, progress: Math.max(0, progress) };
}

/** Pace up and down the steps in thousandths. A level lifts the picture by one tile, so a stair is longer on the screen than on
 * the map; without this a figure would race over the steps. Sideways, and on stairs that are not drawn up the screen, nothing changes. */
export function terrainStairPacePermille(flight: TerrainStairFlight): number {
  if (flight.direction !== 'up') return 1_000;
  const lift = (flight.topLevel - flight.bottomLevel) * STAIR_TILE_PIXELS;
  return Math.round(1_000 * flight.runPixels / (flight.runPixels + lift));
}
