import { DEVELOPER_MAP_PUBLISHING } from '../../../sim/src/developer-mode.js';
import type { StudioLiveAdapter } from '../shell/studio-connection.js';
import { openAuthoring } from './authoring.js';
import { loadStudioSpatialArt, UiTextBridge } from '@orchard/ui/studio';
import type { EmbeddedTool, MapHost } from '@orchard/engine/developer-mode';
import { StudioShellController } from '../shell/controller.js';
import { StudioFrameApp, type GameMapFrame } from '../tools/paint/app.js';
import { liveMap, type LiveGame } from './map-live.js';

// A return to play keeps the draft. Closing this connection drops it. Nothing is shared
// with a different account, another private database or a later visitor to this browser.
const visits = new WeakMap<LiveGame['connection'], Map<string, string>>();
export function mapDrafts(connection: LiveGame['connection']): GameMapFrame['drafts'] {
  const kept = visits.get(connection) ?? new Map<string, string>();
  visits.set(connection, kept);
  return {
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
 * are the same classes that run on the separate site. Only the canvas and transport differ. */
export async function openMap(host: MapHost<LiveGame['connection']>): Promise<EmbeddedTool> {
  const spatial = await loadStudioSpatialArt();
  if (!host.current()) throw new Error('not_connected');
  const drafts = mapDrafts(host.connection);
  let live: ReturnType<typeof liveMap>, disposed = false, awake = false;
  const author = await openAuthoring(host, drafts, () => { if (!disposed && awake) app.render(); });
  const shell = new StudioShellController(async (_, changed) => {
    live = liveMap(host, changed, author);
    return gameMapAdapter(live.adapter);
  }, undefined, () => { if (!disposed) app.render(); });
  const back = () => {
    // After a successful commit the re-read can fail. It must still be possible
    // to leave the editor and let the game recover through its normal chunk path.
    if (app.map?.goLive.working || live.adapter.view().publishingMap || app.content?.goLive.sending) return;
    app.content?.settle();
    host.back();
  };
  const { canvas } = host;
  const app: StudioFrameApp = new StudioFrameApp(canvas, shell, path => app.wake(path), 1, {
    spatial, kit: host.art, registry: host.registry, hash: host.hash,
    drafts, at: host.at, zoom: host.zoom, back,
  });
  const { root } = app;
  shell.chooseEnvironment('local');
  await shell.connectExplicit();
  if (!host.current() || shell.session.snapshot().phase !== 'connected') {
    disposed = true; app.dispose(); shell.disconnect(); author.close(); throw new Error('not_connected');
  }
  const bridge = new UiTextBridge(canvas, () => root.focus.current, event => root.key(event), element => {
    const box = canvas.getBoundingClientRect(), r = element.rect;
    return { x: box.x + r.x * root.scale, y: box.y + r.y * root.scale, width: r.width * root.scale, height: r.height * root.scale };
  }, () => root.invalidate());
  const point = (event: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: (event.clientX - box.x) / root.scale, y: (event.clientY - box.y) / root.scale };
  };
  return {
    input: bridge.input, back,
    key: event => (app.screen === 'map' ? app.map?.key(event) : app.content?.key(event)) || root.key(event),
    keyUp: event => app.map?.keyUp(event),
    pointer(type, event) {
      root.pointer({ type, point: point(event), pointerId: event.pointerId, pointerType: event.pointerType,
        button: event.button, isPrimary: event.isPrimary, shiftKey: event.shiftKey, altKey: event.altKey,
        ctrlKey: event.ctrlKey, metaKey: event.metaKey });
      bridge.sync();
    },
    wheel(event) {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.viewport.height * root.scale : 1;
      root.wheel({ point: point(event), deltaX: event.deltaX * unit / root.scale, deltaY: event.deltaY * unit / root.scale });
    },
    draw(context, width, height, scale) {
      if (author.failed() || !author.valid()) { host.back(); return; }
      live.sync();
      if (root.scale !== scale || root.viewport.width !== Math.floor(width) || root.viewport.height !== Math.floor(height)) {
        root.setScale(scale); root.resize(width * scale, height * scale); app.refresh();
      }
      if (!awake && root.viewport.width >= 80 && root.viewport.height > 0) {
        awake = true;
        app.wake('/build/map');
        // Whoever comes back from trying a scene finds it open as they left it.
        app.quests.scenes.again();
      }
      root.drawInContext(context); bridge.sync();
    },
    dispose() { disposed = true; bridge.dispose(); app.dispose(); shell.disconnect(); },
  };
}
