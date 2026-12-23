import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  bootstrapContentRows,
  buildContentRegistry,
  itemContainerContentResolver,
  moveItemStacks,
  quickMoveItemStack,
} from '@orchard/sim';
import {
  authoredFrameAction,
  hearthStashFrameRestrictions,
  legacyWorldChestFrameRestrictions,
  placeableFrameDefinition,
  placeableFrameRestrictions,
} from './frame-runtime.js';

const registry = buildContentRegistry(bootstrapContentRows()).registry;

describe('world frame resolver', () => {
  it.each([
    ['barrel', 'frame:barrel'], ['furnace', 'frame:furnace'], ['cooking_fire', 'frame:cooking'],
    ['fruit_press', 'frame:press'], ['fermentation_cask', 'frame:fermentation'],
  ])('resolves an empty-definition %s row through its authored %s object', (kind, frameId) => {
    expect(placeableFrameDefinition(registry, { kind })?.id).toBe(frameId);
  });

  it('resolves a Stage A migrated generic chest through the authored chest object', () => {
    expect(placeableFrameDefinition(registry, {
      kind: 'chest',
      definitionId: 'object:chest',
    })?.id).toBe('frame:chest');
  });

  it('resolves the same process-derived furnace restrictions as the client', () => {
    expect(placeableFrameRestrictions(registry, { kind: 'furnace' })).toEqual({
      0: { acceptedKinds: ['clay', 'copper_ore', 'glass_pane', 'gold_ore', 'iron_ore', 'sand', 'silver_ore', 'tin_ore'] },
      1: { acceptedKinds: ['coal', 'plank', 'wood'] },
      2: { readOnly: true },
    });
  });

  it.each(['wood', 'plank'])('admits and merges authored %s fuel through real frame custody', (itemKind) => {
    const containers = {
      backpack: { id: 'backpack', capacity: 1, slots: [{ itemKind, quantity: 5, lit: true }] },
      placeable: {
        id: 'placeable', capacity: 3,
        slots: [null, { itemKind, quantity: 2, lit: true }, null],
        restrictions: placeableFrameRestrictions(registry, { kind: 'furnace' }),
      },
    };
    const content = itemContainerContentResolver(registry);
    const moved = moveItemStacks(containers, {
      fromContainer: 'backpack', fromIndex: 0,
      toContainer: 'placeable', toIndex: 1, quantity: 5,
    }, content);
    expect(moved.ok).toBe(true);
    if (!moved.ok) throw new Error(moved.code);
    expect(moved.containers.backpack?.slots).toEqual([null]);
    expect(moved.containers.placeable?.slots).toEqual([null, { itemKind, quantity: 7, lit: true }, null]);
    const quick = quickMoveItemStack(containers, {
      fromContainer: 'backpack', fromIndex: 0, toContainers: ['placeable'],
    }, content);
    expect(quick).toEqual({ ...moved, outcome: 'quick_move' });
    expect(containers.placeable.slots[1]?.quantity).toBe(2);
    expect(containers.backpack.slots[0]?.quantity).toBe(5);
  });

  it.each([
    ['furnace', 'iron_ore', 0],
    ['cooking_fire', 'raw_beef', 0],
    ['fruit_press', 'apple', 0],
    ['fermentation_cask', 'must', 0],
  ])('admits authored %s inputs without relaxing its output protection', (kind, itemKind, slot) => {
    const object = registry.objects.get(`object:${kind}`);
    const capacity = object?.components.container?.slotCount;
    if (capacity === undefined) throw new Error(`missing container fixture: ${kind}`);
    const containers = {
      backpack: { id: 'backpack', capacity: 1, slots: [{ itemKind, quantity: 1, lit: true }] },
      placeable: {
        id: 'placeable', capacity, slots: Array.from({ length: capacity }, () => null),
        restrictions: placeableFrameRestrictions(registry, { kind }),
      },
    };
    const request = {
      fromContainer: 'backpack', fromIndex: 0,
      toContainer: 'placeable', toIndex: slot, quantity: 1,
    };
    const content = itemContainerContentResolver(registry);
    expect(moveItemStacks(containers, request, content).ok).toBe(true);
    expect(moveItemStacks(containers, { ...request, toIndex: capacity - 1 }, content))
      .toMatchObject({ ok: false, code: 'slot_rejects_item' });
  });

  it('enforces an authored frame deny list through the placeable restrictions the reducers load', () => {
    const rows = bootstrapContentRows().map((row) => {
      if (row.id !== 'frame:furnace') return row;
      const furnace = JSON.parse(String(row.json)) as { panes: { id: string; restriction?: Record<string, unknown> }[] };
      return { ...row, json: JSON.stringify({ ...furnace, panes: furnace.panes.map((pane) => pane.id === 'fuel'
        ? { ...pane, restriction: { ...pane.restriction, rejectedItems: ['item:plank'] } } : pane) }) };
    });
    const denied = buildContentRegistry(rows);
    expect(denied.report.errors).toEqual([]);
    const restrictions = placeableFrameRestrictions(denied.registry, { kind: 'furnace' });
    expect(restrictions[1]).toEqual({ acceptedKinds: ['coal', 'plank', 'wood'], rejectedKinds: ['plank'] });
    const content = itemContainerContentResolver(denied.registry);
    const containers = (itemKind: string) => ({
      backpack: { id: 'backpack', capacity: 1, slots: [{ itemKind, quantity: 3, lit: true }] },
      placeable: { id: 'placeable', capacity: 3, slots: [null, null, null], restrictions },
    });
    const request = { fromContainer: 'backpack', fromIndex: 0, toContainer: 'placeable', toIndex: 1, quantity: 3 };
    expect(moveItemStacks(containers('plank'), request, content)).toMatchObject({ ok: false, code: 'slot_rejects_item' });
    expect(moveItemStacks(containers('wood'), request, content).ok).toBe(true);
  });

  it('rejects nonfuel insertion while preserving extraction of existing unsupported fuel', () => {
    const containers = {
      backpack: { id: 'backpack', capacity: 1, slots: [{ itemKind: 'stone', quantity: 4, lit: true }] },
      placeable: {
        id: 'placeable', capacity: 3, slots: [null, null, null],
        restrictions: placeableFrameRestrictions(registry, { kind: 'furnace' }),
      },
    };
    const content = itemContainerContentResolver(registry);
    expect(moveItemStacks(containers, {
      fromContainer: 'backpack', fromIndex: 0,
      toContainer: 'placeable', toIndex: 1, quantity: 4,
    }, content)).toMatchObject({ ok: false, code: 'slot_rejects_item' });
    const recovered = moveItemStacks({
      backpack: { ...containers.backpack, slots: [null] },
      placeable: { ...containers.placeable, slots: [null, containers.backpack.slots[0]!, null] },
    }, {
      fromContainer: 'placeable', fromIndex: 1,
      toContainer: 'backpack', toIndex: 0, quantity: 4,
    }, content);
    expect(recovered.ok).toBe(true);
    if (!recovered.ok) throw new Error(recovered.code);
    expect(recovered.containers.backpack?.slots).toEqual(containers.backpack.slots);
    expect(recovered.containers.placeable?.slots).toEqual([null, null, null]);
  });

  it('fails open to an empty restriction record when a frame is unavailable', () => {
    expect(placeableFrameRestrictions(registry, { kind: 'sign' })).toEqual({});
  });

  it('resolves an arbitrary authored frame semantic without processor-kind branching', () => {
    const custom = {
      ...placeableFrameDefinition(registry, { kind: 'barrel' })!,
      id: 'frame:signal_bell' as const,
      title: 'SIGNAL BELL',
      buttons: [{ label: 'RING', interaction: 'ring_bell', tone: 'success' as const }],
    };
    expect(authoredFrameAction(custom, 'ring_bell')).toEqual({
      label: 'RING', interaction: 'ring_bell', tone: 'success',
    });
    expect(authoredFrameAction(custom, 'seal')).toBeNull();
  });

  it('resolves an arbitrary renamed object id without a kind compatibility table', () => {
    const definition = {
      id: 'object:signal_bell', kind: 'object', schemaVersion: 1, displayName: 'Signal Bell',
      components: { frame: { ref: 'frame:barrel' } },
    } as const;
    const custom = buildContentRegistry([
      ...bootstrapContentRows(),
      { id: definition.id, kind: definition.kind, slug: 'signal_bell', json: definition },
    ]).registry;
    expect(placeableFrameDefinition(custom, {
      kind: 'totally_renamed', definitionId: definition.id,
    })?.id).toBe('frame:barrel');
  });

  it('enforces container restrictions even when an object has no frame', () => {
    const definition = {
      id: 'object:sealed_drawer', kind: 'object', schemaVersion: 1, displayName: 'Sealed Drawer',
      components: { container: {
        slotCount: 2, access: 'private', sortAllowed: false,
        restrictions: [{ slots: [1], readOnly: true }],
      } },
    } as const;
    const custom = buildContentRegistry([
      ...bootstrapContentRows(),
      { id: definition.id, kind: definition.kind, slug: 'sealed_drawer', json: definition },
    ]).registry;
    expect(placeableFrameRestrictions(custom, {
      kind: 'renamed_drawer', definitionId: definition.id,
    })).toEqual({ 1: { readOnly: true } });
  });

  it('keeps the authority inventory snapshot on the shared frame resolver', () => {
    const authority = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
    expect(authority).toContain('placeableFrameRestrictions(contentRegistry(ctx), placeable)');
    expect(authority).not.toContain('Object.keys(SMELTING_RECIPES)');
    expect(authority).not.toContain('PRESSABLE_FRUIT_KINDS');
    expect(readFileSync(new URL('./frame-runtime.ts', import.meta.url), 'utf8'))
      .not.toContain('LEGACY_FRAME_CAPABILITIES');
  });
});

describe('BUG-046: hearth stash and legacy chest frame rules on the authority', () => {
  function withPaneRule(frameId: string, restriction: Record<string, unknown>) {
    const rows = bootstrapContentRows().map((row) => {
      if (row.id !== frameId) return row;
      const frame = JSON.parse(String(row.json)) as { panes: { id: string; restriction?: Record<string, unknown> }[] };
      return { ...row, json: JSON.stringify({ ...frame, panes: frame.panes.map((pane) => pane.id === 'contents'
        ? { ...pane, restriction: { ...pane.restriction, ...restriction } } : pane) }) };
    });
    const built = buildContentRegistry(rows);
    expect(built.report.errors).toEqual([]);
    return built.registry;
  }

  it('finds no rules on the shipped stash and chest frames, so live behaviour is unchanged', () => {
    expect(registry.frames.get('frame:hearth_stash')?.panes.some((pane) => pane.id === 'contents')).toBe(true);
    expect(registry.frames.get('frame:chest')?.panes.some((pane) => pane.id === 'contents')).toBe(true);
    expect(hearthStashFrameRestrictions(registry)).toEqual({});
    expect(legacyWorldChestFrameRestrictions(registry)).toEqual({});
    // Also true of the raw shipped pack, not only the bootstrap registry.
    const shipped = JSON.parse(readFileSync(new URL('../../../assets/content/frames.json', import.meta.url), 'utf8')) as
      { id: string; panes: { restriction?: unknown }[] }[];
    for (const id of ['frame:hearth_stash', 'frame:chest']) {
      const frame = shipped.find((candidate) => candidate.id === id);
      expect(frame, id).toBeDefined();
      expect(frame!.panes.filter((pane) => pane.restriction !== undefined), id).toEqual([]);
    }
  });

  it('resolves an authored stash deny list onto every stash slot and enforces it on insertion only', () => {
    const denied = withPaneRule('frame:hearth_stash', { rejectedItems: ['item:apple'] });
    const restrictions = hearthStashFrameRestrictions(denied);
    expect(Object.keys(restrictions).map(Number)).toEqual(Array.from({ length: 20 }, (_, slot) => slot));
    expect(restrictions[19]).toEqual({ rejectedKinds: ['apple'] });
    const content = itemContainerContentResolver(denied);
    const containers = {
      backpack: { id: 'backpack', capacity: 2, slots: [{ itemKind: 'apple', quantity: 2, lit: true }, null] },
      stash: { id: 'stash', capacity: 20, restrictions,
        slots: [{ itemKind: 'apple', quantity: 3, lit: true }, ...Array.from({ length: 19 }, () => null)] },
    };
    expect(moveItemStacks(containers, {
      fromContainer: 'backpack', fromIndex: 0, toContainer: 'stash', toIndex: 0, quantity: 2,
    }, content)).toMatchObject({ ok: false, code: 'slot_rejects_item' });
    expect(quickMoveItemStack(containers, { fromContainer: 'backpack', fromIndex: 0, toContainers: ['stash'] }, content).ok)
      .toBe(false);
    const out = moveItemStacks(containers, {
      fromContainer: 'stash', fromIndex: 0, toContainer: 'backpack', toIndex: 1, quantity: 3,
    }, content);
    expect(out.ok).toBe(true);
  });

  function withFrame(source: typeof registry, id: string, patch: Record<string, unknown>) {
    const frames = new Map(source.frames);
    frames.set(id, { ...source.frames.get(id)!, ...patch });
    return { ...source, frames };
  }

  it('ignores a stash frame the client would not present: retired or off the entity surface', () => {
    const denied = withPaneRule('frame:hearth_stash', { rejectedItems: ['item:apple'] });
    expect(hearthStashFrameRestrictions(denied)).not.toEqual({});
    expect(hearthStashFrameRestrictions(withFrame(denied, 'frame:hearth_stash', { retired: true }))).toEqual({});
    expect(hearthStashFrameRestrictions(withFrame(denied, 'frame:hearth_stash', {
      presentation: { surface: 'inventory' },
    }))).toEqual({});
  });

  it('ignores a legacy chest frame the client would not present, and a retired chest object', () => {
    const denied = withPaneRule('frame:chest', { rejectedItems: ['item:apple'] });
    expect(legacyWorldChestFrameRestrictions(withFrame(denied, 'frame:chest', { retired: true }))).toEqual({});
    expect(legacyWorldChestFrameRestrictions(withFrame(denied, 'frame:chest', {
      presentation: { surface: 'inventory' },
    }))).toEqual({});
    const objects = new Map(denied.objects);
    objects.set('object:chest', { ...denied.objects.get('object:chest')!, retired: true });
    expect(legacyWorldChestFrameRestrictions({ ...denied, objects })).toEqual({});
    // Only the legacy path is narrowed: generic placeables keep resolving as before.
    expect(placeableFrameRestrictions(withFrame(denied, 'frame:chest', { retired: true }), {
      kind: 'chest', definitionId: 'object:chest',
    })[0]).toEqual({ rejectedKinds: ['apple'] });
  });

  it('keeps the chest object\'s own container rules on the legacy chest when the frame is not presented', () => {
    const base = withPaneRule('frame:chest', { rejectedItems: ['item:apple'] });
    const chest = base.objects.get('object:chest')!;
    const objects = new Map(base.objects);
    objects.set('object:chest', { ...chest, components: { ...chest.components, container: {
      ...chest.components.container!, restrictions: [{ slots: [2], readOnly: true }],
    } } });
    const custom = { ...base, objects };
    expect(legacyWorldChestFrameRestrictions(custom)[2]).toEqual({ rejectedKinds: ['apple'], readOnly: true });
    expect(legacyWorldChestFrameRestrictions(withFrame(custom, 'frame:chest', { retired: true })))
      .toEqual({ 2: { readOnly: true } });
  });

  it('applies authored generic-chest rules to the legacy world_chest container', () => {
    const denied = withPaneRule('frame:chest', { rejectedItems: ['item:apple'] });
    const restrictions = legacyWorldChestFrameRestrictions(denied);
    expect(Object.keys(restrictions)).toHaveLength(16);
    expect(restrictions[0]).toEqual({ rejectedKinds: ['apple'] });
    expect(restrictions).toEqual(placeableFrameRestrictions(denied, { kind: 'chest', definitionId: 'object:chest' }));
  });

  it('keeps the stash and legacy chest menu snapshots on the shared frame resolvers', () => {
    const authority = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
    expect(authority).toContain('hearthStashFrameRestrictions(registry)');
    expect(authority).toContain('legacyWorldChestFrameRestrictions(contentRegistry(ctx))');
  });
});

describe('Uncapped Storage step 3: a pane bound to the whole container', () => {
  function barrelBoundToAll() {
    const rows = bootstrapContentRows().map((row) => {
      if (row.id !== 'frame:barrel') return row;
      const frame = JSON.parse(String(row.json)) as { panes: { bind: Record<string, unknown> }[] };
      return { ...row, json: JSON.stringify({ ...frame, panes: frame.panes.map((pane) => pane.bind.entitySlots === undefined ? pane
        : { ...pane, bind: { entitySlots: 'all' } }) }) };
    });
    const built = buildContentRegistry(rows);
    expect(built.report.errors).toEqual([]);
    return built.registry;
  }

  it('gives a barrel bound with entitySlots: all the same rules on every slot of its container as its list does', () => {
    const listed = placeableFrameRestrictions(registry, { kind: 'barrel' });
    const all = placeableFrameRestrictions(barrelBoundToAll(), { kind: 'barrel' });
    expect(Object.keys(listed)).toHaveLength(8);
    expect(all).toEqual(listed);
    expect(all[0]?.acceptedKinds).toContain('carrot');
  });

  it('sizes a legacy world chest by its fixed storage, not the chest object', () => {
    const rows = bootstrapContentRows().map((row) => {
      if (row.id === 'object:chest') {
        const chest = JSON.parse(String(row.json)) as { components: { container: Record<string, unknown> } };
        return { ...row, json: JSON.stringify({ ...chest, components: { ...chest.components, container: { ...chest.components.container, slotCount: 40 } } }) };
      }
      if (row.id !== 'frame:chest') return row;
      const frame = JSON.parse(String(row.json)) as { panes: { bind: Record<string, unknown> }[] };
      return { ...row, json: JSON.stringify({ ...frame, panes: frame.panes.map((pane) => pane.bind.entitySlots === undefined ? pane
        : { ...pane, bind: { entitySlots: 'all' }, restriction: { acceptedItems: ['item:apple'] } }) }) };
    });
    const built = buildContentRegistry(rows);
    expect(built.report.errors).toEqual([]);
    expect(Object.keys(legacyWorldChestFrameRestrictions(built.registry))).toHaveLength(16);
    expect(Object.keys(placeableFrameRestrictions(built.registry, { kind: 'chest', definitionId: 'object:chest' }))).toHaveLength(40);
  });
});
