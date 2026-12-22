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
    // Buttons are compact; the room a finger may miss them by makes up the rest of 44.
    expect(Math.min(w, h), id).toBeGreaterThanOrEqual(18); expect(root.input.touchReach * root.scale).toBeGreaterThanOrEqual(44);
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
  tap('map-select');
  expect(interaction.editingTool()).toBe('objects');
  tap('map-prefab-touch-tree', true);
  const before = model.document().objects.length;
  build().input!.pointerDown!(input);
  build().input!.pointerUp!(input);
  expect(model.document().objects).toHaveLength(before + 1);
  const placed = model.document();
  tap('map-pan');
  tap('map-select');
  expect(interaction.snapshot().selectedPrefabId).toBeNull();
  build().input!.pointerDown!(input);
  build().input!.pointerUp!(input);
  expect(model.document()).toBe(placed);
  expect(model.selection().kind).toBe('entity');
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

it.each([200, 262])('nudges a prop in a %ipx inspector without dragging it or opening a keyboard', async width => {
  const controller = new StudioShellController(async () => { throw new Error('unused'); }, null);
  controller.navigate('/build/map/terrain-lab');
  const bounds = { x: 0, y: 0, width, height: 800 };
  const build = () => buildMapCanvasTool({ controller, route: controller.activeRoute(),
    workspaceBounds: bounds, bounds, controlsBounds: bounds, inspectorBounds: bounds, invalidate: vi.fn() });
  build();
  const { model, interaction } = controller.toolState<{ interaction: MapEditorController; model: MapEditorModel }>(
    'map-canvas:terrain-lab', () => { throw new Error('missing map'); });
  const prefab = { ...createMapPrefabDocument({ id: 'touch-tree', title: 'Tree', width: 1, height: 1 }),
    pivot: { tileX: 0, tileY: 0 }, cells: [{ id: 'cell', tileX: 0, tileY: 0, elevation: 0, collisionMask: 0xffff }] };
  model.embedPrefab(prefab);
  for (const x of [0, 2]) model.placeObject({ id: `tree-${x}`, prefabId: prefab.id, prefabRevision: prefab.revision,
    tileX: x, tileY: 3, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true });
  model.selectObject('tree-0');
  const adjust = async (id: string, swipe = false) => {
    await vi.waitFor(() => expect(kitElement(build(), `map-property-${id}`)).toBeDefined(), { interval: 5 });
    const surface = build();
    const root = new UiRoot({ scale: 2 });
    root.tree.setProps({ touchScroll: true });
    root.resize(width, bounds.height);
    root.mount(surface.kit!.inspector!);
    root.arrange();
    const target = kitElement(surface, `map-property-${id}`)!;
    const area = kitElement(surface, 'map-selection-scroll')!;
    const touch = (type: 'down' | 'move' | 'up', x: number, y: number) => root.pointer({
      type, point: { x, y }, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
    });
    for (let i = 0; i < 8 && target.clip.height < target.rect.height; i++) {
      const x = area.rect.x + 2, y = area.rect.y + area.rect.height / 2;
      const dy = target.rect.y > y ? -32 : 32;
      touch('down', x, y);
      touch('move', x, y + dy);
      touch('up', x, y + dy);
      root.arrange();
    }
    expect(target.clip).toEqual(target.rect);
    const { x, y, width: w, height: h } = target.rect;
    expect(Math.min(w, h)).toBeGreaterThanOrEqual(18); expect(root.input.touchReach * root.scale).toBeGreaterThanOrEqual(44);
    touch('down', x + w / 2, y + h / 2);
    if (swipe) touch('move', x + w / 2, y + h / 2 - 28);
    touch('up', x + w / 2, y + h / 2 - (swipe ? 28 : 0));
    root.dispose();
  };
  const before = model.document();
  await adjust('x-decrease'); // Already on the western edge.
  expect(model.document()).toBe(before);
  await adjust('x-increase');
  const moved = model.document();
  expect(moved.objects.find(o => o.id === 'tree-0')?.tileX).toBe(1);
  await adjust('x-increase'); // Occupied by the other tree.
  expect(model.document()).toBe(moved);
  await adjust('height-decrease');
  expect(model.document().objects.find(o => o.id === 'tree-0')?.elevation).toBe(-1);
  interaction.undo();
  expect(model.document()).toBe(moved);
  await adjust('x-decrease', true);
  expect(model.document()).toBe(moved);
  interaction.dispose();
  model.dispose();
});
