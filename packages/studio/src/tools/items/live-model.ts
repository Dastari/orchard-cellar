import { studioModeAccess, studioScopedToolAccess, type StudioAccess } from '../../shell/access.js';
import type { StudioShellController } from '../../shell/controller.js';
import { studioLiveContentSnapshot } from '../../shell/live-content-readiness.js';
import { itemsAccessForConnection, itemsHeadFromConnection, itemsHistoryFromConnection, itemsPublishAdapterFromConnection } from './connection.js';
import { browserItemsDraft } from './draft-storage.js';
import { createItemsTool, ITEMS_TOOL_ENGINE_VERSION, type ItemsToolModel } from './model.js';

/** The draft of items, recipes, processes and shops. The page of the new frame and the item editor of before hold the same one,
 * so neither can overwrite what was done in the other. */
export function studioItemsModel(controller: StudioShellController, routeAccess: StudioAccess): ItemsToolModel {
  const live = controller.liveAdapter(), view = live?.view(), access = itemsAccessForConnection(routeAccess, live), { environment } = controller.session.snapshot();
  return controller.toolState(`items-model:${environment}:${view?.identity ?? 'anonymous'}:${access}:${studioLiveContentSnapshot(live).mode}`, () => create(controller, routeAccess));
}

function create(controller: StudioShellController, routeAccess: StudioAccess): ItemsToolModel {
  const live = controller.liveAdapter(), view = live?.view(), access = itemsAccessForConnection(routeAccess, live);
  const { environment } = controller.session.snapshot(), identity = view?.identity;
  const head = view === undefined ? null : itemsHeadFromConnection(view);
  const history = view === undefined ? [] : itemsHistoryFromConnection(view);
  const warn = (detail: string) => controller.notifications.push('error', 'Items draft storage', detail);
  const persistence = access === 'write' && head !== null && identity ? browserItemsDraft(environment, identity, warn) : undefined;
  const makeModel = (restore: boolean) => createItemsTool({
    ...(restore && persistence ? { persistence } : {}),
    access,
    ...(head === null ? {} : { head }),
    history,
    ...(access === 'write' && live !== null ? {
      createPublishAdapter: () => {
        if (itemsPublishAdapterFromConnection(live) === null) throw new Error('items_publish_unavailable');
        const currentPublishAdapter = (expectedRevision: bigint) => {
          const connection = controller.liveAdapter();
          const current = connection?.view();
          const currentAccess = current?.scopes === undefined
            ? studioModeAccess(current?.role ?? null, 'author') : studioScopedToolAccess(current.scopes, 'items');
          if (current === undefined || identity === null || identity === undefined
            || controller.session.snapshot().environment !== environment || current.identity !== identity
            || current.role === null || itemsAccessForConnection(currentAccess, connection) !== 'write'
            || studioLiveContentSnapshot(connection).mode !== 'ready') throw new Error('items_publish_unavailable');
          if (current.contentHead?.engineVersion !== ITEMS_TOOL_ENGINE_VERSION) throw new Error('content_engine_update_required');
          if (current.contentHead?.revision !== expectedRevision) throw new Error('content_revision_conflict');
          const adapter = connection === null ? null : itemsPublishAdapterFromConnection(connection);
          if (adapter === null) throw new Error('items_publish_unavailable');
          return adapter;
        };
        return {
          publishContentChangeSet: request => currentPublishAdapter(request.expectedRevision).publishContentChangeSet(request),
          restoreContentRevision: request => currentPublishAdapter(request.expectedRevision).restoreContentRevision(request),
        };
      },
    } : {}),
  });
  const model = makeModel(true);
  if (!persistence) return model;
  try { model.restorePersistedDraft(); return model; } catch {
    // Leave unreadable storage untouched and discard any partial restore.
    warn('Could not read the saved draft. Changes are in memory only.');
    return makeModel(false);
  }
}
