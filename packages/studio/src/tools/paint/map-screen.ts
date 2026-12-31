import { landPanel } from './land-brush.js';
import { forestTiles } from './forest-path.js';
import { deckFloorId, deckLayer, type MapDocumentV3, type MapObjectInstance, type MapPoint, type MapPrefabDocumentV2 } from '@orchard/sim';
import { CanvasTextEditor, studioShelfRun, uiStudioLook, ui, uiFixed, UI_STUDIO_JOBS, UI_STUDIO_SHELF, type UiElement, type UiPoint, type UiRect, type UiStudioPictureSource, type UiStudioStageName } from '@orchard/ui/studio';
import { deckView } from '@orchard/engine/deck-view';
import { terrainProjectedDepthForElevation, WALK_SOLES, type TerrainArray, type WalkArea } from '@orchard/engine';
import type { MapEditorController, MapEditorLiveMarker } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import { MapEditorRenderer } from '../map/editor-renderer.js';
import type { TerrainAuthoringPalette } from '../map/terrain-authoring-palette.js';
import { PAINT_MARKS } from '../map/spatial-colours.js';
import { walkSwatch, WalkView, type WalkSource } from '../map/walk-view.js';
import { BackdropCache, hatchGround, clipPaintSide, drawPaintCurtain, drawPaintDusk, drawPaintPin, drawPaintTiles, paintTileCorner, type PaintView } from '../map/paint-overlays.js';
import type { StudioFrameApp } from './app.js';
import { BridgeHand, BRIDGE_PICTURE, bridgeShelf } from './bridges.js';
import { DeckHand, DECK_PICTURE, deckShelf } from './decks.js';
import { HouseHand, HOUSE_PICTURE, housePanel, houseShelf } from './houses.js';
import type { HousePointer } from '@orchard/sim/house-brush';
import { keepChanges, keepPlace, keptChanges, keptPlace } from './drafts.js';
import { MapGoLive } from './go-live.js';
import { beforeWindow, publishWindow } from './publish-window.js';
import type { MapPaintSession, PaintChange, PaintFaultPlace } from './session.js';
import { RegionHand, REGION_SHAPES } from './regions.js';
import { regionShelf, regionsPanel } from './regions-panel.js';
import { contentBeforeWindow, contentNews, contentPublishWindow } from './content-publish.js';
import { PrivateLand } from './private-land-hand.js';
import { isPaintJob, JOB_SAMPLES, MAP_JOB_KEYS, MAP_JOBS, PAINT_SHAPES, paintSet, paintSetsOf, STEPS_SAMPLE, type MapJob } from './sets.js';
import { drawnThing, mapThings, THING_KINDS, type Thing, type ThingKind } from './things.js';
import { ThingPage } from './thing-page.js';
import { forestLook, paintedLook } from './painted-look.js';

export type MapPanel = 'layers' | 'publish' | 'before' | 'things' | 'sets' | null;
/** The parts of the map in the words of the people who work on it. */
const LAYERS: readonly { readonly name: string; readonly words: string; readonly ids: readonly string[] }[] = [
  { name: 'Land', words: 'Ground, water, paths, cliffs', ids: ['generated_base', 'terrain'] }, { name: 'Ground details', words: 'Stones, ruts, puddles', ids: ['ground'] }, { name: 'Things', words: 'Houses, trees, furniture', ids: ['objects', 'canopy'] },
  { name: 'Machines and chests', words: 'What players use', ids: ['gameplay'] }, { name: "Players' own", words: 'Never changed from here', ids: ['player_owned'] }, { name: 'Names and signs', words: 'Marks for the game', ids: ['anchors'] },
];
const PLACES: readonly { readonly name: string; readonly at: MapPoint; readonly words: string }[] = [
  { name: 'Willowharbour', at: { tileX: 148, tileY: 398 }, words: 'The harbour town' }, { name: 'Lighthouse', at: { tileX: 201, tileY: 384 }, words: 'The east quay' }, { name: 'North cliffs', at: { tileX: 372, tileY: 342 }, words: 'Three steps up' },
  { name: 'Cinderwake', at: { tileX: 706, tileY: 136 }, words: 'The volcano' }, { name: 'South road', at: { tileX: 449, tileY: 497 }, words: 'Down to the beach' },
];
/** The colours of the walking view, in the order of what one asks first. */
const WALK_LEGEND: readonly (readonly [WalkArea, string, string])[] = [['blocked', 'Blocked', 'A thing or a wall stands here'], ['behind', 'Covered', 'One can stand here, partly hidden'], ['hidden', 'All covered', 'Free, but no door or find belongs here'], ['under', 'Under', 'Below an arch or a gate']];
const WALK_WORDS: Readonly<Record<WalkArea, string>> = { free: 'Free', blocked: 'Blocked', behind: 'Covered', hidden: 'All covered', under: 'Under something' };
const RIGHT = 188;
const DRAWN_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** The map editor: the jobs on the left, what the job works with at the foot, and the map in all the rest. */
export class MapScreen {
  #asPlayers = false;
  panel: MapPanel = null; grid = false; /** Shows where people can walk, and whether all of it is drawn. */ walking = false; walkReady = false; curtain: number | null = null; selected: string | null = null; thingKind: ThingKind | 'often' = 'often'; row = false;
  /** Private areas, the second list of the Regions tool. */ readonly privacy: PrivateLand = new PrivateLand(this);
  readonly regions: RegionHand; readonly bridges: BridgeHand; readonly decks: DeckHand; readonly houses: HouseHand; readonly goLive: MapGoLive; /** The second yes to throwing everything away, and to bringing back a map. */ sureToThrow = false; sureToBring: string | null = null;
  /** What somebody says they did, for the list of maps. */
  note = new CanvasTextEditor({ maxLength: 120 });
  readonly #search: CanvasTextEditor; readonly #favourites = new Set<string>(JSON.parse(localStorage.getItem('orchard:studio:favourites') ?? '["White picket fence","Hedge"]') as string[]);
  #framed = false; #bounds: UiRect = { x: 0, y: 0, width: 0, height: 0 }; #pan: { point: UiPoint; camera: { x: number; y: number; zoom: number } } | null = null; #space = false; #touches = new Map<number, UiPoint>(); #pinch = false;
  #curtainHeld = false; #moving: { id: string; start: UiPoint; went: boolean } | null = null; #rowStart: MapPoint | null = null; #things: { document: MapDocumentV3['prefabs']; things: Thing[] } | null = null;
  #liveSide: { document: MapDocumentV3; renderer: MapEditorRenderer; model: MapEditorModel } | null = null; #ghost: { key: string; document: MapDocumentV3; model: MapEditorModel } | null = null; #rows: unknown = null;

  readonly #walk = new WalkView(() => this.app.root.invalidate()); #point: UiPoint | null = null;
  readonly #backdrop = new BackdropCache();

  constructor(readonly app: StudioFrameApp, readonly session: MapPaintSession, readonly palette: TerrainAuthoringPalette) { this.#search = new CanvasTextEditor({ maxLength: 40, onChange: () => app.refresh() }); if (!app.game) window.addEventListener('keyup', this.keyUp); window.addEventListener('pagehide', this.keep);
    this.bridges = new BridgeHand(session, () => app.refresh()); this.decks = new DeckHand(session, () => app.refresh()); this.houses = new HouseHand(session, () => app.refresh()); this.regions = new RegionHand(session, () => app.refresh()); this.goLive = new MapGoLive(session, () => app.controller.liveAdapter(), () => app.registry, () => app.refresh(), undefined, app.game?.published, () => {
      this.note = new CanvasTextEditor({ maxLength: 120 });
      if (this.panel === 'publish' && session.changes.length === 0) this.panel = null;
    }); this.live();
    // The draft of an earlier visit is still there: say so, by the names it was made under.
    if (session.model.dirty()) session.earlier = keptChanges(this.drafts, session.model.baseRevision(), keptPlace(this.drafts)?.at ?? PLACES[0]!.at, 1);
  }
  get drafts() { return this.app.game?.drafts ?? localStorage; }
  /** What the next visit goes on with. */
  readonly keep = (): void => { const { session } = this; keepChanges(this.drafts, session.model.baseRevision(), session.model.dirty() ? session.changes : []); if (this.#framed) keepPlace(this.drafts, { at: this.middle(), zoom: this.view.zoom }); };
  dispose(): void { this.keep(); window.removeEventListener('keyup', this.keyUp); window.removeEventListener('pagehide', this.keep); clearTimeout(this.#measuring); this.#backdrop.dispose(); this.session.model.dispose(); this.session.renderer.dispose(); this.#walk.dispose(); this.#liveSide?.renderer.dispose(); }
  live(): void {
    const { session, app } = this, view = app.controller.liveAdapter()?.view(); session.model.reconcileLiveHead(); if (view?.mapDocument) session.renderer.asLive(view.mapDocument); this.goLive.follow();
    if (view?.rows && this.#rows !== view.rows) { this.#rows = view.rows; session.controller.setLiveRows(view.rows, app.registry); }
  }

  // ---------- what others ask of it ----------
  /** The tile in the middle of the picture. */
  middle(): MapPoint { const { x, y, zoom } = this.view, { document } = this.session, tile = (from: number, size: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor((from + size / 2 / zoom) / 16))); return { tileX: tile(x, this.#bounds.width, document.width), tileY: tile(y, this.#bounds.height, document.height) }; }
  /** Where one was last time, or what was painted last. */
  lastPlace(): MapPoint { return this.session.changes.at(-1)?.at ?? (this.#framed ? this.middle() : keptPlace(this.drafts)?.at ?? PLACES[0]!.at); }
  #measured: MapDocumentV3 | null = null; #measuring: ReturnType<typeof setTimeout> | undefined;
  /** How many places of my changes do not look right yet, counted a moment after each change. */
  get wrong(): number {
    const { session, goLive } = this; if (session.document !== this.#measured) { this.#measured = session.document; clearTimeout(this.#measuring); this.#measuring = setTimeout(() => { if (session.stroke !== null) { this.#measured = null; return; } goLive.measure(); this.keep(); this.app.refresh(); }, 500); }
    return (goLive.wrong ?? session.places.filter(place => place.fresh)).length;
  }
  showWrong(): void { this.thingPage = null; this.goLive.measure(); this.session.places = this.goLive.wrong ?? this.session.places; this.panel = null; this.showPlace(0); }
  /** A gesture is under way on the map. */
  get busy(): boolean { return this.session.stroke !== null || this.#landHand.busy || this.bridges.busy || this.decks.busy || this.houses.busy || this.#pan !== null || this.#moving !== null || this.#rowStart !== null || this.#curtainHeld || this.#touches.size > 0; }
  places(): typeof PLACES { return PLACES; }
  things(): readonly Thing[] { const { prefabs } = this.session.document; if (this.#things?.document !== prefabs) this.#things = { document: prefabs, things: mapThings(this.session.document) }; return this.#things.things; }
  #groundJob: MapJob = 'ground';
  job(id: MapJob): void {
    if (isPaintJob(this.session.job)) this.#groundJob = this.session.job;
    this.selected = null; this.thingPage = null; this.regions.rest(); this.privacy.rest(); this.privacy.open = false; this.bridges.cancel(); this.decks.cancel(); this.houses.cancel(); if (id === 'bridges') void this.bridges.open(); if (id === 'decks') void this.decks.open(); if (id === 'houses') void this.houses.open(); if (id !== 'compare') this.goLive.beside = null; this.curtain = id === 'compare' ? .5 : null; if (this.panel === 'things' && id !== 'things' || this.panel === 'sets') this.panel = null; if (id === 'walls' && !this.session.thing?.tags.includes('studio.smart-family')) this.session.thing = this.things().find(thing => thing.joins)?.prefab ?? null; if (id === 'things' && this.session.thing?.tags.includes('studio.smart-family')) this.session.thing = null; this.session.chooseJob(id); if (id === 'check' && this.session.survey === null) this.session.runCheck(); }
  togglePanel(panel: Exclude<MapPanel, null>): void { this.sureToThrow = false; this.sureToBring = null; this.panel = this.panel === panel ? null : panel; if (this.panel === 'publish') { this.session.news = null; this.goLive.error = null; } if (this.panel === 'before') void this.goLive.list(); this.app.refresh(); }
  chooseThing(prefab: MapPrefabDocumentV2): void { this.thingPage = null; this.session.chooseJob(prefab.tags.includes('studio.smart-family') ? 'walls' : 'things'); this.session.thing = prefab; this.panel = null; this.app.refresh(); }
  /** The page of one thing: what it blocks and what it covers. */
  thingPage: ThingPage | null = null;
  openThing(thing: string | MapPrefabDocumentV2): void {
    const all = this.things(), found = typeof thing === 'string' ? all.find(({ prefab }) => prefab.placements.at(-1)?.assetName === thing) ?? drawnThing(thing) : all.find(({ prefab }) => prefab.id === thing.id) ?? this.#asThing(thing);
    this.panel = null; if (this.thingPage) this.thingPage.open(found); else { this.thingPage = new ThingPage(this, found); this.app.refresh(); }
  }
  #asThing(prefab: MapPrefabDocumentV2): Thing { const same = this.things().find(thing => thing.prefab.placements.at(-1)?.assetName === prefab.placements.at(-1)?.assetName); return { prefab, name: same?.name ?? this.#thingOf(prefab), kind: same?.kind ?? 'other', count: same?.count ?? 0, joins: same?.joins ?? prefab.tags.includes('studio.smart-family') }; }
  closeThing(): void { this.thingPage = null; this.app.refresh(); }
  goTo(tile: MapPoint, zoom?: number): void {
    this.thingPage = null;
    const { controller } = this.session, view = controller.snapshot(), next = zoom ?? view.camera.zoom, width = this.#bounds.width || 1200, height = this.#bounds.height || 600;
    const camera = { x: Math.round(tile.tileX * 16 + 8 - width / 2 / next), y: Math.round(tile.tileY * 16 + 8 - 16 * this.session.elevationAt(tile) - height / 2 / next), zoom: next };
    this.#camera(camera); this.#framed = true;
  }
  #camera(camera: { x: number; y: number; zoom: number }): void {
    const state = this.session.controller.snapshot();
    this.session.controller.restoreSession({ camera, activeLayer: 'objects', selectedPrefabId: null, selectedBiome: null, terrainTool: state.terrainTool, activeElevation: state.activeElevation, scatterDensity: state.scatterDensity, heightOverlayVisible: state.heightOverlayVisible, collisionOverlayVisible: state.collisionOverlayVisible }); this.app.root.invalidate();
  }
  showPlace(index: number): void { const place = this.session.places[index]; if (!place) return; this.app.go('map'); this.session.chosenPlace = index; this.goTo(place.at, Math.max(2, this.session.controller.snapshot().camera.zoom)); this.app.refresh(); }
  get view(): { x: number; y: number; zoom: number } { return this.session.controller.snapshot().camera; }

  // ---------- keys ----------
  readonly keyUp = (event: KeyboardEvent): void => { if (event.key === ' ') this.#space = false; };
  key(event: KeyboardEvent): boolean {
    if (this.thingPage) return this.thingPage.key(event);
    const { session } = this, key = event.key.toLowerCase();
    // What is private is content, so its steps are the steps of that draft.
    if ((event.ctrlKey || event.metaKey) && this.privacy.open) return this.app.roomEditor.key(event);
    if (event.ctrlKey || event.metaKey) { if (key === 'z') { if (event.shiftKey) session.redo(); else session.undo(); return true; } if (key === 'y') { session.redo(); return true; } return false; }
    if (event.key === ' ') { this.#space = true; return true; }
    if (event.key === 'Escape') { if (session.stroke) session.cancel(); else if (this.privacy.open && this.app.roomEditor.panel) this.app.roomEditor.panel = null; else if (this.privacy.open && this.privacy.back()) { /* one step back */ } else if (this.bridges.busy) this.bridges.cancel(); else if (this.decks.busy) this.decks.cancel(); else if (this.houses.busy) this.houses.cancel(); else if (this.regions.busy || this.regions.naming || this.regions.merging) this.regions.rest(); else if (this.panel) this.panel = null; else if (this.selected) this.selected = null; else this.job('look'); this.app.refresh(); return true; }
    if (DRAWN_KEYS.includes(event.key)) { const { x, y, zoom } = this.view, by = 64; this.#camera({ x: x + (event.key === 'ArrowLeft' ? -by : event.key === 'ArrowRight' ? by : 0), y: y + (event.key === 'ArrowUp' ? -by : event.key === 'ArrowDown' ? by : 0), zoom }); return true; }
    if (/^[0-9]$/u.test(key)) { const job = MAP_JOB_KEYS[(Number(key) + 9) % 10]; if (job) this.job(job.id); return true; }
    if (key === '[' || key === ']') { if (session.job === 'houses' && this.houses.mode === 'house') this.houses.changeStoreys(key === ']' ? 1 : -1); else session.changeSize(key === ']' ? 1 : -1); return true; } if (key === 'g') { this.grid = !this.grid; this.app.refresh(); return true; }
    if ((key === 'delete' || key === 'backspace') && this.selected) { session.removeThing(this.selected); this.selected = null; return true; }
    if (session.job === 'houses' && this.houses.mode === 'house' && (key === 'r' || key === 'b')) { this.houses.shape = key === 'r' ? 'field' : 'free'; this.houses.erase = false; this.app.refresh(); return true; }
    const area = session.job === 'regions' ? REGION_SHAPES.find(entry => entry.key === key) : undefined; if (area) { this.#landHand.shape = area.id; this.app.refresh(); return true; }
    const shape = PAINT_SHAPES.find(entry => entry.key === key); if (shape && isPaintJob(session.job)) { session.shape = shape.id; this.app.refresh(); return true; } return false;
  }

  // ---------- the hand ----------
  #housePointer(point: UiPoint): HousePointer | null {
    const { session } = this, tile = session.tileAt(point);
    const world = typeof session.controller.screenToWorld === 'function' ? session.controller.screenToWorld(point) : null;
    if (tile !== null) return world ? { tileX: tile.tileX, tileY: tile.tileY, x: world.x, y: world.y } : { tileX: tile.tileX, tileY: tile.tileY };
    if (world === null) return null;
    return { tileX: Math.floor(world.x / 16), tileY: Math.floor(world.y / 16), x: world.x, y: world.y };
  }
  /** The tile up on a deck that the pointer means. */
  #deckTile(point: UiPoint): MapPoint | null { return this.decks.plane(plane => this.session.tileAt(point, plane), this.session.job === 'decks'); }
  /** The tile that the names mean: up on the deck for an area that lies there. */
  #regionTile(point: UiPoint): MapPoint | null { const { privacy, session } = this; return !privacy.open || !privacy.raised ? session.tileAt(point) : privacy.busy ? session.tileAt(point, privacy.plane) : this.#deckTile(point); }
  /** The hand of the Regions tool: it gives names, or it makes private. */
  get #landHand(): RegionHand | PrivateLand { return this.privacy.open ? this.privacy : this.regions; }
  #press(point: UiPoint, keys: { button: number; touch: boolean; pointer: number; alt: boolean }): boolean {
    const { session } = this, job = session.job;
    if (keys.touch) { this.#touches.set(keys.pointer, point); if (this.#touches.size === 2) { session.cancel(); this.#landHand.cancel(); this.bridges.cancel(); this.decks.cancel(); this.houses.cancel(); this.#moving = null; this.#rowStart = null; this.#pinch = true; this.#pan = { point: this.#mean(), camera: { ...this.view } }; return true; } }
    if (keys.button !== 0 || this.#space) { this.#pan = { point, camera: { ...this.view } }; return true; }
    if (this.curtain !== null && Math.abs(point.x - this.#bounds.x - this.curtain * this.#bounds.width) < 24) { this.#curtainHeld = true; return true; }
    const tile = session.tileAt(point);
    if (isPaintJob(job)) { this.panel = null; const shape = session.shape; if (keys.alt) session.shape = 'pick'; const took = session.press(point); if (keys.alt && shape !== 'pick') session.shape = shape; return took; }
    if (job === 'regions') { this.panel = null; const at = this.#regionTile(point); if (at !== null) { session.hover = at; this.#landHand.press(at, keys.alt); } this.app.root.invalidate(); return true; }
    if (job === 'bridges') { this.panel = null; if (tile !== null) this.bridges.press(tile); return true; }
    if (job === 'decks') { this.panel = null; const at = this.#deckTile(point); if (at !== null) this.decks.press(at); return true; }
    if (job === 'houses') { this.panel = null; const at = this.#housePointer(point); if (at !== null) this.houses.press(at); return true; }
    if (tile !== null && job === 'stairs') { const plan = session.stairsAt(tile); if (plan?.command) session.placeStairs(plan); else { session.news = { state: 'refused', title: 'No steps fit here', words: plan?.error === 'transition_path_length_mismatch' ? 'This cliff is too high for one flight. Put a ledge in between.' : plan?.error ? 'They need a straight cliff with flat ground above and below.' : 'There is no cliff here.' }; this.app.refresh(); } return true; }
    if (tile !== null && (job === 'things' || job === 'walls') && session.thing) { this.#rowStart = tile; session.hover = tile; return true; }
    const near = session.places.length > 0 || session.survey ? this.#pinAt(point) : -1; if (near >= 0) { session.chosenPlace = near; this.app.refresh(); return true; }
    if (this.app.game && tile && job === 'look' && this.app.pressWorld(tile)) { this.#touches.clear(); return true; }
    const thing = tile === null || job === 'compare' || job === 'check' ? null : session.thingUnder(tile);
    if (thing) { this.selected = thing.id; this.#moving = { id: thing.id, start: point, went: false }; this.app.refresh(); return true; }
    if (this.selected !== null) { this.selected = null; this.app.refresh(); } this.#pan = { point, camera: { ...this.view } }; return true;
  }
  #mean(): UiPoint { const [a, b] = [...this.#touches.values()]; return { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }; }
  #span = 0;
  #drag(point: UiPoint, pointer: number): void {
    const { session } = this;
    if (this.#touches.has(pointer)) this.#touches.set(pointer, point);
    if (this.#pinch && this.#touches.size === 2) { const [a, b] = [...this.#touches.values()], span = Math.hypot(a!.x - b!.x, a!.y - b!.y), mean = this.#mean(); if (this.#span > 0 && Math.abs(span / this.#span - 1) > .25) { session.controller.wheel(mean, span > this.#span ? -1 : 1); this.#span = span; this.#pan = { point: mean, camera: { ...this.view } }; } else if (this.#span === 0) this.#span = span; point = mean; }
    if (this.#pan) { const { camera, point: from } = this.#pan; this.#camera({ zoom: camera.zoom, x: camera.x - (point.x - from.x) / camera.zoom, y: camera.y - (point.y - from.y) / camera.zoom }); return; }
    if (this.#curtainHeld) { this.curtain = Math.max(.02, Math.min(.98, (point.x - this.#bounds.x) / this.#bounds.width)); this.app.root.invalidate(); return; }
    if (this.#moving) { if (this.#moving.went || Math.hypot(point.x - this.#moving.start.x, point.y - this.#moving.start.y) > 10) { this.#moving.went = true; session.hover = session.tileAt(point); this.app.root.invalidate(); } return; }
    if (this.#rowStart) { session.hover = session.tileAt(point); this.app.root.invalidate(); return; }
    if (this.#landHand.busy) { const tile = this.#regionTile(point); if (tile) { session.hover = tile; this.#landHand.drag(tile); this.app.root.invalidate(); } return; }
    if (this.decks.busy) { const tile = this.#deckTile(point); if (tile) { session.hover = tile; this.app.root.invalidate(); } return; }
    if (this.bridges.busy) { const tile = session.tileAt(point); if (tile) { session.hover = tile; this.app.root.invalidate(); } return; }
    if (this.houses.busy) { const at = this.#housePointer(point); if (at !== null) { this.houses.drag(at); this.app.root.invalidate(); } return; }
    session.drag(point);
  }
  #release(_point: UiPoint, pointer: number): void {
    const { session } = this; this.#touches.delete(pointer); if (this.#touches.size === 0) { this.#pinch = false; this.#span = 0; }
    if (this.#pan) { this.#pan = null; this.app.refresh(); return; } if (this.#curtainHeld) { this.#curtainHeld = false; this.app.refresh(); return; }
    if (this.#moving) { const { id, went } = this.#moving; this.#moving = null; if (went && session.hover) session.moveThing(id, session.hover); this.app.refresh(); return; }
    if (this.#rowStart && session.thing) { const tiles = this.#rowTiles(), thing = this.#thingOf(session.thing); this.#rowStart = null; const placed = session.placeThings(session.thing, tiles, tiles.length > 1 ? `row of ${thing.toLowerCase()}` : thing.toLowerCase()); if (placed === 0) session.news = { state: 'refused', title: 'Something stands there already' }; else if (placed < tiles.length) session.news = { state: 'ready', title: `${placed} of ${tiles.length} put down`, words: 'Where something stood already, nothing was changed.' }; this.app.refresh(); return; }
    if (this.#landHand.busy) this.#landHand.release(); else if (this.bridges.busy) this.bridges.release(); else if (this.decks.busy) this.decks.release(); else if (this.houses.busy) this.houses.release(); else if (session.stroke) session.release(); else this.app.refresh();
  }
  #rowTiles(): MapPoint[] {
    const to = this.session.hover, from = this.#rowStart; if (!from) return to ? [to] : []; if (!to) return [from];
    // A wall goes along one side and then the other, so every piece touches the next.
    const flat = Math.abs(to.tileX - from.tileX) >= Math.abs(to.tileY - from.tileY), corner = flat ? { tileX: to.tileX, tileY: from.tileY } : { tileX: from.tileX, tileY: to.tileY }, tiles: MapPoint[] = [];
    const run = (a: MapPoint, b: MapPoint) => { const steps = Math.max(Math.abs(b.tileX - a.tileX), Math.abs(b.tileY - a.tileY)); for (let step = 0; step <= steps; step += 1) tiles.push({ tileX: a.tileX + Math.sign(b.tileX - a.tileX) * step, tileY: a.tileY + Math.sign(b.tileY - a.tileY) * step }); };
    if (this.session.job === 'walls') { run(from, corner); run(corner, to); } else tiles.push(to);
    return [...new Map(tiles.map(tile => [`${tile.tileX},${tile.tileY}`, tile])).values()];
  }
  #thingOf(prefab: MapPrefabDocumentV2): string { return this.things().find(entry => entry.prefab.id === prefab.id)?.name ?? this.session.thingName(prefab.id); }

  // ---------- drawing ----------
  #renderMap = (context: CanvasRenderingContext2D, bounds: UiRect, now: number): void => {
    const { session, app } = this, { controller, renderer, model } = session; this.#bounds = bounds; if (!app.art || bounds.width < 1) return;
    controller.setViewport(bounds); if (!this.#framed) { const last = app.game ?? keptPlace(this.drafts); this.goTo(last?.at ?? PLACES[0]!.at, last?.zoom ?? 2); }
    const { camera } = controller.snapshot(), document = session.document, terrain = renderer.inspectionTerrain(model.terrainIdentity());
    app.controller.liveAdapter()?.setMapViewport?.({ spaceId: 0, mapWidthTiles: document.width, mapHeightTiles: document.height, cameraX: camera.x, cameraY: camera.y, zoom: camera.zoom, viewportWidth: bounds.width, viewportHeight: bounds.height });
    renderer.draw(context, this.#modelWithGhost(), session.stroke || this.walking ? this.#withoutMoving(controller.snapshot(), true, null, this.#walker()) : controller, this.grid, app.art);
    // While a stroke is under way its map changes with every tile: the view follows when it ends.
    if (this.walking && terrain && this.curtain === null && !session.stroke) this.walkReady = this.#walk.draw(context, bounds, camera, this.#walkSource(terrain));
    const view: PaintView = { viewport: bounds, camera, terrain }, pulse = .5 + .5 * Math.sin(now / 260);
    if (this.curtain !== null) { const other = this.#otherNames(); if (other) this.regions.draw(context, view, document, true); this.#renderLive(context, bounds); if (other) { const at = this.curtain * bounds.width; clipPaintSide(context, { ...bounds, width: at }, () => this.regions.draw(context, { ...view, terrain: this.#liveSide?.renderer.inspectionTerrain(this.#liveSide.model.terrainIdentity()) ?? terrain }, other, true)); drawPaintCurtain(context, bounds, bounds.x + at); } return; }
    if (session.job === 'path' && session.set?.id.startsWith('forest-')) {
      if (this.#asPlayers) return;
      drawPaintTiles(context, view, forestTiles(document), 'good');
    }
    if (session.job === 'regions') this.#landHand.draw(context, view);
    const stroke = session.stroke;
    if (stroke) {
      const held = stroke.held(); if (held.length > 0) drawPaintTiles(context, view, held, 'held', { dash: true });
      const faults = stroke.faults(), old = faults.filter(fault => fault.before), fresh = faults.filter(fault => !fault.before);
      if (old.length > 0) drawPaintTiles(context, view, old, 'known', { dash: true }); if (fresh.length > 0) drawPaintTiles(context, view, fresh, 'fault', { pulse });
    } else {
      const places = this.#shownPlaces(); places.forEach((place, index) => { drawPaintTiles(context, view, place.tiles, place.fresh ? 'fault' : 'known', index === session.chosenPlace ? { pulse } : { dash: true }); });
      places.forEach((place, index) => { drawPaintPin(context, view, place.at, place.fresh ? 'fault' : 'known', index === session.chosenPlace); });
    }
    const meant = session.meant(), set = session.set;
    if (meant.length > 0 && !this.#pan) drawPaintTiles(context, view, meant, set?.job === 'height' ? set.id === 'lower' ? 'lower' : 'raise' : 'hand');
    if (session.job === 'stairs' && session.hover) { const plan = session.stairsAt(session.hover); if (plan) drawPaintTiles(context, view, plan.transitions.flatMap(({ lowerTileX, lowerTileY, upperTileX, upperTileY }) => [{ tileX: lowerTileX, tileY: lowerTileY }, { tileX: upperTileX, tileY: upperTileY }]), plan.command ? 'good' : 'bad'); }
    if (session.job === 'bridges' && !this.#pan) { const over = this.bridges.meant(), gone = this.bridges.doomed(); if (over) drawPaintTiles(context, view, over.ok ? over.change.closed : over.tiles, over.ok ? 'good' : 'bad'); if (gone.length > 0) drawPaintTiles(context, view, gone, 'bad'); }
    if (session.job === 'decks') this.#drawDecks(context, view);
    else if (isPaintJob(session.job) && document.decks?.length) {
      const { floor, wall } = this.decks.marks(document);
      drawPaintTiles(context, view, [...floor, ...wall], 'known', { outline: true });
    }
    if (session.job === 'houses' && !this.#pan) { const { good, bad } = this.houses.marks(); if (good.length > 0) drawPaintTiles(context, view, good, 'good'); if (bad.length > 0) drawPaintTiles(context, view, bad, 'bad'); }
    const ghosts = this.#ghosts(); for (const ghost of ghosts) drawPaintTiles(context, view, session.footprint(ghost), session.inTheWay(ghost) === null ? 'good' : 'bad');
    const chosen = this.selected === null ? undefined : document.objects.find(({ id }) => id === this.selected); if (chosen && !this.#moving?.went) drawPaintTiles(context, view, session.footprint(chosen), 'hand');
    if (stroke || this.#shownPlaces().length > 0) app.root.invalidate();
  };
  /** Where the decks are, at their own height, and what the hand would do. */
  #drawDecks(context: CanvasRenderingContext2D, view: PaintView): void {
    if (view.terrain === null) return;
    const { decks: hand, session } = this, meant = this.#pan ? null : hand.meant(), document = meant?.ok ? meant.document : session.document, decks = deckView(view.terrain, deckLayer(document.decks));
    const up: PaintView = decks === undefined ? view : { ...view, terrain: decks.terrain }, { floor, wall, ways } = hand.marks(document);
    hatchGround(context, view, up, [...floor, ...wall]);
    if (floor.length > 0) drawPaintTiles(context, up, floor, 'known', { dash: true }); if (wall.length > 0) drawPaintTiles(context, up, wall, 'held', { dash: true }); if (ways.length > 0) drawPaintTiles(context, up, ways, 'good');
    const plane = hand.height === null || hand.mode === 'bridge' ? {} : { elevation: hand.height };
    if (meant !== null && !meant.ok) drawPaintTiles(context, view, [session.hover!], 'bad', plane);
    else if (meant === null && session.hover !== null && !this.#pan) drawPaintTiles(context, up, [session.hover], 'hand', plane);
  }
  /** The map on the other side of the curtain, when the land is called differently there. */
  #otherNames(): MapDocumentV3 | null { const other = this.goLive.beside?.document ?? this.session.model.publishedDocument(); return other && JSON.stringify(other.regions) !== JSON.stringify(this.session.document.regions) ? other : null; }
  #names(): readonly UiStudioStageName[] {
    const { session, regions } = this, view: PaintView = { viewport: this.#bounds, camera: this.view, terrain: session.renderer.inspectionTerrain(session.model.terrainIdentity()) }; if (session.job === 'regions') return this.#landHand.names(view);
    const other = this.curtain === null ? null : this.#otherNames(); if (!other) return []; const at = this.#bounds.x + this.curtain! * this.#bounds.width;
    return [...regions.names(view, other).filter(name => name.at.x < at), ...regions.names(view).filter(name => name.at.x >= at)].map(name => ({ ...name, chosen: false }));
  }
  #shownPlaces(): readonly PaintFaultPlace[] { return this.session.job === 'check' && this.session.survey ? [...this.session.places, ...this.session.survey] : this.session.places; }
  #pinAt(point: UiPoint): number {
    const view: PaintView = { viewport: this.#bounds, camera: this.view, terrain: this.session.renderer.inspectionTerrain(this.session.model.terrainIdentity()) };
    return this.#shownPlaces().findIndex(place => { const { x, y, size } = paintTileCorner(view, place.at.tileX, place.at.tileY); return Math.abs(point.x - x - size / 2) < 18 && point.y > y - 50 && point.y < y + size; });
  }
  /** Things that hang in the hand: what is put down next, or what is being moved. */
  #ghosts(): MapObjectInstance[] {
    const { session } = this, { hover } = session; if (!hover) return [];
    if (this.#moving?.went) { const object = session.document.objects.find(({ id }) => id === this.#moving!.id); return object ? [{ ...object, tileX: hover.tileX, tileY: hover.tileY, elevation: session.elevationAt(hover) }] : []; }
    if ((session.job !== 'things' && session.job !== 'walls') || !session.thing) return [];
    return this.#rowTiles().map((tile, index) => session.thingAt(session.thing!, tile, `studio-hand-${index}`));
  }
  #below: { source: MapDocumentV3; model: MapEditorModel } | null = null;
  #modelWithGhost(): MapEditorModel {
    const source = this.session.document;
    if (isPaintJob(this.session.job) && source.decks?.length) {
      // Only the picture loses the upper floor. Strokes and checks see the whole document.
      if (this.#below?.source !== source) {
        const below = { ...source, decks: [], objects: source.objects.filter(object => object.id !== deckFloorId(object.tileX, object.tileY)) };
        this.#below = { source, model: this.#modelOf(() => below) };
      }
      return this.#below.model;
    }
    this.#below = null;
    const bridge = this.session.job === 'bridges' && !this.#pan ? this.bridges.ghost() : null;
    if (bridge) { if (this.#ghost?.document !== bridge) this.#ghost = { key: 'bridge', document: bridge, model: this.#modelOf(() => bridge) }; return this.#ghost.model; }
    const deck = this.session.job === 'decks' && !this.#pan ? this.decks.ghost() : null;
    if (deck) { if (this.#ghost?.document !== deck) this.#ghost = { key: 'deck', document: deck, model: this.#modelOf(() => deck) }; return this.#ghost.model; }
    const house = this.session.job === 'houses' && !this.#pan ? this.houses.ghost() : null;
    if (house) { if (this.#ghost?.document !== house) this.#ghost = { key: 'house', document: house, model: this.#modelOf(() => house) }; return this.#ghost.model; }
    const { session } = this, ghosts = this.#ghosts(); if (ghosts.length === 0) { this.#ghost = null; return session.model; }
    const moving = this.#moving?.id, key = `${session.document.revision}|${session.thing?.id ?? moving}|${ghosts.map(({ tileX, tileY }) => `${tileX},${tileY}`).join(';')}`;
    if (this.#ghost?.key !== key) {
      const { document } = session, prefabs = !session.thing || document.prefabs.some(({ id }) => id === session.thing!.id) ? document.prefabs : [...document.prefabs, session.thing];
      this.#ghost = { key, document: { ...document, prefabs, objects: [...(moving ? document.objects.filter(({ id }) => id !== moving) : document.objects), ...ghosts] }, model: session.model }; this.#ghost.model = this.#modelOf(() => this.#ghost?.document ?? document);
    }
    return this.#ghost.model;
  }
  /** The model of the map, with another document in it. */
  #modelOf(document: () => MapDocumentV3, terrain?: object): MapEditorModel {
    const { model } = this.session;
    return new Proxy(model, { get: (target, name) => {
      if (name === 'document') return document; if (terrain && (name === 'terrainIdentity' || name === 'terrainGeometryIdentity')) return () => terrain;
      const value: unknown = Reflect.get(target, name, target); return typeof value === 'function' ? (value as (...all: unknown[]) => unknown).bind(target) : value;
    } });
  }
  #renderLive(context: CanvasRenderingContext2D, bounds: UiRect): void {
    const { session, app } = this, published = this.goLive.beside?.document ?? session.model.publishedDocument(); if (!published || !app.art || this.curtain === null) return;
    if (this.#liveSide?.document !== published && (this.goLive.beside !== null || this.#liveSide?.document.revision !== published.revision)) { this.#liveSide?.renderer.dispose(); const renderer = new MapEditorRenderer(() => app.root.invalidate(), this.palette), identity = {}; renderer.setLiveContent('compare', app.registry); renderer.showPainted(paintedLook(1)); renderer.showForest(forestLook(() => app.controller.liveAdapter())); renderer.asLive(app.controller.liveAdapter()?.view().mapDocument); renderer.startFrom(session.renderer); renderer.prepareInspectionTerrain(published, identity); this.#liveSide = { document: published, renderer, model: this.#modelOf(() => published, identity) }; }
    const side = this.#liveSide!, at = this.curtain * bounds.width; if (!side.renderer.inspectionTerrain(side.model.terrainIdentity())) { app.root.invalidate(); return; } clipPaintSide(context, { ...bounds, width: at }, () => { side.renderer.draw(context, side.model, session.controller, this.grid, app.art!); }); drawPaintCurtain(context, bounds, bounds.x + at);
  }
  /** The real map as a still picture, for the start page and lists. */
  thumbnail(at: MapPoint, width: number, height: number, zoom = 1): HTMLCanvasElement | null {
    const { session, app } = this; if (!app.art || !session.renderer.inspectionTerrain(session.model.terrainIdentity())) return null;
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; const context = canvas.getContext('2d'); if (!context) return null;
    this.drawStill(context, { x: 0, y: 0, width, height }, at, zoom); return canvas;
  }
  /** `without`: somebody who is shown at another place by whoever asked for the picture. */
  drawStill(context: CanvasRenderingContext2D, viewport: UiRect, at: MapPoint, zoom: number, without: string | null = null): void {
    const { session, app } = this, snapshot = { ...session.controller.snapshot(), viewport, camera: { x: Math.round(at.tileX * 16 - viewport.width / 2 / zoom), y: Math.round(at.tileY * 16 - viewport.height / 2 / zoom), zoom } };
    session.renderer.draw(context, session.model, this.#withoutMoving(snapshot, false, without), false, app.art!);
  }
  #walkSource(terrain: TerrainArray): WalkSource {
    const { session, app } = this, markers = session.standing(session.controller.liveMarkers());
    return { terrain, document: session.document, markers, registry: app.registry, drawings: (stage, part) => session.renderer.walkDrawings(stage, session.model, { liveMarkers: () => markers } as never, part) };
  }
  /** Somebody who stands where the pointer is, drawn as the game would draw them. Nobody stands where it is blocked. */
  #walker(): MapEditorLiveMarker | null {
    const { session } = this, point = this.#point, terrain = this.session.renderer.inspectionTerrain(session.model.terrainIdentity()); if (!this.walking || !point || !terrain || this.#walkArea() === 'blocked') return null;
    const { x, y, zoom } = this.view, tile = session.tileAt(point), at = Math.round((point.x - this.#bounds.x) / zoom + x), soles = Math.round((point.y - this.#bounds.y) / zoom + y), footY = soles + WALK_SOLES + terrainProjectedDepthForElevation(terrain, tile ? session.elevationAt(tile) : 0);
    return { id: 'studio-walker', entityKind: 'player', kind: 'player', label: '', spaceId: 0, tileX: Math.floor(at / 16), tileY: Math.floor(soles / 16), worldX: at, worldY: footY, elevation: null, footprint: { width: 1, height: 1 }, layer: 'gameplay', color: PAINT_MARKS.hand.line, facing: 'down', moving: false, online: true };
  }
  #walkArea() { const { x, y, zoom } = this.view, point = this.#point; return point ? this.#walk.areaAt((point.x - this.#bounds.x) / zoom + x, (point.y - this.#bounds.y) / zoom + y) : null; }
  /** What the picture asks the controller for, without the trees that the stroke will move. */
  #withoutMoving(snapshot: ReturnType<MapEditorController['snapshot']>, picking = false, without: string | null = null, walker: MapEditorLiveMarker | null = null): MapEditorController {
    const { controller } = this.session, all = this.session.standing(controller.liveMarkers()), markers = without === null ? all : all.filter(marker => marker.id !== without || marker.entityKind !== 'npc');
    return { snapshot: () => snapshot, liveMarkers: () => walker ? [...markers, walker] : markers, adoptPickingTerrain: (identity: object, terrain: TerrainArray) => { if (picking) controller.adoptPickingTerrain(identity, terrain); } } as never;
  }

  // ---------- the page ----------
  page(): UiElement {
    if (this.thingPage) return this.thingPage.page();
    const { app } = this, { width, height } = app.root.viewport, stage = ui.studio.stage({ id: 'map.stage', label: 'Map', coordinateScale: app.root.scale, render: this.#renderMap, names: () => this.#names(), hand: {
      press: (point, keys) => this.#press(point, keys), drag: (point, pointer) => this.#drag(point, pointer), release: (point, pointer) => this.#release(point, pointer), cancel: () => { this.session.cancel(); this.#landHand.cancel(); this.bridges.cancel(); this.decks.cancel(); this.houses.cancel(); this.#pan = this.#moving = this.#rowStart = null; this.#touches.clear(); this.#pinch = false; app.refresh(); },
      hover: point => { this.#point = point; if (this.walking) app.root.invalidate(); const movedHouse = this.session.job === 'houses' && this.houses.hover(point === null ? null : this.#housePointer(point)); const tile = point === null ? null : this.session.job === 'decks' ? this.#deckTile(point) : this.session.job === 'regions' ? this.#regionTile(point) : this.session.tileAt(point), old = this.session.hover; if (tile?.tileX === old?.tileX && tile?.tileY === old?.tileY) { if (movedHouse) app.root.invalidate(); return; } this.session.hover = tile; app.root.invalidate(); }, wheel: (point, deltaY) => { this.session.controller.wheel(point, deltaY); app.root.invalidate(); } } });
    const tight = height < 418;
    const jobs = this.#jobs(tight);
    const scroll = height < 22 * MAP_JOBS.length + 36;
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      ui.studio.band({ id: 'map.jobs', edge: 'left', layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: tight ? 0 : 2 }, children: scroll ? [ui.scrollArea({ width: 'grow', height: 'grow' }, jobs)] : jobs }),
      ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [stage, ...this.#floats(width)]), this.#shelf()]),
    ]);
  }
  #jobs(low: boolean): UiElement[] {
    const { session, app } = this, fresh = this.wrong;
    const picture = (job: MapJob): UiStudioPictureSource => { const sample = JOB_SAMPLES[job]; if (sample) return () => app.pictures.terrain(sample); if (job === 'walls') return () => app.pictures.frame('prop_cf_join_white_fence', 'base', 12); if (job === 'things') return () => app.pictures.frame('prop_cf_hearth_streetlamp'); if (job === 'bridges') return () => app.pictures.frame(BRIDGE_PICTURE.asset, 'base', BRIDGE_PICTURE.frame); if (job === 'decks') return () => app.pictures.frame(DECK_PICTURE.asset, 'base', DECK_PICTURE.frame); if (job === 'houses') return () => app.pictures.frame(HOUSE_PICTURE.asset, 'base', HOUSE_PICTURE.frame); return job === 'look' ? { glyph: 'hand' } : job === 'regions' ? { glyph: 'regions' } : job === 'check' ? { icon: 'check' } : { glyph: 'split' }; };
    return MAP_JOBS.flatMap(job => [...(!low && (job.id === 'ground' || job.id === 'stairs' || job.id === 'check') ? [ui.flex({ height: uiFixed(4), shrink: 0 }, [])] : []),
      ui.studio.job({ id: `map.job.${job.id}`, label: job.name, picture: picture(job.id), ...(low ? { layout: { height: uiFixed(22) } } : {}), chosen: session.job === job.id, ...(job.id === 'check' && fresh > 0 ? { mark: { text: String(fresh), tone: 'needs' as const } } : {}), onPress: () => this.job(job.id) })]);
  }
  #hands(words: readonly { readonly id: string; readonly name: string }[], chosen: string, choose: (id: string) => void): UiElement[] {
    return words.map(entry => ui.studio.hand({ id: `map.hand.${entry.id}`, label: entry.name, picture: { glyph: entry.id === 'one' ? 'hand' : entry.id === 'row' ? 'line' : entry.id as 'brush' }, chosen: chosen === entry.id, onPress: () => choose(entry.id) }));
  }
  #size(value: string, less: () => void, more: () => void, label = 'Wide', id = 'map.size'): UiElement {
    return ui.flex({ width: uiFixed(66), height: uiFixed(42), align: 'center', shrink: 0, gap: 2 }, [ui.text(`${value} ${label}`.trim(), { role: 'header', layout: { height: uiFixed(12) } }), ui.flex({ direction: 'row', gap: 4 }, [ui.button({ id: id + '.less', label: '', ariaLabel: 'Smaller', icon: 'minus', size: 'md', layout: { width: uiFixed(28) }, onPress: less }), ui.button({ id: id + '.more', label: '', ariaLabel: 'Larger', icon: 'plus', size: 'md', layout: { width: uiFixed(28) }, onPress: more })])]);
  }
  #shelf(): UiElement {
    const { session, app } = this, { studio } = ui, job = session.job, room = app.root.viewport.width - UI_STUDIO_JOBS, parts: UiElement[] = [];
    if (isPaintJob(job)) {
      // On a small screen the brush and its size come first: what does not fit beside them is one press away.
      const sets = paintSetsOf(job), fit = Math.max(3, uiStudioLook() === 'now' ? Math.floor((room - (job === 'height' ? 390 : 280)) / 50) : Math.floor((room - (job === 'height' ? 420 : room > 760 ? 470 : 330)) / 54)), often = [session.set?.id, ...session.recent], kept = sets.length <= fit ? sets : [...sets].sort((a, b) => (often.indexOf(a.id) + 1 || 99) - (often.indexOf(b.id) + 1 || 99)).slice(0, fit - 1);
      parts.push(...sets.filter(set => kept.includes(set)).map(set => this.#setChoice(set.id)), ...(kept.length < sets.length ? [studio.choice({ id: 'map.sets.all', label: `All ${sets.length}`, picture: { icon: 'list' }, chosen: this.panel === 'sets', onPress: () => this.togglePanel('sets') })] : []));
      if (session.set?.id.startsWith('forest-')) parts.push(ui.button({ id: 'map.forest.preview', label: (this.#asPlayers ? '✓ ' : '') + 'As players see it', onPress: () => { this.#asPlayers = !this.#asPlayers; app.refresh(); } }));
      else if (job === 'height') {
        const level = session.set?.id === 'level';
        parts.push(studio.gap(), this.#size(level ? session.level === null ? 'From start' : String(session.level) : String(session.stepsHigh),
          () => session.adjustHeight(-1), () => session.adjustHeight(1), level ? session.level === null ? '' : 'High' : session.stepsHigh === 1 ? 'Step' : 'Steps', 'map.height'));
        if (level) parts.push(studio.word({ id: 'map.level', label: session.level === null ? 'Set' : 'Sample', onPress: () => { session.level = session.level === null ? 0 : null; app.refresh(); } }));
      }
      else if (room > 760) { const recent = session.recent.filter(id => paintSet(id).job !== job).slice(0, room > 1200 ? 6 : 3); if (recent.length > 0) parts.push(studio.gap(), ...recent.map(id => { const set = paintSet(id); return studio.choice({ id: `map.recent.${id}`, label: set.name, picture: () => app.pictures.terrain(set.sample), onPress: () => session.chooseSet(id) }); })); }
      parts.push(studio.gap(), this.#size(String(session.size), () => session.changeSize(-1), () => session.changeSize(1)), ...this.#hands(PAINT_SHAPES, session.shape, id => { session.shape = id as typeof session.shape; app.refresh(); }));
    } else if (job === 'stairs') parts.push(studio.choice({ id: 'map.stairs.steps', label: 'Ramp', picture: () => app.pictures.terrain(STEPS_SAMPLE), chosen: true }), studio.gap(),
      this.#size(String(session.stairWidth), () => { session.stairWidth = Math.max(2, session.stairWidth - 1) as 2; app.refresh(); }, () => { session.stairWidth = Math.min(4, session.stairWidth + 1) as 4; app.refresh(); }), studio.gap(), this.#say('Point at a cliff and press.', 'Ramps climb one height and need a straight cliff.', 240));
    else if (job === 'bridges') parts.push(...bridgeShelf(this, this.bridges, (value, less, more) => this.#size(value, less, more), room));
    else if (job === 'decks') parts.push(...deckShelf(this, this.decks, (value, less, more, label) => this.#size(value, less, more, label), room));
    else if (job === 'houses') parts.push(...houseShelf(this, this.houses, (value, less, more, label) => this.#size(value, less, more, label), room));
    else if (job === 'regions') {
      const { region } = this.regions, words = this.privacy.open ? this.privacy.say() : this.regions.merging ? ['Press the one that goes in.', 'Its land and its name become one with the chosen.'] : region && region.kind !== 'island' ? [region.name, this.regions.shape === 'fill' ? 'Fills up to water, a cliff or another region.' : 'Paint where it lies.'] : ['Choose a region, then paint.', 'Its name shows when somebody walks in.'];
      parts.push(this.#say(words[0]!, words[1]!, 230), studio.gap(), this.#size(String(session.size), () => session.changeSize(-1), () => session.changeSize(1)), ...this.#hands(regionShelf(this), this.#landHand.shape, id => { this.#landHand.shape = id as typeof this.regions.shape; app.refresh(); }));
    } else if (job === 'things' || job === 'walls') {
      const all = this.things(), shown = job === 'walls' ? all.filter(thing => thing.joins || thing.kind === 'walls') : this.thingKind === 'often' ? all.filter(thing => !thing.joins) : all.filter(thing => thing.kind === this.thingKind), fit = Math.max(4, Math.floor((room - (job === 'things' ? 130 : 230)) / 58));
      const kind = THING_KINDS.find(entry => entry.id === this.thingKind)?.name ?? 'Used most';
      if (job === 'things') parts.push(ui.flex({ width: uiFixed(108), gap: 4, shrink: 0 }, [studio.word({ id: 'map.things.kind', label: kind, bold: true, after: 'v', layout: { width: 'grow' }, onPress: () => this.togglePanel('things') }), studio.word({ id: 'map.things.all', label: `All ${all.length} things`, picture: { icon: 'search' }, layout: { width: 'grow' }, onPress: () => this.togglePanel('things') })]), studio.gap());
      const list = [...shown].sort((a, b) => Number(this.#favourites.has(b.name)) - Number(this.#favourites.has(a.name)) || Number(b.prefab.id === session.thing?.id) - Number(a.prefab.id === session.thing?.id)).slice(0, Math.min(fit, 24)), held = uiStudioLook() === 'now' ? list : studioShelfRun(list, 0, ({ name }) => name, room - (job === 'things' ? 140 : 240));
      parts.push(...held.map(thing => studio.choice({ id: `map.thing.${thing.prefab.id}`, label: thing.name, fit: 'contain', ...(uiStudioLook() === 'now' ? { layout: { width: uiFixed(56) } } : {}), favourite: this.#favourites.has(thing.name), picture: () => app.pictures.prefab(thing.prefab), chosen: session.thing?.id === thing.prefab.id, onPress: () => { session.thing = thing.prefab; app.refresh(); } })));
      if (job === 'walls') parts.push(studio.gap(), this.#say('Drag a line.', 'Corners and ends join by themselves.'));
    } else if (job === 'check') {
      const all = session.survey ?? [], kinds = new Map<string, { count: number; first: number }>(); all.forEach((place, index) => { const entry = kinds.get(place.words); if (entry) entry.count += 1; else kinds.set(place.words, { count: 1, first: index }); });
      parts.push(this.#say(all.length === 0 ? 'Nothing found.' : `${all.length} places in the whole map`, 'Press a pin, or step through them.', 150), ui.button({ id: 'map.check.back', label: 'Back', icon: 'left', size: 'md', disabled: all.length === 0, onPress: () => this.#stepPlace(-1) }), ui.button({ id: 'map.check.next', label: 'Next', icon: 'right', size: 'md', tone: 'primary', disabled: all.length === 0, onPress: () => this.#stepPlace(1) }), studio.gap(), ui.button({ id: 'map.check.again', label: 'Check again', icon: 'turn', size: 'md', onPress: () => session.runCheck() }));
    } else if (job === 'compare') parts.push(this.#say(this.goLive.beside ? `Left: map ${this.goLive.beside.map.revision}. Right: ${session.changes.length > 0 ? 'yours' : 'now'}.` : 'Left: live now. Right: yours.', 'Pull the bar across the map.', 170), studio.gap(), ...session.changes.slice(-Math.max(2, Math.floor((room - 260) / 96))).map((step, index) => studio.word({ id: `map.compare.${index}`, label: this.stepName(step), picture: this.stepPicture(step), onPress: () => { this.goTo(step.at); } })));
    else parts.push(this.#say(this.selected ? 'Drag it to move it.' : 'Drag to move the map.', this.selected ? 'Delete takes it away.' : 'Press a thing to pick it up. Two fingers or the wheel zoom.', 250), studio.gap(), ...PLACES.map(place => studio.word({ id: `map.place.${place.name}`, label: place.name, picture: { icon: 'dot' }, onPress: () => this.goTo(place.at, 2) })).slice(0, room > 760 ? 5 : 3));
    return studio.band({ id: 'map.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 2, overflow: 'clip', ...(room > 900 ? { justify: 'center' as const } : {}) }, children: parts });
  }
  #setChoice(id: string, place = 'map.set'): UiElement { const { session, app } = this, set = paintSet(id); return ui.studio.choice({ id: `${place}.${id}`, label: set.name, picture: () => app.pictures.terrain(set.sample), chosen: session.set?.id === id, onPress: () => { if (this.panel === 'sets') this.panel = null; session.chooseSet(id); } }); }
  /** Everything there is to paint with, when the shelf has no room for it. */
  #allSets(): UiElement {
    const { job } = this.session, sets = isPaintJob(job) ? paintSetsOf(job) : [], columns = 5, rows = Array.from({ length: Math.ceil(sets.length / columns) }, (_, row) => sets.slice(row * columns, row * columns + columns));
    return ui.flex({ position: 'absolute', inset: { left: uiFixed(4), bottom: uiFixed(4) } }, [ui.studio.pane({ id: 'map.sets', title: MAP_JOBS.find(({ id }) => id === job)?.name ?? '', frame: 'crate', onClose: () => this.togglePanel('sets'), layout: { gap: 4 }, children: rows.map(row => ui.flex({ direction: 'row', gap: 2, shrink: 0 }, row.map(set => this.#setChoice(set.id, 'map.sets.set')))) })]);
  }
  #say(first: string, second: string, width = 210): UiElement { return ui.flex({ width: uiFixed(width), gap: 2, justify: 'center', shrink: 1 }, [ui.text(first, { role: 'header', layout: { height: uiFixed(12) } }), ui.studio.quiet(second, { layout: { height: uiFixed(12) } })]); }
  #stepPlace(by: number): void { const { session } = this, all = this.#shownPlaces(); if (all.length === 0) return; session.chosenPlace = (session.chosenPlace + by + all.length) % all.length; this.goTo(all[session.chosenPlace]!.at, Math.max(2, this.view.zoom)); this.app.refresh(); }
  stepName({ name }: PaintChange): string { return `${name[0]!.toUpperCase()}${name.slice(1)}`; }
  /** The nearest place with a name: numbers of tiles mean nothing to anybody. */
  stepPicture(step: PaintChange): UiStudioPictureSource { const { app } = this; if (step.regions) return { glyph: 'regions' }; if (step.set) return () => app.pictures.terrain(paintSet(step.set!).sample); if (step.prefab) return () => { const prefab = this.session.document.prefabs.find(({ id }) => id === step.prefab); return prefab ? app.pictures.prefab(prefab) : undefined; }; return step.name === 'steps' ? () => app.pictures.terrain(STEPS_SAMPLE) : { icon: 'wrench' }; }

  // ---------- what floats over the map ----------
  #floats(width: number): UiElement[] {
    const { session, app } = this, { studio } = ui, floats: UiElement[] = [], room = width - UI_STUDIO_JOBS, zoom = this.view.zoom;
    const heights = session.controller.snapshot().heightOverlayVisible;
    floats.push(ui.flex({ direction: 'row', position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(4) }, gap: 0, pointerMode: 'capture' } as never, [studio.band({ edge: 'none', layout: { height: uiFixed(22), padding: { left: 2, right: 2 } }, children: [
      studio.word({ id: 'map.layers', label: 'Layers', picture: { glyph: 'layers' }, chosen: this.panel === 'layers', onPress: () => this.togglePanel('layers') }), studio.word({ id: 'map.heights', label: 'Heights', chosen: heights, onPress: () => { session.controller.toggleHeightOverlay(); app.refresh(); } }), studio.word({ id: 'map.walk', label: 'Walking', chosen: this.walking, onPress: () => { this.walking = !this.walking; app.refresh(); } }), studio.word({ id: 'map.grid', label: 'Grid', picture: { glyph: 'grid' }, chosen: this.grid, onPress: () => { this.grid = !this.grid; app.refresh(); } }),
      studio.gap({ tall: 14 }), studio.word({ id: 'map.out', label: '-', bold: true, onPress: () => this.#zoom(1) }), studio.word({ id: 'map.zoom', label: `${Math.round(zoom * 50)}%`, onPress: () => this.#zoom(0) }), studio.word({ id: 'map.in', label: '+', bold: true, onPress: () => this.#zoom(-1) }) ] })]));
    floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(4), bottom: uiFixed(4) } }, [studio.slip({ id: 'map.slip', parts: () => session.hover ? [...(this.walking ? [WALK_WORDS[this.#walkArea() ?? 'free']] : []), ...(session.job === 'regions' ? this.#landHand.words(session.hover) : []), ...(session.job === 'decks' ? this.decks.words(session.hover) : []), ...(session.job === 'houses' ? this.houses.slipWords() : []), ...session.words(session.hover)] : [] })]));
    if ((session.job === 'decks' || isPaintJob(session.job)) && !this.panel && !this.walking) {
      const upper = session.job === 'decks';
      floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(4), top: uiFixed(room < 500 ? 30 : 4) } }, [
        studio.band({ edge: 'none', layout: { height: uiFixed(22) }, children: [
          studio.word({ id: 'map.storey.ground', label: 'Ground', chosen: !upper, onPress: () => { if (upper) this.job(this.#groundJob); } }),
          studio.word({ id: 'map.storey.deck', label: 'Upper deck', chosen: upper, onPress: () => { if (!upper) this.job('decks'); } }),
        ] }),
      ]));
    }
    if (this.walking) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(4), top: uiFixed(4) } }, [studio.band({ edge: 'none', layout: { direction: 'column', align: 'start', padding: { left: 6, right: 6, top: 4, bottom: 4 }, gap: 2 }, children: WALK_LEGEND.map(([area, name, words]) =>
      ui.flex({ direction: 'row', gap: 6, align: 'center', shrink: 0 }, [ui.studio.picture({ label: name, picture: () => walkSwatch(area), layout: { width: uiFixed(14), height: uiFixed(12) } }), ui.text(name, { role: 'header', layout: { width: uiFixed(56), height: uiFixed(12) } }), studio.quiet(words, { layout: { height: uiFixed(12) } })])) })]));
    const right = this.#right(); if (right) floats.push(ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(30) } }, [right]));
    // In the game the frame itself shows what went live, with the press that takes it back.
    const news = this.privacy.open ? app.roomEditor.news : null, content = news && !app.roomEditor.panel && !(app.game && news.state === 'ready') ? news : null;
    const chosen = this.#shownPlaces()[session.chosenPlace];
    if (chosen && this.panel === null && this.curtain === null) { const count = this.#shownPlaces().length;
      floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 300) / 2))), bottom: uiFixed(8) } }, [studio.note({ id: 'map.fault', state: 'needs', width: 300, title: count > 1 ? `${session.chosenPlace + 1} of ${count}: this place is not right yet` : 'This place is not right yet', words: chosen.words,
        actions: [...session.fixesOf(chosen).map((fix, index) => ui.button({ id: `map.fix.${index}`, label: fix.name, size: 'sm', tone: index === 0 ? 'success' : 'neutral', onPress: () => session.applyFix(chosen, fix) })), ...(count > 1 ? [ui.button({ id: 'map.fault.next', label: 'Next', icon: 'right', size: 'sm', onPress: () => this.#stepPlace(1) })] : []), ...(chosen.fresh ? [ui.button({ id: 'map.fault.undo', label: 'Take it back', icon: 'turn', size: 'sm', onPress: () => session.undo() })] : [])] })]));
    } else if (content) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 260) / 2))), bottom: uiFixed(8) } }, [contentNews(app.roomEditor, content)]));
    else if (app.game && this.goLive.published.map && !this.panel && !session.changes.length && (!session.news || session.news.state === 'ready')) {
      const { goLive } = this, last = goLive.published.map!;
      const waiting = goLive.working ?? ((session.model.publishedDocument()?.revision ?? 0) < last.revision ? 'Reading the new map' : null);
      floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 240) / 2))), bottom: uiFixed(8) } }, [
        studio.note({ id: 'map.news', width: 240, state: waiting ? 'working' : 'ready', title: waiting ?? `Map ${last.revision} published`,
          actions: waiting ? [] : [
            ui.button({ id: 'map.news.undo', label: last.again ? 'Do it again' : 'Undo it', icon: 'turn', size: 'sm', onPress: () => { void goLive.undo(last); } }),
            ui.button({ id: 'map.news.good', label: 'Good', icon: 'check', size: 'sm', onPress: () => { delete goLive.published.map; session.news = null; app.refresh(); } }),
          ] }),
      ]));
    }
    else if (session.news) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 240) / 2))), bottom: uiFixed(8) } }, [studio.note({ id: 'map.news', width: 240, state: session.news.state, title: session.news.title, ...(session.news.words ? { words: session.news.words } : {}) })]));
    if (this.panel === 'things') floats.push(this.#browser(room)); if (this.panel === 'sets') floats.push(this.#allSets());
    return floats;
  }
  #zoom(by: number): void { const centre = { x: this.#bounds.x + this.#bounds.width / 2, y: this.#bounds.y + this.#bounds.height / 2 }; if (by === 0) { const { x, y, zoom } = this.view; this.#camera({ zoom: 2, x: x + this.#bounds.width / 2 / zoom - this.#bounds.width / 4, y: y + this.#bounds.height / 2 / zoom - this.#bounds.height / 4 }); } else this.session.controller.wheel(centre, by); this.app.refresh(); }
  #right(): UiElement | null {
    const { roomEditor } = this.app, content = this.privacy.open ? roomEditor.session : null; if (content && roomEditor.panel) return roomEditor.panel === 'publish' ? contentPublishWindow(roomEditor, content) : contentBeforeWindow(roomEditor, content);
    if (this.panel === 'layers') return this.#layers(); if (this.panel === 'publish') return publishWindow(this); if (this.panel === 'before') return beforeWindow(this); if (this.session.job === 'regions') return regionsPanel(this); if (this.session.job === 'houses') return housePanel(this);
    if (this.session.land?.open && this.panel === null) return landPanel(this.session.land, this.session.set!.name, this.app.root.viewport.height, this.app.refresh);
    const { session, app } = this, object = this.selected === null ? undefined : session.document.objects.find(({ id }) => id === this.selected); if (!object) return null;
    const prefab = session.document.prefabs.find(({ id }) => id === object.prefabId)!, name = this.#thingOf(prefab), kin = session.document.objects.filter(({ prefabId }) => prefabId === object.prefabId).length;
    return ui.studio.pane({ id: 'map.thing', title: name, frame: 'glass', onClose: () => { this.selected = null; app.refresh(); }, layout: { width: uiFixed(RIGHT - 16), gap: 4 }, children: [
      ui.studio.picture({ label: name, picture: () => app.pictures.prefab(prefab), well: true, layout: { width: 'grow', height: uiFixed(64) } }),
      ui.fact({ name: 'Stands at', value: `${object.tileX}, ${object.tileY}` }), ui.fact({ name: 'Height', value: String(object.elevation) }), ui.fact({ name: 'On this map', value: `${kin}` }),
      ui.flex({ direction: 'row', gap: 4, width: 'grow' }, [ui.button({ id: 'map.thing.copy', label: 'One more', icon: 'plus', size: 'sm', layout: { width: 'grow' }, onPress: () => { this.selected = null; this.chooseThing(prefab); } }), ui.button({ id: 'map.thing.turn', label: 'Mirror', icon: 'swap', size: 'sm', layout: { width: 'grow' }, onPress: () => session.mirrorThing(object.id) })]),
      ui.button({ id: 'map.thing.foot', label: 'Footprint and height', icon: 'box', size: 'sm', layout: { width: 'grow' }, onPress: () => this.openThing(prefab) }),
      ui.button({ id: 'map.thing.away', label: 'Take away', icon: 'cross', tone: 'danger', size: 'sm', layout: { width: 'grow' }, onPress: () => { session.removeThing(object.id); this.selected = null; app.refresh(); } }) ] });
  }
  #layers(): UiElement {
    const { session: { model }, app } = this, { studio } = ui;
    return ui.studio.pane({ id: 'map.layers.panel', title: 'Layers', frame: 'glass', onClose: () => this.togglePanel('layers'), layout: { width: uiFixed(244), gap: 0 }, children: LAYERS.map((layer, index) => {
      const ids = layer.ids as never[], shown = model.isLayerEyeVisible(ids.at(-1)!), system = model.isLayerSystemLocked(ids.at(-1)!), locked = system || model.isLayerLocked(ids.at(-1)!);
      return ui.flex({ direction: 'row', width: 'grow', align: 'center', gap: 0, shrink: 0 }, [studio.word({ id: `map.layer.${index}.eye`, label: shown ? 'Shown' : 'Hidden', picture: { glyph: shown ? 'eye' : 'closed' }, layout: { width: uiFixed(48) }, onPress: () => { for (const id of ids) if (model.isLayerEyeVisible(id) === shown) model.toggleLayer(id); app.refresh(); } }),
        studio.row({ id: `map.layer.${index}`, label: layer.name, words: layer.words, disabled: true }), studio.word({ id: `map.layer.${index}.lock`, label: locked ? 'Locked' : 'Free', ...(locked ? { picture: { icon: 'lock' as const } } : {}), disabled: system, layout: { width: uiFixed(54) }, onPress: () => { for (const id of ids) if (model.isLayerLocked(id) === locked) model.toggleLayerLock(id); app.refresh(); } })]);
    }) });
  }
  #browser(room: number): UiElement {
    const { app, session } = this, { studio } = ui, width = Math.min(room - 24, 588), words = this.#search.snapshot().value.toLowerCase().trim(), columns = Math.max(2, uiStudioLook() === 'now' ? Math.floor((width - 156) / 72) : Math.floor((width - 124) / 76)), deep = Math.max(120, Math.min(310, app.root.viewport.height - 172)), all = this.things().filter(thing => !thing.joins);
    const list = all.filter(thing => (this.thingKind === 'often' || thing.kind === this.thingKind) && (!words || thing.name.toLowerCase().includes(words))).slice(0, columns * 12), rows = Array.from({ length: Math.ceil(list.length / columns) }, (_, row) => list.slice(row * columns, row * columns + columns));
    return ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.round((room - width) / 2)), top: uiFixed(6) } }, [ui.studio.pane({ id: 'map.browser', title: 'Things', frame: 'crate', onClose: () => this.togglePanel('things'), layout: { width: uiFixed(width - 40), direction: 'row', gap: 8 }, children: [
      ui.flex({ width: uiFixed(96), shrink: 0 }, [studio.row({ id: 'map.browser.often', label: 'Used most', chosen: this.thingKind === 'often', onPress: () => { this.thingKind = 'often'; app.refresh(); } }), ...THING_KINDS.filter(kind => kind.id !== 'walls' && kind.id !== 'ground').map(kind => studio.row({ id: `map.browser.${kind.id}`, label: kind.name, chosen: this.thingKind === kind.id, onPress: () => { this.thingKind = kind.id; app.refresh(); } }))]),
      ui.flex({ width: 'grow', gap: 4 }, [ui.input({ id: 'map.browser.search', label: 'Find a thing', placeholder: 'barrel, lamp, oak', editor: this.#search, layout: { width: 'grow' } }), ui.scrollArea({ width: 'grow', height: uiFixed(deep) }, rows.map(row => ui.flex({ direction: 'row', gap: 4, width: 'grow', padding: { bottom: 4 }, shrink: 0 }, row.map(thing => studio.card({ id: `map.card.${thing.prefab.id}`, label: thing.name, picture: () => app.pictures.prefab(thing.prefab), chosen: session.thing?.id === thing.prefab.id, layout: { width: uiFixed(uiStudioLook() === 'now' ? 68 : Math.floor((width - 124) / columns) - 4), height: uiFixed(58) }, onPress: () => this.chooseThing(thing.prefab) })))))]),
    ] })]);
  }
  /** The dimmed map behind a page. */
  backdrop(at: MapPoint, share: number): UiElement {
    const { app, session } = this;
    return ui.studio.stage({ label: 'The map', coordinateScale: app.root.scale, layout: { position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 } }, hand: { press: () => false, drag: () => undefined, release: () => undefined, cancel: () => undefined }, render: (context, bounds) => {
      if (!app.art) return;
      const terrainIdentity = session.model.terrainIdentity();
      this.#backdrop.draw(context, bounds, {
        tileX: at.tileX, tileY: at.tileY, share,
        document: session.document, terrainIdentity,
        terrain: session.renderer.inspectionTerrain(terrainIdentity),
        liveMarkers: session.controller.liveMarkers(),
        visualVersion: session.renderer.visualVersion,
        art: app.art,
      }, (target, local) => {
        this.drawStill(target, local, at, 2);
        drawPaintDusk(target, local, share);
      });
    } });
  }
}
