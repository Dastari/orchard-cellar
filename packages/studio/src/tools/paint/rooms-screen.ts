import {
  ART_STYLES,
  SPACE_SIGHTS,
  parseContentDefinition,
  type ArtStyle,
  type ContentRegistry,
  type ObjectContentDefinition,
  type SpaceContentDefinition,
  type SpacePortalContentDefinition,
  type SpaceSight,
} from '@orchard/sim';
import {
  ROOM_FLOORS,
  ROOM_LIGHTS,
  ROOM_POSTS,
  ROOM_WALLS,
  roomHolds,
  type RoomFloor,
  type RoomLamp,
  type RoomPlan,
  type RoomPlanDoor,
  type RoomPlanRoom,
  type RoomShape,
  type RoomThing,
  type RoomWall,
} from '@orchard/sim/room-plan';
import { CanvasTextEditor, ui, uiFixed, UI_STUDIO_JOBS, UI_STUDIO_SHELF, UI_STUDIO_TOP, type UiElement, type UiPoint, type UiRect } from '@orchard/ui/studio';
import type { DefinitionDiff } from '../items/contracts.js';
import type { StudioFrameApp } from './app.js';
import { contentBeforeWindow, ContentGoLive, contentPublishWindow, contentNews, type ContentPage } from './content-publish.js';
import { freshWord, plainName, without, type ContentSession } from './content-session.js';
import type { RoomCamera } from './room-picture.js';
import { drawPrivateRoom, PRIVATE_SHAPES } from './private-rooms.js';
import { PrivateRooms } from './private-rooms-hand.js';
import { checkRoomPlanSpace, furnitureHasRecipe, isCheckedFurniture, isGuildOrPublicSpace, reversePortalFor, type RoomCheckResult, type RoomFault } from './rooms-check.js';
import { fitRoomCamera, RoomStageRenderer } from './rooms-stage.js';

const JOBS = [
  ['rooms', 'Rooms', 'box'],
  ['outline', 'Outline', 'tools'],
  ['furniture', 'Furniture', 'bag'],
  ['lamps', 'Lamps', 'dot'],
  ['doors', 'Doors', 'list'],
  ['private', 'Private', 'lock'],
  ['check', 'Check', 'warn'],
] as const;
type RoomsJob = typeof JOBS[number][0];
type OutlineShape = 'rect' | 'circle';
type DoorTool = 'opening' | 'portal' | 'arrival' | 'exit';

const SIGHT_WORDS: Readonly<Record<SpaceSight, string>> = {
  off: 'Everything shows at once.',
  soft: 'Rooms out of sight are dimmer. People and animals in them are hidden.',
  full: 'Dark until seen, then a faint memory. People and animals show only in sight.',
};
const RIGHT = 228;
const wide = { width: 'grow' } as const;
const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);
const niceWord = (value: string): string => plainName(`x.${value}`);

/** Builds a fresh valid `room_plan` space for the author to draw in. */
function makeNewRoomSpace(existing: readonly SpaceContentDefinition[], name: string): SpaceContentDefinition {
  const takenIds = new Set(existing.map(space => space.id));
  const id = freshWord(name, word => takenIds.has(`space:${word}`), 'space:') as `space:${string}`;
  const usedNumbers = new Set(existing.map(space => space.spaceId));
  let spaceId = 65500;
  while (usedNumbers.has(spaceId)) spaceId -= 1;
  const plan: RoomPlan = {
    arrival: [16, 19],
    exit: [16, 19],
    rooms: [{ id: 'main', shapes: [[176, 192, 336, 320]], height: 48, wall: 'old_oak', floor: 'old_boards' }],
    doors: [],
    things: [],
    lamps: [{ at: [256, 256], radius: 110, light: 'warm', strength: 750 }],
  };
  return parseContentDefinition('space', {
    id,
    kind: 'space',
    schemaVersion: 1,
    spaceId,
    name,
    sizeTiles: 32,
    generator: 'room_plan',
    environment: 'indoor',
    ambient: { r: 173, g: 163, b: 189 },
    weather: false,
    audioBed: 'homestead',
    portals: [],
    roomPlan: plan,
  }) as SpaceContentDefinition;
}

/** Room editor for `room_plan` spaces: renders as the game draws it (day/night), edits outline, patterns, furniture, lamps, doors, dark flag, and checks live rules. */
export class RoomsScreen implements ContentPage {
  readonly name = 'rooms';
  readonly about = 'rooms and private places';
  job: RoomsJob = 'rooms';
  panel: 'publish' | 'before' | null = null;
  news: ContentPage['news'] = null;
  readonly goLive: ContentGoLive;
  readonly note: CanvasTextEditor;

  night = false;
  previewDark = false;
  showGuides = true;
  erase = false;
  outlineShape: OutlineShape = 'rect';
  doorTool: DoorTool = 'opening';
  doorPosts: (typeof ROOM_POSTS)[number] | null = 'front';
  portalTarget: `space:${string}` = 'space:island';
  portalDestX = 148;
  portalDestY = 398;
  lampLight: RoomLamp['light'] = 'warm';
  lampRadius = 96;
  lampStrength = 750;
  furnitureUp = 0;

  #spaceId: string | null = null;
  #roomIndex = 0;
  #thingIndex = -1;
  #lampIndex = -1;
  #doorIndex = -1;
  #chosenFurniture: `object:${string}` | null = null;
  #guildOverride = new Map<string, boolean>();
  #camera: { spaceId: string; camera: RoomCamera } | null = null;
  #bounds: UiRect = { x: 0, y: 0, width: 0, height: 0 };
  #pan: { point: UiPoint; camera: RoomCamera } | null = null;
  #drag: { kind: 'outline' | 'opening' | 'thing' | 'lamp'; start: UiPoint; current: UiPoint; index?: number } | null = null;
  #renderer = new RoomStageRenderer();
  #search: CanvasTextEditor;
  #newName: CanvasTextEditor;
  #checkCache: { space: SpaceContentDefinition; registry: ContentRegistry; guild: boolean; result: RoomCheckResult } | null = null;

  readonly privacy: PrivateRooms = new PrivateRooms(this);

  constructor(readonly app: StudioFrameApp) {
    this.goLive = new ContentGoLive(this);
    this.note = new CanvasTextEditor({ maxLength: 120 });
    this.#search = new CanvasTextEditor({ maxLength: 40, onChange: () => app.refresh() });
    this.#newName = new CanvasTextEditor({ value: 'New Room', maxLength: 40, onChange: () => app.refresh() });
  }

  get session(): ContentSession | null { return this.app.talk.session; }
  get writable(): boolean { return this.session?.model.snapshot().access === 'write'; }

  live(): void { this.goLive.arrived(); }
  settle(): void { /* Edits commit immediately through ContentSession. */ }
  toggle(panel: 'publish' | 'before'): void { this.panel = this.panel === panel ? null : panel; this.goLive.sure = false; this.app.refresh(); }
  opens(diff: DefinitionDiff): (() => void) | null {
    const entry = diff.after ?? diff.before;
    if (entry?.kind === 'private_area') return this.session?.definitions.has(entry.id) ? () => this.showPrivate(entry.id) : null;
    if (entry?.kind !== 'space' || entry.roomPlan === undefined) return null;
    return () => this.show(entry.id);
  }
  /** Opens the Private tool on this area: in its room, or on the map. */
  showPrivate(id: string): void {
    const area = this.privacy.rows().find(entry => entry.id === id), room = area?.places.find(place => 'space' in place); this.panel = null; if (!area) return;
    if (room && 'space' in room) { this.show(room.space); this.job = 'private'; this.privacy.choose(id); this.app.go('rooms'); return; }
    const { map } = this.app; if (!map) return; this.app.go('map'); map.job('regions'); map.privacy.open = true; map.privacy.choose(id);
  }
  unready(): ReturnType<NonNullable<ContentPage['unready']>> { return []; }

  show(id: string): void {
    this.#spaceId = id;
    this.#roomIndex = 0;
    this.#thingIndex = -1;
    this.#lampIndex = -1;
    this.#doorIndex = -1;
    this.#camera = null;
    this.app.refresh();
  }

  /** All non-retired `room_plan` spaces in the current draft. */
  spaces(): readonly SpaceContentDefinition[] {
    const session = this.session;
    if (!session) return [];
    return [...session.definitions.values()]
      .filter((entry): entry is SpaceContentDefinition => entry.kind === 'space' && entry.retired !== true && entry.roomPlan !== undefined)
      .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  }

  /** All non-retired spaces (for portal destinations). */
  allSpaces(): readonly SpaceContentDefinition[] {
    const session = this.session;
    if (!session) return [];
    return [...session.definitions.values()]
      .filter((entry): entry is SpaceContentDefinition => entry.kind === 'space' && entry.retired !== true)
      .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  }

  currentSpace(): SpaceContentDefinition | null {
    const all = this.spaces();
    if (all.length === 0) return null;
    const found = all.find(entry => entry.id === this.#spaceId) ?? all[0]!;
    this.#spaceId = found.id;
    return found;
  }

  isGuildOrPublic(space: SpaceContentDefinition): boolean {
    return this.#guildOverride.get(space.id) ?? isGuildOrPublicSpace(space);
  }

  #mergedRegistry: { readonly base: ContentRegistry; readonly definitions: unknown; readonly merged: ContentRegistry } | null = null;
  /** Merged registry reflecting live draft spaces so checks & previews update immediately. */
  registry(): ContentRegistry | null {
    const base = this.app.registry;
    if (!base) return null;
    const session = this.session;
    if (!session) return base;
    const { definitions } = session;
    let merged: ContentRegistry;
    if (this.#mergedRegistry?.base === base && this.#mergedRegistry.definitions === definitions) {
      merged = this.#mergedRegistry.merged;
    } else {
      const spaces = new Map(base.spaces);
      for (const entry of definitions.values()) {
        if (entry.kind === 'space') spaces.set(entry.id, entry);
      }
      merged = { ...base, spaces };
      this.#mergedRegistry = { base, definitions, merged };
    }
    return this.privacy.lay(merged);
  }

  /** Live checks for the currently open room space. */
  check(space: SpaceContentDefinition): RoomCheckResult {
    const registry = this.registry();
    if (!registry) return { faults: [], unreachable: [] };
    const guild = this.isGuildOrPublic(space);
    if (this.#checkCache?.space === space && this.#checkCache.registry === registry && this.#checkCache.guild === guild) {
      return this.#checkCache.result;
    }
    const result = checkRoomPlanSpace(registry, space, { guildOrPublic: guild });
    this.#checkCache = { space, registry, guild, result };
    return result;
  }

  /** Searchable furniture list with real pictures and recipe status. */
  furnitureCatalog(): readonly { readonly def: ObjectContentDefinition; readonly asset: string; readonly hasRecipe: boolean; readonly wallMounted: boolean }[] {
    const registry = this.registry();
    if (!registry) return [];
    const query = this.#search.snapshot().value.toLowerCase().trim();
    const list: { readonly def: ObjectContentDefinition; readonly asset: string; readonly hasRecipe: boolean; readonly wallMounted: boolean }[] = [];
    for (const def of registry.objects.values()) {
      if (def.retired === true || !def.components.sprite) continue;
      const tags = def.components.identity?.tags ?? [];
      const isFurn = tags.includes('furniture') || def.components.furniture !== undefined || def.id.includes('furniture');
      if (!isFurn) continue;
      if (query && !`${def.displayName} ${def.id}`.toLowerCase().includes(query)) continue;
      list.push({
        def,
        asset: def.components.sprite.asset,
        hasRecipe: !isCheckedFurniture(def) || furnitureHasRecipe(registry, def.id),
        wallMounted: tags.includes('wall_mounted'),
      });
    }
    return list.sort((a, b) => Number(b.hasRecipe) - Number(a.hasRecipe) || a.def.displayName.localeCompare(b.def.displayName, 'en'));
  }

  /** Saves an updated `space` into the ordinary content draft (with undo/redo). */
  commitSpace(label: string, space: SpaceContentDefinition, more = false): boolean {
    const session = this.session;
    if (!session || !this.writable) return false;
    try {
      const parsed = parseContentDefinition('space', space);
      const ok = session.change(label, [parsed], { more });
      if (!ok && session.error) this.news = { state: 'needs', title: 'Could not save', words: session.error };
      this.app.refresh();
      return ok;
    } catch (error: unknown) {
      this.news = { state: 'needs', title: 'Could not save', words: error instanceof Error ? error.message : String(error) };
      this.app.refresh();
      return false;
    }
  }

  /** Saves multiple updated spaces in one undo step (e.g., adding a two-way door). */
  commitSpaces(label: string, spaces: readonly SpaceContentDefinition[]): boolean {
    const session = this.session;
    if (!session || !this.writable) return false;
    try {
      const parsed = spaces.map(entry => parseContentDefinition('space', entry));
      const ok = session.change(label, parsed);
      if (!ok && session.error) this.news = { state: 'needs', title: 'Could not save', words: session.error };
      this.app.refresh();
      return ok;
    } catch (error: unknown) {
      this.news = { state: 'needs', title: 'Could not save', words: error instanceof Error ? error.message : String(error) };
      this.app.refresh();
      return false;
    }
  }

  createRoom(): void {
    const name = this.#newName.snapshot().value.trim() || 'New Room';
    const next = makeNewRoomSpace(this.allSpaces(), name);
    if (this.commitSpace(`new room ${name}`, next)) {
      this.show(next.id);
      this.news = { state: 'ready', title: `${name} created`, words: 'Draw its outline, furniture and doors, then publish.' };
    }
  }

  toggleDark(space: SpaceContentDefinition): void {
    const plan = space.roomPlan;
    if (!plan) return;
    const nextPlan: RoomPlan = plan.dark === true
      ? without(plan, 'dark') as unknown as RoomPlan
      : { ...plan, dark: true };
    this.commitSpace(plan.dark ? 'light room' : 'dark room', { ...space, roomPlan: nextPlan });
  }

  /** What one sees from where one stands. `off` is what a space without a choice has, so it is not written down. */
  setSight(space: SpaceContentDefinition, sight: SpaceSight): void {
    if ((space.sight ?? 'off') === sight) return;
    this.commitSpace(`line of sight ${sight}`, sight === 'off' ? without(space, 'sight') as unknown as SpaceContentDefinition : { ...space, sight });
  }

  updateRoom(space: SpaceContentDefinition, index: number, patch: Partial<RoomPlanRoom>, label: string): void {
    const plan = space.roomPlan;
    if (!plan || !plan.rooms[index]) return;
    const rooms = plan.rooms.map((room, at) => at === index ? { ...room, ...patch } : room);
    this.commitSpace(label, { ...space, roomPlan: { ...plan, rooms } });
  }

  addReturnDoor(space: SpaceContentDefinition, portalIndex: number): void {
    const portal = space.portals?.[portalIndex];
    if (!portal) return;
    const all = this.allSpaces();
    const usedIds = new Set(all.flatMap(entry => (entry.portals ?? []).map(p => Number(p.runtimeId))).filter(Number.isFinite));
    let nextId = 4294966900;
    while (usedIds.has(nextId)) nextId += 1;
    const back = reversePortalFor(portal, String(nextId));
    // Keep both directions on the room space itself (matching how mage_tower_ground stores enter + exit).
    const nextPortals = [...(space.portals ?? []), back];
    if (this.commitSpace('return door', { ...space, portals: nextPortals })) {
      this.news = { state: 'ready', title: 'Return door added', words: 'Both sides of the door now match.' };
    }
  }

  #cameraFor(space: SpaceContentDefinition, viewport: UiRect): RoomCamera {
    if (this.#camera?.spaceId === space.id) return this.#camera.camera;
    // The window on the right may not lie on the room.
    const free = viewport.width - (RIGHT + 8) * this.app.root.scale, cam = fitRoomCamera(space, free >= 320 ? { ...viewport, width: free } : viewport);
    this.#camera = { spaceId: space.id, camera: cam };
    return cam;
  }

  #screenToRoom(point: UiPoint, space: SpaceContentDefinition): readonly [number, number] {
    const cam = this.#cameraFor(space, this.#bounds);
    return [
      Math.round(cam.x + (point.x - this.#bounds.x) / cam.zoom),
      Math.round(cam.y + (point.y - this.#bounds.y) / cam.zoom),
    ];
  }

  #draftShape(space: SpaceContentDefinition): RoomShape | null {
    if (!this.#drag || (this.#drag.kind !== 'outline' && this.#drag.kind !== 'opening')) return null;
    const [x0, y0] = this.#screenToRoom(this.#drag.start, space);
    const [x1, y1] = this.#screenToRoom(this.#drag.current, space);
    if (this.#drag.kind === 'outline' && this.outlineShape === 'circle') {
      const r = Math.max(32, Math.round(Math.hypot(x1 - x0, y1 - y0)));
      return [x0, y0, r];
    }
    const left = Math.min(x0, x1), top = Math.min(y0, y1), right = Math.max(x0, x1), bottom = Math.max(y0, y1);
    return right - left >= 8 && bottom - top >= 8 ? [left, top, right, bottom] : null;
  }

  // ---------- pointer & keyboard ----------
  key(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase(), session = this.session;
    if (event.ctrlKey || event.metaKey) {
      if (!session) return false;
      if (key === 'z') { if (event.shiftKey) session.redo(); else session.undo(); return true; }
      if (key === 'y') { session.redo(); return true; }
      return false;
    }
    if (event.key === 'Escape') {
      if (this.#drag) { this.#drag = null; this.app.refresh(); return true; }
      if (this.panel) { this.panel = null; this.app.refresh(); return true; }
      if (this.erase) { this.erase = false; this.app.refresh(); return true; }
      return false;
    }
    if (key === 'n') { this.night = !this.night; this.app.refresh(); return true; }
    if ((key === 'delete' || key === 'backspace') && this.writable) {
      const space = this.currentSpace();
      if (!space?.roomPlan) return false;
      if (this.job === 'furniture' && this.#thingIndex >= 0) {
        const things = (space.roomPlan.things ?? []).filter((_, i) => i !== this.#thingIndex);
        this.#thingIndex = -1;
        this.commitSpace('remove furniture', { ...space, roomPlan: { ...space.roomPlan, things } });
        return true;
      }
      if (this.job === 'lamps' && this.#lampIndex >= 0) {
        const lamps = (space.roomPlan.lamps ?? []).filter((_, i) => i !== this.#lampIndex);
        this.#lampIndex = -1;
        this.commitSpace('remove lamp', { ...space, roomPlan: { ...space.roomPlan, lamps } });
        return true;
      }
      if (this.job === 'doors' && this.#doorIndex >= 0) {
        const doors = space.roomPlan.doors.filter((_, i) => i !== this.#doorIndex);
        this.#doorIndex = -1;
        this.commitSpace('remove doorway', { ...space, roomPlan: { ...space.roomPlan, doors } });
        return true;
      }
    }
    return false;
  }

  #press(point: UiPoint, button: number): boolean {
    const space = this.currentSpace();
    if (!space?.roomPlan) return false;
    const plan = space.roomPlan;
    if (button !== 0 || this.job === 'rooms' || this.job === 'check') {
      this.#pan = { point, camera: { ...this.#cameraFor(space, this.#bounds) } };
      return true;
    }
    const [x, y] = this.#screenToRoom(point, space);
    if (this.job === 'private') { this.privacy.press({ tileX: Math.floor(x / 16), tileY: Math.floor(y / 16) }); return true; }
    if (this.job === 'outline') {
      if (this.erase) {
        const hit = plan.rooms.findIndex(room => roomHolds(room, x, y));
        if (hit >= 0 && plan.rooms.length > 1) {
          const rooms = plan.rooms.filter((_, i) => i !== hit);
          this.#roomIndex = Math.max(0, Math.min(this.#roomIndex, rooms.length - 1));
          this.commitSpace('remove room', { ...space, roomPlan: { ...plan, rooms } });
        }
        return true;
      }
      this.#drag = { kind: 'outline', start: point, current: point };
      return true;
    }
    if (this.job === 'furniture') {
      const things = plan.things ?? [];
      const near = things.findIndex(thing => Math.hypot(thing.at[0] - x, thing.at[1] - y) <= 14);
      if (this.erase) {
        if (near >= 0) {
          this.commitSpace('remove furniture', { ...space, roomPlan: { ...plan, things: things.filter((_, i) => i !== near) } });
          this.#thingIndex = -1;
        }
        return true;
      }
      if (near >= 0) {
        this.#thingIndex = near;
        this.#drag = { kind: 'thing', start: point, current: point, index: near };
        this.app.refresh();
        return true;
      }
      const catalog = this.furnitureCatalog();
      const chosen = this.#chosenFurniture ?? catalog[0]?.def.id ?? null;
      if (chosen !== null) {
        const entry = catalog.find(item => item.def.id === chosen);
        const nextThing: RoomThing = { object: chosen, at: [x, y], ...(entry?.wallMounted && this.furnitureUp > 0 ? { up: this.furnitureUp } : {}) };
        this.#thingIndex = things.length;
        this.commitSpace(`place ${entry?.def.displayName.toLowerCase() ?? 'furniture'}`, { ...space, roomPlan: { ...plan, things: [...things, nextThing] } });
      }
      return true;
    }
    if (this.job === 'lamps') {
      const lamps = plan.lamps ?? [];
      const near = lamps.findIndex(lamp => Math.hypot(lamp.at[0] - x, lamp.at[1] - y) <= 14);
      if (this.erase) {
        if (near >= 0) {
          this.commitSpace('remove lamp', { ...space, roomPlan: { ...plan, lamps: lamps.filter((_, i) => i !== near) } });
          this.#lampIndex = -1;
        }
        return true;
      }
      if (near >= 0) {
        this.#lampIndex = near;
        this.#drag = { kind: 'lamp', start: point, current: point, index: near };
        this.app.refresh();
        return true;
      }
      const nextLamp: RoomLamp = { at: [x, y], radius: this.lampRadius, light: this.lampLight, strength: this.lampStrength };
      this.#lampIndex = lamps.length;
      this.commitSpace('place lamp', { ...space, roomPlan: { ...plan, lamps: [...lamps, nextLamp] } });
      return true;
    }
    if (this.job === 'doors') {
      const tileX = Math.floor(x / 16), tileY = Math.floor(y / 16);
      if (this.doorTool === 'arrival') {
        this.commitSpace('move arrival', { ...space, roomPlan: { ...plan, arrival: [tileX, tileY] } });
        return true;
      }
      if (this.doorTool === 'exit') {
        this.commitSpace('move exit', { ...space, roomPlan: { ...plan, exit: [tileX, tileY] } });
        return true;
      }
      if (this.doorTool === 'portal') {
        if (this.erase) {
          const hit = (space.portals ?? []).findIndex(p => p.fromSpace === space.id && p.fromTileX === tileX && p.fromTileY === tileY);
          if (hit >= 0) this.commitSpace('remove door', { ...space, portals: (space.portals ?? []).filter((_, i) => i !== hit) });
          return true;
        }
        const usedIds = new Set(this.allSpaces().flatMap(entry => (entry.portals ?? []).map(p => Number(p.runtimeId))).filter(Number.isFinite));
        let nextId = 4294966900;
        while (usedIds.has(nextId)) nextId += 1;
        const targetSpace = this.allSpaces().find(entry => entry.id === this.portalTarget);
        const destX = targetSpace?.roomPlan?.arrival[0] ?? this.portalDestX;
        const destY = targetSpace?.roomPlan?.arrival[1] ?? this.portalDestY;
        const outPortal: SpacePortalContentDefinition = {
          runtimeId: String(nextId),
          portalKind: `${space.id.replace(/^space:/u, '')}_door`,
          fromSpace: space.id,
          fromTileX: tileX,
          fromTileY: tileY,
          toSpace: this.portalTarget,
          toTileX: destX,
          toTileY: destY,
        };
        const backPortal = reversePortalFor(outPortal, String(nextId + 1));
        this.commitSpace('add door', { ...space, portals: [...(space.portals ?? []), outPortal, backPortal] });
        return true;
      }
      if (this.erase) {
        const hit = plan.doors.findIndex(door => x >= door.bounds[0] && x <= door.bounds[2] && y >= door.bounds[1] && y <= door.bounds[3]);
        if (hit >= 0) {
          this.commitSpace('remove doorway', { ...space, roomPlan: { ...plan, doors: plan.doors.filter((_, i) => i !== hit) } });
          this.#doorIndex = -1;
        }
        return true;
      }
      this.#drag = { kind: 'opening', start: point, current: point };
      return true;
    }
    return false;
  }

  #onDrag(point: UiPoint): void {
    if (this.#pan) {
      const { camera, point: from } = this.#pan;
      this.#camera = {
        spaceId: this.#spaceId ?? '',
        camera: { zoom: camera.zoom, x: camera.x - (point.x - from.x) / camera.zoom, y: camera.y - (point.y - from.y) / camera.zoom },
      };
      this.app.root.invalidate();
      return;
    }
    if (this.privacy.busy) { const space = this.currentSpace(); if (space) { const [x, y] = this.#screenToRoom(point, space); this.privacy.drag({ tileX: Math.floor(x / 16), tileY: Math.floor(y / 16) }); } this.app.root.invalidate(); return; }
    if (this.#drag) {
      this.#drag = { ...this.#drag, current: point };
      this.app.root.invalidate();
    }
  }

  #onRelease(point: UiPoint): void {
    if (this.#pan) { this.#pan = null; this.app.refresh(); return; }
    if (this.privacy.busy) { this.privacy.release(); return; }
    const drag = this.#drag;
    this.#drag = null;
    const space = this.currentSpace();
    if (!drag || !space?.roomPlan) { this.app.refresh(); return; }
    const plan = space.roomPlan;
    const [x, y] = this.#screenToRoom(point, space);

    if (drag.kind === 'outline') {
      const shape = this.#draftShape(space);
      if (shape) {
        const current = plan.rooms[this.#roomIndex];
        if (current) {
          const rooms = plan.rooms.map((room, i) => i === this.#roomIndex ? { ...room, shapes: [...room.shapes, shape] } : room);
          this.commitSpace('add room shape', { ...space, roomPlan: { ...plan, rooms } });
        }
      } else {
        // Click selects room under pointer.
        const hit = plan.rooms.findIndex(room => roomHolds(room, x, y));
        if (hit >= 0) this.#roomIndex = hit;
        this.app.refresh();
      }
      return;
    }
    if (drag.kind === 'opening') {
      const shape = this.#draftShape(space);
      if (shape && shape.length === 4) {
        const floor: RoomFloor = plan.rooms[this.#roomIndex]?.floor ?? 'old_boards';
        const door: RoomPlanDoor = { bounds: shape, floor, ...(this.doorPosts ? { posts: this.doorPosts } : {}) };
        this.#doorIndex = plan.doors.length;
        this.commitSpace('add doorway', { ...space, roomPlan: { ...plan, doors: [...plan.doors, door] } });
      }
      return;
    }
    if (drag.kind === 'thing' && drag.index !== undefined) {
      const things = (plan.things ?? []).map((thing, i) => i === drag.index ? { ...thing, at: [x, y] as const } : thing);
      this.commitSpace('move furniture', { ...space, roomPlan: { ...plan, things } });
      return;
    }
    if (drag.kind === 'lamp' && drag.index !== undefined) {
      const lamps = (plan.lamps ?? []).map((lamp, i) => i === drag.index ? { ...lamp, at: [x, y] as const } : lamp);
      this.commitSpace('move lamp', { ...space, roomPlan: { ...plan, lamps } });
    }
  }

  #focusFault(fault: RoomFault, space: SpaceContentDefinition): void {
    if (fault.at) {
      const cam = this.#cameraFor(space, this.#bounds);
      this.#camera = {
        spaceId: space.id,
        camera: {
          zoom: Math.max(2, cam.zoom),
          x: Math.round(fault.at[0] - this.#bounds.width / 2 / Math.max(2, cam.zoom)),
          y: Math.round(fault.at[1] - this.#bounds.height / 2 / Math.max(2, cam.zoom)),
        },
      };
    }
    if (fault.thingIndex !== undefined) this.#thingIndex = fault.thingIndex;
    this.app.refresh();
  }

  // ---------- page ----------
  page(): UiElement {
    const { app } = this, { studio } = ui, { width, height } = app.root.viewport;
    const session = this.session;
    if (!session) return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [ui.text('The rooms are on their way.')]);
    const space = this.currentSpace();
    const check = space ? this.check(space) : { faults: [], unreachable: [] };
    const room = width - UI_STUDIO_JOBS;
    const stage = ui.studio.stage({
      id: 'rooms.stage',
      label: 'Room',
      coordinateScale: app.root.scale,
      render: (context, bounds, now) => {
        this.#bounds = bounds;
        const art = app.art && app.map ? app.map.session.renderer.terrainArt(app.art) : null;
        const registry = this.registry();
        if (!art || !registry || !space) return;
        const camera = this.#cameraFor(space, bounds);
        this.#renderer.draw(context, bounds, art, registry, space, camera, {
          night: this.night,
          previewDark: this.previewDark,
          now,
          overlay: {
            selectedRoom: this.#roomIndex,
            selectedThing: this.#thingIndex >= 0 ? this.#thingIndex : undefined,
            selectedLamp: this.#lampIndex >= 0 ? this.#lampIndex : undefined,
            selectedDoor: this.#doorIndex >= 0 ? this.#doorIndex : undefined,
            draftShape: this.#draftShape(space),
            unreachable: check.unreachable,
            showGuides: this.showGuides && this.job !== 'private',
          },
        });
        if (this.job === 'private') drawPrivateRoom(context, bounds, camera, registry, space, this.privacy.areas(space), this.privacy.chosen, this.privacy.look(), this.privacy.hand(), this.privacy.caught);
      },
      hand: {
        press: (point, keys) => this.#press(point, keys.button),
        drag: point => this.#onDrag(point),
        release: point => this.#onRelease(point),
        cancel: () => { this.#pan = null; this.#drag = null; this.privacy.cancel(); app.refresh(); },
        hover: point => { if (this.job !== 'private' || !space) return; const at = point ? this.#screenToRoom(point, space) : null; this.privacy.hover = at ? { tileX: Math.floor(at[0] / 16), tileY: Math.floor(at[1] / 16) } : null; app.root.invalidate(); },
        wheel: (_point, deltaY) => {
          if (!space) return;
          const cam = this.#cameraFor(space, this.#bounds);
          const zoom = Math.max(0.5, Math.min(4, Math.round((cam.zoom + (deltaY < 0 ? 0.5 : -0.5)) * 2) / 2));
          this.#camera = { spaceId: space.id, camera: { ...cam, zoom } };
          app.root.invalidate();
        },
      },
    });

    const floats: UiElement[] = [
      // Top-right toolbar: Day/Night, Dark preview, Guides, Fit.
      ui.flex({ direction: 'row', position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(4) }, pointerMode: 'capture' } as never, [
        studio.band({ edge: 'none', layout: { height: uiFixed(22), padding: { left: 2, right: 2 } }, children: [
          studio.word({ id: 'rooms.day', label: 'Day', chosen: !this.night, onPress: () => { this.night = false; app.refresh(); } }),
          studio.word({ id: 'rooms.night', label: 'Night', chosen: this.night, onPress: () => { this.night = true; app.refresh(); } }),
          ...(space?.roomPlan?.dark ? [studio.word({ id: 'rooms.dark.preview', label: 'Unseen', chosen: this.previewDark, onPress: () => { this.previewDark = !this.previewDark; app.refresh(); } })] : []),
          studio.word({ id: 'rooms.guides', label: 'Guides', chosen: this.showGuides, onPress: () => { this.showGuides = !this.showGuides; app.refresh(); } }),
          studio.word({ id: 'rooms.fit', label: 'Fit', onPress: () => { this.#camera = null; app.refresh(); } }),
        ] }),
      ]),
      ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(30) } }, [
        this.panel === 'publish' ? contentPublishWindow(this, session)
          : this.panel === 'before' ? contentBeforeWindow(this, session)
          : this.#rightPanel(space, check, height - UI_STUDIO_TOP - UI_STUDIO_SHELF - 48),
      ]),
    ];

    if (check.faults.length > 0 && this.panel === null) {
      const first = check.faults[0]!;
      floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - RIGHT - 280) / 2))), bottom: uiFixed(8) } }, [
        studio.note({
          id: 'rooms.fault.note',
          state: 'needs',
          width: 280,
          title: check.faults.length === 1 ? '1 thing to mend' : `${check.faults.length} things to mend`,
          words: first.words,
          actions: [
            ui.button({ id: 'rooms.fault.show', label: 'Show all', size: 'sm', onPress: () => { this.job = 'check'; app.refresh(); } }),
            ...(first.kind === 'one_way_door' && first.portalIndex !== undefined && space
              ? [ui.button({ id: 'rooms.fault.fix', label: 'Add return door', size: 'sm', tone: 'success', onPress: () => this.addReturnDoor(space, first.portalIndex!) })] : []),
          ],
        }),
      ]));
    } else if (this.news && this.panel === null) {
      floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - RIGHT - 240) / 2))), bottom: uiFixed(8) } }, [
        contentNews(this, this.news, 240),
      ]));
    }

    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      studio.band({
        id: 'rooms.jobs',
        edge: 'left',
        layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: 2 },
        children: JOBS.map(([id, label, icon]) => studio.job({
          id: `rooms.job.${id}`,
          label,
          picture: { icon },
          chosen: this.job === id,
          ...(id === 'check' && check.faults.length > 0 ? { mark: { text: String(check.faults.length), tone: 'needs' as const } } : {}),
          onPress: () => { this.job = id; this.erase = false; this.privacy.rest(); app.refresh(); },
        })),
      }),
      ui.flex({ width: 'grow', height: 'grow' }, [
        ui.stack({ width: 'grow', height: 'grow' }, [stage, ...floats]),
        this.#shelf(space, room),
      ]),
    ]);
  }

  #rightPanel(space: SpaceContentDefinition | null, check: RoomCheckResult, maxDeep: number): UiElement {
    const { app } = this, { studio } = ui;
    const listHeight = Math.max(88, Math.min(240, maxDeep - 130));
    const children: UiElement[] = [];

    if (this.job === 'rooms' || !space?.roomPlan) {
      const spaces = this.spaces();
      children.push(
        ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(listHeight, Math.max(1, spaces.length) * 24)) }, spaces.map(entry => studio.row({
          id: `rooms.space.${entry.id}`,
          label: entry.name,
          after: `${entry.roomPlan!.rooms.length}`,
          chosen: entry.id === space?.id,
          onPress: () => this.show(entry.id),
        }))),
        row([
          ui.input({ id: 'rooms.new.name', label: 'New room', placeholder: 'Cottage Hall', editor: this.#newName, layout: wide }),
          ui.button({ id: 'rooms.new.go', label: 'New', icon: 'plus', size: 'sm', tone: 'success', disabled: !this.writable, onPress: () => this.createRoom() }),
        ]),
      );
      if (space?.roomPlan) {
        const guild = this.isGuildOrPublic(space);
        children.push(
          row([
            studio.word({ id: 'rooms.dark.toggle', label: space.roomPlan.dark ? 'Dark room: on' : 'Dark room: off', chosen: space.roomPlan.dark === true, onPress: () => this.toggleDark(space) }),
          ]),
          row([studio.quiet('Line of sight'), ...SPACE_SIGHTS.map(sight => studio.word({ id: `rooms.sight.${sight}`, label: niceWord(sight), chosen: (space.sight ?? 'off') === sight, onPress: () => this.setSight(space, sight) }))]),
          studio.quiet(SIGHT_WORDS[space.sight ?? 'off']),
          row([
            studio.word({ id: 'rooms.rule.house', label: 'House', chosen: !guild, onPress: () => { this.#guildOverride.set(space.id, false); app.refresh(); } }),
            studio.word({ id: 'rooms.rule.public', label: 'Guild / public', chosen: guild, onPress: () => { this.#guildOverride.set(space.id, true); app.refresh(); } }),
          ]),
          studio.quiet(guild ? 'Guild and public houses may use any piece.' : 'House rule: every piece of furniture needs a recipe.'),
        );
      }
      return ui.studio.pane({ id: 'rooms.panel', title: 'Rooms', frame: 'glass', layout: { width: uiFixed(RIGHT), gap: 4 }, children });
    }

    const plan = space.roomPlan;
    const activeRoom = plan.rooms[this.#roomIndex] ?? plan.rooms[0];

    if (this.job === 'outline') {
      children.push(
        ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(92, Math.max(1, plan.rooms.length) * 22)) }, plan.rooms.map((entry, idx) => studio.row({
          id: `rooms.outline.room.${idx}`,
          label: entry.id,
          after: `${entry.shapes.length}`,
          chosen: idx === this.#roomIndex,
          onPress: () => { this.#roomIndex = idx; app.refresh(); },
        }))),
        row([
          ui.button({
            id: 'rooms.outline.add', label: 'Add room', icon: 'plus', size: 'sm', layout: wide, disabled: !this.writable,
            onPress: () => {
              const id = freshWord('room', word => plan.rooms.some(r => r.id === word));
              const added: RoomPlanRoom = { id, shapes: [[176, 192, 288, 288]], height: 48, wall: activeRoom?.wall ?? 'old_oak', floor: activeRoom?.floor ?? 'old_boards' };
              this.#roomIndex = plan.rooms.length;
              this.commitSpace('add room', { ...space, roomPlan: { ...plan, rooms: [...plan.rooms, added] } });
            },
          }),
          ui.button({
            id: 'rooms.outline.clearShape', label: 'Pop shape', size: 'sm', disabled: !this.writable || !activeRoom || activeRoom.shapes.length <= 1,
            onPress: () => {
              if (!activeRoom || activeRoom.shapes.length <= 1) return;
              this.updateRoom(space, this.#roomIndex, { shapes: activeRoom.shapes.slice(0, -1) }, 'remove shape');
            },
          }),
        ]),
      );
      if (activeRoom) {
        const cycle = <T,>(list: readonly T[], current: T, by: number): T => list[(list.indexOf(current) + by + list.length) % list.length]!;
        children.push(
          ui.text('Wall pattern', { role: 'header' }),
          row([
            ui.button({ id: 'rooms.wall.prev', label: '', icon: 'left', size: 'sm', onPress: () => this.updateRoom(space, this.#roomIndex, { wall: cycle(ROOM_WALLS, activeRoom.wall, -1) as RoomWall }, 'wall pattern') }),
            ui.text(niceWord(activeRoom.wall), { layout: wide }),
            ui.button({ id: 'rooms.wall.next', label: '', icon: 'right', size: 'sm', onPress: () => this.updateRoom(space, this.#roomIndex, { wall: cycle(ROOM_WALLS, activeRoom.wall, 1) as RoomWall }, 'wall pattern') }),
          ]),
          ui.text('Floor pattern', { role: 'header' }),
          row([
            ui.button({ id: 'rooms.floor.prev', label: '', icon: 'left', size: 'sm', onPress: () => this.updateRoom(space, this.#roomIndex, { floor: cycle(ROOM_FLOORS, activeRoom.floor, -1) as RoomFloor }, 'floor pattern') }),
            ui.text(niceWord(activeRoom.floor), { layout: wide }),
            ui.button({ id: 'rooms.floor.next', label: '', icon: 'right', size: 'sm', onPress: () => this.updateRoom(space, this.#roomIndex, { floor: cycle(ROOM_FLOORS, activeRoom.floor, 1) as RoomFloor }, 'floor pattern') }),
          ]),
          ui.text(`Wall height: ${activeRoom.height} px`, { role: 'header' }),
          row([
            ui.button({ id: 'rooms.height.less', label: '-8', size: 'sm', layout: wide, onPress: () => this.updateRoom(space, this.#roomIndex, { height: Math.max(16, activeRoom.height - 8) }, 'wall height') }),
            ui.button({ id: 'rooms.height.more', label: '+8', size: 'sm', layout: wide, onPress: () => this.updateRoom(space, this.#roomIndex, { height: Math.min(96, activeRoom.height + 8) }, 'wall height') }),
          ]),
          ui.text('Style', { role: 'header' }),
          row([
            studio.word({
              id: 'rooms.style.cycle', label: activeRoom.style ? niceWord(activeRoom.style) : 'Default',
              onPress: () => {
                const styles: readonly (ArtStyle | undefined)[] = [undefined, ...ART_STYLES];
                const next = styles[(styles.indexOf(activeRoom.style) + 1) % styles.length];
                const updated = next === undefined ? without(activeRoom, 'style') as unknown as RoomPlanRoom : { ...activeRoom, style: next };
                const rooms = plan.rooms.map((r, i) => i === this.#roomIndex ? updated : r);
                this.commitSpace('room style', { ...space, roomPlan: { ...plan, rooms } });
              },
            }),
          ]),
        );
      }
      return ui.studio.pane({ id: 'rooms.panel', title: 'Outline', frame: 'glass', layout: { width: uiFixed(RIGHT), gap: 4 }, children });
    }

    if (this.job === 'furniture') {
      const catalog = this.furnitureCatalog();
      const chosen = this.#chosenFurniture ?? catalog[0]?.def.id ?? null;
      children.push(
        ui.input({ id: 'rooms.furniture.search', label: 'Find furniture', placeholder: 'chair, table, lamp', editor: this.#search, layout: wide }),
        ui.scrollArea({ width: 'grow', height: uiFixed(listHeight) }, catalog.slice(0, 80).map(item => studio.row({
          id: `rooms.furn.${item.def.id}`,
          label: item.def.displayName,
          words: item.hasRecipe ? 'Craftable' : 'No recipe',
          tone: item.hasRecipe ? undefined : 'warn',
          picture: () => app.pictures.frame(item.asset, 'base', 0),
          chosen: chosen === item.def.id && !this.erase,
          onPress: () => { this.#chosenFurniture = item.def.id; this.erase = false; app.refresh(); },
        }))),
        studio.quiet('Click floor to place. Drag a piece to move it.'),
      );
      return ui.studio.pane({ id: 'rooms.panel', title: 'Furniture', frame: 'glass', layout: { width: uiFixed(RIGHT), gap: 4 }, children });
    }

    if (this.job === 'lamps') {
      children.push(
        ui.text('Light colour', { role: 'header' }),
        row(ROOM_LIGHTS.slice(0, 3).map(light => studio.word({ id: `rooms.lamp.${light}`, label: niceWord(light), chosen: this.lampLight === light, onPress: () => { this.lampLight = light; this.erase = false; app.refresh(); } }))),
        row(ROOM_LIGHTS.slice(3).map(light => studio.word({ id: `rooms.lamp.${light}`, label: niceWord(light), chosen: this.lampLight === light, onPress: () => { this.lampLight = light; this.erase = false; app.refresh(); } }))),
        ui.text(`Radius: ${this.lampRadius} px`, { role: 'header' }),
        row([
          ui.button({ id: 'rooms.lamp.rless', label: '-16', size: 'sm', layout: wide, onPress: () => { this.lampRadius = Math.max(24, this.lampRadius - 16); app.refresh(); } }),
          ui.button({ id: 'rooms.lamp.rmore', label: '+16', size: 'sm', layout: wide, onPress: () => { this.lampRadius = Math.min(240, this.lampRadius + 16); app.refresh(); } }),
        ]),
        studio.quiet(`${(plan.lamps ?? []).length} lamps in this room. Switch to Night to see their glow.`),
      );
      return ui.studio.pane({ id: 'rooms.panel', title: 'Lamps', frame: 'glass', layout: { width: uiFixed(RIGHT), gap: 4 }, children });
    }

    if (this.job === 'doors') {
      const portals = space.portals ?? [];
      const allDestinations = this.allSpaces().filter(entry => entry.id !== space.id);
      children.push(
        ui.text('Destination for new door', { role: 'header' }),
        ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(84, Math.max(1, allDestinations.length) * 22)) }, allDestinations.map(dest => studio.row({
          id: `rooms.dest.${dest.id}`,
          label: dest.id === 'space:island' ? 'Main island (outside)' : dest.name,
          chosen: this.portalTarget === dest.id,
          onPress: () => { this.portalTarget = dest.id; this.doorTool = 'portal'; this.erase = false; app.refresh(); },
        }))),
        ui.text(`Doors here (${portals.length})`, { role: 'header' }),
        ...(portals.length === 0 ? [studio.quiet('No doors to other rooms or outside yet.')] : [
          ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(84, portals.length * 24)) }, portals.map((p, idx) => studio.row({
            id: `rooms.portal.${idx}`,
            label: p.fromSpace === space.id ? `To ${p.toSpace.replace(/^space:/u, '')}` : `From ${p.fromSpace.replace(/^space:/u, '')}`,
            after: `${p.fromTileX},${p.fromTileY}`,
          }))),
        ]),
      );
      return ui.studio.pane({ id: 'rooms.panel', title: 'Doors', frame: 'glass', layout: { width: uiFixed(RIGHT), gap: 4 }, children });
    }

    if (this.job === 'private') return this.privacy.window(space, listHeight);

    // Check job
    children.push(
      check.faults.length === 0
        ? ui.text('Everything in this room looks good: all ground is reachable, every door has its other side, and furniture follows the rules.', { wrap: true, layout: wide })
        : ui.scrollArea({ width: 'grow', height: uiFixed(listHeight) }, check.faults.map((fault, index) => studio.row({
          id: `rooms.check.${index}`,
          label: fault.kind === 'unreachable' ? 'Unreachable floor' : fault.kind === 'one_way_door' ? 'One-way door' : fault.kind === 'blocked_door' ? 'Blocked door' : fault.kind === 'missing_recipe' ? 'Missing recipe' : 'Plan problem',
          words: fault.words,
          lines: 2,
          tone: 'bad',
          picture: { icon: 'warn' },
          onPress: () => this.#focusFault(fault, space),
        }))),
    );
    return ui.studio.pane({ id: 'rooms.panel', title: 'Check', frame: 'glass', layout: { width: uiFixed(RIGHT), gap: 4 }, children });
  }

  #shelf(space: SpaceContentDefinition | null, room: number): UiElement {
    const { app } = this, { studio } = ui;
    const parts: UiElement[] = [];
    if (this.job === 'outline') {
      parts.push(
        studio.hand({ id: 'rooms.shape.rect', label: 'Box', picture: { glyph: 'box' }, chosen: this.outlineShape === 'rect' && !this.erase, onPress: () => { this.outlineShape = 'rect'; this.erase = false; app.refresh(); } }),
        studio.hand({ id: 'rooms.shape.circle', label: 'Round', picture: { icon: 'dot' }, chosen: this.outlineShape === 'circle' && !this.erase, onPress: () => { this.outlineShape = 'circle'; this.erase = false; app.refresh(); } }),
        studio.gap(),
        studio.hand({ id: 'rooms.away', label: 'Take away', picture: { icon: 'cross' }, chosen: this.erase, onPress: () => { this.erase = !this.erase; app.refresh(); } }),
      );
    } else if (this.job === 'doors') {
      parts.push(
        studio.word({ id: 'rooms.door.opening', label: 'Opening', chosen: this.doorTool === 'opening' && !this.erase, onPress: () => { this.doorTool = 'opening'; this.erase = false; app.refresh(); } }),
        studio.word({ id: 'rooms.door.portal', label: 'Door / Outside', chosen: this.doorTool === 'portal' && !this.erase, onPress: () => { this.doorTool = 'portal'; this.erase = false; app.refresh(); } }),
        studio.word({ id: 'rooms.door.arrival', label: 'Arrival', chosen: this.doorTool === 'arrival' && !this.erase, onPress: () => { this.doorTool = 'arrival'; this.erase = false; app.refresh(); } }),
        studio.word({ id: 'rooms.door.exit', label: 'Exit', chosen: this.doorTool === 'exit' && !this.erase, onPress: () => { this.doorTool = 'exit'; this.erase = false; app.refresh(); } }),
        studio.gap(),
        studio.hand({ id: 'rooms.away', label: 'Take away', picture: { icon: 'cross' }, chosen: this.erase, onPress: () => { this.erase = !this.erase; app.refresh(); } }),
      );
    } else if (this.job === 'private') {
      const { privacy } = this;
      parts.push(...PRIVATE_SHAPES.map(({ id, name }) => studio.hand({ id: `rooms.private.${id}`, label: name, picture: { glyph: id }, chosen: privacy.shape === id, onPress: () => { privacy.shape = id; app.refresh(); } })), studio.gap(),
        ui.flex({ gap: 0 }, [ui.text(privacy.chosen === null ? 'Choose an area, or make a new one.' : privacy.wholeRoom ? 'Press a room.' : 'Paint where strangers should not be.', { role: 'header' }), studio.quiet('"The whole room" takes the room you press next.')]));
    } else if (this.job === 'furniture' || this.job === 'lamps') {
      parts.push(
        studio.hand({ id: 'rooms.away', label: 'Take away', picture: { icon: 'cross' }, chosen: this.erase, onPress: () => { this.erase = !this.erase; app.refresh(); } }),
        studio.gap(),
        ui.text(this.job === 'furniture' ? 'Click inside a room to place, or drag a piece.' : 'Click inside a room to place a lamp, or drag to move it.'),
      );
    } else {
      parts.push(ui.text(space ? `${space.name} (${space.sizeTiles}×${space.sizeTiles} tiles)` : 'Choose or create a room.'));
    }

    return studio.band({
      id: 'rooms.shelf',
      edge: 'bottom',
      layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 4, overflow: 'clip', ...(room > 900 ? { justify: 'center' as const } : {}) },
      children: parts,
    });
  }
}
