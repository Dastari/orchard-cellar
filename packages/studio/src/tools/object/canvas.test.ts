import { describe, expect, it, vi } from 'vitest';
import { UiRoot, ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import { StudioShellController } from '../../shell/controller.js';
import type { StudioCanvasToolContext } from '../../shell/canvas-tool.js';
import { kitElement, pressKit, chooseKit } from '../kit-test-driver.js';
import type { AssetPaletteItem } from './asset-palette.js';
import { buildObjectCanvasTool } from './canvas.js';

const CONTROLS = Object.freeze({ x: 10, y: 20, width: 206, height: 620 });
const WORKSPACE = Object.freeze({ x: 300, y: 20, width: 820, height: 620 });
const INSPECTOR = Object.freeze({ x: 1140, y: 20, width: 260, height: 620 });

function createContext(inspectorBounds: StudioCanvasToolContext['inspectorBounds'] = INSPECTOR): StudioCanvasToolContext {
  const controller = new StudioShellController(async () => { throw new Error('unused'); }, null);
  expect(controller.navigate('/build/object')).toBe(true);
  return {
    controlsBounds: CONTROLS,
    workspaceBounds: WORKSPACE,
    inspectorBounds,
    bounds: WORKSPACE,
    route: controller.activeRoute(),
    controller,
    invalidate: vi.fn(),
  };
}

function seedBarnAndStamp(toolContext: StudioCanvasToolContext, count = 1) {
  buildObjectCanvasTool(toolContext);
  const state = toolContext.controller.toolState<{
    palette: readonly AssetPaletteItem[];
    selectedAsset: string | null;
  }>('object-canvas', () => { throw new Error('missing object state'); });
  state.palette = [{
    key: 'barn',
    assetId: 1,
    assetName: 'building_cf_barn',
    category: 'buildings',
    tags: [],
    layer: 'object',
    footprint: [4, 4],
    blocksMovement: true,
    builderAvailable: true,
    visual: { kind: 'state', name: 'default', frameIndex: 0 },
    frame: { x: 0, y: 0, width: 64, height: 64, durationTicks: 1 },
    animated: false,
  }];
  state.selectedAsset = 'barn';
  let surface = buildObjectCanvasTool(toolContext);
  for (let i = 0; i < count; i++) {
    pressKit(surface, 'object-prefab-stamp');
    surface = buildObjectCanvasTool(toolContext);
  }
  return surface;
}

/** Mounts an inspector inside the exact workbench drawer shell used by StudioApp. */
function mountInspectorInWorkbench(inspector: UiElement, logicalWidth: number, logicalHeight: number) {
  const root = new UiRoot({ scale: 1 });
  root.resize(logicalWidth, logicalHeight);
  const slot = ui.flex({ width: 'grow', height: 'grow' }, [inspector]);
  const workbench = ui.workbench({
    navigation: [{ id: 'object', label: 'Object Studio', icon: { fantasy: 'wrench' }, selected: true, onPress: () => {} }],
    workspace: ui.flex({ width: 'grow', height: 'grow' }),
    minWorkspaceWidth: uiFixed(160),
    activeDrawer: 'inspector',
    inspector: { title: 'Inspector', surface: 'parchment_plain', fill: false, visible: true, width: uiFixed(143), content: slot },
  });
  // Reserve 64 logical px for the compact Studio toolbar (matches 320x568 & 568x320).
  const frame = ui.flex({ width: 'grow', height: 'grow' }, [
    ui.flex({ width: 'grow', height: uiFixed(64), shrink: 0 }),
    workbench,
  ]);
  root.mount(frame);
  root.arrange();
  return { root, workbench };
}

describe('Object Studio inspector responsive layout', () => {
  it('renders crisp icon actions and an inverted-T D-pad at 320x568 portrait without truncation', () => {
    const toolContext = createContext();
    let surface = seedBarnAndStamp(toolContext);
    const { root } = mountInspectorInWorkbench(surface.kit!.inspector!, 160, 284);

    try {
      const ids = [
        ['object-prefab-undo', 'Undo'],
        ['object-prefab-redo', 'Redo'],
        ['object-prefab-up', 'Move up'],
        ['object-prefab-left', 'Move left'],
        ['object-prefab-down', 'Move down'],
        ['object-prefab-right', 'Move right'],
        ['object-prefab-rotate', 'Rotate'],
        ['object-prefab-flip', 'Flip'],
      ] as const;

      for (const [id, accessibleLabel] of ids) {
        const button = kitElement(surface, id)!;
        expect(button, id).toBeDefined();
        expect(button.label, id).toBe(accessibleLabel);
        expect(button.props['label'], id).toBe('');
        expect(button.children.some(child => child.kind === 'icon'), id).toBe(true);
        expect(button.rect.width, id).toBe(24);
        expect(button.rect.height, id).toBe(24);
        expect(button.clip, id).toEqual(button.rect);
      }

      const undo = kitElement(surface, 'object-prefab-undo')!;
      const redo = kitElement(surface, 'object-prefab-redo')!;
      expect(undo.rect.y).toBe(redo.rect.y);
      expect(redo.rect.x).toBeGreaterThanOrEqual(undo.rect.x + undo.rect.width);

      const up = kitElement(surface, 'object-prefab-up')!;
      const left = kitElement(surface, 'object-prefab-left')!;
      const down = kitElement(surface, 'object-prefab-down')!;
      const right = kitElement(surface, 'object-prefab-right')!;
      expect(up.rect.x).toBe(down.rect.x);
      expect(up.rect.y + up.rect.height).toBe(down.rect.y);
      expect(left.rect.y).toBe(down.rect.y);
      expect(right.rect.y).toBe(down.rect.y);
      expect(left.rect.x + left.rect.width).toBe(down.rect.x);
      expect(down.rect.x + down.rect.width).toBe(right.rect.x);

      const rotate = kitElement(surface, 'object-prefab-rotate')!;
      const flip = kitElement(surface, 'object-prefab-flip')!;
      expect(rotate.rect.y).toBe(flip.rect.y);
      expect(flip.rect.x).toBeGreaterThanOrEqual(rotate.rect.x + rotate.rect.width);
      expect(rotate.rect.y).toBeGreaterThanOrEqual(down.rect.y + down.rect.height);
    } finally {
      root.dispose();
    }

    // Verify icon actions still trigger rotate, flip, undo and redo.
    surface = buildObjectCanvasTool(toolContext);
    pressKit(surface, 'object-prefab-rotate');
    pressKit(surface, 'object-prefab-flip');
    surface = buildObjectCanvasTool(toolContext);
    expect(kitElement(surface, 'object-prefab-undo')?.disabled).toBe(false);
    pressKit(surface, 'object-prefab-undo');
    surface = buildObjectCanvasTool(toolContext);
    expect(kitElement(surface, 'object-prefab-redo')?.disabled).toBe(false);
  });

  it('prevents vertical row collapse and keeps all actions scrollable in 568x320 landscape', () => {
    const toolContext = createContext(Object.freeze({ x: 290, y: 216, width: 254, height: 80 }));
    const surface = seedBarnAndStamp(toolContext);
    const { root } = mountInspectorInWorkbench(surface.kit!.inspector!, 284, 160);

    try {
      const undo = kitElement(surface, 'object-prefab-undo')!;
      const multi = kitElement(surface, 'object-prefab-multi')!;
      const up = kitElement(surface, 'object-prefab-up')!;
      const down = kitElement(surface, 'object-prefab-down')!;
      const rotate = kitElement(surface, 'object-prefab-rotate')!;
      const flip = kitElement(surface, 'object-prefab-flip')!;

      const rows = [undo, multi, up, down, rotate];
      for (const el of rows) {
        expect(el.rect.height, el.id).toBeGreaterThanOrEqual(18); expect(el.rect.height, el.id).toBeLessThanOrEqual(24);
      }
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i]!.rect.y, `${rows[i]!.id} below ${rows[i - 1]!.id}`)
          .toBeGreaterThanOrEqual(rows[i - 1]!.rect.y + rows[i - 1]!.rect.height);
      }
      expect(rotate.rect.y).toBe(flip.rect.y);

      // Verify scrolling reaches Rotate and Flip at full 24px height in landscape.
      const outerScroll = root.entries().find(({ element }) => element.kind === 'scroll-area' && element.parent?.id === 'workbench.inspector.content')?.element;
      const innerScroll = kitElement(surface, 'object-prefab-inspector-scroll');
      expect(outerScroll).toBeDefined();
      expect(innerScroll).toBeDefined();
      expect(innerScroll!.scroll.maxY).toBeGreaterThan(0);
      outerScroll!.scroll.y = outerScroll!.scroll.maxY;
      innerScroll!.scroll.y = innerScroll!.scroll.maxY;
      outerScroll!.invalidate(true);
      innerScroll!.invalidate(true);
      root.arrange();
      expect(rotate.clip.height).toBe(24);
      expect(flip.clip.height).toBe(24);
    } finally {
      root.dispose();
    }
  });

  it('uses compact labels for multi-selection and behaviour inspector at 320x568', () => {
    const toolContext = createContext();
    let surface = seedBarnAndStamp(toolContext, 2);
    pressKit(surface, 'object-prefab-multi');
    surface = buildObjectCanvasTool(toolContext);
    pressKit(surface, 'object-prefab-tabs:tab:pieces');
    surface = buildObjectCanvasTool(toolContext);
    pressKit(surface, 'object-prefab-select-piece-1');
    surface = buildObjectCanvasTool(toolContext);

    expect(kitElement(surface, 'object-prefab-group')?.props['label']).toBe('Group');
    expect(kitElement(surface, 'object-prefab-clear')?.props['label']).toBe('Clear');

    chooseKit(surface, 'object-mode', 'Behaviour');
    surface = buildObjectCanvasTool(toolContext);
    expect(kitElement(surface, 'object-behaviour-remove')?.props['label']).toBe('Remove');
  });
});

it('keeps Place asset and the library visible together on a 320 × 568 phone', () => {
  const surface = seedBarnAndStamp(createContext());
  const root = new UiRoot({ scale: 1 });
  root.resize(90, 196);
  root.mount(surface.kit!.controls!);
  root.arrange();
  const placement = kitElement(surface, 'object-prefab-stamp')!;
  const library = kitElement(surface, 'object-assets')!;
  expect(placement.clip.height).toBe(placement.rect.height);
  expect(placement.clip.width).toBe(placement.rect.width);
  expect(library.clip.height).toBeGreaterThanOrEqual(48);
  expect(library.rect.y + library.rect.height).toBeLessThanOrEqual(placement.rect.y);
  expect(kitElement(surface, 'object-asset-query')!.clip.height).toBeGreaterThanOrEqual(18);
});
