import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { UiRoot, uiFixed, type LoadedAsset, type UiElement } from '@orchard/ui/studio';
import { StudioShellController } from './controller.js';
import type { StudioCanvasToolContext } from './canvas-tool.js';
import { StudioAssetPreview } from './asset-preview.js';
import { studioDefinitionPreview } from './definition-preview.js';

function findKind(root: UiElement, kind: string): UiElement | undefined {
  if (root.kind === kind) return root;
  for (const child of root.children) {
    const found = findKind(child, kind);
    if (found) return found;
  }
  return undefined;
}

describe('studioDefinitionPreview compact reference layout (BUG-159)', () => {
  it('fits the entire quest giver sprite and name inside a 96px reference preview', () => {
    const controller = new StudioShellController(async () => { throw new Error('offline'); }, null);
    controller.navigate('/author/quests');
    const bounds = { x: 0, y: 0, width: 240, height: 96 };
    const context: StudioCanvasToolContext = {
      controller,
      route: controller.activeRoute(),
      bounds,
      controlsBounds: bounds,
      workspaceBounds: bounds,
      inspectorBounds: bounds,
      invalidate: () => {},
    };
    const bob = bootstrapContentRegistry().npcs.get('npc:farmer_bob')!;
    const frame = { x: 0, y: 0, width: 32, height: 40, durationTicks: 1 };
    const asset: LoadedAsset = {
      assetId: 30056010,
      name: bob.actorAsset,
      image: {} as CanvasImageSource,
      anchor: [16, 39],
      collision: [],
      tags: [],
      atlasRevision: 1,
      placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
      metadata: { image: 'bob.png', animations: { chop_down: [{ ...frame, x: 32 }], idle_down: [frame] } },
    };
    const art = controller.toolState(`definition-preview-art:${context.route.path}`, () => new StudioAssetPreview(() => {}));
    art.assets.set(bob.actorAsset, asset);

    const preview = studioDefinitionPreview(context, bob);
    preview.setStyle({ height: uiFixed(96), shrink: 0 });
    const root = new UiRoot({ scale: 1 });
    root.resize(240, 96);
    root.mount(preview);
    root.arrange();

    const image = findKind(preview, 'image');
    const text = findKind(preview, 'text');
    expect(image).toBeDefined();
    expect(text).toBeDefined();
    expect(image!.rect.y).toBeGreaterThanOrEqual(preview.rect.y);
    expect(image!.rect.height).toBeGreaterThanOrEqual(40);
    expect(image!.rect.y + image!.rect.height).toBeLessThanOrEqual(text!.rect.y);
    expect(text!.rect.y + text!.rect.height).toBeLessThanOrEqual(preview.rect.y + preview.rect.height);
    root.dispose();
  });
});
