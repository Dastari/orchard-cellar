import { itemDefinition } from '@orchard/sim/item-containers';
import { sentenceCase } from '../../wording.js';
import { uiTiming, timingFuelLabel, timingLabels } from './timing.js';
import { uiGlyphButton, uiWindow } from './window.js';
import { uiStationLayout, uiStationMachine, uiStationSlot, type UiStationMood } from './station.js';
import type { ContentRegistry, TimingProjection, FrameContentDefinition, FrameRestrictionRegistry } from '@orchard/sim';
import { HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { frameDefaultEntityCapacity, frameSlotAuthorityRestriction, resolveFramePaneSlots, type FrameContainerAliases, type FrameContainerCapacities, type ResolvedFrameSlotBinding } from '../../content-frame.js';
import type { UiInventoryController } from '../runtime/inventory.js';
import type { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { uiFrame } from './frame.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiText } from './text.js';
import { uiButton } from './button.js';
import { uiMeter } from './meter.js';
import { uiInventoryGrid, uiItemImage, uiPaperDoll, type UiInventoryCell, type UiSlotOptions, type UiSlotStatus } from './inventory.js';
import { uiSlotRulesFromRestriction } from './slot-rules.js';
import { uiInventoryPanel, uiPlayerHotbar, uiPlayerInventoryPane, type UiInventoryControls } from './inventory-panel.js';
import type { UiTone } from '../tokens.js';
export interface UiContentFrameOptions {
  readonly definition: FrameContentDefinition; readonly aliases: FrameContainerAliases;
  /** The open entity's container size, for panes bound to `entitySlots: all` (they scroll through all of it). */
  readonly capacities?: FrameContainerCapacities;
  readonly registry: Pick<FrameRestrictionRegistry, 'items' | 'processes'>; readonly controller?: UiInventoryController;
  readonly artwork?: UiSlotOptions['artwork']; readonly state?: Readonly<Record<string, boolean | number | string>>; readonly progress?: number | (() => number);
  readonly timing?: TimingProjection;
  readonly iconAnimation?: UiSlotOptions['iconAnimation']; readonly contentRegistry?: () => ContentRegistry | undefined;
  readonly inventoryControls?: Readonly<Record<string, UiInventoryControls>>;
  readonly status?: { readonly label: string; readonly progress?: number | (() => number); readonly tone?: UiTone };
  readonly renderPane?: (pane: FrameContentDefinition['panes'][number]) => UiElement | undefined;
  readonly onInvoke?: (interaction: string) => void; readonly onClose?: () => void; readonly onPaneSelect?: (id: string) => void;
  readonly layout?: UiStyle;
  /** Wearer preview for paper-doll panes. */
  readonly portrait?: UiElement;
  /** The selected hotbar slot, painted on the window's footer hotbar like the HUD's (-1 or omitted: none). */
  readonly slotActions?: UiElement;
  readonly hotbarSelected?: () => number;
  /** A footer hotbar slot's cooldown, and what is missing to use it (spells). */
  readonly hotbarStatus?: (index: number) => UiSlotStatus | null;
  /** One more section beside the panes: the known spells, to take one from. */
  readonly section?: UiElement;
}
export interface UiContentFrameElement extends UiElement {
  /** Refresh authored state without replacing inventory controls or their editors. */
  updateTiming(timing: TimingProjection): void;
  updateState(state: NonNullable<UiContentFrameOptions['state']>): void;
}
/** Empty station slots show a flat silhouette of an item they take or make (owner decision 2026-09-27, render 03 A),
 * keyed by authored frame id and pane id, one item per slot in pane order (the last repeats). Presentation only:
 * what a slot accepts still comes from its restriction.
 * STOPGAP (S1, PR #219): placeholders belong in the frame content as an authored pane field, so Studio frames get
 * them too. That is a follow-up content-schema change (wiki Roadmap/Item Slot Component); this map then goes. */
export const UI_STATION_PLACEHOLDERS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  'frame:furnace': { input: ['iron_ore'], fuel: ['wood'], output: ['iron_bar'] },
  'frame:cooking': { input: ['raw_beef'], output: ['cooked_beef'] },
  'frame:press': { input: ['apple'], output: ['must', 'pomace'] },
  'frame:fermentation': { input: ['must'], output: ['bottles'] },
};
/** The rules the authority applies to a pane's slots, and nothing it does not: entity panes carry their resolved
 * frame restriction (the server's `frameRestrictions`, so a take-only output is `readOnly`), the equipment paper
 * doll carries the equipment slot rules, and other self panes carry none (the server ignores their restrictions). */
function framePaneSlotRules(pane: FrameContentDefinition['panes'][number], binding: ResolvedFrameSlotBinding): UiInventoryCell['rules'] {
  return uiSlotRulesFromRestriction(frameSlotAuthorityRestriction(pane, binding));
}
/** A frame pane's slot cells, with the rules and placeholders the slots paint and check (S1). */
export function uiFramePaneCells(definition: Pick<FrameContentDefinition, 'id'>, pane: FrameContentDefinition['panes'][number], bindings: readonly ResolvedFrameSlotBinding[]): UiInventoryCell[] {
  const placeholders = UI_STATION_PLACEHOLDERS[definition.id]?.[pane.id];
  return bindings.map((binding, slot) => {
    const rules = framePaneSlotRules(pane, binding), item = placeholders?.[Math.min(slot, placeholders.length - 1)];
    return { id: String(binding.index), index: binding.index, ...(rules ? { rules } : {}), ...(item ? { placeholder: { item } } : {}) };
  });
}
/** Frame definitions remain presentation data; the host retains write authority. The game renders the
 * approved designed layouts (station, storage, pack); the frame designer keeps the per-pane preview. */
/** The open entity's size, or the frame's default (see frameDefaultEntityCapacity) for a preview. */
function frameCapacities(options: Pick<UiContentFrameOptions, 'capacities' | 'definition' | 'registry'>) {
  return { entity: options.capacities?.entity ?? frameDefaultEntityCapacity(options.definition, options.registry),
    ...(options.capacities?.backpack === undefined ? {} : { backpack: options.capacities.backpack }) };
}
export function uiContentFrame(options: UiContentFrameOptions): UiContentFrameElement {
  return options.onPaneSelect ? uiPaneContentFrame(options) : uiDesignedContentFrame(options);
}
/** Per-pane preview used by the frame designer: every pane is a selectable, labelled block. */
function uiPaneContentFrame(options: UiContentFrameOptions): UiContentFrameElement {
  let state = options.state ?? {};
  const refresh: (() => void)[] = [];
  const timers: ReturnType<typeof uiTiming>[] = [];
  const definition = options.definition, shown = (value?: { readonly state: string; readonly equals: boolean | number | string }) => !value || state[value.state] === value.equals;
  const panes = definition.panes.map(pane => {
    const bindings = resolveFramePaneSlots(pane, options.aliases, options.registry, frameCapacities(options));
    const custom = options.renderPane?.(pane);
    const controls = bindings.length ? options.inventoryControls?.[bindings[0]!.containerId] : undefined;
    const timer = 'timing' in pane.bind ? uiTiming({ timing: options.timing ?? { status: 'idle', reason: null, stage: null, progress: 0, remainingActiveTicks: null, nextTransitionTick: null, confidence: 'estimated' } }) : null;
    if (timer !== null && custom === undefined) timers.push(timer);
    const content = custom ?? timer ?? (bindings.length ? (pane.kind === 'paper_doll' ? uiPaperDoll : controls ? uiInventoryPanel : uiInventoryGrid)({ id: `preview.${definition.id}.pane.${pane.id}`, container: bindings[0]!.containerId, cells: uiFramePaneCells(definition, pane, bindings), columns: pane.columns ?? 'auto', slotSize: 'sm', controller: options.controller, artwork: options.artwork, iconAnimation: options.iconAnimation, contentRegistry: options.contentRegistry, ...controls })
      : pane.kind === 'bar' ? uiMeter({ label: sentenceCase(pane.label ?? 'Progress'), value: 'state' in pane.bind ? Number(options.state?.[pane.bind.state] ?? 0) : options.progress ?? 0, tone: 'success' })
        : uiText('state' in pane.bind ? String(options.state?.[pane.bind.state] ?? '') : sentenceCase(pane.label ?? '')));
    const body = uiFlex({ id: `pane:${pane.id}`, width: 'grow', basis: uiFixed(pane.minWidth ?? Math.max(80, (pane.columns ?? 1) * 36)), gap: 4 }, [
      ...(options.onPaneSelect ? [uiButton({ label: sentenceCase(pane.label ?? pane.id), size: 'sm', onPress: () => options.onPaneSelect?.(pane.id) })] : pane.label ? [uiText(sentenceCase(pane.label), { role: 'label' })] : []), content,
    ]); body.setProps({ pane: pane.id, bindings });
    refresh.push(() => {
      const display = shown(pane.visibleWhen) ? 'flex' : 'none';
      if (body.style.display !== display) body.setStyle({ display });
      if (!custom && !bindings.length && 'state' in pane.bind) {
        const key = pane.kind === 'bar' ? 'value' : 'text';
        const value = pane.kind === 'bar' ? Number(state[pane.bind.state] ?? 0) : String(state[pane.bind.state] ?? '');
        if (content.props[key] !== value) content.setProps({ [key]: value });
      }
    });
    return body;
  });
  const actions = uiFlex({ direction: 'row', gap: 4, wrap: true }, (definition.buttons ?? []).map(button => {
    const action = uiButton({ label: sentenceCase(button.label), tone: button.tone === 'default' ? 'neutral' : button.tone, onPress: () => options.onInvoke?.(button.interaction) });
    refresh.push(() => {
      const display = shown(button.visibleWhen) ? 'flex' : 'none';
      if (action.style.display !== display) action.setStyle({ display });
    });
    return action;
  }));
  refresh.push(() => {
    const display = actions.children.some(child => child.visible) ? 'flex' : 'none';
    if (actions.style.display !== display) actions.setStyle({ display });
  });
  const frame = uiFrame({ id: definition.id, style: definition.style, header: { title: frameTitle(options), closable: Boolean(options.onClose), onClose: options.onClose },
    resizable: definition.resizable ? { handles: 'all', min: { width: 96, height: 96 } } : undefined,
    layout: { width: 'grow', height: 'grow', gap: 8, overflow: 'scroll-y', ...options.layout }, children: [
      uiScrollArea({ width: 'grow', height: 'grow', minHeight: uiFixed(64), gap: 8 }, [uiFlex({ direction: 'row', wrap: true, width: 'grow', gap: 8 }, panes), ...(actions.children.length ? [actions] : []),
        ...(options.status ? [uiText(options.status.label, { id: `${definition.id}.status`, wrap: true }), ...(options.status.progress !== undefined ? [uiMeter({ label: options.status.label, value: options.status.progress, tone: options.status.tone ?? 'info' })] : [])] : []),
      ]),
      ...(definition.hotbar && options.aliases.hotbar ? [uiInventoryGrid({ container: options.aliases.hotbar, count: HOTBAR_SLOT_COUNT, columns: HOTBAR_SLOT_COUNT, controller: options.controller, artwork: options.artwork, iconAnimation: options.iconAnimation, contentRegistry: options.contentRegistry, hotkeys: true, layout: { shrink: 0 } })] : []),
    ] });
  const updateState = (next: NonNullable<UiContentFrameOptions['state']>): void => {
    state = next; for (const update of refresh) update();
  };
  updateState(state);
  return Object.assign(frame, { updateState, updateTiming: (timing: TimingProjection) => { for (const timer of timers) timer.updateTiming(timing); } });
}

/** Machines shown in station wells, keyed by authored frame id: art, idle/running poses and mood. */
export const UI_STATION_MACHINES: Readonly<Record<string, { readonly itemKind: string; readonly idle: string; readonly running?: string; readonly mood: UiStationMood }>> = {
  'frame:furnace': { itemKind: 'furnace', idle: 'off', running: 'burn', mood: 'forge' },
  'frame:cooking': { itemKind: 'cooking_fire', idle: 'off', running: 'burn', mood: 'hearth' },
  'frame:press': { itemKind: 'fruit_press', idle: 'base', mood: 'orchard' },
  'frame:fermentation': { itemKind: 'fermentation_cask', idle: 'base', mood: 'cellar' },
  'frame:barrel': { itemKind: 'barrel', idle: 'closed', mood: 'pantry' },
};
type Pane = FrameContentDefinition['panes'][number];
/** The authored frame title in sentence case; a station keeps its name from the content ("Fruit Press"). */
function frameTitle(options: UiContentFrameOptions): string {
  const kind = UI_STATION_MACHINES[options.definition.id]?.itemKind, name = kind === undefined ? undefined : itemDefinition(kind)?.displayName;
  return sentenceCase(options.definition.title, name === undefined ? [] : [name]);
}

/** The approved game layouts: a fitted wood (or crate) window with the entity's side on the left,
 * the scrolling backpack on the right and the hotbar centred under a carved divider. */
function uiDesignedContentFrame(options: UiContentFrameOptions): UiContentFrameElement {
  const definition = options.definition, refresh: (() => void)[] = [];
  let state = options.state ?? {}, timing: TimingProjection = options.timing ?? { status: 'idle', reason: null, stage: null, progress: 0, remainingActiveTicks: null, nextTransitionTick: null, confidence: 'estimated' };
  const shown = (value?: { readonly state: string; readonly equals: boolean | number | string }) => !value || state[value.state] === value.equals;
  const bindingsOf = (pane: Pane) => resolveFramePaneSlots(pane, options.aliases, options.registry, frameCapacities(options));
  const common = { controller: options.controller, artwork: options.artwork, iconAnimation: options.iconAnimation, contentRegistry: options.contentRegistry };
  const custom = (pane: Pane) => options.renderPane?.(pane);
  const cells = (pane: Pane) => uiFramePaneCells(definition, pane, bindingsOf(pane));
  const grid = (pane: Pane) => { const bindings = bindingsOf(pane); if (!bindings.length) return null;
    return uiInventoryGrid({ ...common, id: `${definition.id}.pane.${pane.id}`, container: bindings[0]!.containerId, cells: cells(pane), columns: pane.columns ?? 'auto', fixedColumns: true, layout: { width: 'fit' } }); };
  // A station's multi-cell entity pane with more cells than its authored columns x rows (a barrel bound to its whole
  // container) scrolls like a chest's contents: the kit panel, with the authored rows in view and its slots recycled
  // (wiki Roadmap/Uncapped Storage, step 5). A pane that fits, and every single-cell role slot, stays a plain grid.
  const scrolling = (pane: Pane) => { const bindings = bindingsOf(pane), list = cells(pane);
    if (!bindings.length || pane.columns === undefined || pane.rows === undefined || list.length <= pane.columns * pane.rows) return null;
    const controls = options.inventoryControls?.[bindings[0]!.containerId], width = uiFixed(pane.columns * 30 - 2 + 24);
    // No filter or sort header: the station keeps its own sort glyph beside the pane.
    return uiInventoryPanel({ ...common, id: `${definition.id}.pane.${pane.id}`, container: bindings[0]!.containerId, cells: list, columns: pane.columns,
      fixedColumns: true, visibleRows: pane.rows, showFilter: false, ...(controls?.capacity ? { capacity: controls.capacity } : {}),
      ...(controls?.itemLabel ? { itemLabel: controls.itemLabel } : {}), layout: { width, gap: 0 } }); };
  const panel = (pane: Pane, label: string) => { const bindings = bindingsOf(pane); if (!bindings.length) return null;
    const controls = options.inventoryControls?.[bindings[0]!.containerId];
    return uiPlayerInventoryPane({ ...common, ...controls, label, paneId: `pane:${pane.id}`, id: `${definition.id}.pane.${pane.id}`, container: bindings[0]!.containerId, cells: cells(pane), columns: pane.columns ?? 5, rows: pane.rows }); };
  const isBackpack = (pane: Pane) => 'self' in pane.bind && pane.bind.self === 'backpack';
  const isEntity = (pane: Pane) => 'entitySlots' in pane.bind;
  const backpackPane = definition.panes.find(isBackpack);
  const machine = UI_STATION_MACHINES[definition.id];
  const timingPane = definition.panes.find(pane => 'timing' in pane.bind);
  const children: UiElement[] = [];
  // Panes honour visibleWhen: hidden panes leave the tree's reachable set (and prediction) entirely.
  const visible = <T extends UiElement>(pane: Pane, node: T): T => { if (pane.visibleWhen) refresh.push(() => { const display = shown(pane.visibleWhen) ? 'flex' : 'none'; if (node.style.display !== display) node.setStyle({ display }); }); return node; };
  // Buttons honour visibleWhen through the shared refresh list.
  const actions = (definition.buttons ?? []).map(button => {
    const node = uiButton({ label: sentenceCase(button.label), tone: button.tone === 'default' ? 'primary' : button.tone, onPress: () => options.onInvoke?.(button.interaction) });
    refresh.push(() => { const display = shown(button.visibleWhen) ? 'flex' : 'none'; if (node.style.display !== display) node.setStyle({ display }); });
    return node;
  });
  // Pending private jobs (cooking batches) read their label and progress from frame state.
  const stateLine = (pane: Pane) => {
    // Authored bars bound to process progress read the live value; state bars and labels track frame state.
    if (pane.kind === 'bar' && !('state' in pane.bind)) return visible(pane, uiMeter({ label: sentenceCase(pane.label ?? 'Progress'), value: () => typeof options.progress === 'function' ? options.progress() : options.progress ?? timing.progress, tone: 'warning', layout: { width: uiFixed(120) } }));
    if (!('state' in pane.bind)) return null; const key = pane.bind.state;
    const node = pane.kind === 'bar' ? uiMeter({ label: sentenceCase(pane.label ?? 'Progress'), value: Number(state[key] ?? 0), tone: 'warning', layout: { width: uiFixed(120) } }) : uiText('', { wrap: true, align: 'center', layout: { width: uiFixed(140) } });
    refresh.push(() => { const display = shown(pane.visibleWhen) && (pane.kind === 'bar' || state[key]) ? 'flex' : 'none'; if (node.style.display !== display) node.setStyle({ display });
      if (pane.kind === 'bar') { const value = Number(state[key] ?? 0); if (node.props['value'] !== value) node.setProps({ value }); }
      else if (node.props['text'] !== String(state[key] ?? '')) node.setProps({ text: String(state[key] ?? '') }); });
    return node;
  };
  if (machine || timingPane) {
    const entity = definition.panes.filter(pane => isEntity(pane) && !custom(pane));
    // An entity side with a sort control (the preserving barrel) keeps a touch-reachable sort glyph beside its slots.
    const slotFor = (pane: Pane) => { const g = scrolling(pane) ?? grid(pane); if (!g) return null;
      const controls = options.inventoryControls?.[bindingsOf(pane)[0]!.containerId];
      const sort = controls?.onSort ? uiGlyphButton({ glyph: 'glyph.sort', id: `${definition.id}.pane.${pane.id}.sort`, label: 'Sort & stack', onPress: () => { if (controls.sortEnabled?.() !== false) controls.onSort!(); } }) : null;
      if (sort && controls?.sortEnabled) refresh.push(() => { const disabled = !controls.sortEnabled!(); if (sort.disabled !== disabled) sort.setDisabled(disabled); });
      return visible(pane, uiStationSlot(sentenceCase(pane.label ?? pane.id), sort ? uiFlex({ direction: 'row', gap: 4, align: 'start' }, [g, sort]) : g)); };
    const inputs = entity.filter(pane => !pane.restriction?.readOnly).flatMap(pane => { const node = slotFor(pane); return node ? [node] : []; });
    const outputs = entity.filter(pane => pane.restriction?.readOnly).flatMap(pane => { const node = slotFor(pane); return node ? [node] : []; });
    const status = () => timingLabels(timing).status, time = () => timingLabels(timing).time;
    const well = machine ? uiStationMachine({ label: frameTitle(options), asset: () => options.artwork?.[machine.itemKind], idle: machine.idle, running: machine.running, active: () => timing.status === 'running', mood: machine.mood }) : uiFlex({ width: uiFixed(72), height: uiFixed(80) }, []);
    const layout = uiStationLayout({ emblem: machine ? uiItemImage({ itemKind: machine.itemKind, artwork: options.artwork, size: 24 }) : undefined,
      inputs, outputs, machine: well, progress: timing.progress, status: status(),
      actions: [...definition.panes.flatMap(pane => { const node = stateLine(pane); return node ? [node] : []; }), ...actions] });
    // Status and remaining time are separate lines beside the emblem, as the timing pane always showed them.
    const header = layout.children[0]!, statusText = header.children.at(-1)!, meter = layout.children[1]!.children[1]!.children[1]!;
    const timeText = uiText(time(), { role: 'caption' }); header.append(timeText);
    if (timing.fuel !== undefined) {
      const fuelText = uiText(timingFuelLabel(timing), { role: 'caption' }); header.append(fuelText);
      refresh.push(() => { const text = timingFuelLabel(timing); if (fuelText.props['text'] !== text) fuelText.setProps({ text }); });
    }
    refresh.push(() => { const text = status(), remaining = time(); if (statusText.props['text'] !== text) statusText.setProps({ text }); if (timeText.props['text'] !== remaining) timeText.setProps({ text: remaining });
      if (meter.props['value'] !== timing.progress) meter.setProps({ value: timing.progress }); });
    children.push(layout);
  } else {
    for (const pane of definition.panes) {
      if (pane === backpackPane) continue;
      const override = custom(pane); if (override) { children.push(override); continue; }
      if (pane.kind === 'paper_doll') { const bindings = bindingsOf(pane); children.push(uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [uiText(sentenceCase(pane.label ?? 'Equipment'), { role: 'label' }),
        uiPaperDoll({ ...common, id: `${definition.id}.pane.${pane.id}`, container: bindings[0]?.containerId ?? 'equipment', cells: cells(pane), portrait: options.portrait })])); continue; }
      if (isEntity(pane)) { const node = panel(pane, sentenceCase(pane.label ?? pane.id)); if (node) children.push(visible(pane, node)); continue; }
      const line = stateLine(pane); if (line) children.push(line);
    }
    if (actions.length) children.push(uiFlex({ direction: 'column', gap: 4, justify: 'center' }, actions));
  }
  if (options.section) children.push(options.section);
  if (backpackPane) { const node = panel(backpackPane, 'Backpack'); if (node) children.push(node); }
  // The hotbar keeps one row of ten where it fits and breaks into rows of five on narrow screens.
  // It is the game's hotbar, selection included (green corners on the selected slot); digit keys stay with the host.
  const hotbar = definition.hotbar && options.aliases.hotbar ? uiPlayerHotbar({ ...common, container: options.aliases.hotbar, selected: options.hotbarSelected ?? (() => -1), ...(options.hotbarStatus ? { cellStatus: options.hotbarStatus } : {}) }) : undefined;
  // uiHotbar applies a controlled selection when it measures, so a changed selection re-measures it on the host's update.
  const hotbarSelected = options.hotbarSelected;
  if (hotbar && hotbarSelected) refresh.push(() => { if (hotbar.props['selected'] !== hotbarSelected()) hotbar.invalidate(); });
  const storage = options.aliases.entity === 'chest';
  // Keep touch slot-action pills (Stack / Split / Move) in their own top strip above the
  // side-by-side panes so landscape chests never leave an empty column beneath the pills.
  const bodyLayout: UiStyle = options.slotActions
    ? { direction: 'column', gap: 8, align: 'start' }
    : { direction: 'row', wrap: true, gap: 16, align: 'start' };
  const bodyChildren = options.slotActions
    ? [options.slotActions, uiFlex({ direction: 'row', wrap: true, gap: 16, align: 'start' }, children)]
    : children;
  const frame = uiWindow({ id: definition.id, title: frameTitle(options), frame: storage ? 'crate' : 'wood', onClose: options.onClose,
    // Sections sit side by side, tops aligned so their headings line up (owner item 8),
    // and stack on screens too narrow for both.
    layout: bodyLayout, children: bodyChildren, footer: hotbar });
  // Hosts may position the window, but it always sizes itself to its content.
  if (options.layout) frame.setStyle({ ...frame.style, ...options.layout, width: frame.style.width, height: frame.style.height });
  const updateState = (next: NonNullable<UiContentFrameOptions['state']>): void => { state = next; for (const update of refresh) update(); };
  updateState(state);
  return Object.assign(frame, { updateState, updateTiming: (next: TimingProjection) => { timing = next; for (const update of refresh) update(); frame.invalidate(); } });
}
