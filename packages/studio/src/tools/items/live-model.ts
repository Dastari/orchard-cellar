import type { SupportedContentKind } from '@orchard/sim';
import { studioModeAccess, studioScopedToolAccess, type StudioAccess } from '../../shell/access.js';
import type { StudioShellController } from '../../shell/controller.js';
import { studioLiveContentSnapshot } from '../../shell/live-content-readiness.js';
import { itemsAccessForConnection, itemsHeadFromConnection, itemsHistoryFromConnection, itemsPublishAdapterFromConnection } from './connection.js';
import { ITEMS_TOOL_CONTENT_KINDS, type ItemsDraftPersistenceAdapter } from './contracts.js';
import { browserItemsDraft } from './draft-storage.js';
import { createItemsTool, ITEMS_TOOL_ENGINE_VERSION, type ItemsToolModel } from './model.js';

/** A draft of content: what it may change, whose right it needs, and the name it is kept under on this computer. */
interface ContentDraft { readonly name: string; readonly tools: readonly string[]; readonly kinds: readonly SupportedContentKind[]; readonly key?: string }
const ITEMS: ContentDraft = { name: 'Items', tools: ['items'], kinds: ITEMS_TOOL_CONTENT_KINDS };
const PEOPLE: ContentDraft = { name: 'People', tools: ['dialogue-graph', 'npc-studio', 'quest-editor'], kinds: ['npc', 'dialogue', 'quest', 'place', 'space', 'enemy'], key: 'orchard:studio:people-draft' };

/** The draft of items, recipes, processes and shops. The page of the new frame and the item editor of before hold the same one,
 * so neither can overwrite what was done in the other. */
export const studioItemsModel = (controller: StudioShellController, routeAccess: StudioAccess): ItemsToolModel => modelOf(controller, routeAccess, ITEMS);
/** The draft of people, of what they say and of their quests: the letters of a quest stand in the talk of a person, so all three go live in one step. The names of houses and enemies are changed here too. */
export const studioPeopleModel = (controller: StudioShellController, routeAccess: StudioAccess): ItemsToolModel => modelOf(controller, routeAccess, PEOPLE);

function modelOf(controller: StudioShellController, routeAccess: StudioAccess, draft: ContentDraft): ItemsToolModel {
  const live = controller.liveAdapter(), view = live?.view(), access = itemsAccessForConnection(routeAccess, live), { environment } = controller.session.snapshot();
  return controller.toolState(`${draft.name.toLowerCase()}-model:${environment}:${view?.identity ?? 'anonymous'}:${access}:${studioLiveContentSnapshot(live).mode}`, () => create(controller, routeAccess, draft));
}
/** The same storage under the name of this draft. */
const named = (store: ItemsDraftPersistenceAdapter, key: string | undefined): ItemsDraftPersistenceAdapter => key === undefined ? store : { load: () => store.load(key), save: (_, value) => store.save(key, value), remove: () => store.remove(key) };

function create(controller: StudioShellController, routeAccess: StudioAccess, draft: ContentDraft): ItemsToolModel {
  const live = controller.liveAdapter(), view = live?.view(), access = itemsAccessForConnection(routeAccess, live);
  const { environment } = controller.session.snapshot(), identity = view?.identity;
  const head = view === undefined ? null : itemsHeadFromConnection(view);
  const history = view === undefined ? [] : itemsHistoryFromConnection(view);
  const warn = (detail: string) => controller.notifications.push('error', `${draft.name} draft storage`, detail);
  const persistence = access === 'write' && head !== null && identity ? named(live?.contentDrafts ?? browserItemsDraft(environment, identity, warn), draft.key) : undefined;
  const makeModel = (restore: boolean) => createItemsTool({
    ...(restore && persistence ? { persistence } : {}),
    access,
    kinds: draft.kinds,
    ...(head === null ? {} : { head }),
    history,
    ...(access === 'write' && live !== null ? {
      createPublishAdapter: () => {
        if (itemsPublishAdapterFromConnection(live) === null) throw new Error('items_publish_unavailable');
        const currentPublishAdapter = (expectedRevision: bigint) => {
          const connection = controller.liveAdapter();
          const current = connection?.view();
          const currentAccess = current?.scopes === undefined
            ? studioModeAccess(current?.role ?? null, 'author') : draft.tools.some(tool => studioScopedToolAccess(current.scopes!, tool) === 'write') ? 'write' : 'read_only';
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
