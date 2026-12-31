import { clearWildGrowth, resolvedMapBiomeAt, resolvedMapCellAt, type MapDocumentV2, type MapDocumentV3, type MapPoint } from '@orchard/sim';
import { HouseBrush, housePartUnder, withHouseChange, type HouseBrushWorld, type HouseChoice, type HouseGhost, type HousePointer, type HouseStroke, type HouseTool } from '@orchard/sim/house-brush';
import { HOUSE_PLANS, type HousePlan } from '@orchard/sim/house-plans';
import { HOUSE_PART_TITLES, housePartPrefabId, houseTilePrefabId } from '@orchard/sim/house-prefabs';
import {
  HOUSE_EDGES, HOUSE_LOOKS, HOUSE_MAX_STOREYS, HOUSE_PARTS, HOUSE_PITCHES, housePartSheet, housePartShines, houseSheet, houseSlates,
  type HouseEdge, type HouseLook, type HousePart, type HousePartName, type HousePitch,
} from '@orchard/sim/house-set';
import { HOUSE_LIGHTS, mapHouses } from '@orchard/sim/map-houses';
import { terrainProjectedDepthForElevation } from '@orchard/engine';
import { loadGeneratedAssetRegistry, studioShelfRun, ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import { mapEditorObjectOccupiedCells } from '../map/connected-object-footprint.js';
import type { MapScreen } from './map-screen.js';
import type { MapPaintSession } from './session.js';
import { worldThingName } from './things.js';

export type HouseMode = 'house' | 'part' | 'plan';
export type HouseLight = typeof HOUSE_LIGHTS[number];
/** The pictures by name: their numbers, and which list they are from. */
export interface HousePictures { readonly revision: string; readonly assetsById: Readonly<Record<string, string>> }
export interface HouseMarks { readonly good: readonly MapPoint[]; readonly bad: readonly MapPoint[]; readonly why: string | null }

const LOOK_NAMES: Readonly<Record<HouseLook, string>> = { pale: 'Pale', old: 'Old dark', later: 'Cooler', fortress: 'Fortress', palace: 'Palace', fortress_snow: 'Fortress, snow', palace_snow: 'Palace, snow' };
const PITCH_NAMES: Readonly<Record<HousePitch, string>> = { low: 'Low', normal: 'Normal', steep: 'Steep' };
const EDGE_NAMES: Readonly<Record<HouseEdge, string>> = { eaves: 'Eaves', gable: 'Gable', wing: 'Wing', tower: 'Tower' };
const LIGHT_NAMES: Readonly<Record<HouseLight, string>> = { dark: 'Dark', lit: 'Lit', faint: 'Faint', bright: 'Bright' };
const SHELF_PARTS: readonly HousePartName[] = ['door', 'window', 'attic', 'chimney', 'steps', 'lamp', 'dormer'];
const PART_ORDER: readonly HousePartName[] = ['door', 'window', 'slim', 'wide', 'slit', 'tall', 'attic', 'sign', 'chimney', 'dormer', 'spike', 'steps', 'lamp', 'balcony', 'buttress', 'ivy'];
const SHORT_PART_NAMES: Readonly<Record<HousePartName, string>> = {
  door: 'Door', window: 'Window', slim: 'Slim', wide: 'Wide', slit: 'Slit', tall: 'Hall', attic: 'Gable', sign: 'Sign',
  chimney: 'Chimney', dormer: 'Dormer', spike: 'Spike', steps: 'Steps', lamp: 'Lamp', balcony: 'Balcony', buttress: 'Buttress', ivy: 'Climber',
};
const WET_BIOMES: ReadonlySet<string> = new Set(['water', 'freshwater', 'waterfall', 'lava']);
const WIDE = 228;

/** Whether a tile is dry ground that can carry a house. */
function isDryLand(document: MapDocumentV3, tile: MapPoint): boolean {
  if (tile.tileX < 0 || tile.tileY < 0 || tile.tileX >= document.width || tile.tileY >= document.height) return false;
  const cell = resolvedMapCellAt(document as unknown as MapDocumentV2, tile.tileX, tile.tileY);
  return cell.surface !== 'water' && !WET_BIOMES.has(resolvedMapBiomeAt(document, tile.tileX, tile.tileY));
}

function planFootprint(plan: HousePlan, at: MapPoint): MapPoint[] {
  const west = at.tileX - Math.floor(plan.rows[0]!.length / 2), north = at.tileY - plan.rows.length + 1, tiles: MapPoint[] = [];
  for (const [row, signs] of plan.rows.entries()) for (const [column, sign] of [...signs].entries()) {
    if (plan.tiles[sign] !== undefined) tiles.push({ tileX: west + column, tileY: north + row });
  }
  return tiles;
}

function connectedHouse(document: MapDocumentV3, at: MapPoint): MapPoint[] {
  const tiles = new Map([...mapHouses(document).tiles.values()].map(tile => [`${tile.tileX},${tile.tileY}`, tile]));
  const found = new Map<string, MapPoint>(), queue: MapPoint[] = [at];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    const key = `${next.tileX},${next.tileY}`;
    if (found.has(key) || !tiles.has(key)) continue;
    found.set(key, next);
    queue.push({ tileX: next.tileX - 1, tileY: next.tileY }, { tileX: next.tileX + 1, tileY: next.tileY }, { tileX: next.tileX, tileY: next.tileY - 1 }, { tileX: next.tileX, tileY: next.tileY + 1 });
  }
  return [...found.values()];
}

const samePoints = (a: HousePointer | null, b: HousePointer | null): boolean =>
  a === b || a !== null && b !== null && a.tileX === b.tileX && a.tileY === b.tileY && Math.round(a.x ?? -1) === Math.round(b.x ?? -1) && Math.round(a.y ?? -1) === Math.round(b.y ?? -1);

/** The hand that paints houses from tiles, hangs doors/windows/chimneys, puts up ready houses, and erases them. */
export class HouseHand {
  mode: HouseMode = 'house';
  look: HouseLook = 'pale';
  storeys = 2;
  pitch: HousePitch = 'normal';
  edge: HouseEdge = 'eaves';
  shape: 'field' | 'free' = 'field';
  part: HousePartName = 'door';
  /** Null keeps the brush default (such as the short window under the eaves). */
  partKind: string | null = null;
  light: HouseLight = 'dark';
  planId: string = HOUSE_PLANS[0]!.id;
  erase = false;

  #pictures: { readonly revision: string; readonly ids: ReadonlyMap<string, number> } | null = null;
  #asked = false;
  #brush: HouseBrush | null = null;
  #pointer: HousePointer | null = null;
  #stamps = 0;
  #known: { readonly document: MapDocumentV3; readonly key: string; readonly ghost: HouseGhost | null; readonly marks: HouseMarks } | null = null;
  #active: { readonly strokeKey: string; readonly ghost: HouseGhost | null; readonly marks: HouseMarks } | null = null;

  constructor(readonly session: MapPaintSession, readonly refresh: () => void, readonly pictures: () => Promise<HousePictures> = loadGeneratedAssetRegistry) {}

  get busy(): boolean { return this.#brush !== null; }
  get ready(): boolean { return this.#pictures !== null; }
  get choice(): HouseChoice { const { look, storeys, pitch, edge } = this; return { look, storeys, pitch, edge }; }
  get plan(): HousePlan { return HOUSE_PLANS.find(({ id }) => id === this.planId) ?? HOUSE_PLANS[0]!; }
  get partState(): Readonly<Record<string, string | number>> {
    const info: HousePart = HOUSE_PARTS[this.part], state: Record<string, string | number> = {};
    if (this.partKind !== null && info.variants.includes(this.partKind)) state['kind'] = this.partKind;
    if (info.shines === 'all' || info.shines === 'pale') state['light'] = this.light;
    return state;
  }
  get tool(): HouseTool {
    if (this.mode === 'house') return { kind: 'house', choice: this.choice, shape: this.shape };
    if (this.mode === 'plan') return { kind: 'plan', plan: this.plan };
    const state = this.partState;
    return Object.keys(state).length > 0 ? { kind: 'part', name: this.part, state } : { kind: 'part', name: this.part };
  }

  /** Fetches the numbers of the pictures, once. */
  async open(): Promise<void> {
    if (this.#asked) return; this.#asked = true;
    try {
      const { revision, assetsById } = await this.pictures();
      this.#pictures = { revision, ids: new Map(Object.entries(assetsById).map(([id, name]) => [name, Number(id)])) };
    } catch { this.#asked = false; }
    this.refresh();
  }

  changeStoreys(by: number): void { this.storeys = Math.max(1, Math.min(HOUSE_MAX_STOREYS, this.storeys + by)); this.#forget(); this.refresh(); }
  selectMode(mode: HouseMode): void { this.cancel(); this.mode = mode; this.erase = false; this.#forget(); this.refresh(); }
  selectPart(name: HousePartName): void { this.cancel(); this.mode = 'part'; this.part = name; this.partKind = null; this.erase = false; this.#forget(); this.refresh(); }
  selectPlan(id: string): void { this.cancel(); this.mode = 'plan'; this.planId = id; this.erase = false; this.#forget(); this.refresh(); }
  toggleErase(): void { this.cancel(); this.erase = !this.erase; this.#forget(); this.refresh(); }

  hover(pointer: HousePointer | null): boolean {
    if (samePoints(this.#pointer, pointer)) return false;
    this.#pointer = pointer;
    return true;
  }

  press(pointer: HousePointer): void {
    const { session } = this;
    session.news = null;
    this.#pointer = pointer;
    session.hover = { tileX: pointer.tileX, tileY: pointer.tileY };
    if (this.#pictures === null) {
      session.news = { state: 'working', title: 'One moment', words: 'The pictures of the houses are on their way.' };
      void this.open();
      this.refresh();
      return;
    }
    const brush = new HouseBrush(this.#world('hand'), this.tool);
    brush.erase = this.erase;
    brush.begin(pointer);
    this.#brush = brush;
    this.#active = null;
    this.refresh();
  }

  drag(pointer: HousePointer): void {
    this.#pointer = pointer;
    this.session.hover = { tileX: pointer.tileX, tileY: pointer.tileY };
    if (this.#brush !== null) {
      this.#brush.drag(pointer);
      this.#active = null;
    }
  }

  cancel(): void {
    this.#brush?.cancel();
    this.#brush = null;
    this.#active = null;
  }

  /** The map with the house or part hanging in the hand, or null when erasing or nothing fits. */
  ghost(): MapDocumentV3 | null {
    if (this.erase) return null;
    const looked = this.#brush !== null ? this.#activeView() : this.#hoverView();
    return looked?.ghost?.why === null ? looked.ghost.document : null;
  }

  /** Highlight tiles under the hand: green where it fits, red where it cannot stand or will be erased. */
  marks(): HouseMarks {
    const looked = this.#brush !== null ? this.#activeView() : this.#hoverView();
    return looked?.marks ?? { good: [], bad: [], why: null };
  }

  /** Plain-word hint for the hover slip when something cannot stand here. */
  slipWords(): readonly string[] {
    const { why } = this.marks();
    return why ? [why] : [];
  }

  release(): void {
    const brush = this.#brush;
    this.#brush = null;
    this.#active = null;
    if (brush === null) return;
    const { session } = this, before = session.document, stroke = brush.end();
    if (!stroke.ok) {
      session.news = { state: 'refused', title: this.#refusalTitle(), words: stroke.why };
      this.refresh();
      return;
    }
    const stamp = `${Date.now().toString(36)}-${this.#stamps += 1}`;
    const restamp = (id: string) => id.startsWith('house-hand') ? `house-${stamp}${id.slice('house-hand'.length)}` : id;
    const change = {
      ...stroke.change,
      added: stroke.change.added.map(object => ({ ...object, id: restamp(object.id) })),
      changed: stroke.change.changed.map(object => ({ ...object, id: restamp(object.id) })),
    };
    const painted = withHouseChange(before, change);
    let finalDocument = painted, movedCount = 0, clearedCount = 0;
    if (!this.erase && (this.mode === 'house' || this.mode === 'plan')) {
      const closed = [...change.added, ...change.changed].filter(object => object.prefabId.startsWith('house-tile-')).map(({ tileX, tileY }) => ({ tileX, tileY }));
      const cleared = clearWildGrowth(painted, { before, closed, rows: session.rows(), grown: session.renderer.grownPlants() });
      const first = cleared.left[0];
      if (first) {
        session.news = { state: 'refused', title: 'No house fits here', words: `${worldThingName(first.kind)} stands in the way.` };
        this.refresh();
        return;
      }
      finalDocument = cleared.document;
      movedCount = cleared.moved.length;
      clearedCount = cleared.cleared;
    }

    const focus = this.#focusOf(before, change, this.#pointer);
    const step = this.#stepInfo(change);
    session.change({ ...finalDocument, revision: before.revision + 1 }, { ...step, at: focus }, false);
    this.#forget();
    session.news = this.#successNews(change, movedCount + clearedCount);
    this.refresh();
  }

  #forget(): void { this.#known = null; this.#active = null; }

  #projectionAt(): (tile: MapPoint) => number {
    const terrain = this.session.renderer.inspectionTerrain(this.session.model.terrainIdentity());
    return tile => terrain ? terrainProjectedDepthForElevation(terrain, this.session.elevationAt(tile)) : 0;
  }

  #world(stamp: string): HouseBrushWorld {
    const { session } = this, { document } = session, pictures = this.#pictures!;
    const checkDry = !this.erase && (this.mode === 'house' || this.mode === 'plan');
    return {
      document,
      pictures: name => {
        const assetId = pictures.ids.get(name);
        if (assetId === undefined) throw new Error(`there is no picture ${name}`);
        return { assetId, revision: pictures.revision };
      },
      elevationAt: tile => checkDry && !isDryLand(document, tile) ? Number.NaN : session.elevationAt(tile),
      projectionAt: this.#projectionAt(),
      stamp,
      cellsOf: mapEditorObjectOccupiedCells,
    };
  }

  #activeView(): { readonly ghost: HouseGhost | null; readonly marks: HouseMarks } | null {
    const brush = this.#brush, pointer = this.#pointer;
    if (brush === null || pointer === null) return null;
    const strokeKey = `${pointer.tileX},${pointer.tileY},${Math.round(pointer.x ?? -1)},${Math.round(pointer.y ?? -1)}`;
    if (this.#active?.strokeKey === strokeKey) return this.#active;
    const ghost = brush.ghost();
    const marks = this.#marksFor(brush.world.document, ghost, pointer, true);
    this.#active = { strokeKey, ghost, marks };
    return this.#active;
  }

  #hoverView(): { readonly ghost: HouseGhost | null; readonly marks: HouseMarks } | null {
    const pointer = this.#pointer, { document } = this.session;
    if (pointer === null || this.#pictures === null) return null;
    const key = JSON.stringify([pointer.tileX, pointer.tileY, this.mode === 'part' ? [Math.round(pointer.x ?? -1), Math.round(pointer.y ?? -1)] : null, this.erase, this.tool]);
    if (this.#known?.document === document && this.#known.key === key) return this.#known;
    if (this.erase) {
      const marks = this.#eraseHoverMarks(document, pointer);
      this.#known = { document, key, ghost: null, marks };
      return this.#known;
    }
    const brush = new HouseBrush(this.#world('hand'), this.tool);
    brush.begin(pointer);
    const ghost = brush.ghost();
    const marks = this.#marksFor(document, ghost, pointer, false);
    this.#known = { document, key, ghost, marks };
    return this.#known;
  }

  #eraseHoverMarks(document: MapDocumentV3, pointer: HousePointer): HouseMarks {
    if (this.mode === 'plan') {
      const tiles = connectedHouse(document, pointer);
      return { good: [], bad: tiles, why: tiles.length === 0 ? 'No house stands here.' : null };
    }
    if (this.mode === 'part') {
      const x = pointer.x ?? pointer.tileX * 16 + 8, y = pointer.y ?? pointer.tileY * 16 + 8;
      const id = housePartUnder(document, x, y, this.#projectionAt());
      const object = id === null ? undefined : document.objects.find(entry => entry.id === id);
      return { good: [], bad: object ? [{ tileX: object.tileX, tileY: object.tileY }] : [], why: id === null ? 'No part of a house is here.' : null };
    }
    const hasTile = [...mapHouses(document).tiles.values()].some(tile => tile.tileX === pointer.tileX && tile.tileY === pointer.tileY);
    return { good: [], bad: hasTile ? [pointer] : [], why: hasTile ? null : 'No house stands here.' };
  }

  #marksFor(before: MapDocumentV3, ghost: HouseGhost | null, pointer: HousePointer, active: boolean): HouseMarks {
    if (ghost === null) return { good: [], bad: [], why: null };
    if (this.erase) {
      if (ghost.why !== null) return { good: [], bad: [], why: ghost.why };
      const kept = new Set(ghost.document.objects.map(({ id }) => id));
      const doomed = before.objects.filter(({ id }) => !kept.has(id)).map(({ tileX, tileY }) => ({ tileX, tileY }));
      return { good: [], bad: doomed, why: null };
    }
    if (ghost.why !== null) {
      const bad: MapPoint[] = this.mode === 'plan' ? planFootprint(this.plan, pointer)
        : active || this.mode === 'house' ? [pointer] : [];
      return { good: [], bad, why: active || this.mode === 'plan' || this.mode === 'house' ? ghost.why : ghost.why };
    }
    const touched = new Set(ghost.touched);
    const good = ghost.document.objects.filter(({ id }) => touched.has(id)).map(({ tileX, tileY }) => ({ tileX, tileY }));
    return { good, bad: [], why: null };
  }

  #refusalTitle(): string {
    if (this.erase) return this.mode === 'part' ? 'Nothing to take away here' : 'No house stands here';
    if (this.mode === 'part') return `${HOUSE_PART_TITLES[this.part]} cannot hang here`;
    return 'No house fits here';
  }

  #stepInfo(change: Extract<HouseStroke, { readonly ok: true }>['change']): { readonly name: string; readonly prefab?: string; readonly tiles: number } {
    if (this.erase) {
      const count = change.removed.length;
      if (this.mode === 'part') return { name: 'taking away a house part', tiles: count };
      return { name: this.mode === 'plan' ? 'taking away a house' : 'taking away house tiles', tiles: count };
    }
    if (this.mode === 'plan') return { name: this.plan.title.toLowerCase(), prefab: houseTilePrefabId(Object.values(this.plan.tiles)[0]!.look), tiles: change.added.length };
    if (this.mode === 'part') return { name: HOUSE_PART_TITLES[this.part].toLowerCase(), prefab: housePartPrefabId(this.part), tiles: 1 };
    return { name: `${LOOK_NAMES[this.look].toLowerCase()} house`, prefab: houseTilePrefabId(this.look), tiles: change.added.length + change.changed.length };
  }

  #focusOf(before: MapDocumentV3, change: Extract<HouseStroke, { readonly ok: true }>['change'], pointer: HousePointer | null): MapPoint {
    const placed = [...change.added, ...change.changed];
    if (placed.length > 0) {
      const tileX = Math.round(placed.reduce((sum, object) => sum + object.tileX, 0) / placed.length);
      const tileY = Math.round(placed.reduce((sum, object) => sum + object.tileY, 0) / placed.length);
      return { tileX, tileY };
    }
    const removed = before.objects.find(({ id }) => change.removed.includes(id));
    if (removed) return { tileX: removed.tileX, tileY: removed.tileY };
    return pointer ? { tileX: pointer.tileX, tileY: pointer.tileY } : { tileX: 0, tileY: 0 };
  }

  #successNews(change: Extract<HouseStroke, { readonly ok: true }>['change'], wild: number): { readonly state: 'ready'; readonly title: string; readonly words?: string } {
    if (this.erase) {
      return { state: 'ready', title: this.mode === 'part' ? 'Part taken away' : 'House taken away' };
    }
    const room = wild > 0 ? 'What grew there made room.' : '';
    if (this.mode === 'plan') {
      return { state: 'ready', title: `${this.plan.title} stands here`, ...(room ? { words: room } : {}) };
    }
    if (this.mode === 'part') {
      return { state: 'ready', title: `${HOUSE_PART_TITLES[this.part]} hung` };
    }
    const count = change.added.length + change.changed.length;
    const skipped = change.skipped.length;
    const notes = [skipped > 0 ? `${skipped} ${skipped === 1 ? 'tile' : 'tiles'} left out where ground was taken or uneven.` : '', room].filter(Boolean).join(' ');
    return { state: 'ready', title: `${count} ${count === 1 ? 'tile' : 'tiles'} of house`, ...(notes ? { words: notes } : {}) };
  }
}

/** The bottom shelf for the Houses job: modes, quick picks, shape, and erase. Always fits narrow and wide screens. */
export function houseShelf(screen: Pick<MapScreen, 'app'>, hand: HouseHand, size: (value: string, less: () => void, more: () => void, label?: string) => UiElement, room: number): UiElement[] {
  const { app } = screen, { studio } = ui;
  const pick = (change: () => void) => () => { change(); hand.erase = false; app.refresh(); };
  const modeButtons: UiElement[] = [
    studio.choice({ id: 'map.house.mode.house', label: 'Walls', picture: () => app.pictures.frame(houseSheet(hand.look, 'wall'), 'base', 4), fit: 'contain', chosen: hand.mode === 'house', onPress: () => hand.selectMode('house') }),
    studio.choice({ id: 'map.house.mode.part', label: 'Parts', picture: () => app.pictures.frame(housePartSheet(hand.part, hand.look, hand.pitch), 'base', 0), fit: 'contain', chosen: hand.mode === 'part', onPress: () => hand.selectMode('part') }),
    studio.choice({ id: 'map.house.mode.plan', label: 'Ready', picture: () => app.pictures.frame(housePartSheet('door', 'pale', 'normal'), 'base', 0), fit: 'contain', chosen: hand.mode === 'plan', onPress: () => hand.selectMode('plan') }),
  ];

  const middle: UiElement[] = [];
  if (hand.mode === 'house') {
    const looks = room > 720 ? HOUSE_LOOKS : [hand.look];
    middle.push(
      ...looks.map(look => studio.choice({
        id: `map.house.look.${look}`, label: LOOK_NAMES[look], picture: () => app.pictures.frame(houseSheet(look, 'wall'), 'base', 4), fit: 'contain',
        chosen: hand.look === look && !hand.erase,
        onPress: pick(() => { hand.look = room > 720 ? look : HOUSE_LOOKS[(HOUSE_LOOKS.indexOf(hand.look) + 1) % HOUSE_LOOKS.length]!; }),
      })),
      studio.gap(),
      size(String(hand.storeys), () => hand.changeStoreys(-1), () => hand.changeStoreys(1), hand.storeys === 1 ? 'Floor' : 'Floors'),
      studio.hand({ id: 'map.house.shape.field', label: 'Box', picture: { glyph: 'box' }, chosen: hand.shape === 'field' && !hand.erase, onPress: pick(() => { hand.shape = 'field'; }) }),
      studio.hand({ id: 'map.house.shape.free', label: 'Free', picture: { glyph: 'brush' }, chosen: hand.shape === 'free' && !hand.erase, onPress: pick(() => { hand.shape = 'free'; }) }),
    );
    if (room > 920) {
      middle.push(studio.gap(), ...HOUSE_EDGES.map(edge => studio.word({
        id: `map.house.edge.${edge}`, label: EDGE_NAMES[edge], chosen: hand.edge === edge && !hand.erase,
        onPress: pick(() => { hand.edge = edge; }),
      })));
    }
  } else if (hand.mode === 'part') {
    const shown = room > 860 ? SHELF_PARTS : SHELF_PARTS.slice(0, 4);
    const list = shown.includes(hand.part) ? shown : [...shown.slice(0, -1), hand.part];
    middle.push(...list.map(name => studio.choice({
      id: `map.house.part.${name}`, label: SHORT_PART_NAMES[name], picture: () => app.pictures.frame(housePartSheet(name, hand.look, hand.pitch), 'base', 0), fit: 'contain',
      chosen: hand.part === name && !hand.erase, onPress: () => hand.selectPart(name),
    })));
  } else {
    // The modes, two lines and the hand that takes away stand beside them.
    middle.push(...studioShelfRun(HOUSE_PLANS, HOUSE_PLANS.findIndex(({ id }) => id === hand.planId), ({ title }) => title, room - 230 - (room > 920 ? 200 : 0)).map(plan => studio.choice({
      id: `map.house.plan.${plan.id}`, label: plan.title, picture: () => app.pictures.frame(housePartSheet('door', Object.values(plan.tiles)[0]!.look, 'normal'), 'base', 0), fit: 'contain',
      chosen: hand.planId === plan.id && !hand.erase, onPress: () => hand.selectPlan(plan.id),
    })));
    if (room > 920) {
      middle.push(studio.gap(), ui.flex({ width: uiFixed(190), shrink: 0, gap: 2, justify: 'center' }, [ui.text('Press where the front stands.', { role: 'header' }), studio.quiet('Take away removes the whole house.')]));
    }
  }

  return [
    ...modeButtons,
    studio.gap(),
    ...middle,
    studio.gap(),
    studio.hand({ id: 'map.house.away', label: 'Take away', picture: { icon: 'cross' }, chosen: hand.erase, onPress: () => hand.toggleErase() }),
  ];
}

const line = (children: UiElement[]): UiElement => ui.flex({ direction: 'row', gap: 4, width: 'grow', align: 'center', shrink: 0 }, children);

/** The right-hand panel for the Houses job: stone, roof pitch, edge, every part with its variants and night light, or the ready houses. */
export function housePanel(screen: MapScreen): UiElement {
  const { houses: hand, app } = screen, { studio } = ui;
  const pick = (change: () => void) => () => { change(); hand.erase = false; app.refresh(); };
  const children: UiElement[] = [];

  if (hand.mode === 'house') {
    children.push(
      ui.text('Stone', { role: 'header' }),
      ...[HOUSE_LOOKS.slice(0, 4), HOUSE_LOOKS.slice(4)].map(looks => line(looks.map(look => studio.word({ id: `map.house.panel.look.${look}`, label: LOOK_NAMES[look], chosen: hand.look === look && !hand.erase, onPress: pick(() => { hand.look = look; }) })))),
      ui.text('Roof edge', { role: 'header' }),
      line(HOUSE_EDGES.map(edge => studio.word({ id: `map.house.panel.edge.${edge}`, label: EDGE_NAMES[edge], chosen: hand.edge === edge && !hand.erase, onPress: pick(() => { hand.edge = edge; }) }))),
      ui.text('Roof slope', { role: 'header' }),
      line(HOUSE_PITCHES.map(pitch => studio.word({ id: `map.house.panel.pitch.${pitch}`, label: PITCH_NAMES[pitch], chosen: hand.pitch === pitch && !hand.erase, onPress: pick(() => { hand.pitch = pitch; }) }))),
      ui.text('Storeys', { role: 'header' }),
      line([1, 2, 3, 4].map(n => studio.word({ id: `map.house.panel.storeys.${n}`, label: String(n), chosen: hand.storeys === n && !hand.erase, onPress: pick(() => { hand.storeys = n; }) }))),
      studio.quiet(hand.shape === 'field' ? 'Drag from corner to corner.' : 'Drag freely over tiles.'),
    );
  } else if (hand.mode === 'part') {
    const info: HousePart = HOUSE_PARTS[hand.part];
    const slates = houseSlates(hand.look);
    const shines = housePartShines(hand.part, slates);
    const hasLight = info.shines === 'all' || info.shines === 'pale';
    const room = Math.max(4, Math.floor((app.root.viewport.height - (info.variants.length > 1 || hasLight ? 250 : 170)) / 22));
    children.push(
      ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(room, PART_ORDER.length) * 22) }, PART_ORDER.map(name => studio.row({
        id: `map.house.panel.part.${name}`, label: HOUSE_PART_TITLES[name],
        picture: () => app.pictures.frame(housePartSheet(name, hand.look, hand.pitch), 'base', 0),
        chosen: hand.part === name && !hand.erase, onPress: () => hand.selectPart(name),
      }))),
    );
    if (info.variants.length > 1) {
      const variants = hand.part === 'window' ? [null, ...info.variants] : [...info.variants];
      const shown = variants.slice(0, 4);
      children.push(
        ui.text('Kind', { role: 'header' }),
        line(shown.map(variant => studio.word({
          id: `map.house.panel.kind.${variant ?? 'auto'}`,
          label: variant === null ? 'Auto' : variant.replace(/, leaning /u, ' ').replace(/ storeys?/u, ' fl'),
          chosen: (hand.partKind ?? (hand.part === 'window' ? null : info.variants[0]!)) === variant,
          onPress: pick(() => { hand.partKind = variant; }),
        }))),
      );
      if (variants.length > 4) {
        children.push(line(variants.slice(4).map(variant => studio.word({
          id: `map.house.panel.kind.${variant ?? 'auto'}`,
          label: variant === null ? 'Auto' : variant.replace(/, leaning /u, ' ').replace(/ storeys?/u, ' fl'),
          chosen: hand.partKind === variant,
          onPress: pick(() => { hand.partKind = variant; }),
        }))));
      }
    }
    if (hasLight) {
      const lights = HOUSE_LIGHTS.filter(light => light === 'dark' || light === 'lit' || shines.length > 2);
      children.push(
        ui.text('At night', { role: 'header' }),
        line(lights.map(light => studio.word({
          id: `map.house.panel.light.${light}`, label: LIGHT_NAMES[light], chosen: hand.light === light,
          onPress: pick(() => { hand.light = light; }),
        }))),
      );
    }
  } else {
    children.push(
      ...HOUSE_PLANS.map(plan => studio.row({
        id: `map.house.panel.plan.${plan.id}`, label: plan.title,
        words: `${plan.rows[0]!.length} × ${plan.rows.length} tiles`,
        picture: () => app.pictures.frame(housePartSheet('door', Object.values(plan.tiles)[0]!.look, 'normal'), 'base', 0),
        chosen: hand.planId === plan.id && !hand.erase, onPress: () => hand.selectPlan(plan.id),
      })),
      studio.quiet('Stands with the middle of its front row at the pointer.'),
    );
  }

  return ui.studio.pane({ id: 'map.houses', title: 'Houses', width: WIDE, onClose: () => screen.job('look'), children });
}

/** For the picture of the tool. */
export const HOUSE_PICTURE = { asset: housePartSheet('door', 'pale', 'normal'), frame: 0 } as const;
