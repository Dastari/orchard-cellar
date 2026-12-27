import type { CarriedContainers, CharacterGrimoireRecord, ContentRegistry, ItemStack, RecipeDefinition } from '@orchard/sim';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import {
  EMPTY_GRIMOIRE_RECORD, grimoireCatalogue, grimoireSpellPagesEnabled,
  pageMendMaterials, spellTrailProgress, trailBindTicks,
} from '@orchard/sim/grimoire';
import { itemContainerContentResolver, itemDefinition } from '@orchard/sim/item-containers';
import { runtimeRecipeSkillSatisfied } from '@orchard/sim/content/farming-runtime';
import { recipeKnowledgeRequirementText } from '@orchard/sim/content/runtime';
import { BLOW_TICKS, BRIGHT_TICKS, HEARTH_FUEL, hotWorkExperience, metalHeat, blowsLeft, RED_TICKS, type Blow, type HotPiece } from '@orchard/sim/smithing';
import { benchWorkTerms, LIQUOR_TAG, SOAKED_TAG, type BenchWorkTerms, type SoakPlace } from '@orchard/sim/bench-work';
import { benchNeeds, benchPieces, benchRecipes, makePiece, pieceResult, TRADE_NAMES, tradeBalance, tradeBookSummary, type TradeBookSummary } from '@orchard/sim/trades';
import type { OwnAlchemy } from '@orchard/sim/alchemy-desk';
import type { LoadedAsset } from '../assets.js';
import { labelStars, STARS_MAXIMUM, takesStars } from '@orchard/sim/stars';
import { courseNote, equipmentModifierLabel } from '../equipment-description.js';
import { uiAlchemyNotebook } from '../kit/components/alchemy-notebook.js';
import { uiAlchemyBench, type UiAlchemyElement } from '../kit/components/alchemy-bench.js';
import type { UiKitArt } from '../kit/components/art.js';
import {
  uiBookbinding, type UiBookbindingElement, type UiBookbindingJob, type UiBookbindingModel, type UiBookbindingTrail,
} from '../kit/components/bookbinding.js';
import { uiFlex } from '../kit/components/layout.js';
import { UI_BLOWS, uiForge, type UiForgeElement, type UiForgeModel } from '../kit/components/forge.js';
import { uiTradeBench, type UiTradeBenchElement, type UiTradeBenchModel, type UiTradeBenchOptions, type UiTradeBenchPiece } from '../kit/components/trade-bench.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { sentenceCase } from '../wording.js';
import { AlchemyBench, type AlchemyCommands, type AlchemyFacts } from './alchemy-bench.js';
import { spanText, uiBenchWork, uiVat, workSecondsOf, type BenchViewParts, type BenchWorkFacts, type UiBenchWorkElement, type UiVatElement } from './bench-work.js';
import type { UiPoint, UiRect } from '../geometry.js';
import { containsPoint } from '../geometry.js';
import { HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { UiInventoryFilter } from '../kit/components/inventory-panel.js';
import { uiMachineBackpack } from '../kit/components/machine/backpack.js';
import type { UiInventorySlotRef } from '../kit/runtime/inventory.js';
import { editorKey, inventoryMenuZoom, MenuSlotController, slotModeButtons, type InventoryMenuAuthority } from './inventory-menus.js';

/** What the open bench is and what the player brings to it. */
export interface TradeBenchFacts {
  readonly registry: ContentRegistry;
  /** What follows `station.` in the tag of the object that was used. */ readonly station: string;
  readonly title: string;
  readonly carried: CarriedContainers;
  /** The kinds of piece this character has made before. */ readonly made: ReadonlySet<string>;
  readonly known: ReadonlySet<string>; readonly ranks: Readonly<Record<string, number>>;
  /** Smithing: whether a Forge Hearth and a Quench Trough stand near enough. */ readonly hearth?: boolean; readonly trough?: boolean;
  /** The piece this character has on the anvil, and the heats left in the fuel on the hearth. */
  readonly hot?: { readonly piece: HotPiece; readonly fuelHeats: number } | null;
  /** The piece this character works on at this very bench. */ readonly work?: BenchWorkFacts | null;
  /** The places of a tanning vat. */ readonly soaking?: readonly SoakPlace[];
  /** The Alchemy Bench: the player's own work and notes (null while the world has none), and the levels of the skills. */
  readonly alchemy?: { readonly own: OwnAlchemy | null; readonly levels: Readonly<Record<string, number>> };
  /** Bookbinder's Bench mending/binding data when `balance:grimoire_spell_pages_enabled` is on. */
  readonly bookbinding?: {
    readonly placeableId: bigint;
    readonly record: CharacterGrimoireRecord;
    readonly job: {
      readonly kind: 'mend' | 'bind';
      readonly trailSlug: string;
      readonly pageNumber: number;
      readonly outputItemKind: string;
      readonly startTick: bigint;
      readonly endsTick: bigint;
    } | null;
  } | null;
}
/** The tab of a piece, from what kind of thing it is. */
function groupOf(tags: readonly string[], slot: string | undefined): string {
  if (tags.includes('item.weapon')) return 'Weapons';
  if (tags.includes('item.tool')) return 'Tools';
  if (tags.includes('item.shield') || tags.includes('item.armor') || slot !== undefined && slot !== 'hand') return 'Worn';
  return tags.includes('food.dish') || tags.includes('item.food') ? 'Dishes' : 'Parts';
}
const GROUPS = ['Weapons', 'Worn', 'Tools', 'Dishes', 'Parts'];

/** What a bench says about each recipe, worked out with the rules the server uses: every bench of the game asks here. */
export function benchPieceDescriber(registry: ContentRegistry, made: ReadonlySet<string>, ranks: Readonly<Record<string, number>>, carried: CarriedContainers): (recipe: RecipeDefinition) => UiTradeBenchPiece & { readonly quality: string } {
  const { firstPieceFactor, benchBatchMaximum } = tradeBalance(registry);
  const books = new Map<string, TradeBookSummary>();
  const bookOf = (trade: NonNullable<RecipeDefinition['trade']>) => {
    let summary = books.get(trade);
    if (summary === undefined) { summary = tradeBookSummary(registry, trade, made); books.set(trade, summary); }
    return summary;
  };
  const name = (kind: string) => registry.items.get(`item:${kind}`)?.displayName ?? sentenceCase(kind.replaceAll('_', ' '));
  return (recipe) => {
    const item = registry.items.get(`item:${recipe.output.itemKind}`), needs = benchNeeds(recipe, carried), result = pieceResult(recipe, 1, made, firstPieceFactor), level = item?.equip?.itemLevel;
    const seconds = workSecondsOf(registry, recipe.id, ranks);
    // What the finest goods in the bag would give, by the world's own rule.
    const best = takesStars(registry, recipe.output.itemKind) ? makePiece(carried, recipe, itemContainerContentResolver(registry), registry, ranks) : null;
    const label = best?.ok === true ? best.label : undefined, dish = courseNote(registry, recipe.output.itemKind, label)?.split('\n');
    const line = [recipe.trade === undefined ? '' : TRADE_NAMES[recipe.trade], level === undefined ? '' : `level ${level}`, seconds === null ? '' : `${spanText(seconds)} each`].filter(Boolean).join(', ');
    const record = recipe.trade === undefined ? undefined : bookOf(recipe.trade);
    return {
      id: recipe.id, name: name(recipe.output.itemKind), output: label === undefined ? recipe.output : { ...recipe.output, label }, group: groupOf(item?.tags ?? [], item?.equip?.slot), line: line || dish?.[0] || 'Goods',
      gives: [
        ...(item?.combat === undefined ? [] : [`Damage ${item.combat.baseDamageCenti / 100}`]),
        ...(item?.modifiers ?? []).map(equipmentModifierLabel),
        ...(dish ?? []),
        ...(item?.durability === undefined ? [] : [`Lasts ${item.durability.max} uses`]),
      ],
      // Goods with stars: the stars are the quality.
      quality: result.quality !== 'common' ? sentenceCase(result.quality) : label !== undefined ? `${labelStars(label)} of ${STARS_MAXIMUM} stars` : 'Plain',
      needs: needs.map((need) => ({ ...need, name: name(need.itemKind) })), pieces: benchPieces(needs, benchBatchMaximum),
      experience: result.experience, firstBonus: result.firstBonus,
      ...(result.firstBonus > 0 ? { firstPieceFactor } : {}),
      ...(record !== undefined && record.total > 0 ? { tradeBook: { name: record.name, made: record.made, total: record.total } } : {}),
    };
  };
}

/** Everything that can be made at a station. */
export function tradeBenchPieces({ registry, station, carried, made, known, ranks, hearth }: TradeBenchFacts): readonly UiTradeBenchPiece[] {
  const describe = benchPieceDescriber(registry, made, ranks, carried), { firstPieceFactor } = tradeBalance(registry);
  return benchRecipes(registry, station).map((recipe): UiTradeBenchPiece => {
    const locked = recipe.requiresKnowledge === true && !known.has(recipe.id)
      ? recipeKnowledgeRequirementText(registry, recipe.id, 'You do not know this yet')
      : runtimeRecipeSkillSatisfied(registry, recipe.id, ranks) ? undefined
        : recipe.tradeRanks !== undefined && recipe.trade !== undefined ? `Needs ${recipe.tradeRanks} ranks in ${TRADE_NAMES[recipe.trade]}` : 'You need a skill for this';
    return { ...describe(recipe), ...(locked === undefined ? {} : { locked }),
      ...(recipe.blows === undefined ? {} : { forge: { near: hearth === true, experience: pieceResult({ ...recipe, experience: hotWorkExperience(recipe.experience ?? 0, 1) }, 1, made, firstPieceFactor).experience } }),
    };
  }).sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
}

/** How many things with a tag are carried where a bench may take them. */
const carriedTagged = ({ registry, carried }: TradeBenchFacts, tag: string): number => [carried.hotbar, carried.backpack, ...(carried.pouches ?? [])]
  .flatMap(({ slots }) => slots).reduce((total, stack) => total + (stack && registry.items.get(`item:${stack.itemKind}`)?.tags.includes(tag) === true ? stack.quantity : 0), 0);

/** What the open Alchemy Bench needs to know. */
function alchemyFacts(facts: TradeBenchFacts): AlchemyFacts {
  const { registry, title, carried, alchemy } = facts, carriedKinds = new Map<string, number>();
  for (const { slots } of [carried.hotbar, carried.backpack, ...(carried.pouches ?? [])]) for (const stack of slots) if (stack !== null) carriedKinds.set(stack.itemKind, (carriedKinds.get(stack.itemKind) ?? 0) + stack.quantity);
  return { registry, title, alchemy: alchemy?.own ?? null, count: (itemKind) => carriedKinds.get(itemKind) ?? 0, carried: [...carriedKinds].map(([itemKind, quantity]) => ({ itemKind, quantity })), level: (track) => alchemy?.levels[track] ?? 1 };
}

export interface TradeBenchCommands {
  readonly make: (recipeId: string, pieces: number) => void; readonly close: () => void;
  readonly key: (code: string) => boolean;
  /** Begins work that takes its time at the open bench, and puts it down again. */
  readonly work?: (recipeId: string, pieces: number) => void; readonly stopWork?: () => void;
  readonly layHide?: () => void; readonly takeHide?: (place: number) => void;
  readonly forge?: (recipeId: string) => void; readonly pump?: () => void; readonly strike?: (blow: Blow) => void;
  readonly quench?: () => void; readonly putDown?: () => void;
  readonly alchemy?: AlchemyCommands;
  readonly mendPage?: (placeableId: bigint, trailSlug: string, pageNumber: number) => void;
  readonly bindChapter?: (placeableId: bigint, trailSlug: string) => void;
  readonly collectBinding?: (placeableId: bigint) => void;
  readonly cancelBinding?: (placeableId: bigint) => void;
}
/** The player's own backpack beside the bench, with the same slots and rules as in every other window. */
export interface TradeBenchBag {
  readonly slots: Pick<InventoryMenuAuthority, 'gestures' | 'displayedCursor' | 'hover' | 'sort' | 'label' | 'slotStatus' | 'contentRegistry'>;
  /** How many places the backpack opens. */ readonly capacity: () => number; readonly selectedHotbar: () => number;
}
/** `tick` is the newest tick of the world the client knows. */
export interface TradeBenchScreen { readonly width: number; readonly height: number; readonly touch: boolean; readonly tick?: bigint }

const TICK_MS = 50, BLOW_MS = Number(BLOW_TICKS) * TICK_MS;
/** The world's tick between two messages. It never runs far ahead, so a silent server stops the clock. */
class WorldTick {
  private tick = 0n; private since = 0;
  sync(tick: bigint, now: number): void { if (tick === this.tick) return; this.tick = tick; this.since = now; }
  at(now: number): bigint { return this.tick + BigInt(Math.max(0, Math.min(20, Math.floor((now - this.since) / TICK_MS)))); }
}
/** A double click on "Put away" or "Quench" must not reach the buttons of the list that comes back under the pointer. */
const SETTLE_MS = 500;
const NO_ALCHEMY: AlchemyCommands = { begin: () => {}, hand: () => {}, fill: () => {}, take: () => {}, putAway: () => {} };
const LETTERS = ['i', 'c', 'p', 'k', 'o', 'l'], BAG_KEYS = /^[q0-9]$/u;

/** The window of every trade bench in the game. The client registers its root once and gives it the open bench. While a
 * piece is forged hot, the anvil itself takes the place of the list. */
export class TradeBenchWindow {
  readonly root: UiRoot;
  private bench: UiTradeBenchElement | null = null;
  private forge: UiForgeElement | null = null;
  private bookbinding: UiBookbindingElement | null = null;
  private working: UiBenchWorkElement | null = null;
  private vat: UiVatElement | null = null;
  private notebook: 'notes' | 'study' | null = null;
  private selectedStudy: string | undefined;
  private notebookKey = '';
  private alchemy: { readonly host: UiElement; readonly mind: AlchemyBench; readonly view: UiAlchemyElement } | null = null;
  private bindingMode = false;
  private selectedTrail: string | null = null;
  private forgeKey = '';
  /** When the list last took the place of the anvil. */
  private listed = Number.NEGATIVE_INFINITY;
  private facts: TradeBenchFacts | null = null;
  private pieces: readonly UiTradeBenchPiece[] = [];
  private readonly clock = new WorldTick();
  /** When the last blow began, and the blow that follows it. A press during a blow is kept, never lost. */
  private struck: number | null = null;
  private next: Blow | null = null;
  /** What was looked at last at each kind of bench. */
  private readonly selected = new Map<string, string>();
  constructor(art: UiKitArt, private readonly commands: TradeBenchCommands,
    private readonly artwork?: Readonly<Record<string, LoadedAsset>>, private readonly now: () => number = () => performance.now(), private readonly bag?: TradeBenchBag) {
    this.root = new UiRoot({ art, scale: 1, label: 'Trade bench' });
    this.controller = bag ? new MenuSlotController(bag.slots.gestures, { displayedCursor: () => bag.slots.displayedCursor(), contains: point => this.contains(point), host: point => this.scaled(point, this.root.zoom) }) : null;
  }
  /** Every slot of the backpack; it owns no goods. */ private readonly controller: MenuSlotController | null;
  private readonly bagFilter = new UiInventoryFilter();
  private bagPlaces = 0; private touch = false;
  private scaled(point: UiPoint, by: number): UiPoint { return by === 1 ? point : { x: point.x * by, y: point.y * by }; }
  private contains(point: UiPoint): boolean { const at = this.scaled(point, 1 / this.root.zoom); return this.bench?.children.some(child => child.children.length > 0 && containsPoint(child.rect, at)) === true; }
  /** The slot of the backpack under a point of the screen. */
  slotAt(point: UiPoint): { readonly ref: UiInventorySlotRef; readonly rect: UiRect } | null {
    if (this.bench === null || this.controller === null) return null; const by = this.root.zoom; this.root.arrange();
    for (const node of this.root.input.hits(this.scaled(point, 1 / by))) {
      const ref = node.props['binding'] as UiInventorySlotRef | undefined, { rect } = node;
      if (ref) return { ref, rect: { x: rect.x * by, y: rect.y * by, width: rect.width * by, height: rect.height * by } };
    }
    return null;
  }
  get active(): boolean { return this.bench !== null || this.forge !== null || this.bookbinding !== null || this.working !== null || this.vat !== null || this.alchemy !== null; }
  update(facts: TradeBenchFacts | null, screen: TradeBenchScreen): void {
    if (screen.tick !== undefined) this.clock.sync(screen.tick, this.now());
    const before = this.facts, parts = facts === null ? [] : Object.keys(facts) as (keyof TradeBenchFacts)[];
    // The caller keeps each part of the facts until it changes, so an open bench costs nothing while nobody works.
    if (facts !== null && facts.station !== 'alchemy' && (before === null || parts.some((key) => key !== 'hot' && facts[key] !== before[key]))) this.pieces = tradeBenchPieces(facts);
    this.facts = facts;
    const forging = this.forgeModel();
    const bindingAvailable = facts !== null && facts.station === 'bookbinding' && grimoireSpellPagesEnabled(facts.registry) && facts.bookbinding != null;
    if (!bindingAvailable) this.bindingMode = false;
    else if (facts.bookbinding?.job != null) this.bindingMode = true;
    const showBinding = bindingAvailable && this.bindingMode && forging === null;
    const work = facts?.work ?? null, soaks = (facts?.soaking?.length ?? 0) > 0;
    if (facts === null || facts.station !== before?.station || (work?.recipeId ?? null) !== (before?.work?.recipeId ?? null) || soaks !== (this.vat !== null) || (forging !== null) !== (this.forge !== null) || showBinding !== (this.bookbinding !== null)) {
      if ((this.forge !== null || this.working !== null) && facts !== null) this.listed = this.now();
      this.clear();
    }
    // A larger or smaller bag, or fingers instead of a mouse, is another window.
    if (this.bench !== null && this.bag !== undefined && (this.bag.capacity() !== this.bagPlaces || this.touch !== screen.touch)) this.clear();
    this.touch = screen.touch;
    const zoom = inventoryMenuZoom(screen.touch, screen.width, screen.height, true);
    this.root.setZoom(zoom); this.root.resize(screen.width, screen.height);
    if (facts === null) return;
    const iconAnimation = ({ itemKind }: { readonly itemKind: string }) => itemDefinition(itemKind)?.iconAnimation ?? 'idle';
    const viewParts: BenchViewParts = { artwork: this.artwork, iconAnimation, tick: () => this.clock.at(this.now()), onClose: this.commands.close };
    if (facts.station === 'alchemy') {
      const known = alchemyFacts(facts);
      if (this.alchemy === null) {
        const mind = new AlchemyBench(this.commands.alchemy ?? NO_ALCHEMY, () => this.clock.at(this.now()), this.now, () => { this.alchemy?.view.updateAlchemy(mind.model()); this.root.arrange(); });
        mind.update(known);
        const view = uiAlchemyBench({ model: mind.model(), motion: () => mind.motion(), artwork: this.artwork, iconAnimation, onNotebook: () => this.showNotes('notes'), onChoose: (id) => mind.choose(id), onPick: (itemKind) => mind.pick(itemKind), onGoods: (at) => mind.goods(at), onWay: (at, way) => mind.way(at, way),
          onBase: (id) => mind.setBase(id), onSize: (id) => mind.setSize(id), onBegin: () => mind.begin(false), onAgain: () => mind.begin(true), onJar: (at) => mind.jar(at), onAct: (id) => mind.act(id), onPut: (at) => mind.put(at), onAway: () => mind.away(), onClose: this.commands.close });
        const host = uiFlex({ direction: 'column', shrink: 0 }, [view]);
        this.alchemy = { mind, view, host }; this.mount(host);
      } else if (facts !== before) this.alchemy.mind.update(known);
      this.alchemy.view.updateAlchemy(this.alchemy.mind.model());
    } else if (work !== null && facts.registry.compiled.recipes[work.recipeId] !== undefined) {
      if (this.working === null) {
        this.working = uiBenchWork(facts.registry, facts.title, work, { ...viewParts, onStop: () => this.commands.stopWork?.() });
        this.mount(this.working, 'end');
      } else this.working.updateWork(work);
    } else if (soaks) {
      const vat = { places: facts.soaking!, ranks: facts.ranks, station: facts.station, hides: carriedTagged(facts, SOAKED_TAG), liquor: carriedTagged(facts, LIQUOR_TAG) };
      if (this.vat === null) {
        this.vat = uiVat(facts.registry, facts.title, vat, { ...viewParts, onLay: () => this.commands.layHide?.(), onTake: (place) => this.commands.takeHide?.(place) });
        this.mount(this.vat);
      } else this.vat.updateVat(vat);
    } else if (forging !== null) {
      if (this.forge === null) {
        this.forge = uiForge({ model: forging, artwork: this.artwork, iconAnimation, motion: () => this.motion(), onStrike: (blow) => this.strike(blow),
          onPump: () => this.commands.pump?.(), onQuench: () => this.commands.quench?.(), onPutDown: () => this.commands.putDown?.(), onClose: this.commands.close });
        this.mount(this.forge);
      }
      this.step();
    } else if (showBinding) {
      const bindModel = this.bookbindingModel(facts);
      const placeableId = facts.bookbinding!.placeableId;
      if (this.bookbinding === null) {
        this.bookbinding = uiBookbinding({
          model: bindModel,
          artwork: this.artwork,
          iconAnimation,
          onSelect: (slug) => { this.selectedTrail = slug; },
          onMend: (slug, pageNumber) => this.commands.mendPage?.(placeableId, slug, pageNumber),
          onBind: (slug) => this.commands.bindChapter?.(placeableId, slug),
          onCollect: () => this.commands.collectBinding?.(placeableId),
          onCancel: () => this.commands.cancelBinding?.(placeableId),
          onShowGoods: () => { if (!facts.bookbinding?.job) { this.bindingMode = false; this.update(this.facts, screen); } },
          onClose: this.commands.close,
        });
        this.mount(this.bookbinding);
      } else this.bookbinding.updateBookbinding(bindModel);
    } else if (this.bench === null) {
      this.bench = uiTradeBench({ model: this.model(facts, bindingAvailable), artwork: this.artwork, iconAnimation, ...this.backpack(iconAnimation),
        onSelect: (id) => { this.selected.set(facts.station, id); }, onMake: (id, pieces) => { if (this.settled()) this.begin(id, pieces); }, onForge: (id) => { if (this.settled()) this.commands.forge?.(id); },
        onOpenBinding: () => { this.bindingMode = true; this.update(this.facts, screen); }, onClose: this.commands.close });
      this.mount(this.bench);
    } else this.bench.updateBench(this.model(facts, bindingAvailable));
    const { width, height } = this.root.viewport;
    this.bench?.arrangeBench(width, height, screen.touch);
    this.forge?.arrangeForge(width, height, screen.touch);
    this.alchemy?.view.arrangeAlchemy(width, height, screen.touch);
    if (this.notebook !== null) this.showNotes(this.notebook);
    this.bookbinding?.arrangeBookbinding(width, height, screen.touch);
    this.controller?.refresh();
    this.root.arrange();
  }
  private backpack(iconAnimation: (item: ItemStack) => string): Pick<UiTradeBenchOptions, 'bag' | 'bagCapacity' | 'bagActions'> {
    const { bag, controller } = this; if (bag === undefined || controller === null) return {};
    const { slots, capacity, selectedHotbar } = bag, common = { controller, artwork: this.artwork, iconAnimation, contentRegistry: () => slots.contentRegistry?.() };
    this.bagPlaces = capacity(); controller.invalidateRules();
    const status = (container: string) => (index: number) => slots.slotStatus?.({ container, index }) ?? null;
    const actions = this.touch ? uiFlex({ direction: 'row', gap: 4, shrink: 0 }, slotModeButtons(controller, ['Stack', 'Split', 'Move'])) : undefined;
    const used = () => { let count = 0; for (let index = 0; index < this.bagPlaces; index++) if (controller.model.stack({ container: 'backpack', index })) count++; return count; };
    return { bagCapacity: capacity, ...(actions ? { bagActions: actions } : {}), bag: ({ rows, columns, touch, onClose }) => uiMachineBackpack({ id: 'trade-bench.backpack', rows, columns, touch, ...(actions ? { actions } : {}), ...(onClose ? { onClose } : {}),
      usable: item => this.bench?.benchUses(item.itemKind) ?? true, hint: () => touch ? '' : 'Shift-click: bag or belt.', used: () => ({ count: used(), capacity: this.bagPlaces }),
      backpack: { ...common, id: 'trade-bench.backpack.slots', container: 'backpack', count: this.bagPlaces, cellStatus: status('backpack'), filterModel: this.bagFilter, itemLabel: item => slots.label(item), onSort: () => slots.sort('backpack'), sortEnabled: () => slots.gestures.source.cursor() === null },
      belt: { ...common, container: 'hotbar', count: HOTBAR_SLOT_COUNT, selected: selectedHotbar, cellStatus: status('hotbar') } }) };
  }
  /** What takes its time begins at the bench; the rest is made at once. */
  private begin(id: string, pieces: number): void {
    if (this.facts?.registry.compiled.recipes[id]?.workSeconds !== undefined) this.commands.work?.(id, pieces);
    else this.commands.make(id, pieces);
  }
  private showNotes(chapter: 'notes' | 'study' | null): void {
    if (!this.alchemy) return;
    const { host, view, mind } = this.alchemy, model = chapter && mind.notebook();
    const { width, height } = this.root.viewport;
    const key = JSON.stringify([model, chapter, this.selectedStudy, width, height, this.touch]);
    if (key === this.notebookKey) return;
    this.notebookKey = key;
    this.notebook = model ? chapter : null;
    const old = host.children[0];
    const next = !model ? view : uiAlchemyNotebook({
      model, width, height, study: chapter === 'study', selected: this.selectedStudy, artwork: this.artwork,
      onPick: (item) => { this.selectedStudy = item; this.showNotes('study'); },
      onClose: () => this.showNotes(null), onChapter: (study) => this.showNotes(study ? 'study' : 'notes'),
      onStudy: (kind) => this.commands.alchemy?.study?.(kind),
    });
    host.replaceChildren([next]);
    if (old !== view) old?.dispose();
    this.root.arrange();
  }
  private settled(): boolean { return this.now() - this.listed >= SETTLE_MS; }
  private clear(): void {
    if (!this.active) return;
    this.root.input.cancelPointers(); this.root.focus.set(null); this.controller?.cancel(); this.controller?.clearRefusals();
    for (const child of [...this.root.tree.children]) child.dispose();
    if (this.notebook !== null) this.alchemy?.view.dispose();
    this.notebook = null; this.notebookKey = ''; this.selectedStudy = undefined;
    this.bench = null; this.forge = null; this.bookbinding = null; this.working = null; this.vat = null; this.alchemy = null; this.forgeKey = ''; this.struck = null; this.next = null;
  }
  /** The window of work in hand stands low, so the bench and the hands stay in sight. */
  private mount(view: UiElement, justify: 'center' | 'end' = 'center'): void {
    this.root.mount(new UiElement({ id: 'game.trade-bench-host', style: { display: 'stack', width: 'grow', height: 'grow', zLayer: 'modal' }, props: { singlePointer: true, touchScroll: true },
      pointerMode: 'capture', onPointerObserved: (event) => this.bag?.slots.hover(this.scaled(event.point, this.root.zoom)),
      onPointer: (event) => { if (this.bench !== null) this.controller?.backgroundPointer(event, this.contains(this.scaled(event.point, this.root.zoom))); return true; }, children: [uiFlex({ direction: 'column', width: 'grow', height: 'grow', align: 'center', justify, ...(justify === 'end' ? { padding: 32 } : {}) }, [view])],
      onKeyCapture: (event) => {
        if (this.notebook !== null) {
          if (event.key === 'Escape') { this.showNotes(null); return true; }
          return false;
        }
        // Whoever types in a search types letters, and no window opens.
        const typed = editorKey(this.root, event); if (typed !== null) return typed;
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return true;
        const key = event.key.toLowerCase();
        if (LETTERS.includes(key)) { if (!event.repeat) this.commands.key(`Key${key.toUpperCase()}`); return true; }
        if (this.alchemy !== null) { if (event.repeat) return event.key === ' '; return this.alchemy.mind.key(event.key); }
        if (this.bench !== null && this.bag !== undefined && BAG_KEYS.test(key)) return event.repeat === true || this.commands.key(key === 'q' ? 'KeyQ' : `Digit${key}`);
        return this.forge !== null && this.forgeKeys(event.key, event.repeat === true);
      },
      onKey: (event) => { if (event.key !== 'Escape') return false; if (!event.repeat) this.commands.close(); return true; } }));
  }
  private model(facts: TradeBenchFacts, showBinding = false): UiTradeBenchModel {
    const last = this.selected.get(facts.station);
    const selected = this.pieces.find(({ id }) => id === last) ?? this.pieces.find(({ pieces, locked }) => pieces > 0 && !locked) ?? this.pieces[0];
    if (selected !== undefined && last === undefined) this.selected.set(facts.station, selected.id);
    return { id: 'trade-bench', title: facts.title, pieces: this.pieces, selected: selected?.id ?? null, ...(showBinding ? { showBinding: true } : {}) };
  }

  private bookbindingModel(facts: TradeBenchFacts): UiBookbindingModel {
    const { registry, carried } = facts;
    const record = facts.bookbinding?.record ?? EMPTY_GRIMOIRE_RECORD;
    const carriedCounts = new Map<string, number>();
    for (const container of [carried.hotbar, carried.backpack, ...(carried.pouches ?? [])]) {
      for (const stack of container.slots) {
        if (stack !== null && stack.quantity > 0) carriedCounts.set(stack.itemKind, (carriedCounts.get(stack.itemKind) ?? 0) + stack.quantity);
      }
    }
    const countOf = (itemKind: string) => carriedCounts.get(itemKind) ?? 0;
    const nameOf = (itemKind: string) => registry.items.get(`item:${itemKind}`)?.displayName ?? sentenceCase(itemKind.replaceAll('_', ' '));
    const trails: UiBookbindingTrail[] = [];
    for (const [slug, trail] of grimoireCatalogue(registry).trails) {
      const progress = spellTrailProgress(trail, record, countOf);
      const anySeen = progress.foundCount > 0 || progress.bound || progress.pages.some((p) => p.status !== 'missing');
      if (!anySeen) continue;
      const spell = registry.spells.get(trail.spell);
      const chapterKind = trail.chapter.slice('item:'.length);
      const road = spell?.road ?? 'fire';
      trails.push({
        slug,
        spellName: spell?.name ?? sentenceCase(slug.replaceAll('_', ' ')),
        road: sentenceCase(road),
        chapter: { itemKind: chapterKind, quantity: 1 },
        chapterName: nameOf(chapterKind),
        looseIconItem: { itemKind: trail.pages[0]!.item.slice('item:'.length), quantity: progress.foundCount },
        pageCount: trail.pageCount,
        foundCount: progress.foundCount,
        readyCount: progress.readyCount,
        bound: progress.bound,
        bindSeconds: trailBindTicks(trail) / AUTHORITY_HZ,
        pages: progress.pages.map((entry) => {
          const itemKind = entry.status === 'ready'
            ? entry.page.item.slice('item:'.length)
            : entry.status === 'faded' && entry.page.fadedItem !== undefined
              ? entry.page.fadedItem.slice('item:'.length)
              : entry.status === 'sealed' && entry.page.sealedItem !== undefined
                ? entry.page.sealedItem.slice('item:'.length)
                : (entry.status === 'half_only' || entry.status === 'torn_ready') && entry.page.halves !== undefined
                  ? entry.page.halves[0].slice('item:'.length)
                  : entry.page.item.slice('item:'.length);
          const mendMat = pageMendMaterials(entry.page)[0];
          const hint = entry.status === 'sealed' && !entry.readable
            ? entry.page.seal?.kind === 'road'
              ? `Sealed with ${entry.page.seal.road} wax. Cast a spell of that road nearby.`
              : entry.page.seal?.kind === 'flame'
                ? 'Sealed with flame wax. Hold close to a lamp or fire.'
                : 'Sealed with moon wax. Open under the night sky.'
            : entry.status === 'faded'
              ? `Faded: restore with ${mendMat ? `${mendMat.count} ${nameOf(mendMat.item.slice('item:'.length))}` : '1 Ink'}`
              : entry.status === 'half_only'
                ? 'One half of a torn page — find the other half.'
                : entry.status === 'torn_ready'
                  ? `Torn halves ready — join with ${mendMat ? `${mendMat.count} ${nameOf(mendMat.item.slice('item:'.length))}` : '1 Glue'}`
                  : entry.earnedHint;
          return {
            number: entry.page.number,
            itemKind,
            status: entry.status,
            hint,
            canMend: entry.canMend,
            mendLabel: entry.page.state === 'torn' ? 'Join halves' : 'Restore ink',
          };
        }),
        materials: trail.binding.materials.map(({ item, count }) => {
          const itemKind = item.slice('item:'.length);
          return { itemKind, name: nameOf(itemKind), needed: count, carried: countOf(itemKind) };
        }),
        canBind: progress.canBind,
      });
    }
    const activeJob = facts.bookbinding?.job ?? null;
    let job: UiBookbindingJob | null = null;
    if (activeJob !== null) {
      const nowTick = this.clock.at(this.now());
      const span = Math.max(1, Number(activeJob.endsTick - activeJob.startTick));
      const done = Math.max(0, Number(nowTick - activeJob.startTick));
      const remainingTicks = Math.max(0, Number(activeJob.endsTick - nowTick));
      job = {
        kind: activeJob.kind,
        label: activeJob.kind === 'mend' ? `Mending ${nameOf(activeJob.outputItemKind)}` : `Binding ${nameOf(activeJob.outputItemKind)}`,
        outputItemKind: activeJob.outputItemKind,
        progress: Math.min(1, done / span),
        remainingSeconds: remainingTicks / AUTHORITY_HZ,
        ready: nowTick >= activeJob.endsTick,
      };
    }
    const chosen = trails.find((t) => t.slug === this.selectedTrail)?.slug ?? trails[0]?.slug ?? null;
    return { id: 'bookbinding', title: `${facts.title} · Binding`, trails, selected: chosen, job };
  }

  /** What the skills of the smith change about this piece. */
  private termsOf(recipe: RecipeDefinition): BenchWorkTerms {
    const { registry, ranks } = this.facts!;
    if (this.terms?.recipe !== recipe || this.terms.ranks !== ranks) this.terms = { recipe, ranks, are: benchWorkTerms(registry, recipe, ranks) };
    return this.terms.are;
  }
  private terms: { readonly recipe: RecipeDefinition; readonly ranks: TradeBenchFacts['ranks']; readonly are: BenchWorkTerms } | null = null;

  /** The piece on the anvil as it is now, or null when none lies on this one. */
  private forgeModel(): UiForgeModel | null {
    const facts = this.facts, hot = facts?.hot; if (!facts || !hot) return null;
    const recipe = facts.registry.compiled.recipes[hot.piece.recipeId], piece = this.pieces.find(({ id }) => id === hot.piece.recipeId);
    if (recipe?.blows === undefined || recipe.station !== facts.station || piece === undefined) return null;
    const terms = this.termsOf(recipe);
    const burns = [facts.carried.backpack, facts.carried.hotbar, ...(facts.carried.pouches ?? [])].some(({ slots }) => slots.some((stack) => HEARTH_FUEL.some(({ itemKind }) => itemKind === stack?.itemKind)));
    return { id: 'trade-bench', title: facts.title, name: piece.name, line: piece.line, output: piece.output,
      heat: metalHeat(hot.piece, this.clock.at(this.now()), terms.brightTicks).heat, pumps: hot.piece.pumps, heats: hot.piece.heats, needed: terms.blows ?? recipe.blows, done: hot.piece.done,
      noFuel: hot.fuelHeats === 0 && !burns, hearth: facts.hearth === true, trough: facts.trough === true, experience: piece.experience, cleanExperience: piece.forge?.experience ?? piece.experience };
  }
  private motion(): { readonly leftTicks: number; readonly brightTicks: number; readonly swingMs: number | null } {
    const now = this.now(), piece = this.facts?.hot?.piece, recipe = piece && this.facts!.registry.compiled.recipes[piece.recipeId];
    const { brightTicks } = recipe ? this.termsOf(recipe) : { brightTicks: BRIGHT_TICKS }, state = piece ? metalHeat(piece, this.clock.at(now), brightTicks) : null;
    // The bar runs on from bright into red, so it asks for the time until the metal is dark.
    return { leftTicks: state === null ? 0 : Number(state.leftTicks + (state.heat === 'bright' ? RED_TICKS : 0n)), brightTicks: Number(brightTicks), swingMs: this.struck === null ? null : now - this.struck };
  }
  /** By the clock on the wall and by the world's own, which runs slower on a busy server. */
  private hammerFree(now: number): boolean {
    return (this.struck === null || now - this.struck >= BLOW_MS) && this.clock.at(now) >= (this.facts?.hot?.piece.freeTick ?? 0n);
  }
  /** The hammer goes up at once; the server counts the blow while it falls. */
  private strike(blow: Blow): void {
    const now = this.now();
    if (!this.hammerFree(now)) { this.next = blow; return; }
    const model = this.forgeModel(); if (model === null || model.heat === 'dark' || blowsLeft(model.needed, model.done)[blow] === 0) return;
    this.struck = now; this.next = null; this.commands.strike?.(blow);
  }
  /** Shows what changed since the last picture, and lets a kept blow fall when the hammer is free. */
  private step(): void {
    this.vat?.stepVat(); this.alchemy?.mind.step();
    if (this.forge === null) return;
    if (this.next !== null && this.hammerFree(this.now())) { const blow = this.next; this.next = null; this.strike(blow); }
    const model = this.forgeModel(); if (model === null) return;
    const key = JSON.stringify([model.title, model.name, model.heat, model.pumps, model.heats, model.needed, model.done, model.noFuel, model.hearth, model.trough, model.experience]);
    if (key !== this.forgeKey) { this.forgeKey = key; this.forge.updateForge(model); }
  }
  /** 1 to 4 for the blows, and the space bar for the bellows and the trough. */
  private forgeKeys(key: string, repeat: boolean): boolean {
    const model = this.forgeModel(), blow = (Object.keys(UI_BLOWS) as Blow[])[Number(key) - 1];
    if (model === null || blow === undefined && key !== ' ') return false;
    if (repeat) return true;
    if (blow !== undefined) this.strike(blow);
    else if (Object.values(blowsLeft(model.needed, model.done)).some((left) => left > 0)) { if (model.heat !== 'bright' && model.hearth && !model.noFuel) this.commands.pump?.(); }
    else if (model.heat === 'dark' || model.trough) this.commands.quench?.();
    return true;
  }
  draw(context: CanvasRenderingContext2D): void { if (!this.active) return; this.step(); this.root.drawInContext(context); }
  dispose(): void { this.controller?.dispose(); this.root.dispose(); this.bench = null; this.forge = null; this.bookbinding = null; this.working = null; this.vat = null; this.alchemy = null; }
}
