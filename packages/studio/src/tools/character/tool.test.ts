import { ui, UiRoot } from '@orchard/ui/studio';
import { StudioShellController } from '../../shell/controller.js';
import { kitElement, pressKit } from '../kit-test-driver.js';
import { buildCharacterCanvasTool } from './canvas.js';
import { describe, expect, it } from 'vitest';
import { CharacterStudioModel, CHARACTER_TOOL_REGISTRATION } from './model.js';
import { characterRigAssetIds, characterRigAudit } from './canvas.js';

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
  const surface = buildCharacterCanvasTool({
    controller, bounds, workspaceBounds: bounds, controlsBounds: bounds,
    route: controller.activeRoute(), invalidate: () => {},
  });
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
      const long = kitElement(surface, 'character-equipment-raven_helm_ivory')!;
      const short = kitElement(surface, 'character-equipment-helm_iron')!;
      expect(long.rect.height).toBeGreaterThan(short.rect.height);
      expect(kitElement(surface, 'character-equipment-raven_helm_bone')!.rect.y)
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
    expect(action.rect.height).toBeGreaterThanOrEqual(22);
  } finally { root.dispose(); }
});
