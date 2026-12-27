import { watchBook, type WatchBook } from './game-host/watch-book.js';
import { skillTrackName } from './wording.js';
import { HearthSealFlow, type HearthSealOffer } from './hearth-seal-flow.js';
import { VillageOrderFlow, type VillageOrderOffer } from './village-order-flow.js';
import type { DialogueChoice, DialogueDefinition, FrameContentDefinition, ContentRegistry, ItemStack, MerchantCartLine } from '@orchard/sim';
import { askedPrice, paidPrice } from '@orchard/sim/town-law';
import { planShopSale, type ShopSalePlan, type ShopSaleState } from '@orchard/sim/shop-appetite';
import { shelfOffers, type ShelfPiece } from '@orchard/sim/shop-shelf';
import { plainestFirst, STARS_MAXIMUM, starredSale } from '@orchard/sim/stars';
import { villageOrderDefinition } from '@orchard/sim/village-orders';
import { ITEM_ECONOMY, merchantOffers, coinPurseFromBronze } from '@orchard/sim/commerce';
import { dialogueDefinition, runtimeDialogueDefinition, dialogueNode, dialogueWorkChoice } from '@orchard/sim/dialogue';
import { hearthRecipeExchangeNpcForRuntimeId } from '@orchard/sim/hearth-seal-exchange';
import { accessibleBackpackCapacity } from '@orchard/sim/inventory-layout';
import { BASE_BACKPACK_CAPACITY, itemDefinition, maxStackFor } from '@orchard/sim/item-containers';
import { wantsQuiet } from '@orchard/sim/living/quiet-greetings';
import { runtimeQuestDefinition, questDefinition } from '@orchard/sim/quests';
import { furnitureShopDetails } from './furniture-shop-details.js';
import type { OverworldUiInventorySlot, OverworldUiItemArt } from './overworld-ui.js';
import { BACKPACK_EQUIPMENT_INDEX, isAccessibleCarriedCell, isOccupiedCell } from './player-cells.js';
import type { UiRect } from './geometry.js';
import { boundedStepperValue } from './bounded-stepper.js';
import type { UiKitArt } from './kit/components/art.js';
import { uiDialogue, type UiDialogueChoice, type UiDialogueElement, type UiDialogueTime } from './kit/components/dialogue.js';
import { uiMerchant, type UiMerchantModel, type UiMerchantElement, type UiMerchantSellCell, type UiMerchantSellInventory } from './kit/components/merchant.js';
import { uiMerchantPanel, type UiMerchantPanelModel, type UiMerchantPanelElement } from './kit/components/merchant-panels.js';
import type { UiButtonModifiers } from './kit/components/button.js';
import { uiPurseLabel } from './kit/components/purse.js';
import { uiButton } from './kit/components/button.js';
import { uiText } from './kit/components/text.js';
import { uiWindow } from './kit/components/window.js';
import { uiFixed } from './kit/layout/box.js';
import { shopFullness, shopWishRows } from './shop-fullness.js';
import { unionChoice, unionPanel, unionStep, type GuildStanding, type UnionStep } from './farmers-union-panel.js';
import { farmersUnion, memberBuyPrice, memberSale, openShelves, paidRank } from '@orchard/sim/farmers-union';
import { UiElement, type UiElementKey } from './kit/runtime/element.js';
import { UiRoot } from './kit/runtime/root.js';
export interface NpcInteractionModel {
    readonly socialGreeting?: string;
    readonly standing?: { readonly name: string; readonly word: string; readonly greeting?: string };
    readonly interactionSessionKey: string;
    readonly knownRecipeIds?: readonly string[];
    readonly sealSessionKey?: string;
    readonly villageOrders?: readonly VillageOrderOffer[];
    readonly orderSessionKey?: string;
    readonly width: number;
    readonly height: number;
    readonly npcId: bigint;
    readonly dialogueId: string;
    readonly shopId?: string;
    readonly nodeId: string;
    readonly balanceBronze: bigint;
    readonly inventory: readonly OverworldUiInventorySlot[];
    /** Effective player capacity already projected from equipment and unlocks. */
    readonly backpackSlotCapacity?: number;
    readonly sellPriceOverrides?: Readonly<Record<string, number>>;
    /** What this shop asks more and pays less now, in thousandths, because it remembers the player. The overrides hold it already. */
    readonly dearerPermille?: number;
    /** What a keeper who was called out of bed asks more. They pay as always. */
    readonly nightDearerPermille?: number;
    /** How full the shops are for this player (Farm-D5). Omitted: every item sells at its full price. */
    readonly shopSale?: ShopSaleState;
    /** Furniture other players sold here. */
    readonly shelf?: readonly ShelfPiece[];
    /** The guilds the player has to do with, and the real time their dues are counted by. */
    readonly guilds?: readonly GuildStanding[];
    readonly realMicros?: bigint;
    /** Changes whenever the carried inventory does; the Sell tab's work is cached by it (0 or omitted: never cached). */
    readonly inventoryRevision?: number;
    /** The player's selected hotbar slot, marked on the Sell tab's footer hotbar. */
    readonly selectedSlot?: number;
    readonly quests?: readonly {
        readonly questId: string;
        readonly state: string;
    }[];
    readonly questTalk?: NpcQuestTalk | null;
    /** This person has jobs to give away. */
    readonly hasWork?: boolean;
    /** What this person says of the day in place of the first words of their dialogue; a quest goes before it. */
    readonly greeting?: string;
    readonly touchControls?: boolean;
    readonly contentRegistry?: ContentRegistry;
}
/** What a person has to say for a quest, as the world shows it to this player. */
export interface NpcQuestTalk {
    readonly nodeId: string;
    /** For an answer that does not wait: the part of the time that is left, and whether it is nearly over. */
    readonly time?: UiDialogueTime;
    readonly menu: readonly { readonly id: string; readonly label: string; readonly sign?: string | undefined; readonly resetMicros?: bigint | undefined; readonly note?: string | undefined }[];
    readonly page?: {
        readonly speaker: string;
        /** The item that this is about, where nobody speaks. */
        readonly item?: string;
        readonly body: string;
        readonly book?: WatchBook;
        readonly letter?: boolean;
        readonly shop?: Required<Pick<UiMerchantModel, 'tab' | 'rows' | 'offers' | 'notice'>>;
        readonly answers: readonly { readonly id: string; readonly label: string; readonly tone?: string | undefined; readonly note?: string | undefined; readonly lacks?: string | undefined; readonly final: boolean }[];
    } | undefined;
    /** What this person says to this player first, in place of their usual words. */
    readonly greeting?: string | undefined;
    /** Somebody who stands in for them: only their work is offered, and under this name. */
    readonly standIn?: string | undefined;
}
type NpcChoice = DialogueChoice & Pick<UiDialogueChoice, 'note' | 'disabled' | 'completed'>;
export function npcInteractionFrame(model: NpcInteractionModel): FrameContentDefinition | null {
    const registry = model.contentRegistry;
    const definition = registry === undefined ? null : runtimeDialogueDefinition(registry, model.dialogueId);
    const node = definition === null ? null : dialogueNode(definition, model.nodeId);
    if (node?.mode !== 'shop' || node.frameId === undefined)
        return null;
    const frame = registry?.frames.get(node.frameId);
    return frame?.retired !== true && frame?.presentation?.surface === 'merchant' ? frame : null;
}
export interface NpcInteractionCallbacks {
    readonly unlockHearthLegendaryRecipe?: (offer: HearthSealOffer) => Promise<void>;
    readonly fulfillVillageOrder?: (offer: VillageOrderOffer) => Promise<void>;
    /** Opens the board with the jobs of the person one speaks with. */
    readonly openWork?: () => void;
    readonly payUnionDues?: (periods: number) => Promise<void>;
    readonly leaveGuild?: (guildId: string) => Promise<void>;
    readonly chooseDialogueOption: (choiceId: string) => void;
    readonly closeDialogue: () => void;
    /** Sorts the player's backpack (the merchant's Sell pane offers the same sort as every inventory pane). */
    readonly sortBackpack?: () => void;
    readonly buy: (lines: readonly MerchantCartLine[]) => Promise<void>;
    readonly sell: (lines: readonly MerchantCartLine[]) => Promise<void>;
}
export type NpcInteractionPortraitDrawer = (context: CanvasRenderingContext2D, npcId: bigint, rect: UiRect) => void;
interface ShopRow {
    readonly itemKind: string;
    readonly name: string;
    readonly unitPrice: number;
    readonly maximumQuantity: number;
    readonly ownedQuantity?: number;
}
export interface NpcShopState {
    readonly tab: 'buy' | 'sell';
    readonly lines: readonly MerchantCartLine[];
    readonly totalBronze: bigint;
    readonly affordable: boolean;
    readonly canCommit: boolean;
    readonly pending: boolean;
}
export function dialogueChoiceIsAvailable(choice: DialogueChoice, quests: readonly {
    readonly questId: string;
    readonly state: string;
}[] = [], registry?: ContentRegistry): boolean {
    if (choice.quest === undefined)
        return true;
    const definition = registry === undefined
        ? questDefinition(choice.quest.questId)
        : runtimeQuestDefinition(registry, choice.quest.questId);
    if (definition === null)
        return false;
    const row = quests.find((quest) => quest.questId === choice.quest?.questId);
    if (choice.quest.requires !== 'available')
        return row?.state === choice.quest.requires;
    if (row !== undefined)
        return false;
    return definition.prerequisiteQuestIds?.every((questId) => (quests.some((quest) => quest.questId === questId && quest.state === 'turned_in'))) !== false;
}
/** The sign of an answer: written with it, or found where it leads. "What if I need tools?" on the way to a quest shows the mark
 * like the answer that takes it. The way back to the first words does not count, or every answer would lead everywhere. */
export function dialogueChoiceSign(definition: DialogueDefinition, choice: DialogueChoice, quests?: Parameters<typeof dialogueChoiceIsAvailable>[1], registry?: ContentRegistry): DialogueChoice['questMarker'] {
    if (choice.questMarker !== undefined)
        return choice.questMarker;
    const seen = new Set<string>([definition.initialNodeId]), signs = new Set<string>(), ways = [choice];
    for (const way of ways) {
        if (!dialogueChoiceIsAvailable(way, quests, registry))
            continue;
        if (way.quest?.action === 'turn_in')
            signs.add('complete');
        else if (way.quest?.action === 'accept')
            signs.add('offer');
        if (way.nextNodeId === null || seen.has(way.nextNodeId))
            continue;
        seen.add(way.nextNodeId);
        const node = dialogueNode(definition, way.nextNodeId);
        if (node?.mode === 'dialogue')
            ways.push(...node.choices);
    }
    return signs.has('complete') ? 'complete' : signs.has('offer') ? 'offer' : undefined;
}
export function dialogueChoiceRewardTooltip(choice: DialogueChoice | null | undefined, registry?: ContentRegistry): string | null {
    if (choice?.quest?.action !== 'turn_in')
        return null;
    const definition = registry === undefined
        ? questDefinition(choice.quest.questId)
        : runtimeQuestDefinition(registry, choice.quest.questId);
    if (definition === null)
        return null;
    const rewards: string[] = [];
    const purse = coinPurseFromBronze(definition.rewards.bronze);
    if (purse.gold > 0n)
        rewards.push(`${purse.gold} gold`);
    if (purse.silver > 0)
        rewards.push(`${purse.silver} silver`);
    if (purse.bronze > 0)
        rewards.push(`${purse.bronze} bronze`);
    for (const reward of definition.rewards.experience) {
        rewards.push(`${reward.amount} ${skillTrackName(reward.track)} XP`);
    }
    for (const reward of definition.rewards.items) {
        const name = itemPresentationName(reward.itemKind, registry);
        rewards.push(`${name} ×${reward.count}`);
    }
    if (definition.rewards.homesteadSizeTier !== undefined) {
        rewards.push(`Homestead tier ${definition.rewards.homesteadSizeTier}`);
    }
    return `Rewards: ${rewards.length > 0 ? rewards.join(' / ') : 'none'}`;
}
function itemPresentationName(itemKind: string, registry?: ContentRegistry): string {
    if (registry === undefined)
        return itemDefinition(itemKind)?.displayName ?? itemKind.replaceAll('_', ' ');
    const definition = registry.items.get(`item:${itemKind}`);
    return definition === undefined || definition.retired === true
        ? itemKind.replaceAll('_', ' ')
        : definition.displayName;
}
export function contractNote(note: string | undefined, reset: bigint | undefined, now: bigint | undefined) {
    if (reset === undefined || now === undefined || now >= reset) return note;
    const minutes = Number(reset - now) / 60_000_000;
    const wait = minutes < 60 ? Math.ceil(minutes) + ' min' : Math.ceil(minutes / 60) + ' h';
    return `${note} · Full pay again in ${wait}`;
}

/** A stable retained root; the game runtime owns blocking priority and native input. */
/** What one came back for stands first, then what is new; everything else keeps its place. */
const questsFirst = (choices: readonly NpcChoice[]): readonly NpcChoice[] => (['complete', 'offer', undefined] as const).flatMap(sign => choices.filter(choice => choice.questMarker === sign));

export class NpcInteractionUi {
    readonly root: UiRoot;
    readonly sealFlow = new HearthSealFlow();
    readonly orderFlow = new VillageOrderFlow();
    private model: NpcInteractionModel | null = null;
    private scope: string | null = null;
    private epoch = 0;
    private pointed = '';
    private requestToken = 0;
    private cartGestureKey = '';
    private tab: 'buy' | 'sell' = 'buy';
    private readonly buyQuantities = new Map<string, number>();
    private readonly sellQuantities = new Map<string, number>();
    private transactionPending = false;
    private filterText = '';
    private notice = '';
    private sealsOpen = false;
    private sealPage = 0;
    private ordersOpen = false;
    private unionOpen = false;
    private unionStep: UnionStep | null = null;
    private unionPending = false;
    private unionNotice = '';
    private inspectingItemKind: string | null = null;
    private readonly host: UiElement;
    private viewKey = '';
    private letter: UiElement | null = null;
    private book: ReturnType<typeof watchBook> | null = null;
    private dialogue: UiDialogueElement | null = null;
    private merchant: UiMerchantElement | null = null;
    private panel: UiMerchantPanelElement | null = null;
    constructor(art: UiKitArt, private readonly itemArt: OverworldUiItemArt, private readonly callbacks: NpcInteractionCallbacks, private readonly drawPortrait: NpcInteractionPortraitDrawer = () => undefined) {
        this.root = new UiRoot({ art, scale: 1, label: 'NPC interaction' });
        this.host = new UiElement({ id: 'game.npc.host', focusable: true, props: { touchScroll: true, singlePointer: true, focusChrome: true }, style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow', zLayer: 'modal', visible: false }, onKeyCapture: event => this.key(event) });
        this.root.mount(this.host);
    }
    get active(): boolean { return this.model !== null; }
    private get node() { const model = this.model; if (!model)
        return null; const said = this.questPage; if (said)
        return { id: model.nodeId, speaker: said.speaker, body: said.body, mode: 'dialogue' as const, choices: [] }; const definition = model.contentRegistry === undefined ? dialogueDefinition(model.dialogueId) : runtimeDialogueDefinition(model.contentRegistry, model.dialogueId); const node = definition === null ? null : dialogueNode(definition, model.nodeId), talk = model.questTalk, greeting = talk?.greeting ?? (talk?.standIn === undefined ? model.greeting : undefined);
        return node === null || definition === null || (greeting ?? talk?.standIn) === undefined ? node : { ...node, speaker: talk?.standIn ?? node.speaker, body: greeting !== undefined && node.id === definition.initialNodeId ? greeting : node.body }; }
    /** The page of a quest that is open. The row that names it and the page itself come together. */
    private get questPage() { const talk = this.model?.questTalk; return talk && talk.nodeId === this.model?.nodeId ? talk.page : undefined; }
    get shopOpen(): boolean { return !!this.questPage?.shop || this.node?.mode === 'shop'; }
    /** Where the open window begins: a short message goes above it, not behind it. Null while nothing is open. */
    get windowTop(): number | null { const open = this.book?.frame ?? this.letter ?? this.panel ?? this.merchant ?? this.dialogue; return this.model === null || open === null ? null : open.rect.y; }
    get filterValue(): string { return this.filterText; }
    focus(): void { if (this.active)
        this.root.focus.set(this.host, 'keyboard'); }
    dispose(): void { this.epoch++; this.root.dispose(); }
    /** Moves the focus to an answer as soon as it stands there. */
    pointAt(id: string): void { this.pointed = `dialogue:${id}`; }
    draw(context: CanvasRenderingContext2D): void { if (this.active)
        this.root.drawInContext(context); }
    setFilterText(value: string): void { const next = value.replace(/[\r\n]/g, '').slice(0, 32); if (next === this.filterText)
        return; this.filterText = next; this.refresh(); }
    update(model: NpcInteractionModel | null): void {
        const scope = model === null ? null : JSON.stringify([model.interactionSessionKey, model.npcId.toString(), model.dialogueId, model.nodeId, model.shopId]);
        if (scope !== this.scope) {
            this.scope = scope;
            this.epoch++;
            this.requestToken++;
            this.transactionPending = false;
            this.buyQuantities.clear();
            this.sellQuantities.clear();
            this.tab = 'buy';
            this.filterText = '';
            this.notice = '';
            this.sealsOpen = false;
            this.ordersOpen = false;
            this.unionOpen = false;
            this.unionStep = null;
            this.unionPending = false;
            this.unionNotice = '';
            this.sealPage = 0;
            this.inspectingItemKind = null;
            this.pointed = '';
            this.retireView();
        }
        this.model = model;
        this.sealFlow.update(model?.knownRecipeIds === undefined ? null : model.sealSessionKey ?? null, model?.npcId ?? null, model?.nodeId ?? null, model?.contentRegistry, new Set(model?.knownRecipeIds ?? []));
        this.orderFlow.update(model?.orderSessionKey ?? null, model?.npcId ?? null, model?.villageOrders ?? []);
        this.sealPage = Math.min(this.sealPage, Math.max(0, Math.ceil(this.sealFlow.offers.length / 6) - 1));
        if (!this.sealExchangeAvailable())
            this.sealsOpen = false;
        if (this.inspectingItemKind && (!furnitureShopDetails(model?.contentRegistry, this.inspectingItemKind) || !this.allShopRows('buy').some(row => row.itemKind === this.inspectingItemKind)))
            this.inspectingItemKind = null;
        this.reconcileCartQuantities();
        this.refresh();
    }
    private retireView(): void { for (const child of [...this.host.children])
        child.dispose(); this.letter = null; this.book = null; this.dialogue = null; this.merchant = null; this.panel = null; this.viewKey = ''; }
    private refresh(): void {
        // A held confirmation belongs to the displayed tab, quantities and prices.
        // Retain controls/focus for ordinary snapshots, but never reinterpret its
        // release as a different transaction after a shortcut or authority update.
        const state = this.shopState;
        const rows = this.allShopRows();
        const cartGestureKey = this.shopOpen ? JSON.stringify([
            this.scope, state.tab, state.canCommit, state.pending,
            state.lines.map(line => [line.itemKind, line.quantity,
                rows.find(row => row.itemKind === line.itemKind)?.unitPrice]),
            state.tab === 'sell' ? String(state.totalBronze) : '',
        ]) : '';
        if (cartGestureKey !== this.cartGestureKey) {
            this.root.input.cancelPointers();
            this.cartGestureKey = cartGestureKey;
        }
        const model = this.model, node = this.node;
        this.host.setStyle({ visible: !!model && !!node });
        if (!model || !node) {
            this.retireView();
            this.root.focus.set(null);
            return;
        }
        this.root.resize(model.width, model.height);
        const frame = npcInteractionFrame(model);
        const panelModel = this.panelModel();
        const letter = this.questPage?.letter ? this.questPage : undefined;
        const key = letter ? `letter:${model.nodeId}` : panelModel ? 'panel' : this.shopOpen ? `merchant:${frame?.style ?? 'tonal'}` : model.touchControls ? 'dialogue-touch' : 'dialogue';
        const focus = this.root.focus.current?.disposed ? undefined : this.root.focus.current?.id;
        if (key !== this.viewKey) {
            this.retireView();
            this.viewKey = key;
            this.host.setStyle(key.startsWith('dialogue')
                ? { direction: 'column', justify: 'end', padding: { bottom: 6 } }
                : { direction: 'row', justify: 'center', padding: 0 });
            if (letter) {
                const close = () => this.callbacks.closeDialogue();
                this.letter = uiWindow({ id: 'talk.letter', title: letter.speaker, frame: 'letter', onClose: close,
                    layout: { direction: 'column', width: uiFixed(312), gap: 8 },
                    children: [uiText(letter.body, { role: 'body', overflow: 'wrap', layout: { alignSelf: 'stretch' } }),
                        uiButton({ id: 'letter.close', label: 'Put it back', size: model.touchControls ? 'md' : 'sm', onPress: close })] });
                this.host.append(this.letter);
            } else if (panelModel) {
                this.panel = uiMerchantPanel({ model: panelModel, select: id => this.selectPanel(id), confirm: event => this.confirmPanel(event), back: () => this.back(), close: () => this.back(true), page: delta => { this.sealPage = Math.max(0, Math.min(Math.ceil(this.sealFlow.offers.length / 6) - 1, this.sealPage + delta)); this.refresh(); } });
                this.host.append(this.panel);
            }
            else if (this.shopOpen) {
                this.merchant = uiMerchant({ model: this.merchantModel(), style: frame?.style, artwork: this.itemArt, onTab: tab => this.selectTab(tab),
                    onOffer: id => this.callbacks.chooseDialogueOption(id), onFilter: query => this.setFilterText(query), onQuantity: (id, value) => this.setQuantity(id, value), onSellCell: (cell, one) => this.sellCell(cell, one), ...(this.callbacks.sortBackpack ? { onSortBackpack: () => this.callbacks.sortBackpack!() } : {}), onCommit: () => this.commitCart(), onBack: () => this.callbacks.chooseDialogueOption('back'), onClose: () => this.callbacks.closeDialogue(), onSeals: () => { this.sealsOpen = true; this.refresh(); }, canInspect: id => !!furnitureShopDetails(this.model?.contentRegistry, id), onInspect: id => { if (this.tab === 'buy' && this.allShopRows().some(row => row.itemKind === id)) {
                        this.inspectingItemKind = id;
                        this.refresh();
                    } } });
                this.host.append(this.merchant);
            }
            else {
                this.dialogue = uiDialogue({ touch: model.touchControls, typewriter: true, artwork: this.itemArt, model: this.dialogueModel(),
                    onLink: target => { if (target.kind === 'page' && target.anchor === 'watch-book') this.openBook(); }, choose: id => this.chooseChoice(id), onClose: () => this.callbacks.closeDialogue(), portrait: (context, rect) => this.drawPortrait(context, this.model?.npcId ?? 0n, rect) });
                this.host.append(this.dialogue);
            }
        }
        this.dialogue?.updateDialogue(this.dialogueModel());
        this.merchant?.updateMerchant(this.merchantModel());
        if (panelModel)
            this.panel?.updatePanel(panelModel);
        // Keep the conversation low so the world remains visible above the speaker.
        (this.letter ?? this.panel ?? this.merchant ?? this.dialogue)?.setStyle({ maxWidth: uiFixed(Math.max(0, model.width - 8)), maxHeight: uiFixed(Math.max(0, model.height - 8)), visible: true });
        if (this.book && this.questPage?.book) {
            this.dialogue?.setStyle({ display: 'none' });
            this.book.frame.setStyle({ maxWidth: uiFixed(model.width - 8), maxHeight: uiFixed(model.height - 12) });
            this.book.update(this.questPage.book, model.height, model.questTalk?.time);
        }
        this.root.arrange();
        if (this.dialogue && !this.root.focus.current)
            this.focus();
        const pointed = this.pointed === '' ? undefined : this.root.entries().find(entry => entry.element.id === this.pointed)?.element;
        if (pointed) { this.pointed = ''; this.root.focus.set(pointed, 'keyboard'); return; }
        if (focus && (!this.root.focus.current || this.root.focus.current === this.host)) {
            const target = this.root.entries().find(entry => entry.element.id === focus)?.element;
            this.root.focus.set(target ?? this.host, 'keyboard');
        }
    }
    /** The first words and what follows them. Whoever asks to be left alone says only that; the answers stay. */
    private words(): string {
        const first = this.model?.questTalk?.greeting === undefined ? this.model?.socialGreeting : undefined;
        const warm = !first && !this.questPage && this.model?.nodeId === 'greeting' ? this.model.standing?.greeting : undefined;
        return wantsQuiet(first) ? first! : [first || warm, this.node?.body].filter(Boolean).join(' ');
    }
    private dialogueModel() { const node = this.node; return { id: `${this.epoch}:${this.model?.nodeId}`, speaker: node?.speaker ?? '', ...(this.questPage?.item === undefined ? {} : { item: this.questPage.item }), standing: this.model?.standing ? this.model.standing.name + ' · ' + this.model.standing.word : undefined, ...(this.questPage && this.model?.questTalk?.time ? { time: this.model.questTalk.time } : {}), body: this.words(), choices: this.allDialogueChoices().map(choice => ({ id: choice.id, label: choice.label, tone: choice.tone === 'accept' ? 'success' as const : choice.tone === 'decline' ? 'danger' as const : 'neutral' as const, ...(choice.completed && { completed: true }), marker: choice.questMarker === 'offer' ? this.itemArt.quest_offer : choice.questMarker === 'complete' ? this.itemArt.quest_complete : undefined, tooltip: dialogueChoiceRewardTooltip(choice, this.model?.contentRegistry), ...(choice.note === undefined ? {} : { note: choice.note }), ...(choice.disabled === undefined ? {} : { disabled: choice.disabled }) })) }; }
    /** How many of an item the player carries anywhere, shown as "You have N" on the buy tab. */
    private ownedCount(itemKind: string): number { return (this.model?.inventory ?? []).reduce((sum, slot) => sum + (slot.itemKind === itemKind ? Math.max(0, slot.quantity) : 0), 0); }
    private saleState(): ShopSaleState | undefined { return this.model?.shopSale && { ...this.model.shopSale, buyer: this.model.npcId }; }
    /** What the picked goods sell for now that shops get full; the world pays by the same rule. */
    private salePlan(lines: readonly MerchantCartLine[]): ShopSalePlan | null {
        const registry = this.model?.contentRegistry, sale = this.saleState();
        if (registry === undefined || sale === undefined) return null;
        return planShopSale(registry, this.starredLines(registry, lines), sale);
    }
    /** The picked goods by what they pay: the plainest of them go first, as the world takes them. */
    private starredLines(registry: ContentRegistry, lines: readonly MerchantCartLine[]) {
        const prices = new Map(this.allShopRows('sell').map(row => [row.itemKind, row.unitPrice])), capacity = this.backpackCapacity();
        const carried = (this.model?.inventory ?? []).filter(slot => isAccessibleCarriedCell(slot, capacity) && isOccupiedCell(slot));
        return memberSale(registry, starredSale(registry, lines.flatMap(line => plainestFirst(carried, line.itemKind, line.quantity)), itemKind => prices.get(itemKind) ?? 0), this.model?.npcId, this.unionRank());
    }
    /** What one of the picked goods brings on average, for its line in the ledger. */
    private pickedPrice(row: ShopRow): number {
        const registry = this.model?.contentRegistry, quantity = this.sellQuantities.get(row.itemKind) ?? 0;
        if (registry === undefined || quantity < 1) return row.unitPrice;
        const lines = this.starredLines(registry, [{ itemKind: row.itemKind, quantity }]);
        return lines.length === 0 ? row.unitPrice : Math.floor(lines.reduce((sum, line) => sum + line.quantity * line.unitPriceBronze, 0) / lines.reduce((sum, line) => sum + line.quantity, 0));
    }
    private selectTab(tab: 'buy' | 'sell'): void {
        if (this.questPage?.shop) { this.callbacks.chooseDialogueOption(`shop:${tab}`); return; }
        this.tab = tab;
        this.inspectingItemKind = null;
        this.refresh();
    }
    private merchantModel() {
        const shop = this.questPage?.shop;
        if (shop) return { ...shop, speaker: this.questPage!.speaker, title: this.questPage!.speaker,
            balanceBronze: this.model!.balanceBronze, totalBronze: 0n, canCommit: false, pending: false, filter: '', touch: !!this.model?.touchControls };
        const state = this.shopState, selling = this.tab === 'sell'; const plan = selling ? this.salePlan(state.lines) : null, full = plan && shopFullness(this.model!.contentRegistry!, plan, this.saleState()!, this.allShopRows('sell')); return { speaker: this.node?.speaker ?? '', title: npcInteractionFrame(this.model!)?.title, tab: this.tab,
        // Selling picks from the shared player inventory pane; the ledger lists what is picked (BUG-067).
        ...(selling ? { sell: this.sellInventory(), ...(plan ? { wishes: shopWishRows(this.model!.contentRegistry!, this.saleState()!) } : {}) } : {}),
        rows: (selling ? this.allShopRows('sell').filter(row => (this.sellQuantities.get(row.itemKind) ?? 0) > 0).map(row => ({ ...row, unitPrice: this.pickedPrice(row) })) : this.shopRows()).map(row => ({ ...row, ownedQuantity: row.ownedQuantity ?? this.ownedCount(row.itemKind), quantity: this.cartQuantities().get(row.itemKind) ?? 0, ...(full?.reduced[row.itemKind] ? { reducedQuantity: full.reduced[row.itemKind]! } : {}) })), balanceBronze: this.model?.balanceBronze ?? 0n, totalBronze: state.totalBronze, pending: state.pending, canCommit: state.canCommit, filter: this.filterText, compact: (this.model?.width ?? 0) < 600, height: this.model?.height, width: this.model?.width, touch: this.model?.touchControls, sealsAvailable: this.sealExchangeAvailable(), notice: this.notice || (full?.text ?? '') }; }
    /** What an order wants, with the stars it asks for. */
    private orderedGoods({ id, itemKind, quantity }: VillageOrderOffer): string {
        const registry = this.model?.contentRegistry, stars = registry === undefined ? undefined : villageOrderDefinition(registry, id)?.stars;
        return `${quantity} ${itemPresentationName(itemKind, registry)}${stars === undefined ? '' : stars === STARS_MAXIMUM ? `, ${stars} stars` : `, ${stars} ${stars === 1 ? 'star' : 'stars'} or more`}`;
    }
    /** The rank the shops of the farmers' union go by. The world decides by the same rule. */
    private unionRank(): number {
        const registry = this.model?.contentRegistry;
        return registry === undefined ? 0 : paidRank(farmersUnion(registry), this.model?.guilds ?? [], this.model?.realMicros ?? 0n);
    }
    private askUnion(): void {
        const step = this.unionStep, registry = this.model?.contentRegistry, rules = registry === undefined ? null : farmersUnion(registry);
        if (step === null || rules === null || this.unionPending) return;
        const epoch = this.epoch, current = () => epoch === this.epoch && !this.root.disposed;
        this.unionPending = true; this.unionNotice = ''; this.refresh();
        void (step.kind === 'pay' ? this.callbacks.payUnionDues!(step.periods) : this.callbacks.leaveGuild!(rules.guild))
            .then(() => { if (current()) this.unionStep = null; }, () => { if (current()) this.unionNotice = 'That did not work. Nothing was paid.'; })
            .finally(() => { if (current()) { this.unionPending = false; this.refresh(); } });
    }
    private panelModel(): UiMerchantPanelModel | null {
        if (this.unionOpen && this.model?.contentRegistry !== undefined)
            return unionPanel({ registry: this.model.contentRegistry, guilds: this.model.guilds ?? [], npcId: this.model.npcId, nowMicros: this.model.realMicros ?? 0n, balanceBronze: this.model.balanceBronze, step: this.unionStep, pending: this.unionPending, notice: this.unionNotice });
        if (this.sealsOpen) {
            const flow = this.sealFlow, review = flow.review;
            return { id: review ? `seal:${review.recipeId}:${review.expectedContentHash}` : `seals:${this.sealPage}`, title: 'Legendary recipe exchange', lines: review ? [review.title, `Unlock recipe: ${review.expectedSeals} guardian seals`, 'Seals must be in your hotbar or backpack.', 'Close the shop; press O to claim rewards.', 'Learn once; craft copies at a workbench.'] : flow.offers.length ? [] : ['No legendary recipes available.'], rows: review ? [] : flow.offers.slice(this.sealPage * 6, this.sealPage * 6 + 6).map((offer, index) => ({ id: offer.recipeId, label: `${index + 1}. ${offer.title}`, detail: `${offer.expectedSeals} seals` })), notice: flow.notice, pending: flow.pending, confirmLabel: review ? 'Unlock' : undefined, canConfirm: !!review && !flow.pending, backLabel: review && !flow.pending ? 'Back' : 'Close', page: this.sealPage, pages: Math.max(1, Math.ceil(flow.offers.length / 6)) };
        }
        if (this.ordersOpen) {
            const flow = this.orderFlow, review = flow.review;
            return { id: review ? `order:${review.id}:${review.revision}:${review.contentHash}` : 'orders', title: 'Village orders', lines: [flow.milestone?.milestoneTitle ?? '', flow.milestone?.milestoneProgress ?? '', ...(review ? ['You deliver', this.orderedGoods(review), `Sale value: ${review.saleValueBronze} bronze`, `Order bonus: ${review.bonusBronze} bronze`, `You receive: ${review.totalBronze} bronze`] : flow.offers.length ? [] : ['No orders available.'])].filter(Boolean), rows: review ? [] : flow.offers.map((offer, index) => ({ id: offer.id, label: `${index + 1}. ${this.orderedGoods(offer)}`, detail: `Receive ${offer.totalBronze} bronze` })), notice: flow.notice, pending: flow.pending, confirmLabel: review ? 'Deliver' : undefined, canConfirm: !!review && !flow.pending, backLabel: review && !flow.pending ? 'Back' : 'Close' };
        }
        const detail = this.inspectingItemKind ? furnitureShopDetails(this.model?.contentRegistry, this.inspectingItemKind) : null;
        if (detail) {
            const row = this.allShopRows('buy').find(row => row.itemKind === this.inspectingItemKind);
            return { id: `furniture:${this.inspectingItemKind}`, title: detail.name, lines: [...detail.lines, `Price: ${uiPurseLabel(BigInt(row?.unitPrice ?? 0))}`], rows: [], notice: '', pending: this.transactionPending, confirmLabel: 'Add to cart', canConfirm: !!row && (this.cartQuantities('buy').get(row.itemKind) ?? 0) < row.maximumQuantity, backLabel: 'Catalogue', image: this.itemArt[detail.itemKind] };
        }
        return null;
    }
    private selectPanel(id: string): void { if (this.sealsOpen)
        this.sealFlow.select(id);
    else if (this.ordersOpen)
        this.orderFlow.select(id);
    else if (this.unionOpen && !this.unionPending) {
        this.unionStep = unionStep(id);
        this.unionNotice = '';
    } this.refresh(); }
    private confirmPanel(event: UiButtonModifiers = {}): void {
        if (this.sealsOpen && this.callbacks.unlockHearthLegendaryRecipe) {
            const epoch = this.epoch;
            void this.sealFlow.unlock(this.callbacks.unlockHearthLegendaryRecipe).finally(() => { if (epoch === this.epoch && !this.root.disposed)
                this.refresh(); });
        }
        else if (this.ordersOpen && this.callbacks.fulfillVillageOrder) {
            const epoch = this.epoch;
            void this.orderFlow.deliver(this.callbacks.fulfillVillageOrder).finally(() => { if (epoch === this.epoch && !this.root.disposed)
                this.refresh(); });
        }
        else if (this.unionOpen)
            this.askUnion();
        else if (this.inspectingItemKind && !this.transactionPending) {
            const row = this.allShopRows('buy').find(row => row.itemKind === this.inspectingItemKind);
            if (row)
                this.setQuantity(row.itemKind, boundedStepperValue(this.cartQuantities('buy').get(row.itemKind) ?? 0, 1, 0, row.maximumQuantity, { shift: event.shiftKey, control: event.ctrlKey }));
            this.inspectingItemKind = null;
        }
        this.refresh();
    }
    private openBook(): void {
        const page = this.questPage;
        if (!page?.book || this.book || !this.dialogue) return;
        this.book = watchBook(page.book, () => this.closeBook(), this.model?.touchControls === true);
        this.host.append(this.book.frame);
        this.focus();
        this.refresh();
    }
    private closeBook(): void {
        this.book?.frame.dispose();
        this.book = null;
        this.dialogue?.setStyle({ display: 'flex' });
        this.focus();
        this.refresh();
    }
    private back(close = false): void { if (this.sealsOpen) {
        if (!close && this.sealFlow.review && !this.sealFlow.pending)
            this.sealFlow.cancel();
        else
            this.sealsOpen = false;
    }
    else if (this.ordersOpen) {
        if (!close && this.orderFlow.review && !this.orderFlow.pending)
            this.orderFlow.cancel();
        else
            this.ordersOpen = false;
    }
    else if (this.unionOpen) {
        if (!close && this.unionStep !== null && !this.unionPending)
            this.unionStep = null;
        else
            this.unionOpen = false;
    }
    else if (this.inspectingItemKind)
        this.inspectingItemKind = null;
    else if (this.shopOpen)
        this.callbacks.chooseDialogueOption('back');
    else
        this.callbacks.closeDialogue(); this.refresh(); }
    private key(event: UiElementKey): boolean {
        if (!this.active)
            return false;
        if (this.letter && ['Escape', 'Enter', ' '].includes(event.key)) { this.callbacks.closeDialogue(); return true; }
        if (this.book) {
            if (event.key === 'Escape' || event.key === 'Backspace') { this.closeBook(); return true; }
            return this.book.keyScroll(event.key);
        }
        if (this.root.focus.current?.props['editor']) {
            if (event.key === 'Escape') {
                if (this.filterText)
                    this.setFilterText('');
                else
                    this.focus();
                return true;
            }
            if (event.key === 'Enter') {
                this.focus();
                return true;
            }
            return false;
        }
        if (event.repeat && (['Enter', ' ', 'Escape'].includes(event.key) || /^[1-9lL]$/.test(event.key)))
            return true;
        if (event.key === 'Escape') {
            this.back();
            return true;
        }
        if (this.dialogue && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            const replies = this.root.entries().filter(({ element }) => element.id.startsWith('dialogue:') || (element.id === 'dialogue.speech' && element.focusable));
            if (replies.length) {
                const index = replies.findIndex(entry => entry.element === this.root.focus.current);
                const next = event.key === 'ArrowDown' ? index + 1 : (index < 0 ? replies.length : index) - 1;
                this.root.focus.set(replies[(next + replies.length) % replies.length]!.element, 'keyboard');
                return true;
            }
        }
        if (this.dialogue && (event.key === 'Enter' || event.key === ' ')) {
            if (this.dialogue.finishSpeech()) {
                this.root.arrange();
                this.focus();
                return true;
            }
            if (this.root.focus.current === this.host) {
                if (this.dialogue.handleDialogueKey(event.key)) return true;
                const first = this.root.entries().find(entry => entry.element.id.startsWith('dialogue:'));
                if (first) this.root.focus.set(first.element, 'keyboard');
                return true;
            }
            return false;
        }
        if (event.key === 'Enter' && this.root.focus.current?.kind === 'button')
            return false;
        if (this.sealsOpen || this.ordersOpen || this.unionOpen) {
            if (event.key === 'Enter' && this.panelModel()?.canConfirm) {
                this.confirmPanel();
                return true;
            }
            if ((this.ordersOpen || this.unionOpen) && event.key.toLowerCase() === 'x') {
                this.back(true);
                return true;
            }
            const index = Number(event.key) - 1;
            if (/^[1-6]$/.test(event.key)) {
                const row = this.panelModel()?.rows[index];
                if (row)
                    this.selectPanel(row.id);
                return true;
            }
            if (this.sealsOpen && !this.sealFlow.review && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                this.sealPage = Math.max(0, Math.min(Math.ceil(this.sealFlow.offers.length / 6) - 1, this.sealPage + (event.key === 'ArrowLeft' ? -1 : 1)));
                this.refresh();
                return true;
            }
            return false;
        }
        if (this.inspectingItemKind) {
            if (event.key === 'Enter') {
                this.confirmPanel(event);
                return true;
            }
            return false;
        }
        if (this.shopOpen) {
            if (event.key === '1' || event.key === '2') {
                this.selectTab(event.key === '1' ? 'buy' : 'sell');
                return true;
            }
            if (event.key.toLowerCase() === 'l' && this.sealExchangeAvailable()) {
                this.sealsOpen = true;
                this.refresh();
                return true;
            }
            return false;
        }
        return this.dialogue?.handleDialogueKey(event.key) ?? false;
    }
    private setQuantity(id: string, value: number): void { if (this.transactionPending)
        return; const row = this.allShopRows().find(row => row.itemKind === id); if (!row || !Number.isFinite(value))
        return; this.cartQuantities().set(id, Math.max(0, Math.min(row.maximumQuantity, Math.floor(value)))); this.notice = ''; this.refresh(); }
    private commitCart(): void {
        const state = this.shopState;
        if (!state.canCommit)
            return;
        const epoch = this.epoch, token = ++this.requestToken;
        this.transactionPending = true;
        this.notice = '';
        this.refresh();
        const current = () => epoch === this.epoch && token === this.requestToken && !this.root.disposed;
        let request: Promise<void>;
        try {
            request = state.tab === 'buy' ? this.callbacks.buy(state.lines) : this.callbacks.sell(state.lines);
        }
        catch {
            if (current()) {
                this.transactionPending = false;
                this.notice = 'Transaction rejected. Your cart is unchanged.';
                this.refresh();
            }
            return;
        }
        void request.then(() => { if (!current())
            return; const quantities = this.cartQuantities(state.tab); for (const line of state.lines)
            quantities.set(line.itemKind, 0); }).catch(() => { if (current())
            this.notice = 'Transaction rejected. Your cart is unchanged.'; }).finally(() => { if (current()) {
            this.transactionPending = false;
            this.refresh();
        } });
    }
    private chooseChoice(id: string): void { if (!this.allDialogueChoices().some(choice => choice.id === id))
        return; if (id === 'watch:book' && this.questPage?.book) { this.openBook(); return; } if (id === '__work') { this.callbacks.openWork?.(); return; } if (id === '__village_orders') {
        this.ordersOpen = true;
        this.refresh();
    }
    else if (id === '__leave_tower') {
        const member = this.deskMember();
        if (member && this.callbacks.leaveGuild) {
            const epoch = this.epoch;
            void this.callbacks.leaveGuild(member.guildId).then(() => {
                if (this.epoch === epoch && !this.root.disposed) this.callbacks.closeDialogue();
            }, () => { /* The connection reports a refused departure. */ });
        }
    }
    else if (id === '__union') {
        this.unionOpen = true;
        this.refresh();
    }
    else
        this.callbacks.chooseDialogueOption(id); }
    get shopState(): NpcShopState {
        const quantities = this.cartQuantities();
        const rows = this.allShopRows();
        const lines = rows.flatMap((row): MerchantCartLine[] => {
            const quantity = quantities.get(row.itemKind) ?? 0;
            return quantity > 0 ? [{ itemKind: row.itemKind, quantity }] : [];
        });
        const totalBronze = (this.tab === 'sell' ? this.salePlan(lines)?.totalBronze : undefined) ?? lines.reduce((total, line) => {
            const row = rows.find((candidate) => candidate.itemKind === line.itemKind);
            return total + BigInt(row?.unitPrice ?? 0) * BigInt(line.quantity);
        }, 0n);
        const affordable = this.tab === 'sell' || totalBronze <= (this.model?.balanceBronze ?? 0n);
        return {
            tab: this.tab,
            lines,
            totalBronze,
            affordable,
            canCommit: !this.transactionPending && lines.length > 0 && affordable,
            pending: this.transactionPending,
        };
    }
    private allShopRows(tab: 'buy' | 'sell' = this.tab): ShopRow[] {
        if (this.model === null)
            return [];
        if (tab === 'buy') {
            const shopId = this.model.shopId;
            if (shopId === undefined || shopId.length === 0)
                return [];
            const registry = this.model.contentRegistry;
            if (registry !== undefined) {
                const shop = registry.shops.get(`shop:${shopId}`);
                if (shop === undefined || shop.retired === true)
                    return [];
                const shelves = openShelves(registry, this.model.guilds ?? [], this.model.realMicros ?? 0n), npcId = this.model.npcId, rank = this.unionRank();
                const asked = (itemKind: string, price: number) => memberBuyPrice(registry, itemKind, npcId, rank, askedPrice(price, (this.model?.dearerPermille ?? 0) + (this.model?.nightDearerPermille ?? 0)));
                const shelf = shelfOffers(registry, shopId, this.model.shelf ?? []).map(({ itemKind, quantity, price }): ShopRow => ({
                    itemKind, name: `${registry.items.get(`item:${itemKind}`)!.displayName} (${quantity} left)`, unitPrice: asked(itemKind, price), maximumQuantity: quantity,
                }));
                return [...shop.offers.flatMap(({ item, membersOf }): ShopRow[] => {
                    if (membersOf !== undefined && !shelves.includes(membersOf))
                        return [];
                    const itemKind = item.slice('item:'.length);
                    const definition = registry.items.get(item);
                    if (definition === undefined || definition.retired === true || definition.economy.buy === null)
                        return [];
                    return [{
                            itemKind,
                            name: definition.displayName,
                            unitPrice: asked(itemKind, definition.economy.buy),
                            maximumQuantity: definition.maxStack,
                        }];
                }), ...shelf];
            }
            return merchantOffers(shopId).flatMap((itemKind): ShopRow[] => {
                const economy = ITEM_ECONOMY[itemKind as keyof typeof ITEM_ECONOMY];
                if (economy?.buyPriceBronze == null)
                    return [];
                return [{
                        itemKind,
                        name: itemDefinition(itemKind)?.displayName ?? itemKind,
                        unitPrice: economy.buyPriceBronze,
                        maximumQuantity: maxStackFor(itemKind) ?? 1,
                    }];
            });
        }
        return this.sellWork().rows;
    }
    private computeSellRows(): ShopRow[] {
        if (this.model === null)
            return [];
        const quantityByKind = new Map<string, number>();
        const capacity = this.backpackCapacity();
        for (const slot of this.model.inventory) {
            if (!isAccessibleCarriedCell(slot, capacity) || !isOccupiedCell(slot))
                continue;
            quantityByKind.set(slot.itemKind, (quantityByKind.get(slot.itemKind) ?? 0) + slot.quantity);
        }
        const registry = this.model.contentRegistry;
        return [...quantityByKind].flatMap(([itemKind, quantity]) => {
            if (registry !== undefined) {
                const definition = registry.items.get(`item:${itemKind}`);
                if (definition === undefined || definition.retired === true
                    || definition.tags.includes('trade.unsellable')
                    || definition.tags.includes('item.quest_unique'))
                    return [];
                return [{
                        itemKind,
                        name: definition.displayName,
                        unitPrice: this.model?.sellPriceOverrides?.[itemKind] ?? paidPrice(definition.economy.sell, this.model?.dearerPermille ?? 0),
                        maximumQuantity: quantity,
                        ownedQuantity: quantity,
                    }];
            }
            const economy = ITEM_ECONOMY[itemKind as keyof typeof ITEM_ECONOMY];
            const tags = itemDefinition(itemKind)?.tags ?? [];
            return economy !== undefined && !tags.includes('trade.unsellable') && !tags.includes('item.quest_unique') ? [{
                    itemKind,
                    name: itemDefinition(itemKind)?.displayName ?? itemKind,
                    unitPrice: this.model?.sellPriceOverrides?.[itemKind] ?? economy.sellPriceBronze,
                    maximumQuantity: quantity,
                    ownedQuantity: quantity,
                }] : [];
        }).sort((left, right) => left.name.localeCompare(right.name));
    }
    /** The bag's open cells: the world's one capacity rule (BUG-056); a bag below 8 still opens the base 8. */
    private backpackCapacity(): number {
        if (this.model === null) return BASE_BACKPACK_CAPACITY;
        const capacityEquipment = this.model.inventory.find((slot) => slot.container === 'equipment' && slot.index === BACKPACK_EQUIPMENT_INDEX);
        const capacityDefinition = capacityEquipment === undefined || capacityEquipment.quantity <= 0
            || this.model.contentRegistry === undefined
            ? undefined
            : this.model.contentRegistry.items.get(`item:${capacityEquipment.itemKind}`);
        const authoredCapacity = capacityDefinition?.retired === true ? null : capacityDefinition?.equip?.inventoryCapacity;
        return accessibleBackpackCapacity(Math.floor(this.model.backpackSlotCapacity ?? authoredCapacity ?? BASE_BACKPACK_CAPACITY));
    }
    /** What the Sell tab's shared player inventory pane shows: the carried hotbar and open backpack cells (BUG-067). */
    private sellCache: { readonly key: string; readonly rows: ShopRow[]; readonly inventory: UiMerchantSellInventory } | null = null;
    /** The Sell tab's rows and pane model, rebuilt only when the inventory, capacity, content or prices change. */
    private sellWork(): { readonly rows: ShopRow[]; readonly inventory: UiMerchantSellInventory } {
        const model = this.model, revision = model?.inventoryRevision;
        const key = revision ? `${revision}:${model!.backpackSlotCapacity ?? ''}:${model!.contentRegistry?.contentHash ?? ''}:${JSON.stringify(model!.sellPriceOverrides ?? {})}:${model!.dearerPermille ?? 0}:${model!.selectedSlot ?? -1}` : '';
        if (key && this.sellCache?.key === key) return this.sellCache;
        const rows = this.computeSellRows(), inventory = this.buildSellInventory(rows);
        this.sellCache = key ? { key, rows, inventory } : null;
        return { rows, inventory };
    }
    private sellInventory(): UiMerchantSellInventory { return this.sellWork().inventory; }
    private buildSellInventory(rows: readonly ShopRow[]): UiMerchantSellInventory {
        const capacity = this.backpackCapacity();
        const hotbar = new Map<number, ItemStack>(), backpack = new Map<number, ItemStack>();
        for (const slot of this.model?.inventory ?? []) {
            if (!isAccessibleCarriedCell(slot, capacity) || !isOccupiedCell(slot)) continue;
            (slot.container === 'hotbar' ? hotbar : backpack).set(slot.index, { itemKind: slot.itemKind, quantity: slot.quantity,
                ...(slot.durability === undefined ? {} : { durability: slot.durability }), ...(slot.lit === undefined ? {} : { lit: slot.lit }), ...(slot.label === undefined ? {} : { label: slot.label }) });
        }
        const sellable = new Set(rows.map(row => row.itemKind));
        return { hotbar, backpack, capacity, sellable: itemKind => sellable.has(itemKind),
            ...(this.model?.contentRegistry ? { contentRegistry: this.model.contentRegistry } : {}),
            ...(this.model?.selectedSlot === undefined ? {} : { selectedSlot: this.model.selectedSlot }) };
    }
    /** A press on a carried item adds its stack, or one, to the sale, up to what the player carries. */
    private sellCell(cell: UiMerchantSellCell, one: boolean): void {
        const item = this.model?.inventory.find(row => row.container === cell.container && row.index === cell.index);
        const row = item ? this.allShopRows('sell').find(candidate => candidate.itemKind === item.itemKind) : undefined;
        if (!item || !row || this.transactionPending) return;
        const quantities = this.sellQuantities, current = quantities.get(row.itemKind) ?? 0;
        quantities.set(row.itemKind, Math.min(row.maximumQuantity, current + (one ? 1 : item.quantity)));
        this.refresh();
    }
    private shopRows(tab: 'buy' | 'sell' = this.tab): ShopRow[] {
        const query = this.filterText.trim().toLocaleLowerCase();
        const rows = this.allShopRows(tab);
        if (query.length === 0)
            return rows;
        return rows.filter((row) => row.name.toLocaleLowerCase().includes(query)
            || row.itemKind.toLocaleLowerCase().includes(query));
    }
    private cartQuantities(tab: 'buy' | 'sell' = this.tab): Map<string, number> {
        return tab === 'buy' ? this.buyQuantities : this.sellQuantities;
    }
    private reconcileCartQuantities(): void {
        for (const tab of ['buy', 'sell'] as const) {
            const maximumByKind = new Map(this.allShopRows(tab).map((row) => [row.itemKind, row.maximumQuantity]));
            const quantities = this.cartQuantities(tab);
            for (const [itemKind, quantity] of quantities) {
                const maximum = maximumByKind.get(itemKind);
                if (maximum === undefined)
                    quantities.delete(itemKind);
                else
                    quantities.set(itemKind, Math.max(0, Math.min(maximum, quantity)));
            }
        }
    }
    private sealExchangeAvailable(): boolean {
        const npc = this.model?.contentRegistry === undefined || this.model.npcId === undefined
            ? null : hearthRecipeExchangeNpcForRuntimeId(this.model.contentRegistry, this.model.npcId.toString());
        return !!this.callbacks.unlockHearthLegendaryRecipe && !!this.model?.sealSessionKey
            && this.model.knownRecipeIds !== undefined && this.model.nodeId === 'shop'
            && npc !== null;
    }
    private guildHere(role: 'desk' | 'board') {
        const registry = this.model?.contentRegistry;
        if (!registry) return;
        for (const guild of registry.guilds.values()) {
            const id = role === 'desk' ? guild.desk : guild.board?.npc;
            if (id && !guild.retired && registry.npcs.get(id)?.runtimeId === this.model?.npcId.toString()) return guild;
        }
    }
    private deskMember() {
        if (!this.model || this.model.questTalk?.standIn !== undefined) return undefined;
        const guild = this.guildHere('desk');
        return this.model.guilds?.find(row => row.guildId === guild?.id && row.state === 'member');
    }
    private unionChoices(): readonly NpcChoice[] {
        const name = this.callbacks.payUnionDues && this.callbacks.leaveGuild && this.model?.questTalk?.standIn === undefined ? unionChoice(this.model?.contentRegistry, this.model?.npcId) : null;
        return name === null ? [] : [{ id: '__union', label: name, nextNodeId: null }];
    }
    /** What a person does besides talking: orders, work and the union. It is asked at the beginning of a talk and never stands
     * between a question and its answers. The union comes last, before the goodbye. */
    private withDeskChoices(first: boolean, choices: readonly NpcChoice[]): readonly NpcChoice[] {
        if (this.model && this.guildHere('desk')) {
            const member = this.deskMember();
            if (!member) return choices.filter(choice => choice.id !== 'membership');
            if (this.model.nodeId === 'membership' && this.callbacks.leaveGuild) {
                return [{ id: '__leave_tower', label: 'Strike my name from the book.', tone: 'decline', nextNodeId: null }, ...choices];
            }
            const guild = this.model.contentRegistry?.guilds.get(member.guildId);
            const note = `${guild?.ranks[member.rank - 1]?.name ?? ''} · ${member.standing} standing`;
            return choices.map(choice => choice.id === 'membership' ? { ...choice, note } : choice);
        }
        if (!first) return choices;
        return [...(this.callbacks.fulfillVillageOrder && this.orderFlow.offers.length > 0 ? [{ id: '__village_orders', label: 'Village orders', nextNodeId: null, questMarker: 'offer' as const }] : []),
            ...(this.model?.hasWork && this.callbacks.openWork ? [{ id: '__work', label: 'Is there work for me?', nextNodeId: null, questMarker: 'offer' as const }] : []),
            ...choices.slice(0, -1), ...this.unionChoices(), ...choices.slice(-1)];
    }
    private allDialogueChoices(): readonly NpcChoice[] {
        if (this.model === null)
            return [];
        if (this.questPage)
            return this.questPage.answers.map(({ id, label, tone, note, lacks, final }) => ({ id, label, nextNodeId: null, tone: tone === 'accept' || tone === 'decline' ? tone : 'normal',
                ...(note === undefined ? {} : { note }),
                ...(lacks === undefined ? final ? { note: 'Cannot be changed later' } : {} : { note: lacks, disabled: true }) }));
        const definition = (this.model.contentRegistry === undefined ? dialogueDefinition(this.model.dialogueId)
            : runtimeDialogueDefinition(this.model.contentRegistry, this.model.dialogueId));
        const node = definition === null ? null : dialogueNode(definition, this.model.nodeId);
        // A board keeps its posted order even when an offer is ready to collect or has been paid.
        const order = this.guildHere('board') ? (rows: readonly NpcChoice[]) => rows : questsFirst;
        return node?.mode === 'dialogue'
            ? order([...(this.model.questTalk?.nodeId === this.model.nodeId ? this.model.questTalk.menu : []).map(({ id, label, sign, note, resetMicros }): NpcChoice => ({
                id, label, nextNodeId: null, ...(note && { note: contractNote(note, resetMicros, this.model?.realMicros)! }),
                ...(sign === 'offer' || sign === 'complete' ? { questMarker: sign } : sign === 'done' ? { disabled: true, completed: true } : sign === 'locked' ? { disabled: true } : {}),
            })),
                ...this.withDeskChoices(definition!.initialNodeId === this.model.nodeId, node.choices.filter((choice) => (this.model?.questTalk?.standIn === undefined || dialogueWorkChoice(definition!, choice)) && dialogueChoiceIsAvailable(choice, this.model?.quests, this.model?.contentRegistry))
                    .map((choice) => { const sign = dialogueChoiceSign(definition!, choice, this.model?.quests, this.model?.contentRegistry); return sign === undefined ? choice : { ...choice, questMarker: sign }; }))])
            : [];
    }
}
