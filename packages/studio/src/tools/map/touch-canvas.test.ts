import { createMapPrefabDocument } from '@orchard/sim';
import { UiRoot } from '@orchard/ui/studio';
import { expect, it, vi } from 'vitest';
import { StudioShellController } from '../../shell/controller.js';
import { kitElement } from '../kit-test-driver.js';
import { buildMapCanvasTool } from './canvas.js';
import type { MapEditorController } from './editor-controller.js';
import type { MapEditorModel } from './model.js';

// Physical workspace after the navigation rail and toolbar on 320x568 and 568x320 phones.
it.each([[240, 432], [488, 184]] as const)('edits a %ix%i map workspace with touch alone', (width, height) => {
  const controller = new StudioShellController(async () => { throw new Error('unused'); }, null);
  controller.navigate('/build/map/terrain-lab');
  const bounds = { x: 0, y: 0, width, height };
  const build = () => buildMapCanvasTool({ controller, route: controller.activeRoute(),
    workspaceBounds: bounds, bounds, controlsBounds: bounds, inspectorBounds: bounds, invalidate: vi.fn() });
  build();
  const { interaction, model } = controller.toolState<{ interaction: MapEditorController; model: MapEditorModel }>(
    'map-canvas:terrain-lab', () => { throw new Error('missing map'); });
  interaction.setCatalog([createMapPrefabDocument({ id: 'touch-tree', title: 'Tree' })]);
  const tap = (id: string, drawer = false) => {
    const surface = build();
    const root = new UiRoot({ scale: 2 });
    root.tree.setProps({ touchScroll: true });
    root.resize(width - 16, drawer ? 552 : height);
    root.mount(drawer ? surface.kit!.controls! : surface.kit!.overlays!);
    root.arrange();
    const target = kitElement(surface, id)!;
    if (drawer) {
      const palette = kitElement(surface, 'map-palette-list')!;
      for (const { element } of root.entries()) {
        if (/^map-(material|prefab)-/u.test(element.id) && element.clip.height > 0) {
          expect(element.rect.x + element.rect.width).toBeLessThanOrEqual(palette.contentRect.x + palette.contentRect.width);
        }
      }
    }
    const touch = (type: 'down' | 'move' | 'up', x: number, y: number) => root.pointer({
      type, point: { x, y }, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
    });
    for (let i = 0; i < 32 && target.clip.height < target.rect.height; i++) {
      touch('down', 18, height / 2 - 16);
      const end = Math.max(44, height / 2 - 28);
      touch('move', 18, end);
      touch('up', 18, end);
      root.arrange();
    }
    expect(target.clip, id).toEqual(target.rect);
    const { x, y, width: w, height: h } = target.rect;
    expect(Math.min(w, h), id).toBeGreaterThanOrEqual(22);
    touch('down', x + w / 2, y + h / 2);
    touch('up', x + w / 2, y + h / 2);
    root.dispose();
  };
  const input = { point: { x: width / 2, y: height / 2 }, button: 0, pointerId: 1,
    shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  const original = interaction.snapshot().camera;
  tap('map-zoom-in');
  expect(interaction.snapshot().camera.zoom).toBeGreaterThan(original.zoom);
  tap('map-zoom-out');
  expect(interaction.snapshot().camera.zoom).toBeCloseTo(original.zoom);
  for (let i = 0; i < 4; i++) tap('map-zoom-in');
  tap('map-pan');
  const camera = interaction.snapshot().camera;
  build().input!.pointerDown!(input);
  build().input!.pointerMove!({ ...input, point: { x: width / 2 - 20, y: height / 2 } });
  build().input!.pointerUp!(input);
  expect(interaction.snapshot().camera.x).toBeGreaterThan(camera.x);
  expect(model.canUndo()).toBe(false);
  tap('map-tool-terrain', true);
  expect(interaction.editingTool()).toBe('terrain');
  tap('map-material-grass_1', true);
  expect(interaction.materialId()).toBe('grass_1');
  tap('map-tool-objects', true);
  tap('map-prefab-touch-tree', true);
  const before = model.document().objects.length;
  build().input!.pointerDown!(input);
  build().input!.pointerUp!(input);
  expect(model.document().objects).toHaveLength(before + 1);
  tap('map-more');
  tap('map-undo');
  expect(model.document().objects).toHaveLength(before);
  tap('map-redo');
  expect(model.document().objects).toHaveLength(before + 1);
  tap('map-resize-mode');
  tap('map-resize-west-shrink');
  tap('map-resize-cancel');
  tap('map-resize-cancel');
  expect(kitElement(build(), 'map-resize-edges-panel')).toBeUndefined();
});
