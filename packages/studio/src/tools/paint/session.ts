import { LandBrush } from './land-brush.js';
import { forestWarnings } from './forest-path.js';
import {
  SURVIVAL_BIOMES, TERRAIN_ELEVATION_LIMIT, changeLandTrees, type LandTreePicture, applyMapDocumentV3Edit, clearWildGrowth, deckFaults, mapCellKey, mapDocumentUsesSurvivalIslandBase, resolvedMapCellAt, stairSupportTiles, terrainBrush, terrainPaintFaultMessage, terrainPaintFaultsOf, TerrainStroke, pavingFamilyOf, madeWayOf, resolvedMapBiomeAt, surveyMapDocument, terrainFaultMessage,
  type CellPart, type MapBiomeId, type MapDocumentV2, type MapDocumentV3, type MapObjectInstance, type MapPoint, type MapPrefabDocumentV2, type MapSurfaceKind, type TerrainPaint, type TerrainPaintFault, type WildRow,
} from '@orchard/sim';
import type { UiPoint } from '@orchard/ui/studio';
import { terrainElevationAt, terrainProjectedDepthForElevation } from '@orchard/engine';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import { mapEditorObjectOccupiedCells, mapEditorObjectPlacementConflict } from '../map/connected-object-footprint.js';
import { planMapEditorTransition, type MapEditorTransitionPlan } from '../map/transition-authoring.js';
import { changedBoxes } from './belongings.js';
import { thingTitle, worldThingName } from './things.js';
import { isPaintJob, PAINT_SETS, paintSet, type MapJob, type PaintJob, type PaintSet, type PaintShape } from './sets.js';

/** Something that was done to the map, by the name it is undone by. */
export interface PaintChange { readonly name: string; readonly set?: string; readonly prefab?: string; /** It changed names of the land. */ readonly regions?: true; readonly tiles: number; readonly at: MapPoint; /** Things that were left standing where they cannot stand. */ readonly standing?: readonly PaintFaultPlace[] }
/** One step of work. */
export interface PaintStep extends PaintChange { readonly from: MapDocumentV3; readonly to: MapDocumentV3 }
export interface PaintFaultPlace { /** The thing of the map that stands there. */ readonly id?: string; readonly kind: string; readonly words: string; readonly fresh: boolean; readonly tiles: readonly MapPoint[]; readonly at: MapPoint; /** What the fixes are looked up by; a thing that stands in the way has none. */ readonly fault: Pick<TerrainPaintFault, 'kind' | 'detail'> | null }
export interface PaintFix { readonly name: string; /** What it is called once it is done, in the undo label and the list of changes. */ readonly step: string; readonly lay: TerrainPaint; readonly tiles: readonly MapPoint[]; /** Tiles the fix is tried around. */ readonly left: number }
export interface PaintNews { readonly state: 'ready' | 'needs' | 'refused' | 'working'; readonly title: string; readonly words?: string }
/** One stroke covers no more than this, so a fill that finds a hole does not run over the island. */
export const PAINT_FILL_LIMIT = 6000;
const FAR = 24;
/** A fix by what it did: 'Take it down' says nothing any more when the spike is gone. */
const FIX_STEPS: Readonly<Record<string, string>> = {
  'bank_without_ground:Make it water': 'join two waters', 'bank_without_ground:Make it wider': 'widen a bank', 'water:Make it wider': 'widen the water', 'water:Fill it with grass': 'fill in a ditch',
  'cliff_too_thin:Make it wider': 'widen a ridge', 'cliff_too_thin:Take it down': 'level a spike', 'cliff_too_thin:Fill the gap': 'fill a gap',
  'ground_too_thin:Make it wider': 'widen a strip', 'ground_too_thin:Make it grass': 'grass over a strip', 'ground_too_thin:Paint it over': 'tidy up a patch', 'Make it a river': 'turn it into a river',
};
const fixStep = (kind: string, name: string): string => FIX_STEPS[`${kind}:${name}`] ?? FIX_STEPS[`${kind.split('_')[0]}:${name}`] ?? FIX_STEPS[name] ?? name.toLowerCase();

const plainWords = (words: string): string => words.replaceAll('cells', 'tiles').replace(/ \(([^)]*)\)$/u, '');
const lineOf = (from: MapPoint, to: MapPoint): MapPoint[] => {
  const steps = Math.max(Math.abs(to.tileX - from.tileX), Math.abs(to.tileY - from.tileY));
  return Array.from({ length: steps + 1 }, (_, step) => ({ tileX: Math.round(from.tileX + (to.tileX - from.tileX) * (steps === 0 ? 0 : step / steps)), tileY: Math.round(from.tileY + (to.tileY - from.tileY) * (steps === 0 ? 0 : step / steps)) }));
};
const boxOf = (from: MapPoint, to: MapPoint): MapPoint[] => {
  const left = Math.min(from.tileX, to.tileX), top = Math.min(from.tileY, to.tileY), width = Math.abs(from.tileX - to.tileX) + 1, height = Math.abs(from.tileY - to.tileY) + 1;
  return Array.from({ length: width * height }, (_, index) => ({ tileX: left + index % width, tileY: top + Math.floor(index / width) }));
};
export { boxOf as paintBox, lineOf as paintLine };
/** Tiles that touch belong to one place. */
export function paintPlaces(tiles: readonly MapPoint[]): MapPoint[][] {
  const left = new Map(tiles.map(tile => [mapCellKey(tile.tileX, tile.tileY), tile])), places: MapPoint[][] = [];
  while (left.size > 0) {
    const [first] = left.values(), place: MapPoint[] = [], next = [first!]; left.delete(mapCellKey(first!.tileX, first!.tileY));
    while (next.length > 0) { const tile = next.pop()!; place.push(tile); for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) { const key = mapCellKey(tile.tileX + dx, tile.tileY + dy), other = left.get(key); if (other) { left.delete(key); next.push(other); } } }
    places.push(place);
  }
  return places;
}
const middle = (tiles: readonly MapPoint[]): MapPoint => {
  const x = tiles.reduce((sum, tile) => sum + tile.tileX, 0) / tiles.length, y = tiles.reduce((sum, tile) => sum + tile.tileY, 0) / tiles.length;
  return tiles.reduce((best, tile) => Math.hypot(tile.tileX - x, tile.tileY - y) < Math.hypot(best.tileX - x, best.tileY - y) ? tile : best, tiles[0]!);
};
const grown = (tiles: readonly MapPoint[], by: number): MapPoint[] => [...new Map(tiles.flatMap(tile => terrainBrush(tile, by * 2 + 1, 'square')).map(tile => [mapCellKey(tile.tileX, tile.tileY), tile])).values()];

/** The hand on the map: what it holds, what it is doing, what it did. Knows nothing of buttons. */
export class MapPaintSession {
  job: MapJob = 'ground';
  readonly #chosen: Record<PaintJob, string> = { ground: 'land-meadow', water: 'river', path: 'setts', height: 'raise' };
  #land: LandBrush | null = null;
  get land(): LandBrush | null {
    const paint = this.set?.lay(0);
    if (paint?.kind !== 'land') return null;
    if (this.#land?.preset !== paint) this.#land = new LandBrush(paint);
    return this.#land;
  }
  treePicture: (assetName: string) => LandTreePicture | undefined = () => undefined;
  stepsHigh = 1;
  level: number | null = null;
  adjustHeight(by: number): void {
    if (this.set?.id === 'level') this.level = Math.max(-TERRAIN_ELEVATION_LIMIT, Math.min(TERRAIN_ELEVATION_LIMIT, (this.level ?? 0) + by));
    else this.stepsHigh = Math.max(1, Math.min(8, this.stepsHigh + by));
    this.invalidate();
  }
  brushSettings(set: PaintSet, plane: number): TerrainPaint {
    const lay = set.lay(plane);
    if (lay.kind === 'height') return { ...lay, change: lay.change * this.stepsHigh };
    if (lay.kind === 'level') return { ...lay, elevation: this.level ?? plane };
    return this.land?.settings() ?? lay;
  }
  size = 3; shape: PaintShape = 'brush'; stairWidth: 2 | 3 | 4 = 2;
  thing: MapPrefabDocumentV2 | null = null;
  hover: MapPoint | null = null;
  news: PaintNews | null = null;
  places: readonly PaintFaultPlace[] = []; chosenPlace = -1;
  /** All faults of the map, once the check has run. */
  survey: readonly PaintFaultPlace[] | null = null;
  readonly recent: string[] = ['setts', 'river', 'raise'];
  readonly stepTimes: number[] = [];
  #steps: PaintStep[] = []; #undone: PaintStep[] = [];
  #stroke: TerrainStroke | null = null; #start: MapPoint | null = null; #last: MapPoint | null = null; #plane = 0;
  #stairs: { readonly document: MapDocumentV3; readonly tiles: ReadonlySet<string> } | null = null;

  constructor(readonly model: MapEditorModel, readonly controller: MapEditorController, readonly renderer: MapEditorRenderer, readonly invalidate: () => void) {}

  // ---------- what the hand holds ----------
  get set(): PaintSet | null { return isPaintJob(this.job) ? paintSet(this.#chosen[this.job]) : null; }
  get stroke(): TerrainStroke | null { return this.#stroke; }
  get steps(): readonly PaintStep[] { return this.#steps; }
  /** What was done in an earlier visit, or before somebody else's map came under it: it waits to go live, but can only be thrown away as a whole. */
  earlier: readonly PaintChange[] = [];
  /** Steps that are on their way to the world: they can no longer be taken back one by one. */
  #sent = 0;
  /** Everything that waits to go live. */
  get changes(): readonly PaintChange[] { return [...this.earlier, ...this.#steps]; }
  get undoName(): string | null { return this.#steps.length > this.#sent ? this.#steps.at(-1)!.name : null; }
  get redoName(): string | null { return this.#undone.at(-1)?.name ?? null; }
  chooseJob(job: MapJob): void { this.cancel(); this.job = job; this.news = null; if (this.land) this.land.open = true; if (!isPaintJob(job)) this.shape = 'brush'; this.invalidate(); }
  chooseSet(id: string): void {
    const set = PAINT_SETS.find(entry => entry.id === id); if (!set) return;
    if (id.startsWith('forest-')) this.size = 2;
    this.job = set.job; this.#chosen[set.job] = id; if (this.land) this.land.open = true; const at = this.recent.indexOf(id); if (at >= 0) this.recent.splice(at, 1); this.recent.unshift(id); this.recent.length = Math.min(this.recent.length, 6);
    if (this.shape === 'pick') this.shape = 'brush'; this.invalidate();
  }
  changeSize(by: number): void { this.size = Math.max(1, Math.min(40, this.size + (this.size >= 10 ? by * 2 : by))); this.invalidate(); }

  // ---------- where it is ----------
  tileAt(point: UiPoint, plane?: number): MapPoint | null {
    if (plane === undefined) return this.controller.tileAtPoint(point);
    const { document } = this, terrain = this.renderer.inspectionTerrain(this.model.terrainIdentity()), world = this.controller.screenToWorld(point);
    const tileX = Math.floor(world.x / 16), tileY = Math.floor((world.y + (terrain ? terrainProjectedDepthForElevation(terrain, plane) : 0)) / 16);
    return tileX < 0 || tileY < 0 || tileX >= document.width || tileY >= document.height ? null : { tileX, tileY };
  }
  get document(): MapDocumentV3 { return this.model.document(); }
  elevationAt(tile: MapPoint): number { const terrain = this.renderer.inspectionTerrain(this.model.terrainIdentity()); return terrain ? terrainElevationAt(terrain, tile.tileX, tile.tileY) : 0; }
  /** The tiles the hand would cover now. */
  meant(): readonly MapPoint[] {
    if (this.hover === null || !isPaintJob(this.job) || this.shape === 'pick') return [];
    return this.shape === 'fill' ? [this.hover] : terrainBrush(this.hover, this.size);
  }

  // ---------- a stroke ----------
  press(point: UiPoint): boolean {
    const set = this.set, tile = this.tileAt(point); if (set === null || tile === null) return false;
    this.news = null; this.hover = tile;
    if (this.shape === 'pick') { this.pick(tile); return true; }
    if (this.land?.enabled.size === 0) {
      this.news = { state: 'needs', title: 'Tick a part of the land to paint.' }; this.invalidate(); return true;
    }
    this.#plane = this.elevationAt(tile);
    if (this.shape === 'fill') { const tiles = this.#area(tile); if (tiles === null) { this.news = { state: 'refused', title: 'That is too much for one go', words: `Fill stops at ${PAINT_FILL_LIMIT} tiles. Close the edge with a line first, or use a box.` }; this.invalidate(); return true; } this.lay(this.brushSettings(set, this.#plane), tiles, set.noun, set.id); return true; }
    if (!this.renderer.beginTerrainStroke(this.document)) { this.news = { state: 'working', title: 'One moment', words: 'The map is still being drawn.' }; this.invalidate(); return true; }
    this.#stroke = this.#newStroke(this.brushSettings(set, this.#plane)); this.#start = this.#last = tile; this.places = []; this.#step(this.#stroke.add(terrainBrush(tile, this.size)).changed); return true;
  }
  drag(point: UiPoint): void {
    const stroke = this.#stroke, last = this.#last; if (stroke === null || last === null) return;
    const tile = this.tileAt(point, this.job === 'height' ? this.#plane : undefined); if (tile === null || tile.tileX === last.tileX && tile.tileY === last.tileY) return;
    const began = performance.now(); this.#last = this.hover = tile;
    if (this.shape === 'brush') this.#step(stroke.add(lineOf(last, tile).flatMap(at => terrainBrush(at, this.size))).changed);
    else {
      // A line or a box is a new shape at every move: what the old one changed and what the new one changes is redrawn.
      const next = this.#newStroke(stroke.paint); next.add(this.shape === 'line' ? lineOf(this.#start!, tile).flatMap(at => terrainBrush(at, this.size)) : boxOf(this.#start!, tile));
      const keys = new Set([...stroke.cells().keys(), ...next.cells().keys()]); this.#stroke = next; this.#step([...keys].map(key => { const [x, y] = key.split(','); return { tileX: Number(x), tileY: Number(y) }; }));
    }
    this.stepTimes.push(performance.now() - began); if (this.stepTimes.length > 2000) this.stepTimes.shift();
  }
  #newStroke(lay: TerrainPaint): TerrainStroke {
    if (this.#stairs?.document !== this.document) this.#stairs = { document: this.document, tiles: stairSupportTiles(this.document) };
    return new TerrainStroke(this.document, lay, this.#stairs!.tiles);
  }
  #step(changed: readonly MapPoint[]): void {
    const stroke = this.#stroke; if (stroke === null) return;
    this.renderer.stepTerrainStroke(changed, key => { const [x, y] = key.split(','); return stroke.override(Number(x), Number(y)); }); this.invalidate();
  }
  release(): void { const stroke = this.#stroke, set = this.set; if (stroke !== null && set !== null) this.#finish(stroke, set.noun, set.id); }
  cancel(): void { if (this.#stroke === null) return; this.renderer.cancelTerrainStroke(); this.#stroke = null; this.#start = this.#last = null; this.places = []; this.invalidate(); }
  /** One stroke at once: a fill, or a fix that was offered. */
  lay(lay: TerrainPaint, tiles: readonly MapPoint[], name: string, set?: string): void {
    if (!this.renderer.beginTerrainStroke(this.document)) return;
    const stroke = this.#stroke = this.#newStroke(lay); this.#step(stroke.add(tiles).changed); this.#finish(stroke, name, set);
  }
  #finish(stroke: TerrainStroke, name: string, set?: string): void {
    this.#stroke = null; this.#start = this.#last = null;
    const from = this.document, rows = this.rows(), painted = stroke.finish();
    // A belt may touch tiles outside the brush. Only change trees directly under it.
    const covered = (point: MapPoint) => stroke.covers(point.tileX, point.tileY);
    const trees = stroke.paint.kind === 'land' && stroke.paint.parts.wood
      ? changeLandTrees(painted, { land: stroke.paint.land, rows, picture: this.treePicture,
        tiles: [...rows.filter(row => row.tree && covered(row)), ...painted.objects.filter(covered)] })
      : null;
    if (stroke.empty && !trees?.changed.length) {
      this.renderer.cancelTerrainStroke();
      const held = stroke.held().length;
      this.news = held ? { state: 'needs', title: 'The stairs hold this ground', words: 'Take the stairs away first, then change its height.' } : null;
      this.invalidate(); return;
    }
    const cells = [...stroke.cells().keys()].map(key => { const [x, y] = key.split(','); return { tileX: Number(x), tileY: Number(y) }; });
    const next = trees?.document ?? painted;
    const { document, moved, cleared, left } = clearWildGrowth(stroke.empty ? { ...next, revision: from.revision + 1 } : next,
      { before: from, ...stroke.closed(), rows, grown: this.renderer.grownPlants() });
    this.accept(document, true); this.renderer.finishTerrainStroke(document, this.model.terrainIdentity());
    const standing = new Map(document.objects.map(object => [object.id, object])), loose = stroke.unsettled().flatMap(({ id, reason }) => { const object = standing.get(id); return object ? [{ object, reason }] : []; });
    const fresh = stroke.faults().filter(fault => !fault.before);
    const inTheWay = [...left.map(({ kind, tileX, tileY }) => this.#stands(worldThingName(kind), { tileX, tileY }, 'A map cannot move it. Paint around it, or take this back.')),
      ...loose.map(({ object, reason }) => this.#stands(this.thingName(object.prefabId, true), object, reason === 'wet' ? 'The new water runs under it. Move it, or take the water back here.' : 'One side of it is higher than the other. Move it, or level the ground.'))];
    this.#remember({ from, to: document, name, ...(set ? { set } : {}), tiles: stroke.size, at: middle(cells.length ? cells : trees!.changed), ...(inTheWay.length > 0 ? { standing: inTheWay } : {}) });
    this.places = [...inTheWay, ...this.#placesOf(fresh), ...(stroke.paint.kind === 'forest' ? forestWarnings(document, true) : [])];
    this.chosenPlace = this.places.length > 0 ? 0 : -1;
    const held = stroke.held().length, wild = this.#wildWords(moved.length, cleared);
    this.news = held > 0 ? { state: 'ready', title: 'The stairs stayed as they were', words: `${held} tiles under and beside them kept their height and stay dry.` } : wild ? { state: 'ready', title: wild, words: 'Undo brings them back too.' } : null;
    this.invalidate();
  }
  #stands(name: string, { tileX, tileY, id }: MapPoint & { readonly id?: string }, words: string): PaintFaultPlace { const at = { tileX, tileY }; return { ...(id === undefined ? {} : { id }), kind: 'in_the_way', words: `${name} stands here. ${words}`, fresh: true, tiles: [at], at, fault: null }; }
  #wildWords(moved: number, cleared: number): string | null {
    const trees = moved === 0 ? '' : moved === 1 ? '1 tree moved aside' : `${moved} trees moved aside`, plants = cleared === 0 ? '' : cleared === 1 ? '1 plant cleared' : `${cleared} plants cleared`;
    return trees && plants ? `${trees}, ${plants}` : trees || plants || null;
  }
  /** What stands in the world around the camera. Lamps that the map itself puts up are things of the map, and people and animals walk on. */
  rows(): WildRow[] {
    return [...this.known, ...this.controller.liveMarkers().flatMap(marker => marker.entityKind === 'npc' || marker.entityKind === 'player' || marker.mapMaterialized || marker.spaceId !== 0 && marker.entityKind !== 'homestead' ? []
      : [{ id: marker.id, kind: marker.definitionId ?? marker.kind, tileX: marker.tileX, tileY: marker.tileY, tree: marker.entityKind === 'resource' && marker.layer === 'canopy' && marker.fixedResourceSite !== true }])];
  }
  /** Hives, crops, tilled soil and dropped goods: read once when the map opens, as Studio does not follow them. */
  known: readonly WildRow[] = [];
  /** Trees that a stroke will move are not drawn in it while it runs. */
  standing<T extends { readonly entityKind: string; readonly layer: string; readonly tileX: number; readonly tileY: number }>(markers: readonly T[]): readonly T[] {
    const stroke = this.#stroke; if (stroke === null || stroke.paint.kind !== 'water' && stroke.paint.kind !== 'path') return markers;
    return markers.filter(({ entityKind, layer, tileX, tileY }) => entityKind !== 'resource' || layer !== 'canopy' || !stroke.covers(tileX, tileY));
  }
  /** The model takes a whole map from this session only. */
  accept(document: MapDocumentV3, terrain: boolean): void { this.model['acceptDocument'](document, terrain, terrain); this.survey = null; }
  /** A change that another hand made, such as the names of the land: one step, undone by its name. */
  change(to: MapDocumentV3, change: PaintChange, terrain = false): void { const from = this.document; if (to === from) return; this.accept(to, terrain); this.#remember({ ...change, from, to }); this.invalidate(); }
  #remember(step: PaintStep): void { this.#steps.push(step); this.#undone = []; }

  // ---------- on its way to the world ----------
  /** What waits now goes to the world; whatever is painted from here on waits for the next time. */
  sending(): void { this.cancel(); this.#sent = this.#steps.length; this.#undone = []; }
  notSent(): void { this.#sent = 0; }
  /** The world has taken it. */
  wentLive(): void {
    this.earlier = []; this.#steps = this.#steps.slice(this.#sent); this.#sent = 0; this.#undone = []; this.places = []; this.chosenPlace = -1; this.survey = null;
    // Nothing is left to take back step by step: from here on the map before is brought back instead.
    if (this.#steps.length === 0 && !this.model.dirty()) this.model.reloadLatest();
  }
  /** Takes a whole map as one change: an old one that is brought back, or mine on top of what somebody else has made. */
  replace(document: MapDocumentV3, changes: readonly PaintChange[]): void {
    this.cancel(); this.model.reloadLatest(); this.accept({ ...document, revision: this.document.revision + 1 }, true); this.earlier = changes; this.#steps = []; this.#undone = []; this.#sent = 0; this.places = []; this.chosenPlace = -1; this.invalidate();
  }
  /** Throws away everything that waits. */
  startOver(): void { this.cancel(); this.model.reloadLatest(); this.earlier = []; this.#steps = []; this.#undone = []; this.#sent = 0; this.places = []; this.chosenPlace = -1; this.survey = null; this.news = { state: 'ready', title: 'Everything is as it is live' }; this.invalidate(); }
  /** Every place of the waiting changes that does not look right: what no tile can draw, and what stands where it cannot. */
  wrong(live: MapDocumentV3): readonly PaintFaultPlace[] {
    const { document } = this, faults = changedBoxes(live, document).flatMap(box => {
      const known = new Set(terrainPaintFaultsOf(live, box).map(({ kind, tileX, tileY }) => `${kind}:${tileX},${tileY}`));
      return terrainPaintFaultsOf(document, box).filter(({ kind, tileX, tileY }) => !known.has(`${kind}:${tileX},${tileY}`));
    }), objects = new Map(document.objects.map(object => [object.id, object]));
    const standing = this.changes.flatMap(change => (change.standing ?? []).filter(({ id, at }) => {
      if (id !== undefined) { const object = objects.get(id); return object !== undefined && object.tileX === at.tileX && object.tileY === at.tileY; }
      const then = (change as Partial<PaintStep>).to, key = mapCellKey(at.tileX, at.tileY); return then === undefined || then.cells[key] === document.cells[key];
    }));
    const oldDecks = this.#deckPlaces(live, false);
    return [...new Map(standing.map(place => [`${place.id ?? ''}:${place.at.tileX},${place.at.tileY}`, place])).values(), ...this.#placesOf(faults), ...this.#deckPlaces(document, true).filter(({ words, at }) => !oldDecks.some(old => old.words === words && old.at.tileX === at.tileX && old.at.tileY === at.tileY))];
  }

  #area(start: MapPoint): MapPoint[] | null {
    const { document } = this, cellsOf = document as unknown as MapDocumentV2;
    const kind = (x: number, y: number) => { const cell = resolvedMapCellAt(cellsOf, x, y); return `${cell.parts?.find(p => p.slot === 'land')?.family ?? ''}:${cell.parts?.find(p => p.slot === 'ground')?.family ?? ''}:${resolvedMapBiomeAt(document, x, y)}:${cell.elevation}:${(pavingFamilyOf(cell.parts) ?? madeWayOf(cell.parts))?.id ?? ''}`; };
    const same = kind(start.tileX, start.tileY), seen = new Set([mapCellKey(start.tileX, start.tileY)]), found = [start];
    for (let at = 0; at < found.length; at += 1) {
      const { tileX, tileY } = found[at]!;
      for (const [x, y] of [[tileX + 1, tileY], [tileX - 1, tileY], [tileX, tileY + 1], [tileX, tileY - 1]] as const) {
        const key = mapCellKey(x, y); if (x < 0 || y < 0 || x >= document.width || y >= document.height || seen.has(key)) continue; seen.add(key);
        if (kind(x, y) === same) { found.push({ tileX: x, tileY: y }); if (found.length > PAINT_FILL_LIMIT) return null; }
      }
    }
    return found;
  }
  pick(tile: MapPoint): void {
    const { document } = this, cell = resolvedMapCellAt(document as unknown as MapDocumentV2, tile.tileX, tile.tileY), family = pavingFamilyOf(cell.parts) ?? madeWayOf(cell.parts), biome = resolvedMapBiomeAt(document, tile.tileX, tile.tileY);
    const wood = cell.parts?.find(p => p.slot === 'forest')?.family;
    const painted = cell.parts?.find(p => p.slot === 'land')?.family;
    const ground = cell.parts?.find(p => p.slot === 'ground')?.family;
    const land = painted && PAINT_SETS.find(set => {
      const lay = set.lay(0);
      return lay.kind === 'land' && lay.land === painted && (painted !== 'green' || lay.parts.ground === (ground === 'forest' || ground === 'heath' ? ground : 'own'));
    });
    const found = land ? land.id : wood === 'covered' || wood === 'under' ? 'forest-' + wood : family ? PAINT_SETS.find(set => { const lay = set.lay(0); return lay.kind === 'path' && lay.family === family.id; })?.id : PAINT_SETS.find(set => { const lay = set.lay(0); return (lay.kind === 'ground' || lay.kind === 'water') && lay.biome === biome; })?.id;
    if (found) { this.chooseSet(found); this.news = { state: 'ready', title: `Picked ${paintSet(found).name}` }; } else this.news = { state: 'needs', title: 'Nothing to pick here', words: 'This ground is not on the shelf yet.' };
    this.shape = 'brush'; this.invalidate();
  }
  /** What a tile is, in plain words. */
  words(tile: MapPoint): readonly string[] {
    const { document } = this, key = mapCellKey(tile.tileX, tile.tileY), live = this.#stroke?.cellAt(tile.tileX, tile.tileY);
    let parts: readonly CellPart[] | undefined;
    let biome: MapBiomeId;
    let elevation: number;
    let surface: MapSurfaceKind | undefined;
    if (live) {
      parts = live.parts;
      biome = live.biome;
      elevation = live.elevation;
      surface = live.surface;
    } else {
      const authored = document.cells[key];
      const terrain = this.renderer.inspectionTerrain(this.model.terrainIdentity()) ?? null;
      const localX = terrain ? tile.tileX - (terrain.originX ?? 0) : -1;
      const localY = terrain ? tile.tileY - (terrain.originY ?? 0) : -1;
      const index = terrain && Number.isInteger(localX) && Number.isInteger(localY)
        && localX >= 0 && localY >= 0 && localX < terrain.width && localY < terrain.height
        ? localY * terrain.width + localX : -1;
      if (terrain && index >= 0) {
        parts = authored?.parts;
        elevation = authored?.elevation ?? terrain.elevations[index]!;
        const terrainBiome = authored?.biome
          ?? (authored?.surface === undefined && authored?.feature === undefined ? SURVIVAL_BIOMES[terrain.biomes[index]!] : undefined);
        biome = terrainBiome ?? resolvedMapBiomeAt(document, tile.tileX, tile.tileY);
        if (biome === 'freshwater') {
          surface = authored?.surface
            ?? terrain.authoredSurfaces?.[index]
            ?? (authored?.biome === undefined
              ? (mapDocumentUsesSurvivalIslandBase(document) ? 'water' : document.baseSurface)
              : resolvedMapCellAt(document as unknown as MapDocumentV2, tile.tileX, tile.tileY).surface);
        }
      } else {
        const resolved = resolvedMapCellAt(document as unknown as MapDocumentV2, tile.tileX, tile.tileY);
        parts = resolved.parts;
        elevation = resolved.elevation;
        surface = resolved.surface;
        biome = resolvedMapBiomeAt(document, tile.tileX, tile.tileY);
      }
    }
    const family = pavingFamilyOf(parts) ?? madeWayOf(parts), bank = biome === 'freshwater' && surface === 'grass';
    const name = family?.label ?? (bank ? 'River bank' : PAINT_SETS.find(set => { const lay = set.lay(0); return (lay.kind === 'ground' || lay.kind === 'water') && lay.biome === biome; })?.name ?? biome.replaceAll('_', ' ').replace(/^./u, letter => letter.toUpperCase()));
    const paint = this.set && this.brushSettings(this.set, elevation);
    const target = paint?.kind === 'height' ? Math.max(-TERRAIN_ELEVATION_LIMIT, Math.min(TERRAIN_ELEVATION_LIMIT, elevation + paint.change)) : paint?.kind === 'level' ? paint.elevation : null;
    const height = target !== null && !live ? `Height ${elevation} to ${target}` : `Height ${elevation}`;
    return [name, height, `${tile.tileX}, ${tile.tileY}`, ...(document.cells[key]?.collision === 'force_block' ? ['Closed'] : [])];
  }

  // ---------- faults and what helps ----------
  #placesOf(faults: readonly Omit<TerrainPaintFault, 'before'>[]): PaintFaultPlace[] {
    const kinds = new Map<string, Omit<TerrainPaintFault, 'before'>[]>(); for (const fault of faults) { const key = `${fault.kind}|${fault.detail}`; kinds.set(key, [...(kinds.get(key) ?? []), fault]); }
    return [...kinds.values()].flatMap(group => paintPlaces(group).map(tiles => ({ kind: group[0]!.kind, words: plainWords(terrainPaintFaultMessage(group[0]!)), fresh: true, tiles, at: middle(tiles), fault: group[0]! })));
  }
  readonly #fixes = new WeakMap<PaintFaultPlace, { readonly document: MapDocumentV3; readonly fixes: readonly PaintFix[] }>(); #trying = false;
  /** The ways out for one place. Trying them takes a moment, so they come after the picture of the stroke, and only for the place that is looked at. */
  fixesOf(place: PaintFaultPlace): readonly PaintFix[] {
    if (place.fault === null) return []; const { document } = this, known = this.#fixes.get(place); if (known?.document === document) return known.fixes;
    if (!this.#trying) { this.#trying = true; setTimeout(() => { this.#trying = false; if (this.document !== document || this.#stroke !== null) return; this.#fixes.set(place, { document, fixes: this.fixes(place.fault!, place.tiles) }); this.invalidate(); }, 40); }
    return [];
  }
  /** Ways out that were tried and leave fewer faults than there are now, the best first. */
  fixes(fault: Pick<TerrainPaintFault, 'kind' | 'detail'>, tiles: readonly MapPoint[]): PaintFix[] {
    if (tiles.length > 400) return [];
    const at = middle(tiles), { document } = this, biome = resolvedMapBiomeAt(document, at.tileX, at.tileY), elevation = resolvedMapCellAt(document as unknown as MapDocumentV2, at.tileX, at.tileY).elevation, wide = grown(tiles, 1), wider = grown(tiles, 2);
    const grass: TerrainPaint = { kind: 'ground', biome: 'meadow', surface: 'grass' }, water: TerrainPaint = { kind: 'water', biome: 'freshwater' };
    const ideas: { name: string; lay: TerrainPaint; tiles: readonly MapPoint[] }[] = [];
    if (fault.kind === 'bank_without_ground') ideas.push({ name: 'Make it water', lay: water, tiles }, { name: 'Make it wider', lay: grass, tiles: wide });
    else if (fault.kind === 'water_closed_by_banks' || fault.kind === 'water_pinched') ideas.push({ name: 'Make it wider', lay: water, tiles: wide }, { name: 'Fill it with grass', lay: grass, tiles: wide });
    else if (fault.kind === 'cliff_too_thin') ideas.push({ name: 'Make it wider', lay: { kind: 'level', elevation }, tiles: wide }, { name: 'Take it down', lay: { kind: 'level', elevation: elevation - 1 }, tiles }, { name: 'Fill the gap', lay: { kind: 'level', elevation: elevation + 1 }, tiles });
    else if (fault.kind === 'ground_too_thin') { const set = PAINT_SETS.find(entry => { const lay = entry.lay(0); return lay.kind === 'ground' && lay.biome === biome; }); if (set) ideas.push({ name: 'Make it wider', lay: set.lay(0), tiles: wide }); ideas.push({ name: 'Make it grass', lay: grass, tiles });
      // A crumb that the brush left over goes to the ground around it.
      const around = new Map<string, number>(), own = new Set(tiles.map(tile => mapCellKey(tile.tileX, tile.tileY))); for (const tile of wide) if (!own.has(mapCellKey(tile.tileX, tile.tileY))) { const other = resolvedMapBiomeAt(document, tile.tileX, tile.tileY); if (other !== biome) around.set(other, (around.get(other) ?? 0) + 1); }
      const most = [...around].sort((a, b) => b[1] - a[1])[0]?.[0], over = PAINT_SETS.find(entry => { const lay = entry.lay(0); return lay.kind === 'ground' && lay.biome === most; }); if (over) ideas.push({ name: 'Paint it over', lay: over.lay(0), tiles }); }
    else if (fault.kind === 'ground_border_missing') ideas.push({ name: 'Put grass between', lay: grass, tiles: wide }, { name: 'More grass between', lay: grass, tiles: wider });
    else if (fault.kind === 'water_drop_without_fall' || fault.kind === 'fall_off_river' || fault.kind === 'fall_without_cliff') ideas.push(...this.#straightCliff(tiles), ...this.#straightRiver(tiles), { name: 'Make it a river', lay: water, tiles: wide });
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }; for (const { tileX, tileY } of tiles) { box.minX = Math.min(box.minX, tileX); box.minY = Math.min(box.minY, tileY); box.maxX = Math.max(box.maxX, tileX); box.maxY = Math.max(box.maxY, tileY); }
    const around = { minX: Math.max(0, box.minX - 6), minY: Math.max(0, box.minY - 6), maxX: Math.min(document.width - 1, box.maxX + 6), maxY: Math.min(document.height - 1, box.maxY + 6) }, now = terrainPaintFaultsOf(document, around).length;
    const tried = ideas.map(idea => { const stroke = this.#newStroke(idea.lay); stroke.add(idea.tiles); if (stroke.empty) return { ...idea, step: '', left: Infinity }; const cells = { ...Object.fromEntries(stroke.cells()) }, after = { ...document, cells: Object.assign(Object.create(document.cells) as MapDocumentV3['cells'], cells) }; return { ...idea, step: fixStep(fault.kind, idea.name), left: terrainPaintFaultsOf(after, around).length }; });
    return tried.filter(({ left }) => left < now).sort((a, b) => a.left - b.left).filter((fix, index, all) => all.findIndex(({ name }) => name === fix.name) === index).slice(0, 3);
  }
  /** A river needs a cliff without a step: the tiles between the highest and the lowest edge go down, or up. */
  #straightCliff(tiles: readonly MapPoint[]): { name: string; lay: TerrainPaint; tiles: MapPoint[] }[] {
    const name = 'Straighten the cliff', xs = tiles.map(({ tileX }) => tileX), left = Math.min(...xs), right = Math.max(...xs), height = (x: number, y: number) => resolvedMapCellAt(this.document as unknown as MapDocumentV2, x, y).elevation;
    // A river may come down more than one cliff in the same place: every cliff is looked at by itself, by the height of its foot.
    const rows = tiles.map(({ tileY }) => tileY), top = Math.min(...rows) - 4, bottom = Math.max(...rows) + 4, feet = new Set<number>(); for (let y = top; y <= bottom; y += 1) feet.add(height(left, y));
    return [...feet].flatMap(foot => [1, 2].flatMap(room => {
      const columns = Array.from({ length: right - left + 1 + room * 2 }, (_, index) => left - room + index);
      const edges = columns.flatMap(x => { for (let y = bottom; y > top; y -= 1) if (height(x, y) > foot && height(x, y + 1) <= foot) return [y]; return []; });
      if (edges.length === 0) return []; const first = Math.min(...edges), last = Math.max(...edges); if (first === last) return [];
      const step = columns.flatMap(tileX => Array.from({ length: last - first }, (_, index) => ({ tileX, tileY: first + 1 + index })));
      return [foot, foot + 1].map(elevation => ({ name, lay: { kind: 'level', elevation } as const, tiles: step }));
    }));
  }
  /** A river that bends right at its waterfall: the bend is filled in, or the narrow side made as wide as the rest. */
  #straightRiver(tiles: readonly MapPoint[]): { name: string; lay: TerrainPaint; tiles: MapPoint[] }[] {
    const name = 'Straighten the river', xs = tiles.map(({ tileX }) => tileX), ys = tiles.map(({ tileY }) => tileY), left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    const rows = Array.from({ length: bottom - top + 3 }, (_, index) => top - 1 + index), wet = (tileX: number, tileY: number) => resolvedMapBiomeAt(this.document, tileX, tileY) === 'freshwater' || resolvedMapBiomeAt(this.document, tileX, tileY) === 'waterfall';
    const grass: TerrainPaint = { kind: 'ground', biome: 'meadow', surface: 'grass' }, water: TerrainPaint = { kind: 'water', biome: 'freshwater' }, inside = Array.from({ length: Math.max(0, right - left - 1) }, (_, index) => left + 1 + index);
    return [...[[left - 1, left - 2], [right + 1, right + 2], [left - 1, left - 2, right + 1, right + 2], [left], [right]].map(columns => ({ name, lay: grass, tiles: rows.flatMap(tileY => columns.map(tileX => ({ tileX, tileY }))).filter(({ tileX, tileY }) => wet(tileX, tileY)) })),
      { name, lay: water, tiles: rows.flatMap(tileY => inside.map(tileX => ({ tileX, tileY }))) }].filter(({ tiles: all }) => all.length > 0);
  }
  applyFix(place: PaintFaultPlace, fix: PaintFix): void { this.lay(fix.lay, fix.tiles, fix.step); if (this.places.length === 0) this.news = { state: 'ready', title: 'Mended' }; this.invalidate(); }
  runCheck(): void {
    const groups = surveyMapDocument(this.document);
    this.survey = groups.map(fault => { const tiles = fault.tiles.map(([tileX, tileY]) => ({ tileX, tileY })); return { kind: fault.kind, words: plainWords(terrainFaultMessage(fault)), fresh: false, tiles, at: middle(tiles), fault }; });
    this.survey = [...this.survey, ...this.#deckPlaces(this.document, false), ...forestWarnings(this.document, false)];
    this.invalidate();
  }
  /** Decks nobody gets onto, or with land in them. */
  #deckPlaces(document: MapDocumentV3, fresh: boolean): PaintFaultPlace[] { return deckFaults(document).map(({ words, tiles }) => ({ kind: 'deck', words, fresh, tiles, at: middle(tiles), fault: null })); }

  // ---------- stairs ----------
  /** The flight that fits nearest to the pointer, or what is in the way of one. */
  stairsAt(tile: MapPoint): MapEditorTransitionPlan | null {
    const terrain = this.renderer.inspectionTerrain(this.model.terrainIdentity()); if (terrain === null) return null;
    let near: MapEditorTransitionPlan | null = null;
    for (const [dy, dx] of [[0, 0], [1, 0], [-1, 0], [2, 0], [-2, 0], [0, -1], [0, 1], [3, 0], [-3, 0], [1, -1], [1, 1], [-1, -1], [-1, 1]] as const) {
      const x = tile.tileX + dx, y = tile.tileY + dy, low = terrainElevationAt(terrain, x, y), high = terrainElevationAt(terrain, x, y - 1); if (high <= low) continue;
      const plan = planMapEditorTransition(this.document, { tileX: x, tileY: y }, { tileX: x, tileY: y - (high - low) }, 'slope', this.stairWidth, terrain);
      if (plan.error === null) return plan; near ??= plan;
    }
    return near;
  }
  placeStairs(plan: MapEditorTransitionPlan): void {
    if (plan.command === null) return; const from = this.document, built = applyMapDocumentV3Edit(from, { kind: 'terrain', command: plan.command }).document; if (built === from) return;
    // The flight itself and the tile before and behind it stay open.
    const closed = plan.transitions.flatMap(({ lowerTileX, lowerTileY, upperTileY }) => Array.from({ length: lowerTileY - upperTileY + 3 }, (_, index) => ({ tileX: lowerTileX, tileY: upperTileY - 1 + index })));
    const { document, moved, cleared } = clearWildGrowth(built, { before: from, closed, rows: this.rows() });
    this.accept(document, true); this.#remember({ from, to: document, name: 'steps', tiles: plan.transitions.length, at: plan.from }); const wild = this.#wildWords(moved.length, cleared); this.news = { state: 'ready', title: 'Steps are in place', ...(wild ? { words: `${wild}.` } : {}) }; this.invalidate();
  }

  // ---------- things ----------
  thingAt(prefab: MapPrefabDocumentV2, tile: MapPoint, id: string): MapObjectInstance {
    const known = this.document.objects.find(object => object.prefabId === prefab.id);
    return { ...(known ?? { layer: prefab.placements[0]?.layer === 'ground' ? 'ground' : 'objects', quarterTurns: 0, flipX: false, enabled: true }), id, prefabId: prefab.id, prefabRevision: prefab.revision, tileX: tile.tileX, tileY: tile.tileY, elevation: this.elevationAt(tile), enabled: true } as MapObjectInstance;
  }
  footprint(object: MapObjectInstance): readonly MapPoint[] { return mapEditorObjectOccupiedCells(this.document, object); }
  inTheWay(object: MapObjectInstance): string | null { return mapEditorObjectPlacementConflict(this.document, object); }
  placeThings(prefab: MapPrefabDocumentV2, tiles: readonly MapPoint[], name: string): number {
    const from = this.document, known = from.prefabs.some(({ id }) => id === prefab.id), stamp = Date.now().toString(36), base = known ? from : { ...from, prefabs: [...from.prefabs, prefab] };
    // A wall goes where it is drawn: what grows there makes room. Other things look for a free place.
    const wall = this.job === 'walls' ? tiles.flatMap((tile, index) => this.footprint(this.thingAt(prefab, tile, `studio-${stamp}-${index}`))) : [];
    const { document: next, moved, cleared } = clearWildGrowth(base, { before: from, closed: wall, rows: wall.length > 0 ? this.rows() : [] });
    const objects = [...next.objects]; let placed = 0;
    for (const tile of tiles) { const object = this.thingAt(prefab, tile, `studio-${stamp}-${placed}`); if (mapEditorObjectPlacementConflict({ ...next, objects }, object) !== null) continue; objects.push(object); placed += 1; }
    if (placed === 0) return 0;
    const to = { ...next, revision: from.revision + 1, objects }, wild = this.#wildWords(moved.length, cleared); this.accept(to, false); this.#remember({ from, to, name, prefab: prefab.id, tiles: placed, at: tiles[0]! });
    if (wild) this.news = { state: 'ready', title: wild, words: 'Undo brings them back too.' }; this.invalidate(); return placed;
  }
  moveThing(id: string, tile: MapPoint): boolean {
    const from = this.document, object = from.objects.find(entry => entry.id === id); if (!object || object.tileX === tile.tileX && object.tileY === tile.tileY) return false;
    const moved = { ...object, tileX: tile.tileX, tileY: tile.tileY, elevation: this.elevationAt(tile) }; if (this.inTheWay(moved) !== null) { this.news = { state: 'refused', title: 'Something stands there already' }; this.invalidate(); return false; }
    const to = { ...from, revision: from.revision + 1, objects: from.objects.map(entry => entry.id === id ? moved : entry) }; this.accept(to, false);
    this.#remember({ from, to, name: `moving ${this.thingName(object.prefabId)}`, prefab: object.prefabId, tiles: 1, at: tile }); this.invalidate(); return true;
  }
  removeThing(id: string): void {
    const from = this.document, object = from.objects.find(entry => entry.id === id); if (!object) return; const to = { ...from, revision: from.revision + 1, objects: from.objects.filter(entry => entry.id !== id) };
    this.accept(to, false); this.#remember({ from, to, name: `taking away ${this.thingName(object.prefabId)}`, prefab: object.prefabId, tiles: 1, at: object }); this.invalidate();
  }
  mirrorThing(id: string): void {
    const from = this.document, object = from.objects.find(entry => entry.id === id); if (!object) return; const to = { ...from, revision: from.revision + 1, objects: from.objects.map(entry => entry.id === id ? { ...entry, flipX: !entry.flipX } : entry) };
    this.accept(to, false); this.#remember({ from, to, name: `mirroring ${this.thingName(object.prefabId)}`, prefab: object.prefabId, tiles: 1, at: object }); this.invalidate();
  }
  thingName(prefabId: string, first = false): string {
    const prefab = this.document.prefabs.find(({ id }) => id === prefabId), name = prefab ? thingTitle(prefab.title, prefab.placements[0]?.assetName ?? prefab.title) : 'Thing';
    return first ? name : name.toLowerCase();
  }
  /** The thing whose own tiles hold this one, the nearest foot first. */
  thingUnder(tile: MapPoint): MapObjectInstance | null {
    let best: MapObjectInstance | null = null;
    for (const object of this.document.objects) {
      if (!object.enabled || object.layer === 'ground' || Math.abs(object.tileX - tile.tileX) > FAR || Math.abs(object.tileY - tile.tileY) > FAR) continue;
      if (this.footprint(object).some(cell => cell.tileX === tile.tileX && cell.tileY === tile.tileY) && (best === null || object.tileY >= best.tileY)) best = object;
    }
    return best;
  }

  undo(): void { this.cancel(); if (this.#steps.length <= this.#sent) return; const step = this.#steps.pop(); if (step) this.#undone.push(step); this.model.undo(); this.places = []; this.survey = null; this.news = step ? { state: 'ready', title: `Took back: ${step.name}` } : null; this.invalidate(); }
  redo(): void { this.cancel(); const step = this.#undone.pop(); if (!step) return; this.#steps.push(step); this.model.redo(); this.places = []; this.survey = null; this.news = { state: 'ready', title: `Done again: ${step.name}` }; this.invalidate(); }
}
