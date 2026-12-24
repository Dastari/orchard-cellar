import { sentenceCase } from '../../../wording.js';
import type { ItemStack, ProcessContentDefinition, StationFireView, TimingProjection } from '@orchard/sim';
import { itemDefinition } from '@orchard/sim/item-containers';
import { HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { resolveFramePaneSlots } from '../../../content-frame.js';
import { UiElement } from '../../runtime/element.js';
import { uiFixed } from '../../layout/box.js';
import { measureUiElement } from '../../layout/measure.js';
import { uiInventoryGrid } from '../inventory.js';
import { uiInventoryPanel } from '../inventory-panel.js';
import type { UiContentFrameElement, UiContentFrameOptions } from '../content-frame.js';
import { frameCapacities, uiFramePaneCells } from '../frame-cells.js';
import type { UiCraftingSnapshot } from '../crafting-frame.js';
import type { UiWindowElement } from '../window.js';
import { uiMachineBackpack } from './backpack.js';
import { UI_MACHINE_WIDTHS, type UiMachineArrangement } from './layout.js';
import { UI_STATION_ACTIONS as ACT, UI_STATION_KINDS, UI_STATION_LIST, processInputs, stationSlot, uiStationModel, type UiStationFacts, type UiStationKind } from './stations.js';
import { UI_STORE_SEARCH } from './model.js';
import { uiStoreSearch } from './store-search.js';
import { uiMachineWindow } from './window.js';

type Pane = UiContentFrameOptions['definition']['panes'][number];
/** What a station window knows beyond its authored frame. */
export interface UiStationLive {
  /** The kind of object that is open: a camp fire has the small window, a cooking fire the full one. */ readonly object?: string;
  readonly fire?: StationFireView | null;
  /** False hides the time that is left: there is no watch and no clock. */ readonly clock?: boolean;
}
export interface UiStationFrameOptions extends UiContentFrameOptions {
  readonly station?: () => UiStationLive;
  /** The workbench's part: its recipe, its result slot and what its buttons do. */
  readonly bench?: { readonly crafting: () => UiCraftingSnapshot; readonly result: UiElement; readonly craft: (all: boolean) => void; readonly recipes: () => void };
}
export interface UiStationFrameElement extends UiContentFrameElement {
  /** How much room there is, and whether fingers use it. It decides between the drawn layouts. */
  setStationViewport(width: number, height: number, touch: boolean): void;
  /** Reads the newest stacks, times and fire. */ refreshStation(): void;
  /** The recipe book lies where the backpack is while it is open. */ setBeside(taken: boolean): void;
}
const isBackpack = (pane: Pane) => 'self' in pane.bind && pane.bind.self === 'backpack';
const isBench = (pane: Pane) => 'self' in pane.bind && pane.bind.self === 'crafting';
const isEntity = (pane: Pane) => 'entitySlots' in pane.bind;
/** Whether an authored frame is one of the stations that have a machine window. A frame that lost its places in the
 * editor keeps the ordinary layout, which shows every pane as it is authored. */
export function uiIsStationFrame(options: Pick<UiContentFrameOptions, 'definition'>): boolean {
  const { definition } = options, places = definition.panes.filter(pane => isBench(pane) || isEntity(pane));
  // Places that come and go with a state, or a bar of its own for the work, are the editor's: the window has no room for them.
  return UI_STATION_KINDS[definition.id] !== undefined && places.length > 0 && !places.some(pane => pane.visibleWhen) && !definition.panes.some(pane => pane.kind === 'bar' && !('state' in pane.bind));
}
const slug = (id: string) => id.startsWith('item:') ? id.slice(5) : id;
/** "FRUIT PRESS" and "Fruit press" both head the window as "Fruit Press". */
const heading = (title: string) => title.toLowerCase().replace(/(^|\s)\S/gu, letter => letter.toUpperCase());
const FUELS = ['coal', 'wood', 'plank'];

export function uiStationFrame(options: UiStationFrameOptions): UiStationFrameElement {
  const { definition, controller } = options, base = UI_STATION_KINDS[definition.id] ?? 'workbench';
  let state = options.state ?? {}, timing: TimingProjection | undefined = options.timing;
  const bindings = (pane: Pane) => resolveFramePaneSlots(pane, options.aliases, options.registry, frameCapacities(options));
  const common = { controller, artwork: options.artwork, iconAnimation: options.iconAnimation, contentRegistry: options.contentRegistry };
  // Every place the window can show, by the name the model uses, as the kit's own slot with the frame's rules.
  const places = new Map<string, () => UiElement>(), refs = new Map<string, { container: string; index: number }>();
  const roles = { inputs: [] as number[], outputs: [] as number[], fuel: undefined as number | undefined }, tags = new Set<string>(); let entity = options.aliases.entity ?? 'entity';
  for (const pane of definition.panes) {
    if (!isEntity(pane) && !isBench(pane)) continue;
    const list = bindings(pane), cells = uiFramePaneCells(definition, pane, list), bench = isBench(pane), role = pane.restriction?.acceptedFrom?.role, tag = pane.restriction?.acceptedFrom?.stationTag; if (tag) tags.add(tag);
    if (!bench && list.length > 9) places.set(UI_STATION_LIST, () => uiInventoryPanel({ ...common, id: `${definition.id}.pane.${pane.id}`, container: list[0]!.containerId, cells, columns: 3, fixedColumns: true, visibleRows: 3, showFilter: false, ...(search ? { filterModel: search.filter, itemLabel: (item: ItemStack) => name(item.itemKind) } : {}), gutter: 16, layout: { width: uiFixed(104), gap: 0 } }));
    list.forEach((binding, at) => {
      const name = bench ? `crafting:${binding.index}` : stationSlot(binding.index); if (!bench) entity = binding.containerId;
      if (bench && binding.index > 8) return; refs.set(name, { container: binding.containerId, index: binding.index });
      if (!bench) { if (role === 'fuel') roles.fuel = binding.index; else if (pane.restriction?.readOnly) roles.outputs.push(binding.index); else roles.inputs.push(binding.index); }
      places.set(name, () => uiInventoryGrid({ ...common, id: `${definition.id}.place.${name}`, container: binding.containerId, cells: [cells[at]!], columns: 1, fixedColumns: true,
        ...(bench ? { ghost: (index: number) => { const itemKind = options.bench?.crafting().pattern[index]; return itemKind ? { itemKind, quantity: 1 } : null; } } : {}) }));
    });
  }
  const processes: readonly ProcessContentDefinition[] = [...options.registry.processes.values()].filter(process => process.retired !== true && process.stationTag !== undefined && tags.has(process.stationTag));
  const backpackPane = definition.panes.find(isBackpack), bagBindings = backpackPane ? bindings(backpackPane) : [], bag = bagBindings[0]?.containerId ?? 'backpack', belt = definition.hotbar ? options.aliases.hotbar : undefined;
  const controls = options.inventoryControls?.[bag], stackAt = (container: string, index: number): ItemStack | null => controller?.model.stack({ container, index }) ?? null;
  const capacity = () => Math.min(bagBindings.length, controls?.capacity?.() ?? Infinity);
  /** Everything the player carries, in the order the bag and the belt show it. */
  const carriedRefs = function* () { for (let index = 0, end = capacity(); index < end; index++) { const stack = stackAt(bag, index); if (stack) yield { container: bag, index, stack }; }
    if (belt) for (let index = 0; index < HOTBAR_SLOT_COUNT; index++) { const stack = stackAt(belt, index); if (stack) yield { container: belt, index, stack }; } };
  const carried = new Map<string, number>(); let used = 0;
  const count = () => { carried.clear(); used = 0; for (const { container, stack } of carriedRefs()) { carried.set(stack.itemKind, (carried.get(stack.itemKind) ?? 0) + stack.quantity); if (container === bag) used++; } };
  const definitionOf = (kind: string) => options.contentRegistry?.()?.items.get(`item:${kind}`) ?? options.registry.items.get(`item:${kind}`);
  const name = (kind: string) => controls?.itemLabel?.({ itemKind: kind, quantity: 1 }) ?? definitionOf(kind)?.displayName ?? itemDefinition(kind)?.displayName ?? kind.replaceAll('_', ' ');
  const kindOf = (): UiStationKind => base === 'cooking_fire' && options.station?.().object === 'campfire' ? 'campfire' : base;
  const shown = (value?: { readonly state: string; readonly equals: boolean | number | string }) => !value || state[value.state] === value.equals;
  const entitySort = () => base === 'barrel' ? options.inventoryControls?.[entity] : undefined;
  const looks = entitySort(), search = looks?.filterModel && looks.showFilter !== false ? uiStoreSearch({ id: `${definition.id}.search`, filter: looks.filterModel, label: item => name(item.itemKind), onChange: () => machine.updateMachine(uiStationModel(facts())) }) : null;
  const facts = (): UiStationFacts => { const live = options.station?.(), object = live?.object, kind = kindOf(), bench = options.bench?.crafting();
    return { kind, id: definition.id, title: heading(kind === 'campfire' ? 'Campfire' : object === 'camp_cooking_fire' ? 'Camp cooking fire' : bench?.byHand === false ? 'Workbench' : definition.title), ...roles, stack: index => stackAt(entity, index), carried: kind => carried.get(kind) ?? 0, name,
      most: kind => definitionOf(kind)?.maxStack ?? itemDefinition(kind)?.maxStack, processes, fire: live?.fire, ...(live?.clock === false ? { clock: false } : {}), ...(timing ? { timing } : {}), sealed: state['sealed'] === true, ...(entitySort()?.onSort ? { sort: { disabled: state['sealed'] === true || entitySort()?.sortEnabled?.() === false } } : {}),
      ...(search ? { search: { action: search.action, open: search.open } } : {}),
      actions: (definition.buttons ?? []).filter(button => button.visibleWhen && shown(button.visibleWhen) && button.interaction !== 'seal').map(button => ({ id: button.interaction, label: sentenceCase(button.label), tone: button.tone === 'danger' ? 'red' as const : 'peach' as const })),
      ...(state['processJobPending'] === true ? { job: { label: String(state['processJobLabel'] ?? 'Your batch'), progress: Number(state['processJobProgress'] ?? 0) } } : {}),
      ...(bench ? { bench, benchStack: index => stackAt(refs.get(`crafting:${index}`)?.container ?? 'crafting', index) } : {}) }; };

  /** Puts one stack in, as Shift-click on it would: the first of these kinds the player carries. */
  const put = (kinds: Iterable<string | undefined>) => { for (const kind of kinds) { if (!kind) continue; for (const ref of carriedRefs()) if (ref.stack.itemKind === kind) { controller?.quickMove(ref); return; } } };
  const takeAll = (indexes: readonly number[]) => { for (const index of indexes) if (stackAt(entity, index)) controller?.quickMove({ container: entity, index }); };
  const fuels = () => new Set([...FUELS, ...processes.flatMap(process => process.fuelPolicy?.acceptedItems ?? []).map(slug)]), raw = () => processes.flatMap(process => processInputs(process).map(({ item }) => slug(item)));
  const act = (id: string, event: { readonly shiftKey?: boolean }): void => {
    switch (id) {
      case 'bag': bagOpen = !bagOpen; place(); return;
      case ACT.fuel: { const now = options.station?.().fire; put([now?.fuel?.itemKind, now?.burning?.itemKind, ...fuels()]); return; }
      // Several metals go in with one press: one stack of each that is short.
      case ACT.load: if (roles.inputs.length > 1 && base === 'crucible') { for (const goods of machine.machine.inputs) if (goods.itemKind && (goods.have ?? 0) < (goods.need ?? 1)) put([goods.itemKind]); if (machine.machine.inputs.every(goods => (goods.have ?? 0) >= (goods.need ?? 1))) for (const goods of machine.machine.inputs) put([goods.itemKind]); return; }
        put([...roles.inputs.map(index => stackAt(entity, index)?.itemKind), machine.machine.need?.itemKind, machine.machine.bag?.[0]?.itemKind, ...[...raw()].sort((a, b) => (carried.get(b) ?? 0) - (carried.get(a) ?? 0))]); return;
      case ACT.take: takeAll(roles.inputs); return;
      case ACT.collect: takeAll(roles.outputs.length ? roles.outputs : roles.inputs); return;
      case ACT.sort: if (entitySort()?.sortEnabled?.() !== false) entitySort()?.onSort?.(); return;
      case UI_STORE_SEARCH: search?.toggle(); return;
      case ACT.recipes: options.bench?.recipes(); return;
      case ACT.make: options.bench?.craft(event.shiftKey === true); return;
      case ACT.makeAll: options.bench?.craft(true); return;
      case ACT.clear: for (let index = 0; index < 9; index++) { const ref = refs.get(`crafting:${index}`); if (ref && stackAt(ref.container, index)) controller?.quickMove(ref); } return;
      default: options.onInvoke?.(id);
    }
  };
  count();
  const machine = uiMachineWindow({ model: uiStationModel(facts()), artwork: options.artwork, iconAnimation: options.iconAnimation, onClose: options.onClose, onAction: act,
    ...(search ? { dims: (key: string) => { const ref = refs.get(key); return ref !== undefined && search.hides(stackAt(ref.container, ref.index)); } } : {}),
    slot: key => key === UI_STORE_SEARCH ? search?.field : key === 'result' ? options.bench?.result : places.get(key)?.() });

  // ---------- the backpack: beside the machine, or over it from its round button ----------
  let backpack: UiWindowElement | null = null, bagOpen = options.bagOpen === true, touch = false, taken = false, viewport = { width: Infinity, height: Infinity }, arranged = '';
  const usable = (item: ItemStack) => kindOf() === 'workbench' ? options.bench?.crafting().pattern.some(Boolean) !== true || options.bench.crafting().pattern.includes(item.itemKind) : accepts.has(item.itemKind);
  const accepts = new Set([...raw(), ...(roles.fuel === undefined ? [] : fuels())]);
  const sealed = () => state['sealed'] === true && base === 'barrel';
  const bagWindow = (rows: number, columns: number, closable: boolean) => uiMachineBackpack({ id: `${definition.id}.backpack`, rows, columns, touch, usable: item => !sealed() && usable(item),
    hint: () => sealed() ? 'Shut until it is done.' : touch ? 'Tap puts a stack in.' : 'Shift-click puts a stack in.', used: () => ({ count: used, capacity: capacity() }), ...(options.slotActions ? { actions: options.slotActions } : {}),
    backpack: { ...common, ...controls, id: `${definition.id}.pane.${backpackPane!.id}`, container: bag, cells: uiFramePaneCells(definition, backpackPane!, bagBindings) },
    ...(belt ? { belt: { ...common, container: belt, selected: options.hotbarSelected ?? (() => -1), ...(options.hotbarStatus ? { cellStatus: options.hotbarStatus } : {}) } } : {}), ...(closable ? { onClose: () => { bagOpen = false; place(); } } : {}) });
  const BAG = 195, GAP = 6;
  const host = new UiElement({ id: `${definition.id}.host`, kind: 'station', label: heading(definition.title), style: { display: 'stack', shrink: 0, alignSelf: 'center' } });
  const searchOf = (node: UiElement): UiElement | undefined => node.id === `${definition.id}.pane.${backpackPane?.id}.filter` ? node : node.children.map(searchOf).find(Boolean);
  const place = () => {
    const { width, height } = viewport, model = machine.machine, own: UiMachineArrangement = model.size === 'small' ? 'small' : 'full', natural = own === 'small' ? 250 : 288;
    // The drawn sizes come first; a phone gets one column, a low screen two of them side by side.
    const arrangement: UiMachineArrangement = !touch && width >= UI_MACHINE_WIDTHS[own] && height >= natural || touch && width >= UI_MACHINE_WIDTHS.full && height >= natural ? own : width >= UI_MACHINE_WIDTHS.wide && height < natural ? 'wide' : touch || width < UI_MACHINE_WIDTHS.full ? 'phone' : width >= UI_MACHINE_WIDTHS.wide ? 'wide' : own;
    const beside = !!backpackPane && width >= UI_MACHINE_WIDTHS[arrangement] + GAP + BAG && height >= 230;
    machine.arrange(arrangement, { ...(Number.isFinite(width) ? { width } : {}), ...(Number.isFinite(height) ? { height } : {}), bag: !beside && !!backpackPane });
    // A phone's keyboard, or a narrower window, must not take the search away from under the player's typing.
    const typing = !taken && controls?.filterModel?.editor.snapshot().focused === true; if (typing && !beside) bagOpen = true;
    const bagShown = !!backpackPane && !taken && (beside || bagOpen), low = !beside && height < 300 && width >= 344, fits = Math.floor((height - (low ? 111 + (touch ? 7 : 0) : 160 + (touch && options.slotActions ? 22 : 0))) / 33), rows = Math.max(1, Math.min(low ? 3 : 4, fits, Math.ceil(capacity() / (low ? 10 : 5)))), key = `${beside}:${bagShown}:${rows}:${low}:${touch}`;
    if (key !== arranged) {
      arranged = key; const before = backpack; backpack = null;
      if (bagShown) backpack = bagWindow(rows, low ? 10 : 5, !beside);
      const layer = backpack && new UiElement({ kind: 'station-bag', pointerMode: 'passthrough', style: beside ? { display: 'flex', shrink: 0 } : { display: 'flex', position: 'absolute', inset: { right: uiFixed(0), bottom: uiFixed(0) } }, children: [backpack] });
      // The sheet lies at the bottom of the machine; where it is the taller of the two, the frame grows to hold it.
      const tall = backpack && !beside ? measureUiElement(backpack, viewport).preferred.height : 0;
      host.setStyle(beside ? { display: 'flex', direction: 'row', gap: 6, align: 'stretch', minHeight: uiFixed(0) } : { display: 'stack', minHeight: uiFixed(tall) });
      for (const child of [...host.children]) if (child !== machine) host.remove(child);
      if (!host.children.includes(machine)) host.append(machine);
      if (layer) host.append(layer); if (before) { const actions = options.slotActions; if (actions?.isDescendantOf(before)) actions.parent?.remove(actions); before.dispose(); }
      if (typing && backpack) searchOf(backpack)?.requestFocus();
    }
  };
  const refreshStation = () => { count(); machine.updateMachine(uiStationModel(facts())); place(); };
  place();
  return Object.assign(host, { refreshStation, setStationViewport: (width: number, height: number, fingers: boolean) => { if (viewport.width === width && viewport.height === height && touch === fingers) return; viewport = { width, height }; touch = fingers; place(); },
    setBeside: (next: boolean) => { if (taken === next) return; taken = next; place(); },
    updateState: (next: NonNullable<UiContentFrameOptions['state']>) => { state = next; refreshStation(); }, updateTiming: (next: TimingProjection) => { timing = next; refreshStation(); } });
}
