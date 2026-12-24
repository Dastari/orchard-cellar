import {
  mapCellKey,
  mapCoordinateInBounds,
  normalizeMapDocument,
  resolvedMapCellAt,
  type MapCellOverride,
  type MapDocumentV2,
  type MapFeatureKind,
  type MapSurfaceKind,
  type TerrainOverride,
} from './map-document.js';
import {
  canonicalCellParts,
  cellPartContourLevel,
  revertCellPartExact,
  upsertCellPart,
  type CellPart,
  type CellPartSlot,
} from './map-cell-parts.js';
import {
  TERRAIN_ELEVATION_LIMIT,
  stairRunValid,
  terrainTransitionValid,
  type StairRun,
  type TerrainTransition,
} from './terrain-elevation.js';
import {
  TERRAIN_SURFACE_FAMILY_IDS,
  type TerrainSurfaceFamilyId,
} from './terrain-tilesets.js';
import {planLocalTerrainInsets} from './local-terrain-insets.js';

export interface MapPoint {
  readonly tileX: number;
  readonly tileY: number;
}

export interface MapCellPatch {
  readonly elevation?: number;
  readonly surface?: MapSurfaceKind;
  readonly feature?: MapFeatureKind;
  readonly collision?: 'inherit' | 'force_block' | 'force_walk';
  readonly collisionReason?: string;
  /** `null` clears the cell override so it inherits the document default. */
  readonly cliffFamily?: string | null;
  readonly surfaceFamily?: TerrainSurfaceFamilyId | null;
  readonly terrainOverride?: TerrainOverride | null;
  /** Replaces the whole part stack; `null` clears it. */
  readonly parts?: readonly CellPart[] | null;
  /** Inserts or replaces the part with the same slot (after `parts`). */
  readonly cellPart?: CellPart;
  /** "Revert to smart": removes only `exact` from this slot's part. */
  readonly revertPartExact?: CellPartSlot;
  readonly ledge?: boolean;
}

export const MAP_RESIZE_ANCHORS = [
  'north_west', 'north', 'north_east',
  'west', 'center', 'east',
  'south_west', 'south', 'south_east',
] as const;
export type MapResizeAnchor = typeof MAP_RESIZE_ANCHORS[number];

export type MapEditCommand =
  | { readonly kind: 'set_default_cliff_family'; readonly family: string }
  | { readonly kind: 'set_default_surface_family'; readonly family: TerrainSurfaceFamilyId }
  | {
    readonly kind: 'paint';
    readonly points: readonly MapPoint[];
    readonly patch: MapCellPatch;
    readonly enforceMinimumTerrainFootprint?: boolean;
    /** The Studio height brush already supplies its 2x2 footprint. */
    readonly enforceSingleTerrainInset?: boolean;
  }
  | { readonly kind: 'line'; readonly from: MapPoint; readonly to: MapPoint; readonly patch: MapCellPatch }
  | { readonly kind: 'fill_surface'; readonly start: MapPoint; readonly surface: MapSurfaceKind }
  | {
    readonly kind: 'change_elevation_polygon';
    readonly polygon: readonly MapPoint[];
    readonly delta: number;
    readonly enforceMinimumTerrainFootprint?: boolean;
  }
  | {
    readonly kind: 'set_elevation_polygon';
    readonly polygon: readonly MapPoint[];
    readonly elevation: number;
    readonly enforceMinimumTerrainFootprint?: boolean;
  }
  | {
    readonly kind: 'flatten_elevation_polygon';
    readonly polygon: readonly MapPoint[];
    readonly enforceMinimumTerrainFootprint?: boolean;
  }
  | { readonly kind: 'set_ledge_polygon'; readonly polygon: readonly MapPoint[]; readonly ledge: boolean }
  | { readonly kind: 'add_transition'; readonly transition: TerrainTransition }
  | { readonly kind: 'add_transitions'; readonly transitions: readonly TerrainTransition[] }
  | { readonly kind: 'remove_transition'; readonly transition: TerrainTransition }
  | { readonly kind: 'add_stair_run'; readonly run: StairRun }
  | { readonly kind: 'remove_stair_run'; readonly run: StairRun }
  | {
    readonly kind: 'resize';
    readonly width: number;
    readonly height: number;
    /** The part of the old document which remains pinned in the new bounds. */
    readonly anchor: MapResizeAnchor;
  };

export interface AppliedMapEdit {
  readonly document: MapDocumentV2;
  readonly changed: readonly MapPoint[];
  /** Dimension changes invalidate coordinate-derived output for the whole map. */
  readonly fullRebuild?: boolean;
  readonly rejected?: 'terrain_inset_conflict';
}

export interface MapEditHistory {
  readonly present: MapDocumentV2;
  readonly past: readonly MapDocumentV2[];
  readonly future: readonly MapDocumentV2[];
}

/** A point brush is anchored at its selected north-west cell, except at the
 * south/east bounds where its minimum footprint shifts inward. */
export function minimumTerrainBrushPoints(
  point: MapPoint,
  width: number,
  height: number,
): readonly MapPoint[] {
  if (width < 2 || height < 2 || point.tileX < 0 || point.tileY < 0
    || point.tileX >= width || point.tileY >= height) return [];
  const firstX = Math.min(point.tileX, width - 2);
  const firstY = Math.min(point.tileY, height - 2);
  return [
    { tileX: firstX, tileY: firstY },
    { tileX: firstX + 1, tileY: firstY },
    { tileX: firstX, tileY: firstY + 1 },
    { tileX: firstX + 1, tileY: firstY + 1 },
  ];
}

function normalizeTerrainFootprints(
  document: MapDocumentV2,
  cells: Record<string, MapCellOverride>,
  points: readonly MapPoint[],
  enforceMinimum = true,
): readonly MapPoint[] | null {
  const interim = {...document, cells};
  const affected = new Map<string, MapPoint>();
  for (const point of points) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const tileX = point.tileX + dx, tileY = point.tileY + dy;
    if (mapCoordinateInBounds(document, tileX, tileY)) affected.set(mapCellKey(tileX,tileY), {tileX,tileY});
  }
  const height = (x: number, y: number): number => resolvedMapCellAt(interim,x,y).elevation;
  const supported = (point: MapPoint, level: number, excavated: boolean): boolean => {
    for (const dx of [-1,0]) for (const dy of [-1,0]) {
      const x=point.tileX+dx,y=point.tileY+dy;
      if (!mapCoordinateInBounds(document,x,y) || !mapCoordinateInBounds(document,x+1,y+1)) continue;
      if ([[x,y],[x+1,y],[x,y+1],[x+1,y+1]].every(([px,py]) => excavated ? height(px!,py!)<=level : height(px!,py!)>=level)) return true;
    }
    return false;
  };
  const updates: {point:MapPoint;elevation:number}[] = [];
  for (const point of enforceMinimum?affected.values():[]) {
    const before=height(point.tileX,point.tileY);let elevation=before;
    while(elevation>document.baseElevation&&!supported(point,elevation,false))elevation--;
    while(elevation<document.baseElevation&&!supported(point,elevation,true))elevation++;
    if(elevation!==before)updates.push({point,elevation});
  }
  const changed=updates.filter(({point,elevation})=>writeResolvedPatch(interim,cells,point,{elevation})).map(({point})=>point);
  // Only contours crossed by this edit participate. A higher, historical
  // malformed cliff nearby is not a reason to repair a different elevation.
  const levels=new Set<number>();
  for(const {tileX,tileY} of points){
    const before=resolvedMapCellAt(document,tileX,tileY).elevation,after=height(tileX,tileY);
    for(let level=Math.min(before,after);level<=Math.max(before,after);level++){
      if((level>document.baseElevation&&level>Math.min(before,after))
        ||(level<document.baseElevation&&level<Math.max(before,after)))levels.add(level);
    }
  }
  const strokeKeys=new Set(points.map(p=>mapCellKey(p.tileX,p.tileY)));
  for(const level of [...levels].sort((a,b)=>Math.abs(a-document.baseElevation)-Math.abs(b-document.baseElevation))){
    const excavated=level<document.baseElevation;
    const occupiedAt=(x:number,y:number):boolean=>mapCoordinateInBounds(document,x,y)
      &&(excavated?height(x,y)<=level:height(x,y)>=level);
    const plan=planLocalTerrainInsets({points,occupiedAt,canFillAt:(x,y)=>
      mapCoordinateInBounds(document,x,y)&&!strokeKeys.has(mapCellKey(x,y))
      &&height(x,y)===level+(excavated?1:-1)});
    if(plan.unresolved.length>0)return null;
    for(const point of plan.added){
      const donor=[...points,...affected.values()].find(p=>occupiedAt(p.tileX,p.tileY)
        &&Math.abs(p.tileX-point.tileX)<=1&&Math.abs(p.tileY-point.tileY)<=1);
      const cliffFamily=donor===undefined?undefined:resolvedMapCellAt(interim,donor.tileX,donor.tileY).cliffFamily;
      if(writeResolvedPatch(interim,cells,point,{elevation:level,...(cliffFamily===undefined?{}:{cliffFamily})}))changed.push(point);
    }
  }
  return changed;
}

function canonicalPatch(
  document: MapDocumentV2,
  patch: MapCellPatch,
  baseline: ReturnType<typeof resolvedMapCellAt>,
): MapCellOverride {
  return {
    ...(patch.elevation === undefined || patch.elevation === baseline.elevation
      ? {} : { elevation: patch.elevation }),
    ...(patch.surface === undefined || patch.surface === baseline.surface ? {} : { surface: patch.surface }),
    ...(patch.feature === undefined || patch.feature === baseline.feature ? {} : { feature: patch.feature }),
    ...(patch.collision === undefined || patch.collision === baseline.collision ? {} : { collision: patch.collision }),
    ...(patch.collisionReason === undefined || patch.collisionReason === baseline.collisionReason
      || patch.collisionReason.length === 0
      ? {} : { collisionReason: patch.collisionReason }),
    ...(patch.cliffFamily === undefined || patch.cliffFamily === null
      || patch.cliffFamily === baseline.cliffFamily
      ? {} : { cliffFamily: patch.cliffFamily }),
    ...(patch.surfaceFamily === undefined || patch.surfaceFamily === null
      || patch.surfaceFamily === baseline.surfaceFamily
      ? {} : { surfaceFamily: patch.surfaceFamily }),
    ...(patch.terrainOverride === undefined || patch.terrainOverride === null
      || patch.terrainOverride === baseline.terrainOverride
      ? {} : { terrainOverride: patch.terrainOverride }),
    ...(canonicalCellParts(patch.parts ?? undefined) === undefined
      ? {} : { parts: canonicalCellParts(patch.parts ?? undefined)! }),
    ...(patch.ledge !== undefined && patch.ledge !== baseline.ledge ? { ledge: patch.ledge } : {}),
  };
}

/** Part stack after one patch. A contour part and the legacy override are one
 * slot: writing either form replaces the other, so they never coexist. */
function patchedParts(
  existing: readonly CellPart[],
  patch: MapCellPatch,
): readonly CellPart[] {
  let parts = patch.parts === undefined ? existing : patch.parts ?? [];
  if (patch.terrainOverride !== undefined && patch.terrainOverride !== null) {
    parts = parts.filter(({ slot }) => cellPartContourLevel(slot) === null);
  }
  if (patch.cellPart !== undefined) parts = upsertCellPart(parts, patch.cellPart);
  if (patch.revertPartExact !== undefined) parts = revertCellPartExact(parts, patch.revertPartExact);
  return parts;
}

function writeResolvedPatch(
  document: MapDocumentV2,
  cells: Record<string, MapCellOverride>,
  point: MapPoint,
  patch: MapCellPatch,
): boolean {
  if (!mapCoordinateInBounds(document, point.tileX, point.tileY)) return false;
  const key = mapCellKey(point.tileX, point.tileY);
  const before = resolvedMapCellAt({ ...document, cells }, point.tileX, point.tileY);
  const parts = patchedParts(cells[key]?.parts ?? [], patch);
  const partsWriteContour = (patch.parts !== undefined || patch.cellPart !== undefined)
    && parts.some(({ slot }) => cellPartContourLevel(slot) !== null);
  const resolved: MapCellPatch = {
    elevation: patch.elevation ?? before.elevation,
    surface: patch.surface ?? before.surface,
    feature: patch.feature ?? before.feature,
    collision: patch.collision ?? before.collision,
    ...((patch.collisionReason ?? before.collisionReason) === null
      ? {} : { collisionReason: (patch.collisionReason ?? before.collisionReason)! }),
    cliffFamily: patch.cliffFamily === undefined ? before.cliffFamily : patch.cliffFamily,
    surfaceFamily: patch.surfaceFamily === undefined ? before.surfaceFamily : patch.surfaceFamily,
    // Only the stored legacy field is carried; `before.terrainOverride` also
    // reflects a contour part and must not be copied back into legacy form.
    terrainOverride: patch.terrainOverride !== undefined ? patch.terrainOverride
      : partsWriteContour ? null : cells[key]?.terrainOverride ?? null,
    parts,
    ledge: patch.ledge ?? before.ledge,
  };
  // Resolution reads only this cell. Its inherited baseline needs no copy of
  // the other tens of thousands of authored overrides.
  const baseline = resolvedMapCellAt({ ...document, cells: {} }, point.tileX, point.tileY);
  const next = canonicalPatch(document, resolved, baseline);
  if (next.collision === undefined) delete (next as { collisionReason?: string }).collisionReason;
  const previousJson = JSON.stringify(cells[key] ?? {});
  const nextJson = JSON.stringify(next);
  if (previousJson === nextJson) return false;
  if (Object.keys(next).length === 0) delete cells[key];
  else cells[key] = next;
  return true;
}

/** Integer Bresenham rasterization keeps pointer sampling and CLI strokes identical. */
export function rasterMapLine(from: MapPoint, to: MapPoint): readonly MapPoint[] {
  const points: MapPoint[] = [];
  let x = from.tileX;
  let y = from.tileY;
  const dx = Math.abs(to.tileX - x);
  const sx = x < to.tileX ? 1 : -1;
  const dy = -Math.abs(to.tileY - y);
  const sy = y < to.tileY ? 1 : -1;
  let error = dx + dy;
  for (;;) {
    points.push({ tileX: x, tileY: y });
    if (x === to.tileX && y === to.tileY) break;
    const twiceError = error * 2;
    if (twiceError >= dy) { error += dy; x += sx; }
    if (twiceError <= dx) { error += dx; y += sy; }
  }
  return points;
}

function pointInsidePolygon(point: MapPoint, polygon: readonly MapPoint[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const currentPoint = polygon[index]!;
    const previousPoint = polygon[previous]!;
    const intersects = (currentPoint.tileY > point.tileY) !== (previousPoint.tileY > point.tileY)
      && point.tileX < (previousPoint.tileX - currentPoint.tileX)
        * (point.tileY - currentPoint.tileY)
        / (previousPoint.tileY - currentPoint.tileY) + currentPoint.tileX;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function rasterMapPolygon(polygon: readonly MapPoint[]): readonly MapPoint[] {
  if (polygon.length < 3) return [];
  const minimumX = Math.floor(Math.min(...polygon.map((point) => point.tileX)));
  const maximumX = Math.ceil(Math.max(...polygon.map((point) => point.tileX)));
  const minimumY = Math.floor(Math.min(...polygon.map((point) => point.tileY)));
  const maximumY = Math.ceil(Math.max(...polygon.map((point) => point.tileY)));
  const points: MapPoint[] = [];
  for (let tileY = minimumY; tileY <= maximumY; tileY += 1) {
    for (let tileX = minimumX; tileX <= maximumX; tileX += 1) {
      if (pointInsidePolygon({ tileX: tileX + 0.5, tileY: tileY + 0.5 }, polygon)) {
        points.push({ tileX, tileY });
      }
    }
  }
  return points;
}

function floodSurfacePoints(document: MapDocumentV2, start: MapPoint): readonly MapPoint[] {
  if (!mapCoordinateInBounds(document, start.tileX, start.tileY)) return [];
  const target = resolvedMapCellAt(document, start.tileX, start.tileY).surface;
  const visited = new Set<string>();
  const queue: MapPoint[] = [start];
  const result: MapPoint[] = [];
  for (let index = 0; index < queue.length; index += 1) {
    const point = queue[index]!;
    const key = mapCellKey(point.tileX, point.tileY);
    if (visited.has(key) || !mapCoordinateInBounds(document, point.tileX, point.tileY)) continue;
    visited.add(key);
    if (resolvedMapCellAt(document, point.tileX, point.tileY).surface !== target) continue;
    result.push(point);
    queue.push(
      { tileX: point.tileX, tileY: point.tileY - 1 },
      { tileX: point.tileX + 1, tileY: point.tileY },
      { tileX: point.tileX, tileY: point.tileY + 1 },
      { tileX: point.tileX - 1, tileY: point.tileY },
    );
  }
  return result;
}

/** The ways of a map with others added. One in the same place with another look takes the place of the old one. Null: nothing is new. */
function withTransitions(known: readonly TerrainTransition[], added: readonly TerrainTransition[]): readonly TerrainTransition[] | null {
  const fresh = added.filter((transition) => !known.some((one) => sameTransition(one, transition) && one.look === transition.look && one.long === transition.long));
  return fresh.length === 0 ? null : [...known.filter((one) => !fresh.some((transition) => sameTransition(one, transition))), ...fresh];
}

/** The same place on the map, whatever it looks like. */
function sameTransition(left: TerrainTransition, right: TerrainTransition): boolean {
  return left.contourLevel === right.contourLevel && left.kind === right.kind
    && left.direction === right.direction && left.lowerTileX === right.lowerTileX
    && left.lowerTileY === right.lowerTileY && left.upperTileX === right.upperTileX
    && left.upperTileY === right.upperTileY;
}

function sameStairRun(left: StairRun, right: StairRun): boolean {
  return left.x === right.x && left.y === right.y && left.direction === right.direction
    && left.fromLevel === right.fromLevel && left.toLevel === right.toLevel
    && (left.width ?? 2) === (right.width ?? 2);
}

function horizontalResizeOffset(delta: number, anchor: MapResizeAnchor): number {
  if (anchor.endsWith('east') || anchor === 'east') return delta;
  if (anchor.endsWith('west') || anchor === 'west') return 0;
  return Math.floor(delta / 2);
}

function verticalResizeOffset(delta: number, anchor: MapResizeAnchor): number {
  if (anchor.startsWith('south') || anchor === 'south') return delta;
  if (anchor.startsWith('north') || anchor === 'north') return 0;
  return Math.floor(delta / 2);
}

/** Uniform coordinate translation used by every layer during a canvas resize.
 * With odd centre growth, the extra column/row is placed east/south. */
export function mapResizeOffset(
  document: Pick<MapDocumentV2, 'width' | 'height'>,
  width: number,
  height: number,
  anchor: MapResizeAnchor,
): MapPoint {
  return {
    tileX: horizontalResizeOffset(width - document.width, anchor),
    tileY: verticalResizeOffset(height - document.height, anchor),
  };
}

function pointInDimensions(point: MapPoint, width: number, height: number): boolean {
  return point.tileX >= 0 && point.tileY >= 0 && point.tileX < width && point.tileY < height;
}

function resizeMapDocument(
  document: MapDocumentV2,
  width: number,
  height: number,
  anchor: MapResizeAnchor,
): MapDocumentV2 {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError('Map dimensions must be positive integers');
  }
  if (!MAP_RESIZE_ANCHORS.includes(anchor)) throw new RangeError(`Unknown map resize anchor: ${anchor}`);
  if (width === document.width && height === document.height) return document;
  const offset = mapResizeOffset(document, width, height, anchor);
  const translate = (tileX: number, tileY: number): MapPoint => ({
    tileX: tileX + offset.tileX,
    tileY: tileY + offset.tileY,
  });
  const cells: Record<string, MapCellOverride> = {};
  for (const [key, cell] of Object.entries(document.cells)) {
    const [sourceX, sourceY] = key.split(',').map(Number);
    if (!Number.isInteger(sourceX) || !Number.isInteger(sourceY)) continue;
    const point = translate(sourceX!, sourceY!);
    if (pointInDimensions(point, width, height)) cells[mapCellKey(point.tileX, point.tileY)] = cell;
  }
  const transitions = document.transitions.flatMap((transition) => {
    const lower = translate(transition.lowerTileX, transition.lowerTileY);
    const upper = translate(transition.upperTileX, transition.upperTileY);
    if (!pointInDimensions(lower, width, height) || !pointInDimensions(upper, width, height)) return [];
    return [{
      ...transition,
      lowerTileX: lower.tileX,
      lowerTileY: lower.tileY,
      upperTileX: upper.tileX,
      upperTileY: upper.tileY,
    }];
  });
  const stairRuns = (document.stairRuns ?? []).flatMap((run) => {
    const point = translate(run.x, run.y);
    return pointInDimensions(point, width, height) ? [{ ...run, x: point.tileX, y: point.tileY }] : [];
  });
  const scenery = document.scenery.flatMap((placement) => {
    const point = translate(placement.tileX, placement.tileY);
    return pointInDimensions(point, width, height) ? [{ ...placement, ...point }] : [];
  });
  const anchors = document.anchors.flatMap((gameplayAnchor) => {
    const point = translate(gameplayAnchor.tileX, gameplayAnchor.tileY);
    return pointInDimensions(point, width, height) ? [{ ...gameplayAnchor, ...point }] : [];
  });
  return normalizeMapDocument({
    ...document,
    width,
    height,
    revision: document.revision + 1,
    cells,
    transitions,
    stairRuns,
    scenery,
    anchors,
  });
}

export function applyMapEdit(document: MapDocumentV2, command: MapEditCommand): AppliedMapEdit {
  if (command.kind === 'set_default_cliff_family') {
    if ((document.defaultCliffFamily ?? 'stone_1') === command.family) return { document, changed: [] };
    return {
      document: normalizeMapDocument({
        ...document,
        defaultCliffFamily: command.family,
        revision: document.revision + 1,
      }),
      changed: [],
      fullRebuild: true,
    };
  }
  if (command.kind === 'set_default_surface_family') {
    if (!TERRAIN_SURFACE_FAMILY_IDS.includes(command.family)
      || (document.defaultSurfaceFamily ?? 'grass_1') === command.family) {
      return { document, changed: [] };
    }
    return {
      document: normalizeMapDocument({
        ...document,
        defaultSurfaceFamily: command.family,
        revision: document.revision + 1,
      }),
      changed: [],
      fullRebuild: true,
    };
  }
  if (command.kind === 'resize') {
    const resized = resizeMapDocument(document, command.width, command.height, command.anchor);
    return resized === document
      ? { document, changed: [] }
      : { document: resized, changed: [], fullRebuild: true };
  }
  if (command.kind === 'add_transition') {
    if (!terrainTransitionValid(command.transition)) return { document, changed: [] };
    const transitions = withTransitions(document.transitions, [command.transition]);
    if (transitions === null) return { document, changed: [] };
    return {
      document: normalizeMapDocument({
        ...document, revision: document.revision + 1,
        transitions,
      }),
      changed: [
        { tileX: command.transition.lowerTileX, tileY: command.transition.lowerTileY },
        { tileX: command.transition.upperTileX, tileY: command.transition.upperTileY },
      ],
    };
  }
  if (command.kind === 'add_transitions') {
    if (command.transitions.length === 0
      || command.transitions.some((transition) => !terrainTransitionValid(transition))) {
      return { document, changed: [] };
    }
    const transitions = withTransitions(document.transitions, command.transitions);
    if (transitions === null) return { document, changed: [] };
    return {
      document: normalizeMapDocument({
        ...document,
        revision: document.revision + 1,
        transitions,
      }),
      changed: command.transitions.flatMap((transition) => [
        { tileX: transition.lowerTileX, tileY: transition.lowerTileY },
        { tileX: transition.upperTileX, tileY: transition.upperTileY },
      ]),
    };
  }
  if (command.kind === 'remove_transition') {
    const transitions = document.transitions.filter((candidate) => !sameTransition(candidate, command.transition));
    if (transitions.length === document.transitions.length) return { document, changed: [] };
    return {
      document: normalizeMapDocument({ ...document, revision: document.revision + 1, transitions }),
      changed: [
        { tileX: command.transition.lowerTileX, tileY: command.transition.lowerTileY },
        { tileX: command.transition.upperTileX, tileY: command.transition.upperTileY },
      ],
    };
  }
  if (command.kind === 'add_stair_run') {
    if (!stairRunValid(command.run)) return { document, changed: [] };
    if ((document.stairRuns ?? []).some((candidate) => sameStairRun(candidate, command.run))) {
      return { document, changed: [] };
    }
    return {
      document: normalizeMapDocument({
        ...document,
        revision: document.revision + 1,
        stairRuns: [...(document.stairRuns ?? []), command.run],
      }),
      changed: [{ tileX: command.run.x, tileY: command.run.y }],
    };
  }
  if (command.kind === 'remove_stair_run') {
    const stairRuns = (document.stairRuns ?? []).filter((candidate) => !sameStairRun(candidate, command.run));
    if (stairRuns.length === (document.stairRuns ?? []).length) return { document, changed: [] };
    return {
      document: normalizeMapDocument({ ...document, revision: document.revision + 1, stairRuns }),
      changed: [{ tileX: command.run.x, tileY: command.run.y }],
    };
  }

  const cells = { ...document.cells };
  const changed: MapPoint[] = [];
  let points: readonly MapPoint[];
  let patch: MapCellPatch;
  if (command.kind === 'paint') { points = command.points; patch = command.patch; }
  else if (command.kind === 'line') { points = rasterMapLine(command.from, command.to); patch = command.patch; }
  else if (command.kind === 'fill_surface') {
    points = floodSurfacePoints(document, command.start);
    patch = { surface: command.surface };
  } else if (command.kind === 'change_elevation_polygon'
    || command.kind === 'set_elevation_polygon'
    || command.kind === 'flatten_elevation_polygon'
    || command.kind === 'set_ledge_polygon') {
    points = rasterMapPolygon(command.polygon);
    patch = {};
  } else {
    const exhaustive: never = command;
    throw new Error(`Unsupported map edit command: ${JSON.stringify(exhaustive)}`);
  }
  const flattenElevation = command.kind === 'flatten_elevation_polygon'
    ? command.polygon[0] === undefined
      ? document.baseElevation
      : resolvedMapCellAt(
          document,
          command.polygon[0].tileX,
          command.polygon[0].tileY,
        ).elevation
    : null;
  for (const point of points) {
    const pointPatch = command.kind === 'change_elevation_polygon'
      ? {
          elevation: Math.max(
            -TERRAIN_ELEVATION_LIMIT,
            Math.min(
              TERRAIN_ELEVATION_LIMIT,
              resolvedMapCellAt(document, point.tileX, point.tileY).elevation + command.delta,
            ),
          ),
        }
      : command.kind === 'set_elevation_polygon'
        ? { elevation: Math.max(-TERRAIN_ELEVATION_LIMIT, Math.min(TERRAIN_ELEVATION_LIMIT, command.elevation)) }
        : command.kind === 'flatten_elevation_polygon'
          ? { elevation: flattenElevation! }
        : command.kind === 'set_ledge_polygon'
          ? { ledge: command.ledge }
      : patch;
    if (writeResolvedPatch(document, cells, point, pointPatch)) changed.push(point);
  }
  if (('enforceMinimumTerrainFootprint' in command && command.enforceMinimumTerrainFootprint)
    ||(command.kind==='paint'&&command.enforceSingleTerrainInset)) {
    const changedKeys = new Set(changed.map(({ tileX, tileY }) => mapCellKey(tileX, tileY)));
    const assisted=normalizeTerrainFootprints(document, cells, changed,command.enforceMinimumTerrainFootprint===true);
    if(assisted===null)return {document,changed:[],rejected:'terrain_inset_conflict'};
    for (const point of assisted) {
      const key = mapCellKey(point.tileX, point.tileY);
      if (changedKeys.has(key)) continue;
      changedKeys.add(key);
      changed.push(point);
    }
  }
  if (changed.every(point => {
    const key = mapCellKey(point.tileX, point.tileY);
    return JSON.stringify(cells[key]) === JSON.stringify(document.cells[key]);
  })) return { document, changed: [] };
  if (changed.length === 0) return { document, changed };
  return {
    document: normalizeMapDocument({ ...document, revision: document.revision + 1, cells }),
    changed,
  };
}

export function createMapEditHistory(document: MapDocumentV2): MapEditHistory {
  return { present: document, past: [], future: [] };
}

export function commitMapEdit(history: MapEditHistory, command: MapEditCommand): MapEditHistory {
  const result = applyMapEdit(history.present, command);
  if (result.document === history.present) return history;
  return { present: result.document, past: [...history.past, history.present], future: [] };
}

export function undoMapEdit(history: MapEditHistory): MapEditHistory {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return { present: previous, past: history.past.slice(0, -1), future: [history.present, ...history.future] };
}

export function redoMapEdit(history: MapEditHistory): MapEditHistory {
  const next = history.future[0];
  if (next === undefined) return history;
  return { present: next, past: [...history.past, history.present], future: history.future.slice(1) };
}
