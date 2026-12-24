import { gameCanOpen } from './embedded-tools.js';
import { loadStudioSpatialArt, loadUiKitArt, ui, UiRoot, type StudioSpatialArt, type UiElement, type UiScale } from '@orchard/ui/studio';
import type { StudioShellController } from '../../shell/controller.js';
import { studioConnectionStatus } from '../../shell/connection-status.js';
import { consumeStudioDefinition } from '../../shell/content-navigation.js';
import { STUDIO_OLD_MAP_PATH } from '../../shell/studio-host.js';
import { studioLiveMapReadiness } from '../map/verified-live-map.js';
import { verifiedStudioLiveContent } from '../map/live-content-registry.js';
import { liveTerrainAuthoringPalette } from '../map/terrain-authoring-palette.js';
import { MapEditorController } from '../map/editor-controller.js';
import { MapEditorModel } from '../map/model.js';
import { MapEditorRenderer } from '../map/editor-renderer.js';
import { liveMapObjectAssetsReady } from '@orchard/engine';
import type { ContentRegistry } from '@orchard/sim';
import { MapPaintSession } from './session.js';
import { quietRows } from './belongings.js';
import type { ContentPage } from './content-publish.js';
import { StudioPictures } from './pictures.js';
import { StudioFinder } from './finder.js';
import { MapScreen } from './map-screen.js';
import { loadingScreen, startScreen } from './start-screen.js';
import { ItemScreen } from './item-screen.js';
import { PeopleScreen } from './people-screen.js';
import { RoomPictures } from './room-picture.js';
import { NamesScreen } from './names-screen.js';
import { QuestScreen } from './quest-screen.js';
import { RoomsScreen } from './rooms-screen.js';
import { TalkScreen } from './talk-screen.js';
import { studioTopBand } from './top-band.js';
import { forestLook, paintedLook } from './painted-look.js';

/** The Studio frame. Every tool stands in it the same way: a strip on top, the jobs on the left, a shelf at the foot, and all the
 * room that is left for the thing being made. */
export type StudioScreen = 'start' | 'map' | 'items' | 'talk' | 'people' | 'quests' | 'names' | 'rooms';
const PATHS = { start: '/', map: '/build/map', items: '/author/items', talk: '/author/dialogue', people: '/author/npcs', quests: '/author/quests', names: '/author/names', rooms: '/author/rooms' } as const;

/** The game owns the canvas, input, verified catalogue and frame loop in this host. */
export interface GameMapFrame {
  readonly kit: Awaited<ReturnType<typeof loadUiKitArt>>;
  readonly spatial: StudioSpatialArt;
  readonly registry: ContentRegistry;
  readonly hash: string;
  readonly at: { tileX: number; tileY: number };
  readonly zoom: number;
  readonly drafts: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  back(): void;
}

export class StudioFrameApp {
  readonly root: UiRoot; readonly pictures: StudioPictures; readonly rooms: RoomPictures;
  screen: StudioScreen = 'start'; art: StudioSpatialArt | null = null; registry: ContentRegistry | null = null;
  map: MapScreen | null = null; readonly items: ItemScreen; readonly talk: TalkScreen; readonly people: PeopleScreen; readonly quests: QuestScreen; readonly names: NamesScreen; readonly roomEditor: RoomsScreen; readonly finder: StudioFinder;
  /** Whether the last frame was drawn with everything it wanted: pictures for the owner wait for this. */
  get settled(): boolean { return this.#awake && this.#mounted !== null && !this.#stale && this.pictures.pending === 0 && this.map !== null && liveMapObjectAssetsReady(this.map.session.document); }
  readonly #gone = new AbortController(); #bound = new AbortController(); #awake = false; #pressing = false; #clock: ReturnType<typeof setTimeout> | null = null;
  #contentKey = ''; #shownKey = ''; #mounted: UiElement | null = null; #stale = false; #disposed = false; #unbind: (() => void) | null = null; #registrySource: unknown = null;

  constructor(readonly canvas: HTMLCanvasElement, readonly controller: StudioShellController, /** Goes to a page of Studio, in this frame or in the old one. */ readonly open: (path: string) => void, scale?: UiScale, readonly game?: GameMapFrame) {
    this.root = new UiRoot({ scale: scale ?? (window.innerHeight >= 1500 ? 3 : 2), label: 'Vespertine Studio' });
    this.pictures = new StudioPictures(() => this.refresh(), () => this.root.invalidate(), () => this.art && this.map ? this.map.session.renderer.terrainArt(this.art) : null, () => this.items.registry());
    this.rooms = new RoomPictures(() => this.art && this.map ? this.map.session.renderer.terrainArt(this.art) : null, () => this.registry, name => this.pictures.asset(name));
    this.items = new ItemScreen(this); this.talk = new TalkScreen(this); this.people = new PeopleScreen(this); this.quests = new QuestScreen(this); this.names = new NamesScreen(this); this.roomEditor = new RoomsScreen(this); this.finder = new StudioFinder(this);
    if (game) {
      this.root.art = game.kit; this.art = game.spatial; this.registry = game.registry; this.#contentKey = game.hash;
    } else void Promise.all([loadUiKitArt(), loadStudioSpatialArt()]).then(([art, spatial]) => { if (this.#disposed) return; this.root.art = art; this.art = spatial; this.#bind(); });
    this.controller.notifications.subscribe(() => this.root.invalidate(), this.#gone.signal);
  }
  /** The page of content that is open. */
  get content(): ContentPage | null { return this.screen === 'items' ? this.items : this.screen === 'talk' ? this.talk : this.screen === 'people' ? this.people : this.screen === 'quests' ? this.quests : this.screen === 'names' ? this.names : this.screen === 'rooms' ? this.roomEditor : null; }
  /** A tool of the old frame asked for one thing: show it when its draft is there. */
  #asked(): void {
    if (this.screen === 'names' || this.screen === 'rooms' || !this.content?.session) return; const id = consumeStudioDefinition(this.controller, kind => this.screen === 'items' ? kind === 'item' || kind === 'recipe' : kind === (this.screen === 'talk' ? 'dialogue' : this.screen === 'people' ? 'npc' : 'quest')); if (id === null) return;
    if (this.screen === 'talk') { this.talk.showTalk(id); return; } if (this.screen === 'people') { this.people.show(id); return; } if (this.screen === 'quests') { this.quests.show(id); return; } const found = this.items.session?.definitions.get(id); if (found?.kind === 'recipe') this.items.show(found.output.item, 'recipe'); else this.items.show(id);
  }
  /** Takes the canvas and shows the page of this address. */
  wake(path: string): void {
    const screen = (Object.keys(PATHS) as StudioScreen[]).find(name => PATHS[name] === path) ?? 'map'; if (this.screen !== screen) { this.map?.session.cancel(); this.screen = screen; }
    if (this.#awake) { this.refresh(); return; }
    this.#awake = true; this.#shownKey = ''; this.#bind(); this.render();
  }
  /** Leaves the canvas to the old frame. The map waits here with all its undo steps, unless the map editor of before needs the draft. */
  sleep(forOldMap: boolean): void {
    if (this.#awake) { this.#awake = false; this.finder.close(); this.map?.session.cancel(); this.#bound.abort(); this.#pressing = false; this.#unbind?.(); this.#unbind = null; }
    if (forOldMap) { this.map?.dispose(); this.map = null; } else this.map?.keep();
  }
  #bind(): void {
    if (this.game || !this.#awake || !this.art || this.#unbind) return; this.#bound = new AbortController(); const { signal } = this.#bound;
    window.addEventListener('keydown', this.#key, { capture: true, signal }); window.addEventListener('resize', () => this.refresh(), { signal });
    // News from the world may not take the button away between its press and its release.
    const up = () => { setTimeout(() => { this.#pressing = false; if (this.#stale) this.refresh(); }, 0); };
    this.canvas.addEventListener('pointerdown', () => { this.#pressing = true; }, { capture: true, signal });
    for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, up, { capture: true, signal });
    this.#unbind = this.root.bindCanvas(this.canvas); this.canvas.style.outline = 'none'; this.refresh();
  }
  dispose(): void { this.#disposed = true; this.#awake = false; this.#gone.abort(); this.#bound.abort(); if (this.#clock) clearTimeout(this.#clock); this.map?.dispose(); this.pictures.dispose(); this.#unbind?.(); this.root.dispose(); }
  /** The shell says that something of the connection changed. */
  render(): void {
    if (!this.#awake) return;
    const view = this.controller.liveAdapter()?.view();
    if (view && this.#registrySource !== view.contentDefinitions) { this.#registrySource = view.contentDefinitions; const verified = verifiedStudioLiveContent(view); if (verified && verified.key !== this.#contentKey) { this.#contentKey = verified.key; this.registry = verified.registry; this.map?.session.renderer.setLiveContent(verified.key, verified.registry); } }
    this.map?.live();
    if (!this.game || view?.contentHead) {
      if (gameCanOpen(this, PATHS.items)) this.items.live();
      if (gameCanOpen(this, PATHS.talk) || gameCanOpen(this, PATHS.people)) { this.talk.live(); this.people.live(); }
      if (gameCanOpen(this, PATHS.quests)) this.quests.live();
      if (!this.game) { this.names.live(); this.roomEditor.live(); }
      this.#asked();
    }
    // The world moves all the time; the page is only built anew when something it says has changed.
    const session = this.controller.session.snapshot(), key = [session.phase, studioLiveMapReadiness(view?.mapDocument) ?? '', this.#contentKey, view?.contentHead?.revision ?? '', view?.contentRevisions?.length ?? '', this.map?.session.model.publishedDocument()?.revision ?? '', this.map?.session.document.revision ?? '', this.map?.goLive.overtaken ?? '',
      this.map ? view?.mapPublishProgress?.phase ?? '' : `${view?.mapLoadProgress?.verifiedChunks ?? ''} ${view?.mapError ?? ''}`].join('|');
    if (this.map !== null && key === this.#shownKey) { this.root.invalidate(); return; } this.#shownKey = key; this.refresh();
  }
  go(screen: StudioScreen): void {
    this.map?.session.cancel(); this.finder.close();
    this.goTo(PATHS[screen]);
  }
  /** Opens a page by its address. The map editor of before works on the same draft, so it waits until a map that is on its way has arrived. */
  goTo(path: string): void {
    if (this.game) {
      if (!gameCanOpen(this, path) || this.content?.goLive.sending || this.map?.goLive.sending) return;
      this.content?.settle();
    }
    if (path === STUDIO_OLD_MAP_PATH && this.map?.goLive.sending) { this.map.session.news = { state: 'needs', title: 'Your map is on its way', words: 'The map editor of before opens when it has arrived.' }; this.refresh(); return; }
    this.finder.close(); this.open(path);
  }
  /** Builds the page anew before the next picture; many calls make one page. */
  refresh = (): void => {
    // The stage must outlive the gesture on it: a stroke that is under way only draws, the page follows when it ends.
    if (!this.#awake) return;
    if (this.map?.busy || this.#pressing) { this.root.invalidate(); this.#stale = true; return; }
    this.#stale = true; queueMicrotask(() => { if (!this.#disposed && this.#awake && this.#stale && !this.map?.busy && !this.#pressing) this.#build(); });
  };
  #build(): void {
    this.#stale = false; if (!this.root.art || !this.art) return;
    const session = this.controller.session.snapshot(), readiness = studioLiveMapReadiness(this.controller.liveAdapter()?.view().mapDocument), focus = this.root.focus.current?.id;
    if (session.phase !== 'connected') this.#show(studioConnectionStatus(session, () => { void this.controller.connectExplicit().catch(() => undefined); }));
    // Once the map lies open it stays: after a publication Studio reads the new one, and meanwhile the work goes on.
    else if (this.map === null && readiness !== null) this.#show(loadingScreen(this, readiness));
    else {
      if (this.map === null) this.#openMap();
      const page = this.screen === 'start' ? startScreen(this) : this.screen === 'map' ? this.map!.page() : this.content!.page();
      this.#show(ui.stack({ width: 'grow', height: 'grow' }, [ui.flex({ width: 'grow', height: 'grow' }, [studioTopBand(this), page]), ...(this.finder.open ? [this.finder.page()] : [])]));
      // How far a map is on its way is told once a second.
      if (this.map!.goLive.sending) this.#clock ??= setTimeout(() => { this.#clock = null; this.refresh(); }, 1000);
    }
    if (focus) { this.root.arrange(); const again = this.root.entries().find(({ element }) => element.id === focus)?.element; if (again) this.root.focus.set(again, this.root.focus.inputSource); }
  }
  /** The pointer has not moved because the page is new. */
  #show(page: UiElement): void { const old = this.#mounted, session = this.map?.session, hover = session?.hover ?? null; this.root.mount(page); this.#mounted = page; if (old) { this.root.unmount(old); old.dispose(); } if (session && this.screen === 'map') session.hover = hover; this.root.invalidate(true); }
  #openMap(): void {
    const { controller } = this, redraw = () => this.root.invalidate();
    const model = new MapEditorModel('live-island', { selection: controller.selection, inspector: controller.inspector, validation: controller.validation, notifications: controller.notifications, live: () => controller.liveAdapter() },
      // Saving a whole island takes a moment, so it waits for a pause between two strokes.
      this.game?.drafts ?? localStorage, 1500);
    model.reconcileLiveHead(); const palette = liveTerrainAuthoringPalette([...(this.registry?.tilesets.values() ?? [])], this.#contentKey || 'none');
    const interaction = new MapEditorController(model, redraw, palette), renderer = new MapEditorRenderer(redraw, palette);
    interaction.selectEditingTool('objects'); renderer.setLiveContent(this.#contentKey, this.registry); renderer.showPainted(paintedLook()); renderer.showForest(forestLook(() => controller.liveAdapter())); renderer.asLive(controller.liveAdapter()?.view().mapDocument); renderer.prepareInspectionTerrain(model.document(), model.terrainIdentity());
    const session = new MapPaintSession(model, interaction, renderer, () => this.refresh()); this.map = new MapScreen(this, session, palette);
    // Only what is small enough to read whole; trees and animals come with the camera.
    void controller.liveAdapter()?.thingsOnTheIsland?.().then(tables => { session.known = quietRows(tables); }, () => undefined);
  }
  readonly #key = (event: KeyboardEvent): void => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); event.stopPropagation(); this.finder.toggle(); return; }
    if (this.finder.open) { if (this.finder.key(event.key)) { event.preventDefault(); event.stopPropagation(); } return; }
    if (event.target instanceof HTMLTextAreaElement && this.root.focus.current?.props['editor']) return;
    if (this.screen === 'map' ? this.map?.key(event) : this.content?.key(event)) { event.preventDefault(); event.stopPropagation(); }
  };
}
