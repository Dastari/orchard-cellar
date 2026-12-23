import { studioModeAccess, studioScopedToolAccess } from '../shell/access.js';
import type { StudioCanvasToolContext } from '../shell/canvas-tool.js';
import { studioLiveContentSnapshot } from '../shell/live-content-readiness.js';
import type { ItemsPublishAdapter } from './items/contracts.js';
import { ITEMS_TOOL_ENGINE_VERSION } from './items/model.js';

// A retained draft can outlive its original connection. Resolve authority again at dispatch.
export function contentDraftPublisher({ controller, route }: Pick<StudioCanvasToolContext, 'controller' | 'route'>): ItemsPublishAdapter {
  const environment = controller.session.snapshot().environment;
  const identity = controller.liveAdapter()?.view().identity;
  function current(expectedRevision: bigint) {
    const live = controller.liveAdapter();
    const view = live?.view();
    const access = view?.scopes === undefined
      ? studioModeAccess(view?.role ?? null, route.tool.mode) : studioScopedToolAccess(view.scopes, route.tool.id);
    if (!live || !view || !identity || view.identity !== identity || !view.role || access !== 'write'
      || environment !== controller.session.snapshot().environment || studioLiveContentSnapshot(live).mode !== 'ready'
      || view.contentHead?.packId !== 'live') throw new Error('content_publish_unavailable');
    if (view.contentHead.engineVersion !== ITEMS_TOOL_ENGINE_VERSION) throw new Error('content_engine_update_required');
    if (view.contentHead.revision !== expectedRevision) throw new Error('content_revision_conflict');
    return live;
  }
  return {
    publishContentChangeSet(request) {
      const live = current(request.expectedRevision);
      if (!live.publishContentChangeSet) throw new Error('content_publish_unavailable');
      return live.publishContentChangeSet(request);
    },
    restoreContentRevision(request) {
      const live = current(request.expectedRevision);
      if (!live.restoreContentRevision) throw new Error('content_restore_unavailable');
      return live.restoreContentRevision(request);
    },
  };
}
