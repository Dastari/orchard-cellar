import { DEVELOPER_MAP_PUBLISHING } from '../../../sim/src/developer-mode.js';
import type { StudioLiveAdapter } from '../shell/studio-connection.js';
import { openAuthoring } from './authoring.js';
import { adoptUiKitArt, loadStudioSpatialArt, UiTextBridge } from '@orchard/ui/studio';
import type { EmbeddedTool, MapHost } from '@orchard/engine/developer-mode';
import { StudioShellController } from '../shell/controller.js';
import { StudioFrameApp, type GameMapFrame } from '../tools/paint/app.js';
import type { Published } from '../tools/paint/published.js';
import { keepDesk, type Desk } from './desk.js';
import { liveMap, type LiveGame } from './map-live.js';

// A return to play keeps the draft, and so does a line that broke and came back for the same account on the
// same page. It lives in memory only: nothing is shared with a different account or a later visitor to this browser.
const visits = new WeakMap<LiveGame['connection'], Map<string, string>>(), accounts = new Map<string, Map<string, string>>();
const publications = new WeakMap<Map<string, string>, Published>();
export function mapDrafts(connection: LiveGame['connection']): GameMapFrame['drafts'] & { published: Published } {
  const account = connection.identity?.toHexString(), kept = visits.get(connection) ?? (account === undefined ? undefined : accounts.get(account)) ?? new Map<string, string>();
  visits.set(connection, kept); if (account !== undefined) accounts.set(account, kept);
  const published = publications.get(kept) ?? {};
  publications.set(kept, published);
  return {
    published,
    getItem: key => kept.get(key) ?? null,
    setItem: (key, value) => { kept.set(key, value); },
    removeItem: key => { kept.delete(key); },
  };
}

/** With publishing off, writes are held here as well as on the world, so a draft never starts a repaint or upload. */
export function gameMapAdapter(adapter: StudioLiveAdapter, publishing: boolean = DEVELOPER_MAP_PUBLISHING): StudioLiveAdapter {
  if (publishing) return adapter;
  const paused = async () => { throw new Error('Map publishing is paused in Developer Mode.'); };
  return { ...adapter, publishMap: paused, bringBackMap: paused, nameMap: paused };
}

/** Mount the actual Studio frame. Its map, brushes, drafts, checks, comparison and history
 * are the same classes that run on the separate site. Only the canvas and transport differ.
 * The first visit builds it; every later one of the same connection sits down at it again. */
export const openMap = keepDesk(makeDesk);

async function makeDesk(first: MapHost<LiveGame['connection']>): Promise<Desk<MapHost<LiveGame['connection']>, EmbeddedTool>> {
  const spatial = await loadStudioSpatialArt();
  if (!first.current()) throw new Error('not_connected');
  const { connection, role, canvas } = first, drafts = mapDrafts(connection);
  // Nobody sits here while the character plays, and then nothing can be sent.
  let visit: MapHost<LiveGame['connection']> | null = first;
  const game: LiveGame = { connection, role, get hash() { return (visit ?? first).hash; }, current: () => visit?.current() === true };
  let live: ReturnType<typeof liveMap>, disposed = false, awake = false;
  const author = await openAuthoring(game, drafts, () => { if (!disposed && awake) app.render(); });
  const shell = new StudioShellController(async (_, changed) => {
    live = liveMap(game, changed, author);
    return gameMapAdapter(live.adapter);
  }, undefined, () => { if (!disposed) app.render(); });
  const back = () => {
    // After a successful commit the re-read can fail. It must still be possible
    // to leave the editor and let the game recover through its normal chunk path.
    if (app.map?.goLive.working || live.adapter.view().publishingMap || app.content?.goLive.sending) return;
    app.content?.settle();
    visit?.back();
  };
  const app: StudioFrameApp = new StudioFrameApp(canvas, shell, path => app.wake(path), 1, {
    spatial, kit: adoptUiKitArt(first.art), registry: first.registry, hash: first.hash,
    drafts, published: drafts.published, get at() { return (visit ?? first).at; }, get zoom() { return (visit ?? first).zoom; }, back,
    tryContent: draft => { app.content?.settle(); return visit?.tryContent?.(draft) ?? false; },
  });
  const { root } = app;
  const close = () => { disposed = true; app.dispose(); shell.disconnect(); author.close(); };
  shell.chooseEnvironment('local');
  await shell.connectExplicit();
  if (!first.current() || shell.session.snapshot().phase !== 'connected') { close(); throw new Error('not_connected'); }
  const point = (event: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: (event.clientX - box.x) / root.scale, y: (event.clientY - box.y) / root.scale };
  };
  let visits = 0;

  function sit(host: MapHost<LiveGame['connection']>): EmbeddedTool {
    visit = host; awake = false; visits += 1;
    if (visits > 1) live.again();
    const bridge = new UiTextBridge(canvas, () => root.focus.current, event => app.takes(event) || root.key(event), element => {
      const box = canvas.getBoundingClientRect(), r = element.rect;
      return { x: box.x + r.x * root.scale, y: box.y + r.y * root.scale, width: r.width * root.scale, height: r.height * root.scale };
    }, () => root.invalidate());
    let paintedWidth = -1, paintedHeight = -1, paintedScale = -1, paintedBackingW = -1, paintedBackingH = -1;
    // The page shows itself what the keys go to; the browser's own ring round the whole canvas says nothing.
    const ring = canvas.style?.outline ?? ''; if (canvas.style) canvas.style.outline = 'none';
    const visitListeners = new AbortController();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { paintedWidth = -1; root.invalidate(); }
    }, { signal: visitListeners.signal });
    const syncHost = (width: number, height: number, scale: number): boolean => {
      if (author.failed() || !author.valid()) { host.back(); return false; }
      live.sync();
      if (root.scale !== scale || root.viewport.width !== Math.floor(width) || root.viewport.height !== Math.floor(height)) {
        root.setScale(scale); root.resize(width * scale, height * scale); app.refresh();
      }
      if (!awake && root.viewport.width >= 80 && root.viewport.height > 0) {
        awake = true;
        if (visits === 1) app.wake('/build/map'); else app.sitAgain();
        // Whoever comes back from trying a scene finds it open as they left it.
        app.quests.scenes.again();
      }
      return true;
    };
    return {
      input: bridge.input, back,
      key: event => app.takes(event) || (app.screen === 'map' ? app.map?.key(event) : app.content?.key(event)) || root.key(event),
      keyUp: event => app.map?.keyUp(event),
      pointer(type, event) {
        if (type === 'down') app.hold(true);
        root.pointer({ type, point: point(event), pointerId: event.pointerId, pointerType: event.pointerType,
          button: event.button, isPrimary: event.isPrimary, shiftKey: event.shiftKey, altKey: event.altKey,
          ctrlKey: event.ctrlKey, metaKey: event.metaKey });
        if (type === 'up' || type === 'cancel') app.hold(false);
        bridge.sync();
      },
      wheel(event) {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.viewport.height * root.scale : 1;
        root.wheel({ point: point(event), deltaX: event.deltaX * unit / root.scale, deltaY: event.deltaY * unit / root.scale });
      },
      // A page that was just built has no places yet.
      look: () => { root.arrange(); return { page: app.screen, settled: app.settled, parts: root.entries().flatMap(({ element: { id, label, rect } }) => id ? [{ id, label,
        x: rect.x * root.scale, y: rect.y * root.scale, width: rect.width * root.scale, height: rect.height * root.scale }] : []) }; },
      needsDraw(width, height, scale, now = performance.now()) {
        if (!syncHost(width, height, scale)) return false;
        const w = Math.floor(width), h = Math.floor(height);
        if (!awake || app.stale || paintedWidth !== w || paintedHeight !== h || paintedScale !== scale
          || paintedBackingW !== canvas.width || paintedBackingH !== canvas.height) return true;
        return root.needsPaint(now);
      },
      draw(context, width, height, scale, now = performance.now()) {
        if (!syncHost(width, height, scale)) return;
        root.drawInContext(context, now); bridge.sync();
        if (awake && !app.stale) {
          paintedWidth = Math.floor(width); paintedHeight = Math.floor(height); paintedScale = scale;
          paintedBackingW = canvas.width; paintedBackingH = canvas.height;
        }
      },
      dispose() { if (canvas.style) canvas.style.outline = ring; visitListeners.abort(); bridge.dispose(); app.sleep(false); visit = null; awake = false; },
    };
  }
  return { sit, close, fits(host) {
    if (disposed || host.connection !== connection || host.role !== role || author.failed()) return false;
    // Rights count only for somebody who sits here, so whoever comes is asked as if they did.
    visit = host;
    try { return author.valid(); } finally { visit = null; }
  } };
}
