import { studioLiveContentSnapshot } from '../../shell/live-content-readiness.js';
import type { StudioShellController } from '../../shell/controller.js';
import type { StudioToolRoute } from '../../shell/tool-registry.js';
import { contentDraftPublisher } from '../content-draft.js';
import { itemsAccessForConnection, itemsHeadFromConnection, itemsHistoryFromConnection } from '../items/connection.js';
import { browserItemsDraft } from '../items/draft-storage.js';
import { createItemsTool, type ItemsToolModel } from '../items/model.js';

export const STORY_DRAFT_KINDS = ['quest', 'dialogue', 'npc'] as const;
export const STORY_DRAFT_KEY = 'orchard.studio.story.draft.v1';

/** The draft of quests, talk and people. The letters of a quest stand in the talk of a person, so the pages that change
 * either of them hold the same draft. */
export function studioStoryModel(controller: StudioShellController, route: StudioToolRoute): ItemsToolModel {
  const live = controller.liveAdapter(), view = live?.view(), access = itemsAccessForConnection(route.access, live), { environment } = controller.session.snapshot();
  return controller.toolState(`story-model:${environment}:${view?.identity ?? 'anonymous'}:${access}:${studioLiveContentSnapshot(live).mode}`, () => {
    const head = view === undefined ? null : itemsHeadFromConnection(view), warn = (words: string) => controller.notifications.push('error', 'Quest draft storage', words);
    const persistence = access === 'write' && head !== null && view?.identity ? browserItemsDraft(environment, view.identity, warn) : undefined;
    const make = (kept: boolean) => createItemsTool({ access, kinds: STORY_DRAFT_KINDS, draftKey: STORY_DRAFT_KEY, ...(kept && persistence ? { persistence } : {}), ...(head === null ? {} : { head }), history: view === undefined ? [] : itemsHistoryFromConnection(view),
      ...(access === 'write' && live !== null ? { createPublishAdapter: () => contentDraftPublisher({ controller, route }) } : {}) });
    const model = make(true); if (!persistence) return model;
    try { model.restorePersistedDraft(); return model; } catch { warn('Could not read the saved draft. Changes are in memory only.'); return make(false); }
  });
}
