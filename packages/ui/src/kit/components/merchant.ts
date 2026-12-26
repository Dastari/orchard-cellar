import { sentenceCase } from '../../wording.js';
import { drawArt } from '../../art-density.js';
import type { LoadedAsset } from '../../assets.js';
import { boundedStepperValue } from '../../bounded-stepper.js';
import { itemDefinition } from '@orchard/sim/item-containers';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { CanvasTextEditor } from '../runtime/text-editor.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { uiFrame } from './frame.js';
import { uiFlex, uiScrollArea, uiStack } from './layout.js';
import { uiText } from './text.js';
import { uiInput } from './input.js';
import { uiButton, type UiButtonModifiers } from './button.js';
import { paintUiRowWash, uiCard } from './parts.js';
import type { UiSurfaceStyle } from '../tokens.js';
import { uiTooltip } from './tooltip.js';
import { uiPurseLabel } from './purse.js';
import { uiCurrency, uiCurrencyLabel } from './currency.js';
import { uiItemFrame, uiSetSlotState, uiSlot } from './inventory.js';
import { UiInventoryFilter, uiPlayerHotbar, uiPlayerInventoryPane } from './inventory-panel.js';
import type { ContentRegistry, ItemStack } from '@orchard/sim';
import { paintUiSkin } from './art.js';
import { uiFolderTabs } from './social.js';
import { uiWindow } from './window.js';
export interface UiMerchantRow {
    readonly itemKind: string;
    readonly name: string;
    readonly unitPrice: number;
    readonly maximumQuantity: number;
    readonly quantity: number;
    readonly ownedQuantity?: number;
    /** How many of the picked ones sell below the full price, because the shops are getting full of them. */
    readonly reducedQuantity?: number;
    /** A unique offer, even if two things use the same item art. */
    readonly offerId?: string;
}
export interface UiMerchantModel {
    readonly speaker: string;
    readonly tab: 'buy' | 'sell';
    readonly rows: readonly UiMerchantRow[];
    readonly balanceBronze: bigint;
    readonly totalBronze: bigint;
    readonly pending: boolean;
    readonly canCommit: boolean;
    readonly filter: string;
    readonly title?: string;
    readonly compact?: boolean;
    /** The height the window may use. Selling, a higher screen shows more goods and more of the bag. */
    readonly height?: number;
    /** The width the window may use. Too narrow for both side by side, the bag goes below what is being sold. */
    readonly width?: number;
    readonly touch?: boolean;
    readonly sealsAvailable?: boolean;
    readonly notice?: string;
    /** The Sell tab picks from the player's inventory with the shared pane (BUG-067): what the player carries, by
     * inventory slot, the bag's open cells, and which items this merchant buys. */
    readonly sell?: UiMerchantSellInventory;
    /** What this merchant pays extra for. The Sell tab shows it as long as nothing is picked. */
    readonly wishes?: readonly UiMerchantWish[];
    /** Goods held outside the bag, traded one at a time at the quoted price. */
    readonly offers?: { readonly buy: string; readonly sell: string; readonly empty: string };
}
export interface UiMerchantWish { readonly itemKind: string; readonly title: string; readonly detail: string }
/** A carried cell the Sell tab offers: a hotbar or open backpack cell, by container and index. */
export interface UiMerchantSellCell {
    readonly container: 'hotbar' | 'backpack';
    readonly index: number;
}
export interface UiMerchantSellInventory {
    /** The carried stacks by cell (Uncapped Storage step 4c): the hotbar's and the open backpack cells'. */
    readonly hotbar: ReadonlyMap<number, ItemStack>;
    readonly backpack: ReadonlyMap<number, ItemStack>;
    readonly capacity: number;
    readonly sellable: (itemKind: string) => boolean;
    /** The live content registry, so authored (Studio) items show their art, wear and names, and filter by name. */
    readonly contentRegistry?: ContentRegistry;
    /** The player's selected hotbar slot, marked on the footer hotbar as on the HUD. */
    readonly selectedSlot?: number;
}
export interface UiMerchantOptions {
    readonly model: UiMerchantModel;
    readonly artwork?: Readonly<Record<string, LoadedAsset>>;
    readonly style?: UiSurfaceStyle;
    readonly onInspect?: (itemKind: string) => void;
    readonly canInspect?: (itemKind: string) => boolean;
    readonly onSeals?: () => void;
    readonly onTab: (tab: 'buy' | 'sell') => void;
    readonly onFilter: (query: string) => void;
    readonly onQuantity: (itemKind: string, quantity: number) => void;
    /** A press on a carried item in the Sell tab: add its stack (or one) to the sale. */
    readonly onSellCell?: (cell: UiMerchantSellCell, one: boolean) => void;
    /** Sort the backpack from the Sell tab's pane (the sale is by item, so sorting never breaks it). */
    readonly onSortBackpack?: () => void;
    readonly onOffer?: (id: string) => void;
    readonly onCommit: () => void;
    readonly onBack: () => void;
    readonly onClose: () => void;
    readonly layout?: UiStyle;
}
export interface UiMerchantElement extends UiElement {
    updateMerchant(model: UiMerchantModel): void;
    readonly filterEditor: CanvasTextEditor;
}
const WISH_INK = '#3e6b3a', INK = '#3f2832', MUTED = '#7a4632', LIST_WIDTH = 300, SELL_LIST_WIDTH = 226, ROW_HEIGHT = 22, VISIBLE_ROWS = 7;
/** Selling, a row is two lines (the name over its price) so whole names fit the narrow ledger; the list gives up some
 * height to the note under it, which says how full the shops are. */
const SELL_ROW_HEIGHT = 28, SELL_LIST_HEIGHT = 60, SELL_NOTE_HEIGHT = 19;
/** The bag's four rows fit a screen of 270. Every row more is as high as one slot, and the list grows with it. */
const SELL_BAG_ROWS = 4, SELL_LOW_SCREEN = 270, BAG_ROW_HEIGHT = 33, SELL_MOST_ROWS = 6;
/** What the ledger, the bag of five and the frame round them take side by side. */
const SELL_SIDE_BY_SIDE = 460;
const sellsStacked = (model: Pick<UiMerchantModel, 'width'>): boolean => model.width !== undefined && model.width < SELL_SIDE_BY_SIDE;
/** One above the other, the goods and the bag share the height, so a row more costs twice as much. */
const STACKED_LOW_SCREEN = 490;
export function uiMerchantBagRows(height: number | undefined, stacked = false): number {
    const low = stacked ? STACKED_LOW_SCREEN : SELL_LOW_SCREEN, step = stacked ? 2 * BAG_ROW_HEIGHT : BAG_ROW_HEIGHT;
    return Math.max(SELL_BAG_ROWS, Math.min(SELL_MOST_ROWS, SELL_BAG_ROWS + Math.floor(((height ?? low) - low) / step)));
}
/** A bare glyph stepper button: minus or plus ink, faded when it cannot step; keeps shift/ctrl modifiers. */
function stepButton(id: string, glyph: string, label: string, size: number, onPress: (event: UiButtonModifiers) => void): UiElement {
    return uiButton({ id, label: '', ariaLabel: label, onPress, layout: { width: uiFixed(size), height: uiFixed(size), padding: 0, shrink: 0 },
        face: (element, { context, art, hovered, focused, pressed, disabled }) => {
            const r = element.rect; context.save(); if (disabled) context.globalAlpha *= .35;
            // Keep the pixel glyph native inside a larger touch target.
            paintUiSkin(context, art.skin.icon, glyph, { x: r.x + (r.width - 16) / 2,
                y: r.y + (r.height - 16) / 2 + (pressed ? 1 : 0), width: 16, height: 16 });
            context.restore();
            if ((hovered || focused) && !disabled) { context.fillStyle = focused ? '#fff6e0' : '#feae34'; context.fillRect(r.x + 3, r.y + r.height - 1, r.width - 6, 1); }
        } });
}
/** Approved merchant window: Buy and Sell folder tabs open into a scrolling list of shop rows, with a search
 * field on the right; the cart total and purse sit above Back and the commit button. Row controls are
 * retained while quantities change so focus and captures survive ordinary snapshots. */
export function uiMerchant(options: UiMerchantOptions): UiMerchantElement {
    let model = options.model, key = '';
    const editor = new CanvasTextEditor({ value: model.filter, maxLength: 32 });
    const controls = new Map<string, { row: UiElement; minus: UiElement; plus: UiElement; name?: UiElement }>();
    // Up and Down move between wares, keeping the column (name, minus or plus) that had focus.
    let focus: { readonly itemKind: string; readonly column: 'name' | 'minus' | 'plus' } | null = null;
    const track = (element: UiElement, itemKind: string, column: 'name' | 'minus' | 'plus') => { Object.assign(element.hooks, { onFocus: (focused: boolean) => { if (focused) focus = { itemKind, column }; else if (focus?.itemKind === itemKind && focus.column === column) focus = null; } }); return element; };
    const current = (itemKind: string) => model.rows.find(row => row.itemKind === itemKind);
    const adjust = (id: string, direction: -1 | 1, event: UiButtonModifiers) => { const row = current(id); if (!row || model.pending)
        return; options.onQuantity(id, boundedStepperValue(row.quantity, direction, 0, row.maximumQuantity, { shift: event.shiftKey, control: event.ctrlKey })); };
    const input = uiInput({ id: 'merchant.filter', label: 'Search wares', placeholder: 'Search', editor, clearable: true, size: 'sm', search: true, onChange: query => options.onFilter(query), layout: { width: uiFixed(116), height: uiFixed(18) } });
    const list = uiScrollArea({ id: 'merchant.stock', label: 'Merchant stock', scrollStyle: 'wood', width: 'grow', height: uiFixed(VISIBLE_ROWS * ROW_HEIGHT), padding: { right: 24 } });
    list.setProps({ touchScroll: true });
    Object.assign(list.hooks, { onKey: (event: { readonly key: string }) => {
        if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || !focus) return false;
        const index = model.rows.findIndex(row => row.itemKind === focus!.itemKind), next = model.rows[index + (event.key === 'ArrowUp' ? -1 : 1)];
        if (index < 0 || !next) return true;
        const target = controls.get(next.itemKind); if (!target) return true;
        (focus.column === 'name' ? target.name ?? target.plus : focus.column === 'minus' ? target.minus : target.plus).requestFocus(); return true;
    } });
    const fit = { mode: 'percent', fraction: 1 } as const;
    const panel = uiFrame({ style: 'parchment_plain', padding: 4, layout: { direction: 'column', gap: 0, width: uiFixed(LIST_WIDTH), maxWidth: fit, padding: { top: 8, left: 4, right: 4, bottom: 4 } }, children: [list] });
    const tabsHost = uiFlex({ direction: 'row', align: 'end' });
    // The panel art keeps a 5px transparent margin: tab feet land on its top border and the first tab starts
    // just inside its left edge, so the tabs open into the panel like folder tabs.
    const inputHost = uiFlex({ padding: { bottom: 4, right: 16 } }, [input]);
    // The narrow ledger has no room for two sums in one line, so selling shows the purse beside the tabs.
    const purse = uiCurrency({ bronze: 0 }), tabPurse = uiCurrency({ bronze: 0 });
    const sellPurse = uiFlex({ direction: 'row', align: 'center', gap: 4, shrink: 0, padding: { bottom: 2, right: 8 } }, [uiText('Purse', { role: 'label' }), tabPurse]);
    const header = uiFlex({ direction: 'row', align: 'end', gap: 4, height: uiFixed(23), position: 'absolute', inset: { left: 8, right: 0, top: 0 } }, [
        tabsHost, uiFlex({ grow: 1 }, []), inputHost, sellPurse]);
    const total = uiCurrency({ bronze: 0 });
    const totalLabel = uiText('Total', { role: 'label' });
    const notice = uiText('', { wrap: true, layout: { width: uiFixed(LIST_WIDTH), maxWidth: fit } });
    const commit = uiButton({ id: 'merchant.commit', label: 'Buy', icon: 'check', ariaLabel: 'Commit merchant cart', tone: 'success', onPress: () => { if (model.canCommit && !model.pending)
            options.onCommit(); } });
    const seals = uiButton({ id: 'merchant.seals', label: 'Seals', tone: 'primary', onPress: () => { if (model.sealsAvailable)
            options.onSeals?.(); } });
    const back = uiButton({ id: 'merchant.back', label: 'Back', icon: 'left', tone: 'primary', onPress: options.onBack });
    // The Sell tab picks what to sell from the shared player inventory pane and hotbar row, beside the sale ledger.
    const sellFilter = new UiInventoryFilter();
    const sellHost = uiFlex({ id: 'merchant.sell-inventory', direction: 'column', gap: 4, shrink: 0 });
    // Selling, the hotbar is the window's footer, a carved divider and a centred row, as in every inventory window.
    const footerHost = uiFlex({ shrink: 0 });
    let sellStructure = '', sellCells: { readonly grid: UiElement; readonly container: UiMerchantSellCell['container'] }[] = [];
    const sold = new WeakMap<UiElement, string>();
    const carried = (container: UiMerchantSellCell['container'], index: number) => model.sell?.[container].get(index) ?? null;
    const sellState = (container: UiMerchantSellCell['container'], index: number) => { const item = carried(container, index); return item !== null && model.sell && !model.sell.sellable(item.itemKind) ? { enabled: false } : undefined; };
    const sellFrom = (container: UiMerchantSellCell['container'], index: number, one: boolean) => { const item = carried(container, index);
        if (!item || model.pending || !model.sell?.sellable(item.itemKind)) return; options.onSellCell?.({ container, index }, one); };
    const buildSellInventory = () => {
        for (const child of [...sellHost.children, ...footerHost.children]) child.dispose();
        const registry = () => model.sell?.contentRegistry;
        const common = { artwork: options.artwork, allowSecondary: true, activateOn: 'up' as const, contentRegistry: registry,
            iconAnimation: (item: ItemStack) => registry()?.items.get(`item:${item.itemKind}`)?.icon.animation ?? itemDefinition(item.itemKind)?.iconAnimation ?? 'base' };
        const pane = uiPlayerInventoryPane({ ...common, id: 'merchant.backpack', label: 'Backpack', container: 'backpack',
            // Every cell the bag opens (Uncapped Storage step 5); a capacity change rebuilds the pane.
            cells: Array.from({ length: model.sell?.capacity ?? 0 }, (_, index) => ({ id: String(index), index })), columns: 5, rows: uiMerchantBagRows(model.height, sellsStacked(model)),
            filterModel: sellFilter, capacity: () => model.sell?.capacity ?? 0, itemLabel: item => registry()?.items.get(`item:${item.itemKind}`)?.displayName ?? itemDefinition(item.itemKind)?.displayName ?? item.itemKind,
            stack: index => carried('backpack', index), onActivate: (index, event) => sellFrom('backpack', index, event.button === 2),
            cellState: index => sellState('backpack', index),
            // The same header as every pane. The sale counts items, not slots, so sorting is safe; it waits for a sale in flight.
            onSort: () => { if (!model.pending) options.onSortBackpack?.(); },
            sortDisabledReason: () => !options.onSortBackpack ? 'Sorting is not available here.' : model.pending ? 'Wait for the sale to finish.' : null });
        const hotbar = uiPlayerHotbar({ ...common, id: 'merchant.hotbar', container: 'hotbar', selected: () => model.sell?.selectedSlot ?? -1,
            stack: index => carried('hotbar', index), onActivate: (index, event) => sellFrom('hotbar', index, event.button === 2), cellState: index => sellState('hotbar', index) });
        const grids = pane.children.flatMap(function find(node: UiElement): UiElement[] { return node.kind === 'inventory-grid' ? [node] : node.children.flatMap(find); });
        // Each slot is read by the cell it shows now: a recycled pane slot moves between cells.
        sellCells = [{ grid: grids[0]!, container: 'backpack' }, { grid: hotbar, container: 'hotbar' }];
        sellHost.append(pane); footerHost.append(hotbar);
    };
    // Items this merchant won't buy show the approved disabled face and take no input, as unofferable trade items do.
    const refreshSellable = () => {
        for (const { grid, container } of sellCells) for (const cell of grid.children) {
            const index = (cell.props['binding'] as { index?: number } | undefined)?.index; if (index === undefined) continue;
            const item = carried(container, index), disabled = item !== null && !model.sell!.sellable(item.itemKind), key = `${index}:${disabled}`;
            if (sold.get(cell) === key) continue;
            sold.set(cell, key); uiSetSlotState(cell, disabled ? { enabled: false } : undefined);
        }
        sellFilter.refresh();
    };
    const buyPurse = uiFlex({ direction: 'row', align: 'center', gap: 6, shrink: 0 }, [uiText('Purse', { role: 'label' }), purse]);
    const totals = uiCard({ layout: { direction: 'row', align: 'center', gap: 6, padding: { left: 8, right: 8, top: 4, bottom: 4 }, width: uiFixed(LIST_WIDTH), maxWidth: fit }, children: [totalLabel, total, uiFlex({ grow: 1 }, []), buyPurse] });
    const buttons = uiFlex({ direction: 'row', gap: 4, justify: 'end', wrap: true, width: uiFixed(LIST_WIDTH), maxWidth: fit }, [back, seals, commit]);
    // Selling, the ledger (with its totals and buttons) and the pane sit side by side like a chest window's two
    // panes, 16 apart with their tops aligned, so the window keeps the inventory window's height.
    const body = uiFlex({ direction: 'row', gap: 16, align: 'start' }, [
        uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [uiStack({ shrink: 0 }, [uiFlex({ direction: 'column', padding: { top: 16 } }, [panel]), header]), notice, totals, buttons]),
        sellHost]);
    const frame = uiWindow({ id: 'game.merchant', title: sentenceCase(model.title ?? `${model.speaker}'s wares`), onClose: options.onClose, footer: footerHost, layout: { direction: 'column', gap: 4, ...options.layout }, children: [body] });
    const itemImage = (row: { readonly itemKind: string; readonly name: string }) => new UiElement({ kind: 'item-image', label: row.name, style: { width: uiFixed(20), height: uiFixed(20), shrink: 0 },
            paint(element, { context }) {
                const asset = options.artwork?.[row.itemKind], source = asset && uiItemFrame(asset, itemDefinition(row.itemKind)?.iconAnimation); if (!asset || !source) return;
                const f = Math.min(1, 16 / source.width, 16 / source.height), w = Math.round(source.width * f), h = Math.round(source.height * f);
                drawArt(context, asset.image, source.x, source.y, source.width, source.height, element.rect.x + Math.floor((20 - w) / 2), element.rect.y + Math.floor((20 - h) / 2), w, h);
            } });
    const wishRow = (wish: UiMerchantWish): UiElement => uiFlex({ id: `merchant.wish:${wish.itemKind}`, direction: 'row', gap: 4, align: 'center', height: uiFixed(SELL_ROW_HEIGHT), alignSelf: 'stretch', shrink: 0, padding: { left: 2, right: 2 } }, [
        itemImage({ itemKind: wish.itemKind, name: wish.title }), uiFlex({ direction: 'column', grow: 1, gap: 0 }, [uiText(wish.title, { wrap: false, layout: { width: 'grow' } }), uiText(wish.detail, { wrap: false, layout: { width: 'grow' } }).setProps({ ink: WISH_INK })])]);
    const shopRow = (row: UiMerchantRow): UiElement => {
        const offers = model.offers, id = row.offerId;
        if (offers && id !== undefined) {
            const disabled = !row.maximumQuantity || model.pending;
            const slot = uiSlot({ id: `merchant.slot:${id}`, label: row.name, stack: { itemKind: row.itemKind, quantity: 1 },
                ...(options.artwork ? { artwork: options.artwork } : {}), disabled });
            const button = uiButton({ id: `merchant.offer:${id}`, label: offers[model.tab], tone: 'primary',
                onPress: () => { if (!model.pending && model.rows.some(live => live.offerId === id && live.maximumQuantity > 0)) options.onOffer?.(id); },
                layout: { height: uiFixed(model.touch ? 30 : 20) } }).setDisabled(disabled);
            const name = uiText(row.name, { wrap: true, layout: { width: 'grow' } });
            if (disabled) name.setProps({ ink: MUTED });
            return uiFlex({ direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0, height: uiFixed(38) }, [
                uiTooltip(row.name, slot, { width: uiFixed(32), height: uiFixed(32) }), name, uiCurrency({ bronze: row.unitPrice }), button,
            ]);
        }
        const art = itemImage(row);
        const inspectable = model.tab === 'buy' && options.onInspect !== undefined && options.canInspect?.(row.itemKind) === true;
        const paintName = (element: UiElement, context: CanvasRenderingContext2D, pixel: Parameters<typeof drawPixelText>[1], lit: boolean) => {
            const r = element.rect, live = current(row.itemKind) ?? row;
            drawPixelText(context, pixel, fitPixelText(row.name, r.width, 1, pixel.font), r.x, r.y + (live.ownedQuantity !== undefined ? 2 : 6), { color: lit ? '#9e2835' : INK });
            if (live.ownedQuantity !== undefined) drawPixelText(context, pixel, `You have ${live.ownedQuantity}`, r.x, r.y + 11, { color: MUTED });
            if (inspectable) { context.fillStyle = lit ? '#9e2835' : '#c08a5c'; context.fillRect(r.x, r.y + (live.ownedQuantity !== undefined ? 10 : 14), Math.min(r.width, measurePixelText(row.name, 1, pixel.font)), 1); }
        };
        const name = inspectable
            ? uiButton({ id: `merchant.inspect:${row.itemKind}`, label: row.name, ariaLabel: `Inspect ${row.name}`, onPress: () => options.onInspect?.(row.itemKind), layout: { width: 'grow', height: uiFixed(20), padding: 0 },
                face: (element, { context, art: kit, hovered, focused }) => paintName(element, context, kit.pixel, hovered || focused) })
            : new UiElement({ kind: 'text', label: row.name, style: { width: 'grow', height: uiFixed(model.tab === 'sell' && model.sell ? 10 : 20) }, paint(element, { context, art: kit }) {
                if (!kit) return; if (model.tab !== 'sell' || !model.sell) { paintName(element, context, kit.pixel, false); return; }
                drawPixelText(context, kit.pixel, fitPixelText(row.name, element.rect.width, 1, kit.pixel.font), element.rect.x, element.rect.y + 1, { color: INK });
            } });
        const stepSize = model.touch ? (model.tab === 'sell' ? 28 : 34) : 16;
        const minus = stepButton(`merchant.minus:${row.itemKind}`, 'glyph.minus', `Decrease ${row.name}`, stepSize, event => adjust(row.itemKind, -1, event));
        const plus = stepButton(`merchant.plus:${row.itemKind}`, 'glyph.plus', `Increase ${row.name}`, stepSize, event => adjust(row.itemKind, 1, event));
        const count = new UiElement({ kind: 'quantity', label: 'Quantity', style: { width: uiFixed(20), height: uiFixed(16), shrink: 0 },
            paint(element, { context, art: kit }) {
                if (!kit) return; const quantity = current(row.itemKind)?.quantity ?? 0, text = String(quantity), less = (current(row.itemKind)?.reducedQuantity ?? 0) > 0, w = measurePixelText(text, 1, kit.pixel.font);
                drawPixelText(context, kit.pixel, text, element.rect.x + Math.floor((20 - w) / 2), element.rect.y + 5, { color: less ? '#9e2835' : quantity ? INK : MUTED });
            } });
        const selling = model.tab === 'sell' && model.sell !== undefined, price = uiCurrency({ bronze: row.unitPrice });
        const hint = `${row.name}${row.ownedQuantity === undefined ? '' : ` / owned ${row.ownedQuantity}`}`;
        const line = new UiElement({ kind: 'shop-row', label: `${row.name}, ${uiPurseLabel(BigInt(row.unitPrice))}`,
            style: { display: 'flex', direction: 'row', gap: 4, align: 'center', height: uiFixed(model.touch ? 38 : selling ? SELL_ROW_HEIGHT : ROW_HEIGHT), alignSelf: 'stretch', shrink: 0, padding: { left: 2, right: 2 } },
            children: [art, ...(selling ? [uiFlex({ direction: 'column', grow: 1, gap: 0 }, [uiTooltip(hint, name, { width: 'grow', height: uiFixed(10) }), price])]
                : [uiTooltip(hint, name, { grow: 1, height: uiFixed(20) }), price]),
                uiFlex({ direction: 'row', align: 'center', shrink: 0 }, [minus, count, plus])],
            paint(element, { context, hovered }) {
                const r = element.rect, quantity = current(row.itemKind)?.quantity ?? 0;
                context.fillStyle = '#d9b382'; context.fillRect(r.x, r.y + r.height - .5, r.width, .5);
                paintUiRowWash(context, r, { selected: quantity > 0, hovered });
            } });
        track(minus, row.itemKind, 'minus'); track(plus, row.itemKind, 'plus'); if (inspectable) track(name, row.itemKind, 'name');
        controls.set(row.itemKind, { row: line, minus, plus, ...(inspectable ? { name } : {}) });
        return line;
    };
    const updateMerchant = (next: UiMerchantModel) => {
        const reset = next.tab !== model.tab || next.filter !== model.filter;
        model = next;
        if (editor.snapshot().value !== next.filter)
            editor.setValue(next.filter);
        frame.setWindowTitle(sentenceCase(next.title ?? `${next.speaker}'s wares`));
        // Folder tabs carry ids merchant.buy and merchant.sell; they rebuild only when the open tab changes.
        if (tabsHost.props['tab'] !== next.tab || tabsHost.props['buy'] !== next.offers?.buy || tabsHost.props['sell'] !== next.offers?.sell) {
            const focused = tabsHost.children.flatMap(child => child.children).some(tab => tab.props['focused']);
            for (const child of [...tabsHost.children]) child.dispose();
            const tabs = uiFolderTabs({ id: 'merchant', tabs: [{ id: 'buy', label: next.offers?.buy ?? 'Buy' }, { id: 'sell', label: next.offers?.sell ?? 'Sell' }], active: next.tab, onSelect: id => options.onTab(id as 'buy' | 'sell') });
            tabsHost.append(tabs); tabsHost.setProps({ tab: next.tab, buy: next.offers?.buy, sell: next.offers?.sell });
            if (focused) tabs.children.find(tab => tab.props['selected'])?.requestFocus();
        }
        const wishes = next.rows.length === 0 && next.wishes?.length ? next.wishes : null, words = next.notice || (wishes ? 'Pick items from your bag to sell.' : '');
        notice.setProps({ text: words }).setStyle({ visible: words !== '' });
        const selling = next.tab === 'sell' && next.sell !== undefined;
        // The note keeps its place while selling, so picking goods never moves the window.
        if (selling) notice.setStyle({ visible: true });
        notice.setStyle({ minHeight: uiFixed(selling ? SELL_NOTE_HEIGHT : 0) });
        // Selling filters with the pane's own filter; the search field stays with the Buy tab's wares.
        const purseOnTop = selling || !!next.offers;
        totals.setStyle({ display: next.offers ? 'none' : 'flex' });
        commit.setStyle({ display: next.offers ? 'none' : 'flex' });
        inputHost.setStyle({ display: purseOnTop ? 'none' : 'flex' }); sellPurse.setStyle({ display: purseOnTop ? 'flex' : 'none' }); buyPurse.setStyle({ display: selling ? 'none' : 'flex' });
        input.setStyle({ visible: !purseOnTop }); sellHost.setStyle({ visible: selling, display: selling ? 'flex' : 'none' });
        footerHost.parent?.setStyle({ display: selling ? 'flex' : 'none' });
        // Selling, the ledger narrows so it and the pane fit side by side; on an upright phone the pane goes below it.
        const beside = selling && !sellsStacked(next);
        body.setStyle({ direction: selling && !beside ? 'column' : 'row', gap: selling && !beside ? 6 : 16 });
        panel.setStyle({ width: uiFixed(beside ? SELL_LIST_WIDTH : LIST_WIDTH), maxWidth: beside ? undefined : fit });
        list.setStyle({ height: uiFixed(selling ? SELL_LIST_HEIGHT + (uiMerchantBagRows(next.height, sellsStacked(next)) - SELL_BAG_ROWS) * BAG_ROW_HEIGHT : VISIBLE_ROWS * ROW_HEIGHT) });
        for (const row of [notice, totals, buttons]) row.setStyle({ width: uiFixed(beside ? SELL_LIST_WIDTH : LIST_WIDTH), maxWidth: beside ? undefined : fit });
        if (selling) {
            const structure = `${next.sell!.capacity}:${uiMerchantBagRows(next.height, sellsStacked(next))}`;
            if (structure !== sellStructure || !sellHost.children.length) { sellStructure = structure; buildSellInventory(); }
            refreshSellable(); for (const child of footerHost.children) child.invalidate();
        }
        seals.setStyle({ visible: next.sealsAvailable === true });
        for (const [node, bronze] of [[total, next.totalBronze], [purse, next.balanceBronze], [tabPurse, next.balanceBronze]] as const) { node.setProps({ bronze }); node.label = uiCurrencyLabel(bronze); }
        const items = next.rows.reduce((sum, row) => sum + row.quantity, 0), verb = next.tab === 'buy' ? 'Buy' : 'Sell';
        commit.setProps({ label: next.pending ? 'Processing' : items > 0 ? `${verb} ${items} item${items === 1 ? '' : 's'}` : verb }).setDisabled(!next.canCommit || next.pending);
        // Owned counts and quantities paint live, so only the set of wares rebuilds the list (keeping focus and held steppers).
        const nextKey = JSON.stringify([next.tab, next.filter, next.compact, next.touch, next.offers, next.offers && next.pending, next.rows.map(row => [row.offerId, row.itemKind, row.name, row.unitPrice, row.maximumQuantity, row.ownedQuantity !== undefined]), next.wishes]);
        if (nextKey !== key) {
            key = nextKey;
            if (reset) { list.scroll.y = 0; list.scroll.x = 0; }
            for (const child of [...list.children])
                child.dispose();
            controls.clear();
            list.replaceChildren(next.rows.length ? next.rows.map(shopRow)
                : wishes ? wishes.map(wishRow) : [uiText(next.offers?.empty ?? (next.filter ? `Nothing matches "${next.filter}".` : next.tab === 'buy' ? 'Nothing for sale.'
                    : next.sell ? 'Pick items from your bag to sell.' : 'Nothing to sell.'), { align: 'center', wrap: true, layout: { width: 'grow' } })]);
        }
        for (const row of next.rows) {
            const control = controls.get(row.itemKind);
            if (!control)
                continue;
            control.row.invalidate();
            control.minus.setDisabled(next.pending || row.quantity <= 0);
            control.plus.setDisabled(next.pending || row.quantity >= row.maximumQuantity);
        }
    };
    updateMerchant(model);
    return Object.assign(frame, { updateMerchant, filterEditor: editor });
}
