import { bootstrapContentDefinitions, type FrameContentDefinition } from '@orchard/sim';
import { CUTE_FANTASY_ACTOR_CATALOG } from '@orchard/engine';
import { createUiFrameDesignerModel, type UiLabWorld, type UiKitArt, type UiWorkbenchNavigation } from '@orchard/ui/studio';
import type { StudioShellController } from './controller.js';
import { studioLiveContentSnapshot, type StudioLiveContentSnapshot } from './live-content-readiness.js';

/** Loaded on entry to UI Lab. Read the current adapter again when opening a frame. */
export function mountStudioLab(Lab: typeof UiLabWorld, canvas: HTMLCanvasElement, art: UiKitArt, controller: StudioShellController,
  navigation: readonly UiWorkbenchNavigation[], liveDefinitions: StudioLiveContentSnapshot['definitions']): UiLabWorld {
  const definitions = liveDefinitions ?? bootstrapContentDefinitions();
  return new Lab(canvas, {
    art, actors: CUTE_FANTASY_ACTOR_CATALOG, navigation,
    frameDefinitions: definitions.filter((definition): definition is FrameContentDefinition => definition.kind === 'frame'),
    createFrameDesigner: definition => {
      const adapter = controller.liveAdapter(), view = adapter?.view();
      const content = studioLiveContentSnapshot(adapter);
      const access = !view?.connected ? 'anonymous'
        : content.mode === 'ready' && controller.activeRoute().access === 'write' ? 'write' : 'read_only';
      const all = content.definitions ?? definitions;
      const current = all.find((entry): entry is FrameContentDefinition => entry.kind === 'frame' && entry.id === definition.id) ?? definition;
      return createUiFrameDesignerModel({
        definition: current, definitions: all, access, baseRevision: view?.contentHead?.revision ?? 0n,
        ...(access === 'write' && adapter?.publishContentChangeSet
          ? { createPublishAdapter: () => ({ publishContentChangeSet: request => adapter.publishContentChangeSet!(request) }) }
          : {}),
      });
    },
  });
}
