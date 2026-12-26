import type { ContentRegistry, FrameContentDefinition, FrameRestrictionRegistry, ItemStack, StationFireView, TimingProjection } from '@orchard/sim';
import type { FrameContainerAliases } from '../content-frame.js';
import type { UiPoint, UiRect } from '../geometry.js';
import { containsPoint } from '../geometry.js';
import { UiRoot } from '../kit/runtime/root.js';
import { CanvasTextEditor } from '../kit/runtime/text-editor.js';
import { uiButton } from '../kit/components/button.js';
import { uiFlex } from '../kit/components/layout.js';
import { UiElement, type UiElementPointer, type UiElementKey } from '../kit/runtime/element.js';
import type { UiInventorySlotRef } from '../kit/runtime/inventory.js';
import { UiSlotController, type UiSlotGestures } from '../kit/components/slot-controller.js';
import { uiIsStationFrame, type UiStationFrameElement } from '../kit/components/machine/station-frame.js';
import { uiContentFrame, type UiContentFrameElement } from '../kit/components/content-frame.js';
import { uiViewport } from '../kit/components/viewport.js';
import { uiCraftingFrame, type UiCraftingFrameElement, type UiCraftingSnapshot } from '../kit/components/crafting-frame.js';
import { UiInventoryFilter, uiPlayerInventoryPane, type UiInventoryControls, type UiPlayerInventoryPaneOptions } from '../kit/components/inventory-panel.js';
import { UI_STORE_LOOK_FOOT, uiStoreLook, type UiStoreLook } from '../kit/components/store-look.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiSlotArt } from '../kit/components/slot-art.js';
import { uiHeldStack, uiInventoryGrid, uiSlotDropTarget, type UiSlotOptions, type UiSlotStatus } from '../kit/components/inventory.js';
import { uiHeading } from '../kit/components/parts.js';
import { measurePixelText } from '../pixel-ui.js';
import { uiFixed } from '../kit/layout/box.js';
import { uiWindow } from '../kit/components/window.js';
import {
  uiGrimoireWindow,
  type UiGrimoireWindowElement,
  type UiGrimoireWindowModel,
  type UiGrimoireWindowOptions,
} from '../kit/components/grimoire-window.js';
import { measureUiElement } from '../kit/layout/measure.js';
import { SPELL_CONTAINER } from '../spell-bar.js';

/** A phone at interface scale 1 shows machine windows twice as large, as they are drawn for it: one column on a phone
 * held upright, two on one held sideways. */
export function inventoryMenuZoom(touch: boolean, width: number, height: number, station: boolean): 1 | 2 {
  return touch && station && width >= 336 && height >= (width >= 792 ? 300 : 560) ? 2 : 1;
}
export interface InventoryMenuSnapshot {
  readonly touchControls?: boolean;
  readonly width: number; readonly height: number;
  readonly definition: FrameContentDefinition;
  readonly aliases: FrameContainerAliases;
  readonly registry: Pick<FrameRestrictionRegistry, 'items' | 'processes'>;
  readonly state: Readonly<Record<string, boolean | number | string>>;
  readonly timing?: TimingProjection;
  readonly progress?: number;
  /** The open station's fire, and the kind of object it is. */
  readonly fire?: StationFireView | null; readonly object?: string;
  /** False when nobody here can tell the time: no watch is worn and no clock stands in the room. */ readonly clock?: boolean;
  readonly crafting?: UiCraftingSnapshot;
  readonly backpackCapacity: number;
  /** The open entity's container size (a chest's or placeable's slot count, the stash's capacity), which a pane bound
   * to `entitySlots: all` shows in full. */
  readonly entityCapacity?: number;
  readonly filter: string;
  readonly recipeFilter: string;
  readonly artwork: NonNullable<UiSlotOptions['artwork']>;
  /** Paints the wearer into the paper-doll well. */
  readonly portrait?: (context: CanvasRenderingContext2D, bounds: UiRect) => void;
  /** The selected hotbar slot, shown on the window's footer hotbar. */
  readonly selectedHotbar?: number;
  /** The pouch that is open. It has a small window of its own beside this one, or, without room for that, a pane in it. */
  readonly pouch?: InventoryMenuPouch;
  /** Whether the player carries a pouch that can be opened. */
  readonly pouches?: boolean;
  /** How many spells the character knows: above none, the window has a section of them to take one from. */
  readonly spells?: number;
}

/** Aboard a ship: equipment, hold and backpack stand in one line where there is room for the three. With less room the
 * equipment waits below the hotbar, and the hold gets what is left beside the backpack or, at the least, the equipment. */
function shipPanes(inside: number): { readonly goodsFirst: boolean; readonly storeWidth: number } {
  const equipment = 152 + 16, backpack = 172 + 16, least = 142, all = inside >= equipment + least + backpack, goods = !all && inside >= least + backpack;
  return { goodsFirst: goods, storeWidth: Math.max(least, inside - (all ? equipment + backpack : goods ? backpack : equipment)) };
}
export interface InventoryMenuPouch {
  /** What is open; another one builds the pane anew. */ readonly key: string;
  readonly title: string; readonly capacity: number; readonly columns: number; readonly rows: number;
  /** What it takes, in a few words. */ readonly takes: string;
  /** A pouch with several parts shows each under a heading of its own. */
  readonly parts?: readonly { readonly label: string; readonly first: number; readonly count: number; readonly columns: number; readonly rows: number }[];
  /** Nothing in it can be changed where it lies: a filled chest in a hold. */ readonly look?: UiStoreLook;
  /** Open grimoire book model, shown in place of the two-part pouch window when spell pages are switched on. */
  readonly grimoire?: UiGrimoireWindowModel;
}

/** Presentation boundary. Every mutation remains in OverworldUi: slot gestures run in the kit's shared
 * `UiSlotGestures`, whose source and authority the host implements. */
export interface InventoryMenuAuthority {
  /** The host's slot gesture state machine, shared with its own hit-tested input. */
  readonly gestures: UiSlotGestures;
  /** The held stack as drawn: the original stack while a spread is previewed. */
  displayedCursor(): ItemStack | null;
  hover(point: UiPoint): void;
  key(event: UiElementKey): boolean;
  close(): void;
  closePouch?(): void;
  /** Takes the filled chest that is open into the arms. */
  takeOpen?(): void;
  invoke(interaction: string): void;
  sort(container: string): void;
  filter(value: string): void;
  recipeFilter(value: string): void;
  /** The player looks at a recipe: its pattern shows, and no goods move. */ look?(id: string): void;
  recipe(id: string): void;
  craft(all: boolean): void;
  /** Makes a recipe straight from the bag. */ make?(id: string, pieces: number): void;
  /** Sees whether something comes of goods that fit nothing one knows. */ attempt?(): void;
  label(item: ItemStack): string;
  /** A spell cell's cooldown, and what is missing to cast it. */
  slotStatus?(ref: UiInventorySlotRef): UiSlotStatus | null;
  iconAnimation(item: ItemStack): string;
  /** The live content registry, so slot wear bars read authored (published or Studio) durability. */
  contentRegistry?(): ContentRegistry | undefined;
  /** Item art for the held stack, which also shows over windows the host still draws. Defaults to the open frame's. */
  artwork?(): NonNullable<UiSlotOptions['artwork']>;
  /** Callbacks for an open carried grimoire window. */
  readonly grimoire?: Omit<UiGrimoireWindowOptions, 'model' | 'artwork' | 'iconAnimation' | 'onClose'>;
}

/** Touch modifiers apply only to slot presses. A swipe cancels the same gesture as a normal tap. */
export class MenuSlotController extends UiSlotController {
  mode: 'Stack' | 'Split' | 'Move' | 'Open' = 'Stack';

  private tapped: UiInventorySlotRef | null = null;

  override pointer(event: UiElementPointer, ref: UiInventorySlotRef): boolean {
    if (event.pointerType !== 'touch' || this.mode === 'Stack') return super.pointer(event, ref);
    if (this.mode === 'Open' && this.gestures.source.cursor() === null) {
      // A tap opens a pouch and leaves every other stack as it is.
      if (event.type === 'down') { this.tapped = ref; event.capture(); return true; }
      if (event.type === 'move') return true;
      const at = this.tapped, over = this.slotElementAt(event.point)?.props['binding'] as UiInventorySlotRef | undefined;
      this.tapped = null; event.release();
      if (event.type === 'up' && at && over?.container === at.container && over.index === at.index) this.gestures.authority.open?.(at);
      return true;
    }
    return super.pointer({ ...event, button: this.mode === 'Split' ? 2 : 0, shiftKey: this.mode === 'Move' }, ref);
  }
}

/** What a tap does to a stack: one button for each way, and the chosen one is lit. */
export function slotModeButtons(controller: MenuSlotController, modes: readonly MenuSlotController['mode'][]): readonly UiElement[] {
  controller.mode = 'Stack';
  const buttons = modes.map(mode => uiButton({ id: `inventory.mode.${mode}`, label: mode, size: 'sm', tone: mode === 'Stack' ? 'warning' : 'muted',
    onPress: () => { controller.mode = mode; buttons.forEach((button, index) => button.setProps({ tone: modes[index] === mode ? 'warning' : 'muted' })); } }));
  return buttons;
}
/** Escape clears what is typed in a search and Enter leaves it, before the window hears either. Null while nothing is typed in. */
export function editorKey(root: UiRoot, event: UiElementKey): boolean | null {
  const focused = root.focus.current, editor = focused?.props['editor'];
  if (!(editor instanceof CanvasTextEditor)) return null;
  if (event.key !== 'Escape' && event.key !== 'Enter') return false;
  const { value } = editor.snapshot();
  if (event.key === 'Escape' && value) { editor.setSelection(0, value.length); focused!.hooks.onBeforeInput?.({ inputType: 'deleteContentBackward' }, focused!); }
  else root.focus.set(null);
  return true;
}

/** One stable unbound root; neither this adapter nor its controller owns stacks. */
export class InventoryMenus {
  readonly root: UiRoot;
  readonly controller: MenuSlotController;
  private touchControls = false;
  private frame: UiContentFrameElement | UiStationFrameElement | UiCraftingFrameElement | null = null;
  private snapshot: InventoryMenuSnapshot | null = null;
  private definition: FrameContentDefinition | null = null;
  private entityCapacity: number | undefined;
  /** The backpack cells the open window's pane was built with: every cell the bag opened then. A larger bag rebuilds
   * the window; a smaller one keeps the cells and the pane's capacity hides the rest (Uncapped Storage step 5). */
  private backpackCells = 0;
  private spells = 0;
  private pouch: string | undefined;
  private pouchWindow: UiElement | null = null;
  private grimoireWindow: UiGrimoireWindowElement | null = null;
  private grimoireMode = false;
  private readonly pouchFilter = new UiInventoryFilter();
  private readonly filter = new UiInventoryFilter();
  /** The entity pane's own filter (a chest's contents), never shared with the backpack (BUG-065). */
  private readonly entityFilter = new UiInventoryFilter();

  /** The held stack's own root, so it draws above every overlay and over any inventory window. */
  private readonly heldRoot: UiRoot;
  private heldPoint: UiPoint | null = null;
  /** What the slots' drop verdicts were last checked against. */
  private rules: { readonly definition: FrameContentDefinition; readonly registry: InventoryMenuSnapshot['registry'];
    readonly contentRegistry: ContentRegistry | undefined; readonly backpackCapacity: number } | null = null;

  constructor(art: UiKitArt | undefined, private readonly authority: InventoryMenuAuthority) {
    this.root = new UiRoot({ art, scale: 1, label: 'Inventory menu' });
    this.controller = new MenuSlotController(authority.gestures, {
      displayedCursor: () => authority.displayedCursor(), contains: point => this.contains(point), host: point => this.scaled(point, this.root.zoom),
    });
    this.heldRoot = new UiRoot({ art, scale: 1, label: 'Held stack' });
    this.heldRoot.mount(uiHeldStack({ id: 'game.inventory-menus.held-stack', controller: this.controller, point: () => this.heldPoint,
      refusesAt: point => this.refusesAt(point),
      art: uiSlotArt({ artwork: () => authority.artwork?.() ?? this.snapshot?.artwork, iconAnimation: item => authority.iconAnimation(item), contentRegistry: () => authority.contentRegistry?.() }) }));
  }
  private get cursor(): ItemStack | null { return this.authority.gestures.source.cursor(); }

  /** The kit art, once the host has loaded it (the menus exist before, so the host never draws inventory itself). */
  setArt(art: UiKitArt): void { this.root.art = art; this.heldRoot.art = art; this.root.invalidate(); }

  get active(): boolean { return this.snapshot !== null && this.frame !== null && !this.root.disposed; }
  // Hosts speak in their own pixels; a zoomed root's elements are in larger ones.
  private scaled(point: UiPoint, by: number): UiPoint { return by === 1 ? point : { x: point.x * by, y: point.y * by }; }
  private inKit(point: UiPoint): UiPoint { return this.scaled(point, 1 / this.root.zoom); }
  hostRect(rect: UiRect): UiRect { const by = this.root.zoom; return by === 1 ? rect : { x: rect.x * by, y: rect.y * by, width: rect.width * by, height: rect.height * by }; }
  contains(point: UiPoint): boolean {
    const at = this.inKit(point);
    return (this.frame !== null && this.frame.parent !== null && containsPoint(this.frame.rect, at))
      || (this.pouchWindow !== null && containsPoint(this.pouchWindow.rect, at));
  }

  slotAt(point: UiPoint): { ref: UiInventorySlotRef; rect: UiRect } | null {
    this.root.arrange();
    for (const node of this.root.input.hits(this.inKit(point))) {
      const binding = node.props['binding'] as UiInventorySlotRef | undefined;
      if (binding) return { ref: binding, rect: this.hostRect(node.rect) };
    }
    return null;
  }

  itemAt(point: UiPoint): ItemStack | null {
    const slot = this.slotAt(point);
    if (slot) {
      const actual = this.authority.gestures.source.stack(slot.ref);
      const ghost = slot.ref.container === 'crafting' ? this.snapshot?.crafting?.pattern[slot.ref.index] : null;
      return actual ?? (ghost ? { itemKind: ghost, quantity: 1 } : null);
    }
    return this.root.input.hits(this.inKit(point)).some(node => node.label === 'Craft result')
      ? this.snapshot?.crafting?.output ?? null : null;
  }

  tooltipAt(point: UiPoint): string | null {
    const at = this.inKit(point), hits = this.root.input.hits(at);
    // A locked result is an empty slot that takes no input, so find it by where it is, not by hit-testing.
    const result = this.root.entries().find(entry => entry.element.label === 'Craft result')?.element;
    if (result && containsPoint(result.clip, at) && this.snapshot?.crafting?.requirement) return this.snapshot.crafting.requirement;
    if (hits.some(node => node.label === 'Sort inventory')) return 'Sort & stack';
    const item = this.itemAt(point);
    return item ? this.authority.label(item) : null;
  }

  update(snapshot: InventoryMenuSnapshot | null): void {
    if (this.root.disposed) return;
    if (snapshot === null) {
      if (this.active) { this.root.input.cancelPointers(); this.controller.cancel(); }
      // A closed window forgets its refused-drop flashes.
      this.controller.clearRefusals();
      if (this.entityFilter.editor.snapshot().value) { this.entityFilter.editor.setValue(''); this.entityFilter.refresh(); }
      this.controller.mode = 'Stack';
      if (this.touchControls) this.definition = null;
      this.snapshot = null; this.rules = null;
      this.root.tree.setStyle({ visible: false });
      return;
    }
    this.snapshot = snapshot;
    this.root.tree.setStyle({ visible: true });
    this.root.setZoom(inventoryMenuZoom(snapshot.touchControls === true, snapshot.width, snapshot.height, snapshot.crafting !== undefined || uiIsStationFrame(snapshot)));
    this.root.resize(snapshot.width, snapshot.height, 1);
    const { width, height } = this.root.viewport;
    if (this.filter.editor.snapshot().value !== snapshot.filter) {
      this.filter.editor.setValue(snapshot.filter); this.filter.refresh();
    }
    if (this.touchControls !== !!snapshot.touchControls || this.definition !== snapshot.definition || this.entityCapacity !== snapshot.entityCapacity
      || snapshot.backpackCapacity > this.backpackCells || (snapshot.spells ?? 0) !== this.spells
      || snapshot.pouch?.key !== this.pouch || Boolean(snapshot.pouch?.grimoire) !== this.grimoireMode) this.build(snapshot);
    // The slots' rules and membership come from the frame, the content and the backpack's capacity. Only a change
    // there makes the slots re-check their drop verdicts; an ordinary frame re-checks nothing.
    const contentRegistry = this.authority.contentRegistry?.();
    if (this.rules === null || this.rules.definition !== snapshot.definition || this.rules.registry !== snapshot.registry
      || this.rules.contentRegistry !== contentRegistry || this.rules.backpackCapacity !== snapshot.backpackCapacity) {
      this.rules = { definition: snapshot.definition, registry: snapshot.registry, contentRegistry, backpackCapacity: snapshot.backpackCapacity };
      this.controller.invalidateRules();
    }
    if ('setStationViewport' in this.frame!) this.frame.setStationViewport(width - 4, height - 4, this.touchControls);
    this.frame!.updateState(snapshot.state);
    this.frame!.updateTiming(snapshot.timing ?? { status: 'idle', reason: null, stage: null, progress: 0,
      remainingActiveTicks: null, nextTransitionTick: null, confidence: 'estimated' });
    if (snapshot.crafting && 'updateCrafting' in this.frame!) { this.frame.updateCrafting(snapshot.crafting); this.frame.setCraftingViewport(width - 4, height - 4, this.touchControls); }
    if (this.grimoireWindow !== null && snapshot.pouch?.grimoire !== undefined) {
      this.grimoireWindow.arrangeGrimoire(width, height, this.touchControls);
      this.grimoireWindow.updateGrimoire(snapshot.pouch.grimoire);
    }
    // Windows fit their content (approved redesign); the centring wrapper places them.
    this.controller.refresh();
    this.root.arrange();
  }

  private build(snapshot: InventoryMenuSnapshot, pouchInside = false): void {
    this.root.input.cancelPointers(); this.controller.cancel(); this.controller.clearRefusals();
    for (const child of [...this.root.tree.children]) child.dispose();
    this.root.tree.replaceChildren([]);
    this.definition = snapshot.definition; this.entityCapacity = snapshot.entityCapacity; this.backpackCells = snapshot.backpackCapacity; this.spells = snapshot.spells ?? 0;
    if (this.pouch !== snapshot.pouch?.key && this.pouchFilter.editor.snapshot().value) { this.pouchFilter.editor.setValue(''); this.pouchFilter.refresh(); }
    this.pouch = snapshot.pouch?.key; this.pouchWindow = null; this.grimoireWindow = null; this.grimoireMode = Boolean(snapshot.pouch?.grimoire);
    // A different frame starts with an empty entity filter (BUG-065 review).
    if (this.entityFilter.editor.snapshot().value) { this.entityFilter.editor.setValue(''); this.entityFilter.refresh(); }
    const chest = snapshot.aliases.entity === 'chest';
    // Each pane filters only itself (BUG-065): the backpack keeps the host's filter, the same one the inventory window
    // uses, and a chest's contents get their own, cleared whenever the window closes.
    const controls = (container: string, showFilter: boolean): UiInventoryControls => ({
      filterModel: container === 'backpack' ? this.filter : container === 'pouch' ? this.pouchFilter : this.entityFilter, showFilter, sortEnabled: () => this.cursor === null,
      onFilter: container === 'backpack' ? value => this.authority.filter(value) : undefined, onSort: () => this.authority.sort(container),
      itemLabel: item => this.authority.label(item),
      capacity: () => container === 'backpack' ? this.snapshot?.backpackCapacity ?? 0 : Infinity,
    });
    this.touchControls = !!snapshot.touchControls;
    this.controller.mode = 'Stack';
    // A tap opens a pouch in the mode of its own; a mouse opens it with the right button.
    const modes = snapshot.pouches ? ['Stack', 'Split', 'Move', 'Open'] as const : ['Stack', 'Split', 'Move'] as const;
    const actions = this.touchControls ? slotModeButtons(this.controller, modes) : [];
    // What a window has inside: the screen without the margin around the window and its frame.
    const inside = this.root.viewport.width - 66;
    const { pouch } = snapshot;
    const pouchPane = (label: string) => {
      if (!pouch) return undefined;
      const { look } = pouch, { onSort, ...search } = controls('pouch', true);
      const pane: UiPlayerInventoryPaneOptions = { ...search, ...(look ? {} : { onSort }), id: 'inventory.pouch', container: 'pouch', label, count: pouch.capacity, columns: pouch.columns, fixedColumns: true, rows: pouch.rows, maxWidth: inside,
        maxRows: Math.max(2, Math.floor((this.root.viewport.height - (this.touchControls ? 155 : 128) - (look ? UI_STORE_LOOK_FOOT : 0)) / 33)),
        ...(pouchInside ? { onClose: () => this.authority.closePouch?.() } : {}),
        controller: this.controller, artwork: snapshot.artwork, iconAnimation: item => this.authority.iconAnimation(item), contentRegistry: () => this.authority.contentRegistry?.() };
      if (look) return uiStoreLook({ ...pane, look, onTake: () => this.authority.takeOpen?.() });
      const { parts } = pouch;
      if (!parts) return uiPlayerInventoryPane(pane);
      // One pane under the other. Search and sort work on all of them and stand in the biggest one. Inside the
      // inventory window there is no title above them, so the first one says whose parts they are.
      const { filterModel, itemLabel, onClose, ...each } = pane, biggest = parts.reduce((best, part) => part.count > best.count ? part : best);
      const heading = 24, most = Math.max(2, (pane.maxRows ?? 4) - Math.ceil((parts.length - 1) * heading / 33));
      return uiFlex({ id: 'pane:inventory.pouch.parts', direction: 'column', gap: 6, shrink: 0 }, parts.map((part, at) => uiPlayerInventoryPane({
        ...each, id: at === 0 ? 'inventory.pouch' : `inventory.pouch.${at + 1}`, label: at === 0 && pouchInside ? `${pouch.title}: ${part.label}` : part.label, columns: part.columns, rows: part.rows,
        maxRows: Math.max(1, most - parts.reduce((rows, other) => rows + (other === part ? 0 : Math.ceil(other.count / other.columns)), 0)),
        cells: Array.from({ length: part.count }, (_, index) => ({ id: String(part.first + index), index: part.first + index })),
        ...(filterModel ? { filterModel } : {}), ...(itemLabel ? { itemLabel } : {}), ...(part === biggest ? {} : { showFilter: false, onSort: undefined }), ...(at === 0 && onClose ? { onClose } : {}),
      })));
    };
    const options = {
      ...(pouch && pouchInside ? { store: pouchPane(pouch.title)! } : {}),
      ...(snapshot.aliases.entity === 'cargo' ? shipPanes(inside) : {}),
      slotActions: actions.length ? uiFlex({ direction: 'row', gap: 4, shrink: 0 }, actions) : undefined,
      definition: snapshot.definition, aliases: snapshot.aliases, registry: snapshot.registry,
      // The backpack pane lists every cell the bag opens and scrolls over them (Uncapped Storage step 5).
      capacities: { backpack: snapshot.backpackCapacity, ...(snapshot.entityCapacity === undefined ? {} : { entity: snapshot.entityCapacity }) },
      controller: this.controller, artwork: snapshot.artwork, state: snapshot.state, timing: snapshot.timing,
      progress: () => this.snapshot?.progress ?? 0,
      iconAnimation: (item: ItemStack) => this.authority.iconAnimation(item),
      contentRegistry: () => this.authority.contentRegistry?.(),
      inventoryControls: { backpack: { ...controls('backpack', true), cellStatus: (index: number) => this.authority.slotStatus?.({ container: 'backpack', index }) ?? null },
        ...(chest ? { chest: controls('chest', true) } : {}),
        // The hearth stash has the same filter and sort header as a chest (BUG-067).
        ...(snapshot.aliases.entity === 'cargo' ? { cargo: controls('cargo', true) } : {}),
        ...(snapshot.aliases.entity === 'stash' ? { stash: controls('stash', true) } : {}),
        ...(snapshot.aliases.entity === 'placeable' && snapshot.definition.id === 'frame:barrel' ? { placeable: { filterModel: this.entityFilter, onSort: () => this.authority.sort('placeable'), sortEnabled: () => this.cursor === null } } : {}),
      },
      onInvoke: (id: string) => this.authority.invoke(id), onClose: () => this.authority.close(),
      portrait: uiViewport({ label: 'Character preview', render: (context, bounds) => this.snapshot?.portrait?.(context, bounds) }),
      station: () => ({ fire: this.snapshot?.fire ?? null, ...(this.snapshot?.object === undefined ? {} : { object: this.snapshot.object }), clock: this.snapshot?.clock !== false }),
      hotbarSelected: () => this.snapshot?.selectedHotbar ?? -1,
      hotbarStatus: (index: number) => this.authority.slotStatus?.({ container: snapshot.aliases.hotbar ?? 'hotbar', index }) ?? null,
      ...(this.spells > 0 ? { section: uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [uiHeading('Spells'),
        uiInventoryGrid({ id: 'inventory.spells', container: SPELL_CONTAINER, count: this.spells, columns: Math.ceil(this.spells / 6), fixedColumns: true, controller: this.controller, artwork: snapshot.artwork,
          iconAnimation: item => this.authority.iconAnimation(item), contentRegistry: () => this.authority.contentRegistry?.(),
          cellStatus: index => this.authority.slotStatus?.({ container: SPELL_CONTAINER, index }) ?? null, layout: { width: 'fit', shrink: 0 } })]) } : {}),
    };
    this.frame = snapshot.crafting ? uiCraftingFrame({ ...options, crafting: snapshot.crafting,
      recipeFilter: snapshot.recipeFilter, onRecipe: id => this.authority.recipe(id),
      onRecipeFilter: query => this.authority.recipeFilter(query), onCraft: all => this.authority.craft(all),
      ...(this.authority.look ? { onLook: id => this.authority.look!(id) } : {}), ...(this.authority.make ? { onMake: (id, pieces) => this.authority.make!(id, pieces) } : {}), ...(this.authority.attempt ? { onTry: () => this.authority.attempt!() } : {}),
    }) : uiContentFrame(options);
    const grimoireModel = pouch?.grimoire;
    let showFrame = true;
    if (grimoireModel !== undefined) {
      this.grimoireWindow = uiGrimoireWindow({
        model: grimoireModel,
        artwork: snapshot.artwork,
        iconAnimation: item => this.authority.iconAnimation(item),
        ...this.authority.grimoire,
        onClose: () => this.authority.closePouch?.(),
      });
      this.grimoireWindow.arrangeGrimoire(this.root.viewport.width, this.root.viewport.height, this.touchControls);
      this.pouchWindow = this.grimoireWindow;
      const wide = (node: UiElement) => measureUiElement(node, { width: 4096, height: 4096 }).preferred.width;
      showFrame = !this.touchControls && wide(this.frame) + 4 + wide(this.grimoireWindow) <= this.root.viewport.width;
    } else if (pouch && !pouchInside) {
      this.pouchWindow = uiWindow({ id: 'inventory.pouch.window', title: pouch.title, onClose: () => this.authority.closePouch?.(), closeLabel: `Close ${pouch.title}`,
        layout: { direction: 'column', gap: 4, align: 'center', minWidth: uiFixed(measurePixelText(pouch.title, 1, 'bold') + 60) }, children: [pouchPane(pouch.takes)!] });
    }
    this.root.mount(new UiElement({ id: 'game.inventory-menus', kind: 'inventory-menus',
      props: { touchScroll: true, singlePointer: true }, style: { display: 'flex', direction: 'row', gap: 4, justify: 'center', align: 'center', width: 'grow', height: 'grow', zLayer: 'modal' },
      pointerMode: 'capture', children: [...(showFrame ? [this.frame] : []), ...(this.pouchWindow ? [this.pouchWindow] : [])],
      onPointerObserved: event => this.authority.hover(this.scaled(event.point, this.root.zoom)),
      onPointer: event => this.controller.backgroundPointer(event, this.contains(this.scaled(event.point, this.root.zoom))),
      onKeyCapture: event => {
        if (editorKey(this.root, event) === true) return true;
        if (event.key === 'Escape' && this.grimoireWindow !== null) {
          this.authority.closePouch?.();
          return true;
        }
        return event.key === 'Escape' ? this.authority.key(event) : false;
      },
      // Native editors keep all typing and modifier shortcuts out of gameplay.
      onKey: event => this.root.focus.current?.props['editor'] ? false : this.authority.key(event),
      onDismiss: () => { if (this.grimoireWindow !== null && !showFrame) this.authority.closePouch?.(); else this.authority.close(); },
    }));
    // No room beside the window: the pouch goes into it, in the place of the equipment.
    if (this.pouchWindow && this.grimoireWindow === null) {
      const wide = (node: UiElement) => measureUiElement(node, { width: 4096, height: 4096 }).preferred.width;
      if (wide(this.frame) + 4 + wide(this.pouchWindow) > this.root.viewport.width) this.build(snapshot, true);
    }
  }

  draw(context: CanvasRenderingContext2D): void { if (this.active) this.root.drawInContext(context); }
  /** The held stack under the pointer, composited by the host after every other overlay and just under the system
   * cursor. It is the kit's `uiHeldStack` on its own root, so it also shows over the one inventory window still drawn
   * by the host (the hearth stash). */
  drawHeldStack(context: CanvasRenderingContext2D, pointer: UiPoint, width: number, height: number, zoom: 1 | 2 = 1): void {
    if (this.heldRoot.disposed || this.authority.displayedCursor() === null) return;
    this.heldRoot.setZoom(this.active ? this.root.zoom as 1 | 2 : zoom); this.heldPoint = this.scaled(pointer, 1 / this.heldRoot.zoom);
    this.heldRoot.resize(width, height, 1);
    this.heldRoot.drawInContext(context);
  }
  /** Whether the slot under a point refuses the held stack: the kit slot's own verdict (its rules through the sim's
   * `slotAcceptsItem`), or, over a slot the host still draws, the authority's rule from the gesture source. */
  private refusesAt(point: UiPoint): boolean {
    const cursor = this.authority.displayedCursor(); if (cursor === null) return false;
    const kit = this.active ? this.controller.slotElementAt(point) : undefined;
    if (kit) return uiSlotDropTarget(kit) === 'refuse';
    if (this.active) return false;
    const { source } = this.authority.gestures, ref = source.slotAt(this.scaled(point, this.heldRoot.zoom));
    return ref !== null && !source.accepts(ref, cursor.itemKind);
  }
  dispose(): void { this.controller.dispose(); this.root.dispose(); this.heldRoot.dispose(); this.snapshot = null; }
}
