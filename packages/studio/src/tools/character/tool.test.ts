import { ui, uiFixed, UiRoot, type UiElement } from '@orchard/ui/studio';
import { StudioShellController } from '../../shell/controller.js';
import { studioWorkspaceToolbar } from '../../shell/workspace-controls.js';
import { kitElement, pressKit } from '../kit-test-driver.js';
import { buildCharacterCanvasTool } from './canvas.js';
import { describe, expect, it } from 'vitest';
import { CharacterStudioModel, CHARACTER_TOOL_REGISTRATION } from './model.js';
import { characterRigAssetIds, characterRigAudit } from './canvas.js';

function swipeDrawerDown(root: UiRoot, container: UiElement, swipes = 16): void {
  const x = container.rect.x + Math.floor(container.rect.width / 2);
  const startY = container.rect.y + Math.max(16, container.rect.height - 8);
  const endY = container.rect.y + 8;
  for (let i = 0; i < swipes; i++) {
    const touch = { pointerId: 1, button: 0, pointerType: 'touch' as const };
    root.pointer({ ...touch, type: 'down', point: { x, y: startY } });
    root.pointer({ ...touch, type: 'move', point: { x, y: endY } });
    root.pointer({ ...touch, type: 'up', point: { x, y: endY } });
    root.arrange();
  }
}

function expectButtonLabelFits(element: UiElement): void {
  const label = String(element.props['label'] ?? element.label);
  const labelWidth = label.length * 6 - 1;
  expect(element.rect.width, `${element.id} (${label})`).toBeGreaterThanOrEqual(labelWidth + 12);
}

describe('Character Studio tool', () => {
  it('registers, selects actions, and equips each semantic rig slot', () => {
    const model = new CharacterStudioModel();
    model.selectAction('ranged_weapon'); model.face('left');
    model.equip('helm_heavy'); model.equip('chest_gold'); model.equip('legs_bronze');
    expect(model.snapshot()).toMatchObject({ action: 'ranged_weapon', facing: 'left', equipment: {
      head: 'helm_heavy', body: 'chest_gold', legs: 'legs_bronze',
    } });
    expect(CHARACTER_TOOL_REGISTRATION.routes).toEqual(['/author/character']);
  });

  it('resolves every required core, appearance, wearable, and tool rig asset id', () => {
    expect(characterRigAudit()).toEqual([]);
    expect(characterRigAssetIds().length).toBeGreaterThan(60);
    expect(characterRigAssetIds()).toContain('action_cf_base');
    expect(characterRigAssetIds()).toContain('wearable_cf_plate_chest');
    expect(characterRigAssetIds()).toContain('tool_cf_wooden_bow_action');
  });
});

it('swaps two outfits without changing the preview action', () => {
  const controller = new StudioShellController(async () => { throw Error('offline'); });
  controller.navigate('/author/character');
  const bounds = { x: 0, y: 0, width: 280, height: 520 };
  const render = () => buildCharacterCanvasTool({
    controller, bounds, workspaceBounds: bounds, controlsBounds: bounds,
    route: controller.activeRoute(), invalidate: () => {},
  });
  const press = (id: string) => pressKit(render(), 'character-' + id);
  const head = () => kitElement(render(), 'character-loadout-head')!.label;
  const original = head();
  press('remember');
  expect(kitElement(render(), 'character-swap')!.disabled).toBe(true);
  press('equipment-helm_gold');
  expect(head()).toBe('Gold Helm');
  press('swap');
  expect(head()).toBe(original);
  press('swap');
  expect(head()).toBe('Gold Helm');
});

it.each([
  ['inspector', 'swap'],
  ['controls', 'scale'],
] as const)('scrolls the %s drawer to reach %s on a short phone', (side, target) => {
  const controller = new StudioShellController(async () => { throw Error('offline'); });
  controller.navigate('/author/character');
  const bounds = { x: 0, y: 0, width: 667, height: 270 };
  const render = () => buildCharacterCanvasTool({
    controller, bounds, workspaceBounds: bounds, controlsBounds: bounds,
    route: controller.activeRoute(), invalidate: () => {},
  });
  let surface = render();
  if (side === 'inspector') {
    // Select the body slot so the wider 143px drawer still exercises multi-line equipment wrapping.
    pressKit(surface, 'character-loadout-body');
    surface = render();
  }
  const root = new UiRoot({ scale: 2 });
  root.tree.setProps({ touchScroll: true });
  root.resize(bounds.width, bounds.height);
  root.mount(ui.workbench({
    navigation: [], workspace: surface.kit!.workspace!,
    [side]: { surface: 'parchment_plain', title: side === 'controls' ? '' : 'Inspector', fill: true, content: surface.kit![side]! },
  }));
  try {
    root.arrange();
    if (side === 'inspector') {
      const long = kitElement(surface, 'character-equipment-raven_chest_crimson')!;
      const short = kitElement(surface, 'character-equipment-chest_iron')!;
      expect(long.rect.height).toBeGreaterThanOrEqual(short.rect.height);
      expect(kitElement(surface, 'character-equipment-raven_chest_violet')!.rect.y)
        .toBeGreaterThanOrEqual(long.rect.y + long.rect.height);
    }
    const action = kitElement(surface, 'character-' + target)!;
    const x = action.rect.x + action.rect.width / 2;
    expect(action.clip.height).toBeLessThan(action.rect.height);
    for (let i = 0; i < 16; i++) {
      const touch = { pointerId: 1, button: 0, pointerType: 'touch' as const };
      root.pointer({ ...touch, type: 'down', point: { x, y: 103 } });
      root.pointer({ ...touch, type: 'move', point: { x, y: 38 } });
      root.pointer({ ...touch, type: 'up', point: { x, y: 38 } });
      root.arrange();
    }
    expect(action.clip).toEqual(action.rect);
    expect(action.rect.height).toBeGreaterThanOrEqual(18);
  } finally { root.dispose(); }
});

it.each([
  { label: 'compact portrait', width: 320, height: 568, controlsNeedScroll: false },
  { label: 'compact landscape', width: 568, height: 320, controlsNeedScroll: true },
])('keeps all Character Studio controls readable and reachable on $label ($width×$height)', ({ width, height, controlsNeedScroll }) => {
  const controller = new StudioShellController(async () => { throw Error('offline'); });
  controller.navigate('/author/character');
  const bounds = { x: 0, y: 0, width, height };
  const render = () => buildCharacterCanvasTool({
    controller, bounds, workspaceBounds: bounds, controlsBounds: bounds,
    route: controller.activeRoute(), invalidate: () => {},
  });
  const mountView = (view: 'controls' | 'inspector', surface = render()) => {
    const root = new UiRoot({ scale: 2 });
    root.tree.setProps({ touchScroll: true });
    root.resize(width, height);
    const toolbar = studioWorkspaceToolbar({
      compact: true, operations: false, title: 'Character Studio', readOnly: false,
      view, onView: () => {}, onCommands: () => {}, splitOpen: false,
      onSplit: () => {}, onSave: () => {}, onRestore: () => {}, onReset: () => {},
    });
    root.mount(ui.flex({ width: 'grow', height: 'grow' }, [
      toolbar,
      ui.workbench({
        navigation: [],
        workspace: surface.kit!.workspace!,
        minWorkspaceWidth: uiFixed(160),
        activeDrawer: view,
        controls: { title: '', surface: 'parchment_plain', fill: true, visible: view === 'controls', width: uiFixed(135), content: surface.kit!.controls! },
        inspector: { title: '', surface: 'parchment_plain', fill: true, visible: view === 'inspector', width: uiFixed(143), content: surface.kit!.inspector! },
      }),
    ]));
    root.arrange();
    return { root, surface };
  };

  // Controls drawer: facing buttons, Animate, Action, and Preview size.
  const controlsMount = mountView('controls');
  try {
    const actionSelect = kitElement(controlsMount.surface, 'character-action')!;
    const animate = kitElement(controlsMount.surface, 'character-playing')!;
    expect(actionSelect.clip).toEqual(actionSelect.rect);
    expect(animate.rect.height).toBeGreaterThanOrEqual(18);
    for (const facing of ['down', 'left', 'up', 'right']) {
      const button = kitElement(controlsMount.surface, `character-facing-${facing}`)!;
      expectButtonLabelFits(button);
      expect(button.rect.height).toBeGreaterThanOrEqual(18);
    }
    const scale = kitElement(controlsMount.surface, 'character-scale')!;
    if (controlsNeedScroll) {
      expect(scale.clip.height).toBeLessThan(scale.rect.height);
      swipeDrawerDown(controlsMount.root, controlsMount.surface.kit!.controls!, 8);
    }
    expect(scale.clip).toEqual(scale.rect);
    expect(scale.rect.height).toBeGreaterThanOrEqual(18);
  } finally { controlsMount.root.dispose(); }

  // Inspector drawer: wrapping equipment items plus Save/Update/Swap outfit actions.
  const inspectorMount = mountView('inspector');
  try {
    const slotSelect = kitElement(inspectorMount.surface, 'character-slot')!;
    expect(slotSelect.clip).toEqual(slotSelect.rect);
    if (width <= 320) {
      const long = kitElement(inspectorMount.surface, 'character-equipment-raven_helm_ivory')!;
      const short = kitElement(inspectorMount.surface, 'character-equipment-helm_iron')!;
      expect(long.rect.height).toBeGreaterThanOrEqual(short.rect.height);
      expect(kitElement(inspectorMount.surface, 'character-equipment-raven_helm_bone')!.rect.y)
        .toBeGreaterThanOrEqual(long.rect.y + long.rect.height);
    }
    const remember = kitElement(inspectorMount.surface, 'character-remember')!;
    const swap = kitElement(inspectorMount.surface, 'character-swap')!;
    expect(swap.clip.height).toBeLessThan(swap.rect.height);
    swipeDrawerDown(inspectorMount.root, inspectorMount.surface.kit!.inspector!, 20);
    for (const action of [remember, swap]) {
      expect(action.clip).toEqual(action.rect);
      expect(action.rect.height).toBeGreaterThanOrEqual(18);
      expectButtonLabelFits(action);
    }
  } finally { inspectorMount.root.dispose(); }

  // Saved-outfit state keeps the updated action label untruncated on narrow portrait phones too.
  pressKit(render(), 'character-remember');
  const savedMount = mountView('inspector');
  try {
    swipeDrawerDown(savedMount.root, savedMount.surface.kit!.inspector!, 20);
    const updatedRemember = kitElement(savedMount.surface, 'character-remember')!;
    expect(updatedRemember.clip).toEqual(updatedRemember.rect);
    expectButtonLabelFits(updatedRemember);
  } finally { savedMount.root.dispose(); }
});
