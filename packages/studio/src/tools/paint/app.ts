import { loadStudioSpatialArt, loadUiKitArt, ui, UiRoot, type StudioSpatialArt, type UiElement, type UiScale } from '@orchard/ui/studio';
import type { StudioShellController } from '../../shell/controller.js';
import { studioConnectionStatus } from '../../shell/connection-status.js';
import { studioLiveMapReadiness, } from '../map/verified-live-map.js';
import { verifiedStudioLiveContent } from '../map/live-content-registry.js';
import { liveTerrainAuthoringPalette } from '../map/terrain-authoring-palette.js';
import { MapEditorController } from '../map/editor-controller.js';
import { MapEditorModel } from '../map/model.js';
import { MapEditorRenderer } from '../map/editor-renderer.js';
import { liveMapObjectAssetsReady } from '@orchard/engine';
import type { ContentRegistry } from '@orchard/sim';
import { MapPaintSession } from './session.js';
import { quietRows } from './belongings.js';
import { StudioPictures } from './pictures.js';
import { StudioFinder } from './finder.js';
import { MapScreen } from './map-screen.js';
import { startScreen } from './start-screen.js';
import { itemScreen } from './item-screen.js';
import { TalkScreen } from './talk-screen.js';
import { studioTopBand } from './top-band.js';

/** The new Studio frame, behind a local flag. Every tool stands in it the same way: a strip on top, the jobs on the
 * left, a shelf at the foot, and all the room that is left for the thing being made. Nothing goes live from here. */
export const STUDIO_FRAME_FLAG = 'orchard:studio:new-frame';
export type StudioScreen = 'start' | 'map' | 'items' | 'talk';

export class StudioFrameApp {
  readonly root: UiRoot; readonly pictures: StudioPictures;
  screen: StudioScreen = 'start'; art: StudioSpatialArt | null = null; registry: ContentRegistry | null = null;
  map: MapScreen | null = null; readonly talk: TalkScreen; readonly finder: StudioFinder;
  itemId = 'item:iron_pickaxe'; itemJob = 'picture'; itemShelf = 'recent';
  /** Whether the last frame was drawn with everything it wanted: pictures for the owner wait for this. */
  get settled(): boolean { return this.#mounted !== null && !this.#stale && this.pictures.pending === 0 && this.map !== null && liveMapObjectAssetsReady(this.map.session.document); }
  readonly #gone = new AbortController(); #pressing = false;
  #contentKey = ''; #shownKey = ''; #mounted: UiElement | null = null; #stale = false; #disposed = false; #unbind: (() => void) | null = null; #registrySource: unknown = null;

  constructor(readonly canvas: HTMLCanvasElement, readonly controller: StudioShellController, scale?: UiScale) {
    this.root = new UiRoot({ scale: scale ?? (window.innerHeight >= 1500 ? 3 : 2), label: 'Cellar Studio' });
    this.pictures = new StudioPictures(() => this.refresh(), () => this.art && this.map ? this.map.session.renderer.terrainArt(this.art) : null, () => this.registry);
    this.talk = new TalkScreen(this); this.finder = new StudioFinder(this);
  }
  mount(): void {
    window.addEventListener('keydown', this.#key, { capture: true });
    window.addEventListener('resize', () => this.refresh(), { signal: this.#gone.signal });
    // News from the world may not take the button away between its press and its release.
    const up = () => { setTimeout(() => { this.#pressing = false; if (this.#stale) this.refresh(); }, 0); };
    this.canvas.addEventListener('pointerdown', () => { this.#pressing = true; }, { capture: true, signal: this.#gone.signal });
    for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, up, { capture: true, signal: this.#gone.signal });
    this.controller.notifications.subscribe(() => this.root.invalidate(), this.#gone.signal);
    void Promise.all([loadUiKitArt(), loadStudioSpatialArt()]).then(([art, spatial]) => { if (this.#disposed) return; this.root.art = art; this.art = spatial; this.#unbind = this.root.bindCanvas(this.canvas); this.canvas.style.outline = 'none'; this.refresh(); });
  }
  dispose(): void { this.#disposed = true; this.#gone.abort(); window.removeEventListener('keydown', this.#key, { capture: true }); this.map?.dispose(); this.#unbind?.(); this.root.dispose(); }
  /** The shell says that something of the connection changed. */
  render(): void {
    const view = this.controller.liveAdapter()?.view();
    if (view && this.#registrySource !== view.contentDefinitions) { this.#registrySource = view.contentDefinitions; const verified = verifiedStudioLiveContent(view); if (verified && verified.key !== this.#contentKey) { this.#contentKey = verified.key; this.registry = verified.registry; this.map?.session.renderer.setLiveContent(verified.key, verified.registry); } }
    this.map?.live();
    // The world moves all the time; the page is only built anew when something it says has changed.
    const session = this.controller.session.snapshot(), key = [session.phase, studioLiveMapReadiness(view?.mapDocument) ?? '', this.#contentKey, this.map?.session.model.publishedDocument()?.revision ?? '', this.map?.session.document.revision ?? ''].join('|');
    if (this.map !== null && key === this.#shownKey) { this.root.invalidate(); return; } this.#shownKey = key; this.refresh();
  }
  go(screen: StudioScreen): void { this.map?.session.cancel(); this.finder.close(); this.screen = screen; this.refresh(); }
  /** Builds the page anew before the next picture; many calls make one page. */
  refresh = (): void => {
    // The stage must outlive the gesture on it: a stroke that is under way only draws, the page follows when it ends.
    if (this.map?.busy || this.#pressing) { this.root.invalidate(); this.#stale = true; return; }
    this.#stale = true; queueMicrotask(() => { if (!this.#disposed && this.#stale && !this.map?.busy && !this.#pressing) this.#build(); });
  };
  #build(): void {
    this.#stale = false; if (!this.root.art || !this.art) return;
    const session = this.controller.session.snapshot(), readiness = studioLiveMapReadiness(this.controller.liveAdapter()?.view().mapDocument), focus = this.root.focus.current?.id;
    if (session.phase !== 'connected' || readiness !== null) this.#show(studioConnectionStatus(session, () => { void this.controller.connectExplicit().catch(() => undefined); }, readiness));
    else {
      if (this.map === null) this.#openMap();
      const page = this.screen === 'start' ? startScreen(this) : this.screen === 'map' ? this.map!.page() : this.screen === 'items' ? itemScreen(this) : this.talk.page();
      this.#show(ui.stack({ width: 'grow', height: 'grow' }, [ui.flex({ width: 'grow', height: 'grow' }, [studioTopBand(this), page]), ...(this.finder.open ? [this.finder.page()] : [])]));
    }
    if (focus) { this.root.arrange(); const again = this.root.entries().find(({ element }) => element.id === focus)?.element; if (again) this.root.focus.set(again, this.root.focus.inputSource); }
  }
  /** The pointer has not moved because the page is new. */
  #show(page: UiElement): void { const old = this.#mounted, session = this.map?.session, hover = session?.hover ?? null; this.root.mount(page); this.#mounted = page; if (old) { this.root.unmount(old); old.dispose(); } if (session && this.screen === 'map') session.hover = hover; this.root.invalidate(true); }
  #openMap(): void {
    const { controller } = this, redraw = () => this.root.invalidate();
    const model = new MapEditorModel('live-island', { selection: controller.selection, inspector: controller.inspector, validation: controller.validation, notifications: controller.notifications, live: () => controller.liveAdapter() },
      // No draft is kept: the map editor of today publishes the draft it finds by itself, and a trial stroke must never get there.
      null);
    model.reconcileLiveHead(); const palette = liveTerrainAuthoringPalette([...(this.registry?.tilesets.values() ?? [])], this.#contentKey || 'none');
    const interaction = new MapEditorController(model, redraw, palette), renderer = new MapEditorRenderer(redraw, palette);
    interaction.selectEditingTool('objects'); renderer.setLiveContent(this.#contentKey, this.registry); renderer.prepareInspectionTerrain(model.document(), model.terrainIdentity());
    const session = new MapPaintSession(model, interaction, renderer, () => this.refresh()); this.map = new MapScreen(this, session, palette);
    // Only what is small enough to read whole; trees and animals come with the camera.
    void controller.liveAdapter()?.readRowsOnMap?.({ minimumX: 0, minimumY: 0, maximumX: 0, maximumY: 0 }).then(tables => { session.known = quietRows(tables); }, () => undefined);
  }
  readonly #key = (event: KeyboardEvent): void => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); event.stopPropagation(); this.finder.toggle(); return; }
    if (this.finder.open) { if (this.finder.key(event.key)) { event.preventDefault(); event.stopPropagation(); } return; }
    if (event.target instanceof HTMLTextAreaElement && this.root.focus.current?.props['editor']) return;
    if (this.screen === 'map' && this.map?.key(event)) { event.preventDefault(); event.stopPropagation(); }
  };
}
