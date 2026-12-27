import { hearthFaceOfImage } from './hearth-font.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { uiTestArt, uiTestAsset } from './kit/lab/testing/art.js';
import { drawPixelText } from './pixel-ui.js';
import { scrollUiElement } from './kit/layout/scroll.js';
import { beforeAll, afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, buildContentRegistry, bootstrapContentRows, dialogueDefinition, dialogueNode, villageOrderQuote, itemDefinition } from '@orchard/sim';
import { QUIET_GREETINGS } from '@orchard/sim/living/quiet-greetings';
import type { OverworldUiItemArt } from './overworld-ui.js';
import type { LoadedAsset } from './assets.js';
import type { UiKitArt } from './kit/components/art.js';
import type { UiElementKey } from './kit/runtime/element.js';
import { contractNote, NpcInteractionUi, dialogueChoiceIsAvailable, dialogueChoiceRewardTooltip, dialogueChoiceSign, npcInteractionFrame, type NpcInteractionModel, type NpcInteractionCallbacks } from './npc-interaction-ui.js';
const registry = bootstrapContentRegistry();
let art: UiKitArt;
const itemArt: Record<string, LoadedAsset> = {};
const hosts: NpcInteractionUi[] = [];
let glyphs: string[] = [];
function canvas(width: number, height: number) { const image = createCanvas(width, height), context = image.getContext('2d'), draw = context.drawImage.bind(context); context.drawImage = ((...args: Parameters<typeof context.drawImage>) => { const face = hearthFaceOfImage(args[0] as object); if (face) glyphs.push(face); return draw(...args); }) as typeof context.drawImage; return image; }
beforeAll(async () => { art = await uiTestArt(); for (const kind of ['homestead_deed', 'axe', 'pickaxe', 'hoe', 'wood', 'furniture_rustic_chair']) {
    const name = itemDefinition(kind)?.iconKey;
    if (name)
        itemArt[kind] = uiTestAsset(name, name.startsWith('item_') || name.startsWith('prop_') ? 'props' : 'ui');
} vi.stubGlobal('document', { createElement: () => canvas(1, 1) }); });
afterEach(() => hosts.splice(0).forEach(host => host.dispose()));
afterAll(() => vi.unstubAllGlobals());
function fixture(overrides: Partial<NpcInteractionModel> = {}, calls: Partial<NpcInteractionCallbacks> = {}) {
    const callbacks = { chooseDialogueOption: vi.fn(), closeDialogue: vi.fn(), buy: vi.fn().mockResolvedValue(undefined), sell: vi.fn().mockResolvedValue(undefined), ...calls };
    const model: NpcInteractionModel = { interactionSessionKey: 'player:1:true', width: 480, height: 270, npcId: 2n, dialogueId: 'tool_merchant', shopId: 'general_tools', nodeId: 'shop', balanceBronze: 100000n, inventory: [], contentRegistry: registry, ...overrides };
    const ui = new NpcInteractionUi(art, itemArt as OverworldUiItemArt, callbacks);
    hosts.push(ui);
    ui.update(model);
    ui.focus();
    return { ui, model, callbacks };
}
function node(ui: NpcInteractionUi, id: string) { ui.root.arrange(); const found = ui.root.entries().find(entry => entry.element.id === id)?.element; expect(found, `missing ${id}`).toBeDefined(); return found!; }
/** Sell tab: press a carried item in the shared player inventory pane (BUG-067); `one` is the secondary press. */
function pick(ui: NpcInteractionUi, container: 'hotbar' | 'backpack', index: number, one = false) { const element = node(ui, `merchant.${container}.slot.${index}`); ui.root.focus.set(element, 'keyboard'); ui.root.key({ key: one ? 'ContextMenu' : 'Enter' }); ui.root.arrange(); }
function shownCell(ui: NpcInteractionUi, id: string) { ui.root.arrange(); return ui.root.entries().some(entry => entry.element.id === id && entry.element.style.display !== 'none'); }
function press(ui: NpcInteractionUi, id: string, modifiers: Omit<UiElementKey, 'key'> = {}) { const element = node(ui, id); ui.root.focus.set(element, 'keyboard'); ui.root.key({ key: 'Enter', ...modifiers }); ui.root.arrange(); }
function tap(ui: NpcInteractionUi, id: string, pointerType = 'mouse') {
    const element = node(ui, id);
    ui.root.focus.set(element, 'keyboard');
    ui.root.arrange();
    const point = { x: element.rect.x + element.rect.width / 2, y: element.rect.y + element.rect.height / 2 };
    ui.root.pointer({ type: 'down', point, pointerId: 1, button: 0, pointerType });
    ui.root.pointer({ type: 'up', point, pointerId: 1, button: 0, pointerType });
}
async function settle() { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
describe('production retained merchant', () => {
    it.each([[320, 180], [480, 270], [960, 600]])('keeps a stable scale-one root and bounded frame at %sx%s', (width, height) => { const { ui, model } = fixture({ width, height }); const root = ui.root, frame = node(ui, 'game.merchant'); expect(root.scale).toBe(1); expect(frame.rect.x).toBeGreaterThanOrEqual(0); expect(frame.rect.y).toBeGreaterThanOrEqual(0); expect(frame.rect.x + frame.rect.width).toBeLessThanOrEqual(width); expect(frame.rect.y + frame.rect.height).toBeLessThanOrEqual(height); ui.update({ ...model, width: width + 20 }); expect(ui.root).toBe(root); expect(node(ui, 'game.merchant')).toBe(frame); ui.dispose(); expect(root.disposed).toBe(true); });
    it('starts at zero and submits a multi-kind cart once on retained pointer release', async () => { const { ui, callbacks } = fixture(); expect(ui.shopState.lines).toEqual([]); tap(ui, 'merchant.plus:homestead_deed'); tap(ui, 'merchant.plus:axe', 'touch'); expect(ui.shopState).toMatchObject({ totalBronze: 50450n, canCommit: true }); tap(ui, 'merchant.commit'); expect(callbacks.buy).toHaveBeenCalledExactlyOnceWith([{ itemKind: 'homestead_deed', quantity: 1 }, { itemKind: 'axe', quantity: 1 }]); expect(ui.shopState.pending).toBe(true); await settle(); expect(ui.shopState.lines).toEqual([]); });
    it('blocks empty and unaffordable carts and retains a rejected cart', async () => { const buy = vi.fn().mockRejectedValue(new Error('inventory_full')); const { ui, model } = fixture({ balanceBronze: 10n }, { buy }); press(ui, 'merchant.commit'); expect(buy).not.toHaveBeenCalled(); press(ui, 'merchant.plus:homestead_deed'); expect(ui.shopState.canCommit).toBe(false); press(ui, 'merchant.commit'); expect(buy).not.toHaveBeenCalled(); ui.update({ ...model, balanceBronze: 100000n }); press(ui, 'merchant.commit'); await settle(); expect(ui.shopState.pending).toBe(false); expect(ui.shopState.lines).toEqual([{ itemKind: 'homestead_deed', quantity: 1 }]); expect(ui.root.entries().some(entry => entry.element.label.includes('Transaction rejected'))).toBe(true); });
    it('preserves separate buy/sell carts and filtered-out lines; applies bounded modifiers', () => { const { ui } = fixture({ inventory: [{ container: 'backpack', index: 0, itemKind: 'wood', quantity: 25 }] }); press(ui, 'merchant.plus:axe'); press(ui, 'merchant.sell'); pick(ui, 'backpack', 0, true); expect(ui.shopState.lines).toEqual([{ itemKind: 'wood', quantity: 1 }]); press(ui, 'merchant.plus:wood', { shiftKey: true }); expect(ui.shopState.lines).toEqual([{ itemKind: 'wood', quantity: 11 }]); press(ui, 'merchant.plus:wood', { ctrlKey: true }); expect(ui.shopState.lines[0]?.quantity).toBe(25); press(ui, 'merchant.minus:wood', { shiftKey: true }); expect(ui.shopState.lines[0]?.quantity).toBe(15); ui.setFilterText('nothing'); expect(ui.shopState.lines[0]?.quantity).toBe(15); press(ui, 'merchant.buy'); expect(ui.shopState.lines).toEqual([{ itemKind: 'axe', quantity: 1 }]); });
    it('uses effective backpack custody, sell overrides and reclamps ownership', () => { const { ui, model } = fixture({ backpackSlotCapacity: 20, sellPriceOverrides: { stone: 17 }, inventory: [{ container: 'backpack', index: 19, itemKind: 'stone', quantity: 2 }, { container: 'equipment', index: 0, itemKind: 'stone', quantity: 4 }, { container: 'equipment', index: 9, itemKind: 'stone', quantity: 8 }] }); press(ui, 'merchant.sell'); pick(ui, 'backpack', 19); expect(ui.shopState).toMatchObject({ lines: [{ itemKind: 'stone', quantity: 2 }], totalBronze: 34n }); expect(shownCell(ui, 'merchant.backpack.slot.19')).toBe(true); ui.update({ ...model, inventory: [{ container: 'backpack', index: 19, itemKind: 'stone', quantity: 1 }] }); expect(ui.shopState.lines[0]?.quantity).toBe(1); ui.update({ ...model, backpackSlotCapacity: 8 }); expect(ui.shopState.lines).toEqual([]); });
    it('sells exactly the cells the capacity rule opens, projected or authored (BUG-056)', () => {
        const backpack = registry.items.get('item:backpack')!;
        const withBag = (inventoryCapacity: number) => ({ ...registry, items: new Map(registry.items).set('item:small_bag', { ...backpack, id: 'item:small_bag', equip: { ...backpack.equip!, inventoryCapacity } }) });
        // Stone in backpack cells 7, 11, 12 and 19: 1, 2, 4 and 8 of them.
        const stones = [[7, 1], [11, 2], [12, 4], [19, 8]].map(([cell, quantity]) => ({ container: 'backpack' as const, index: cell!, itemKind: 'stone', quantity: quantity! }));
        const sellable = (overrides: Partial<NpcInteractionModel>) => {
            const { ui } = fixture(overrides); press(ui, 'merchant.sell');
            // Pick every stone the pane shows: exactly the cells the bag opens.
            for (const [cell] of [[7], [11], [12], [19]]) if (shownCell(ui, `merchant.backpack.slot.${cell}`)) pick(ui, 'backpack', cell!);
            return ui.shopState.lines[0]?.quantity ?? 0;
        };
        const bag = { container: 'equipment' as const, index: 4, itemKind: 'small_bag', quantity: 1 };
        expect(sellable({ backpackSlotCapacity: 12, inventory: stones })).toBe(3);
        expect(sellable({ contentRegistry: withBag(12), inventory: [bag, ...stones] })).toBe(3);
        // A bag authored below 8 still opens the base 8, as the world does.
        expect(sellable({ contentRegistry: withBag(4), inventory: [bag, ...stones] })).toBe(1);
        expect(sellable({ backpackSlotCapacity: 20, inventory: stones })).toBe(15);
    });
    it('sells from cell 999 of a 1,000-cell bag: a bounded pane that scrolls to it (Uncapped Storage step 5)', () => {
        const backpack = registry.items.get('item:backpack')!;
        const contentRegistry = { ...registry, items: new Map(registry.items).set('item:wagon_pack', { ...backpack, id: 'item:wagon_pack', equip: { ...backpack.equip!, inventoryCapacity: 1000 } }) };
        const { ui } = fixture({ contentRegistry, inventory: [{ container: 'equipment', index: 4, itemKind: 'wagon_pack', quantity: 1 }, { container: 'backpack', index: 999, itemKind: 'stone', quantity: 5 }] });
        press(ui, 'merchant.sell');
        const slots = () => ui.root.entries().filter(entry => entry.element.id?.startsWith('merchant.backpack.slot.'));
        expect(slots().length).toBeLessThanOrEqual(25);
        expect(shownCell(ui, 'merchant.backpack.slot.999')).toBe(false);
        const area = ui.root.entries().find(entry => entry.element.kind === 'scroll-area' && entry.element.label === 'backpack slots')!.element;
        scrollUiElement(area, 0, area.scroll.maxY); ui.root.arrange();
        expect(shownCell(ui, 'merchant.backpack.slot.999')).toBe(true);
        expect(shownCell(ui, 'merchant.backpack.slot.1000')).toBe(false);
        expect(slots().length).toBeLessThanOrEqual(25);
        pick(ui, 'backpack', 999);
        expect(ui.shopState.lines).toEqual([{ itemKind: 'stone', quantity: 5 }]);
    });
    it('uses equipped authored capacity and excludes quest and unsellable items', () => { const { ui } = fixture({ inventory: [{ container: 'equipment', index: 4, itemKind: 'backpack', quantity: 1 }, { container: 'backpack', index: 19, itemKind: 'stone', quantity: 2 }, { container: 'hotbar', index: 0, itemKind: 'marlow_book', quantity: 1 }] }); press(ui, 'merchant.sell'); pick(ui, 'backpack', 19, true); expect(ui.shopState.lines).toEqual([{ itemKind: 'stone', quantity: 1 }]); expect(node(ui, 'merchant.hotbar.slot.0').disabled).toBe(true); expect(ui.root.entries().some(entry => entry.element.id === 'merchant.plus:marlow_book')).toBe(false); });
    it('fails closed for missing shops, retired offers and live null prices', () => { const rows = bootstrapContentRows().map(row => row.id === 'item:axe' ? { ...row, json: { ...registry.items.get(row.id)!, displayName: 'Moon Axe', maxStack: 2, economy: { buy: 17, sell: 1 } } } : row.id === 'shop:general_tools' ? { ...row, json: { ...registry.shops.get(row.id)!, offers: [{ item: 'item:axe' }] } } : row); const live = buildContentRegistry(rows).registry; const { ui, model } = fixture({ contentRegistry: live }); press(ui, 'merchant.plus:axe', { ctrlKey: true }); expect(ui.shopState).toMatchObject({ totalBronze: 34n, lines: [{ itemKind: 'axe', quantity: 2 }] }); const noPrice = buildContentRegistry(rows.map(row => row.id === 'item:axe' ? { ...row, json: { ...live.items.get(row.id)!, economy: { buy: null, sell: 1 } } } : row)).registry; ui.update({ ...model, contentRegistry: noPrice }); expect(ui.shopState.lines).toEqual([]); ui.update({ ...model, shopId: undefined }); expect(ui.shopState.lines).toEqual([]); ui.update({ ...model, contentRegistry: { ...live, shops: new Map() } }); expect(ui.root.entries().some(entry => entry.element.id === 'merchant.plus:axe')).toBe(false); });
    it('honours live quest-custody tags', () => { const contentRegistry = buildContentRegistry(bootstrapContentRows().map(row => row.id === 'item:stone' ? { ...row, json: { ...registry.items.get(row.id)!, tags: ['item.quest_unique'] } } : row)).registry; const { ui } = fixture({ contentRegistry, inventory: [{ container: 'hotbar', index: 0, itemKind: 'stone', quantity: 3 }] }); press(ui, 'merchant.sell'); expect(ui.root.entries().some(entry => entry.element.id === 'merchant.plus:stone')).toBe(false); });
    it('retains filter selection and routes editor digits and L without host shortcuts', () => { const { ui, model, callbacks } = fixture(); const input = node(ui, 'merchant.filter'); ui.root.focus.set(input, 'keyboard'); ui.root.text('1l'); expect(ui.filterValue).toBe('1l'); expect(ui.shopState.tab).toBe('buy'); expect(callbacks.chooseDialogueOption).not.toHaveBeenCalled(); const editor = input.props['editor'] as {
        setSelection: (a: number, b: number) => void;
        snapshot: () => {
            anchor: number;
            focus: number;
        };
    }; editor.setSelection(0, 1); ui.update({ ...model, balanceBronze: 99000n }); expect(ui.root.focus.current).toBe(input); expect(editor.snapshot()).toMatchObject({ anchor: 0, focus: 1 }); ui.root.key({ key: 'Escape' }); expect(ui.filterValue).toBe(''); expect(ui.root.focus.current).toBe(input); ui.root.key({ key: 'Escape' }); expect(ui.root.focus.current?.id).toBe('game.npc.host'); ui.root.key({ key: 'Escape' }); expect(callbacks.chooseDialogueOption).toHaveBeenCalledWith('back'); });
    it.each(['success', 'failure'])('BUG-020 ignores old %s completion across close/reopen and a newer request', async (result) => { let resolveOld!: () => void, rejectOld!: (error: Error) => void, resolveNew!: () => void; const buy = vi.fn().mockImplementationOnce(() => new Promise<void>((resolve, reject) => { resolveOld = resolve; rejectOld = reject; })).mockImplementationOnce(() => new Promise<void>(resolve => { resolveNew = resolve; })); const { ui, model } = fixture({}, { buy }); press(ui, 'merchant.plus:axe'); press(ui, 'merchant.commit'); ui.update(null); ui.update(model); expect(ui.shopState.pending).toBe(false); press(ui, 'merchant.plus:axe'); press(ui, 'merchant.commit'); if (result === 'success')
        resolveOld();
    else
        rejectOld(new Error('old')); await settle(); expect(ui.shopState).toMatchObject({ pending: true, lines: [{ itemKind: 'axe', quantity: 1 }] }); resolveNew(); await settle(); expect(ui.shopState).toMatchObject({ pending: false, lines: [] }); });
    it('resets local state on connection/NPC/node scope and consumes a retired gesture tail', () => { const { ui, model } = fixture(); const element = node(ui, 'merchant.plus:axe'); ui.root.focus.set(element, 'keyboard'); ui.root.arrange(); const point = { x: element.rect.x + 2, y: element.rect.y + 2 }; ui.root.pointer({ type: 'down', point, pointerId: 1, button: 0 }); ui.update({ ...model, interactionSessionKey: 'player:2:true' }); ui.root.pointer({ type: 'up', point, pointerId: 1, button: 0 }); expect(ui.shopState.lines).toEqual([]); press(ui, 'merchant.plus:axe'); ui.update({ ...model, npcId: 3n }); expect(ui.shopState.lines).toEqual([]); });
});
describe('production retained dialogue', () => {
    it('types across snapshots and consumes the first Enter without choosing a reply', () => {
        const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
        try {
            const { ui, model, callbacks } = fixture({ dialogueId: 'willow_innkeeper', nodeId: 'window' });
            const line = node(ui, 'dialogue.speech');
            expect(line.props['visibleGlyphs']).toBe(1);
            const bounds = { ...line.rect };
            clock.mockReturnValue(380);
            ui.update({ ...model, balanceBronze: 42n });
            expect(line.props['visibleGlyphs']).toBe(11);
            expect(line.rect).toEqual(bounds);
            ui.root.key({ key: '1' });
            ui.root.key({ key: 'Enter' });
            expect(line.props['visibleGlyphs']).toBeUndefined();
            ui.root.key({ key: 'Enter', repeat: true });
            expect(callbacks.chooseDialogueOption).not.toHaveBeenCalled();
            ui.root.key({ key: 'ArrowDown' });
            ui.root.key({ key: 'Enter' });
            expect(callbacks.chooseDialogueOption).toHaveBeenCalledExactlyOnceWith('open');
            ui.update({ ...model, nodeId: 'open_window' });
            expect(node(ui, 'dialogue.speech').props['visibleGlyphs']).toBe(1);
            clock.mockReturnValue(10000);
            ui.update({ ...model, nodeId: 'open_window' });
            expect(node(ui, 'dialogue.speech').props['visibleGlyphs']).toBeUndefined();
            ui.root.key({ key: 'Enter' });
            expect(callbacks.chooseDialogueOption).toHaveBeenLastCalledWith('continue');
        } finally { clock.mockRestore(); }
    });
    it('supports touch reveal, explicit replies, and cancelling before a line finishes', () => {
        const { ui, model, callbacks } = fixture({ dialogueId: 'willow_innkeeper', nodeId: 'greeting' });
        tap(ui, 'dialogue.reveal', 'touch');
        expect(callbacks.chooseDialogueOption).not.toHaveBeenCalled();
        tap(ui, 'dialogue:guest', 'touch');
        expect(callbacks.chooseDialogueOption).toHaveBeenCalledExactlyOnceWith('guest');
        ui.update({ ...model, nodeId: 'window' });
        ui.root.key({ key: 'Escape' });
        expect(callbacks.closeDialogue).toHaveBeenCalledOnce();
    });
    it('uses the exact live authored frame and rejects missing live nodes', () => { const source = registry.frames.get('frame:shop')!; const contentRegistry = buildContentRegistry([...bootstrapContentRows(), { id: 'frame:moon', kind: 'frame', json: { ...source, id: 'frame:moon', title: 'Moon goods' } }, { id: 'dialogue:moon', kind: 'dialogue', json: { id: 'dialogue:moon', kind: 'dialogue', schemaVersion: 1, initialNodeId: 'market', shop: 'shop:general_tools', nodes: [{ id: 'market', speaker: 'Moon', body: 'Welcome', mode: 'shop', frameId: 'frame:moon', choices: [] }] } }]).registry; const { ui, model } = fixture({ contentRegistry, dialogueId: 'moon', nodeId: 'market' }); expect(npcInteractionFrame(model)?.id).toBe('frame:moon'); expect(ui.shopOpen).toBe(true); expect(ui.root.entries().some(entry => entry.element.label === 'Moon goods')).toBe(true); ui.update({ ...model, nodeId: 'missing' }); expect(ui.root.entries().some(entry => entry.element.id === 'game.merchant')).toBe(false); });
    it('keeps dialogue buttons through ordinary snapshots and dispatches one current choice', () => { const { ui, model, callbacks } = fixture({ nodeId: 'greeting' }); ui.root.key({ key: 'Enter' }); const choices = dialogueNode(dialogueDefinition('tool_merchant')!, 'greeting')!.choices.filter(choice => dialogueChoiceIsAvailable(choice, [], registry)); expect(choices.length).toBeGreaterThan(0); const id = `dialogue:${choices[0]!.id}`, button = node(ui, id); ui.update({ ...model, balanceBronze: 3n }); expect(node(ui, id)).toBe(button); tap(ui, id, 'touch'); expect(callbacks.chooseDialogueOption).toHaveBeenCalledExactlyOnceWith(choices[0]!.id); ui.focus(); ui.root.key({ key: '1' }); expect(callbacks.chooseDialogueOption).toHaveBeenCalledTimes(2); ui.root.key({ key: 'Escape' }); expect(callbacks.closeDialogue).toHaveBeenCalledOnce(); });
    it('drops changed quest choices and cancels their old pointer capture', () => { const { ui, model, callbacks } = fixture({ nodeId: 'greeting' }); ui.root.key({ key: 'Enter' }); const button = ui.root.entries().find(entry => entry.element.id.startsWith('dialogue:'))!.element; ui.root.focus.set(button, 'keyboard'); ui.root.arrange(); const point = { x: button.rect.x + 5, y: button.rect.y + 5 }; ui.root.pointer({ type: 'down', point, pointerId: 1, button: 0 }); ui.update({ ...model, nodeId: 'shop' }); ui.root.pointer({ type: 'up', point, pointerId: 1, button: 0 }); expect(callbacks.chooseDialogueOption).not.toHaveBeenCalled(); expect(ui.shopState.lines).toEqual([]); });
});
it('fails closed for missing or retired live quests in every quest state', () => {
    const source = bootstrapContentRegistry();
    const registry = buildContentRegistry(bootstrapContentRows().map((row) => {
        if (row.id === 'quest:marlow_important_book') {
            return { ...row, json: { ...source.quests.get(row.id)!, retired: true } };
        }
        if (row.id === 'item:marlow_book') {
            return { ...row, json: { ...source.items.get(row.id)!, retired: true } };
        }
        return row;
    })).registry;
    const retired = {
        id: 'retired', label: 'Retired', nextNodeId: null,
        quest: { questId: 'marlow_important_book', requires: 'active' as const, action: 'accept' as const },
    };
    const missing = {
        id: 'missing', label: 'Missing', nextNodeId: null,
        quest: { questId: 'absent_quest', requires: 'complete' as const, action: 'turn_in' as const },
    };
    expect(dialogueChoiceIsAvailable(retired, [{ questId: 'marlow_important_book', state: 'active' }], registry)).toBe(false);
    expect(dialogueChoiceIsAvailable(missing, [{ questId: 'absent_quest', state: 'complete' }], registry)).toBe(false);
    expect(dialogueChoiceRewardTooltip(missing, registry)).toBeNull();
    const activeQuestRegistry = buildContentRegistry(bootstrapContentRows().map((row) => {
        if (row.id !== 'item:marlow_book')
            return row;
        return { ...row, json: { ...source.items.get(row.id)!, retired: true } };
    })).registry;
    const turnIn = {
        id: 'turn_in', label: 'Turn in', nextNodeId: null,
        quest: { questId: 'marlow_important_book', requires: 'complete' as const, action: 'turn_in' as const },
    };
    expect(dialogueChoiceRewardTooltip(turnIn, activeQuestRegistry)).toBe('Rewards: 1 gold / 100 Journeyman XP / marlow book ×1');
});
it('preserves authoritative quest prerequisites, states and complete reward tooltips', () => {
    const definition = dialogueDefinition('tool_merchant')!;
    const all = Object.values(definition.nodes).flatMap(node => node.choices);
    const conditional = all.find(choice => choice.quest);
    if (conditional) {
        expect(dialogueChoiceIsAvailable(conditional, [], registry)).toBe(conditional.quest?.requires === 'available');
    }
    const choice = { id: 'complete', label: 'Deliver', nextNodeId: null, quest: { questId: 'marlow_important_book', requires: 'complete' as const, action: 'turn_in' as const } };
    expect(dialogueChoiceIsAvailable(choice, [{ questId: 'marlow_important_book', state: 'active' }], registry)).toBe(false);
    expect(dialogueChoiceIsAvailable(choice, [{ questId: 'marlow_important_book', state: 'complete' }], registry)).toBe(true);
    expect(dialogueChoiceRewardTooltip(choice, registry)).toBe("Rewards: 1 gold / 100 Journeyman XP / Marlow's Book ×1");
});
it.each(['dialogue', 'buy', 'sell', 'empty', 'furniture', 'seals', 'orders'] as const)('draws %s in the new letters at compact/wide scales1/2/3 and DPR1/1.25', state => {
    for (const width of [320, 640])
        for (const scale of [1, 2, 3])
            for (const dpr of [1, 1.25]) {
                const height = width === 320 ? 240 : 400;
                let model: Partial<NpcInteractionModel> = { width, height };
                if (state === 'dialogue')
                    model = { ...model, nodeId: 'greeting' };
                if (state === 'sell')
                    model = { ...model, inventory: [{ container: 'hotbar', index: 0, itemKind: 'wood', quantity: 25 }] };
                if (state === 'furniture')
                    model = { ...model, npcId: 1n, dialogueId: 'willow_furnisher', shopId: 'willow_furnisher' };
                if (state === 'seals')
                    model = { ...model, npcId: BigInt(registry.npcs.get('npc:willow_archivist')!.runtimeId), dialogueId: 'willow_archivist', sealSessionKey: 'owner:1', knownRecipeIds: [] };
                if (state === 'orders') {
                    const quote = villageOrderQuote(registry, 'market_carrots', 0)!;
                    const offer = { ...quote, npcId: BigInt(registry.npcs.get(quote.npc)!.runtimeId), revision: 0n, contentHash: registry.contentHash };
                    model = { ...model, npcId: offer.npcId, dialogueId: 'willow_storekeeper', nodeId: 'greeting', orderSessionKey: 'owner:1', villageOrders: [offer] };
                }
                const { ui } = fixture(model, { unlockHearthLegendaryRecipe: vi.fn().mockResolvedValue(undefined), fulfillVillageOrder: vi.fn().mockResolvedValue(undefined) });
                if (state === 'sell')
                    press(ui, 'merchant.sell');
                if (state === 'empty')
                    ui.setFilterText('absent stock');
                if (state === 'furniture')
                    press(ui, 'merchant.inspect:furniture_rustic_chair');
                if (state === 'seals')
                    press(ui, 'merchant.seals');
                if (state === 'orders') {
                    ui.root.key({ key: 'Enter' });
                    ui.root.key({ key: '1' });
                }
                const image = canvas(Math.round(width * scale * dpr), Math.round(height * scale * dpr)), ctx = image.getContext('2d');
                ctx.scale(scale * dpr, scale * dpr);
                glyphs = [];
                drawPixelText(ctx as unknown as CanvasRenderingContext2D, art.pixel, 'Calibration', 0, 0, { font: 'header' });
                expect(glyphs).toContain('title');
                ctx.clearRect(0, 0, width, height);
                glyphs = [];
                ui.draw(ctx as unknown as CanvasRenderingContext2D);
                expect(glyphs).toContain('text');
                expect(ui.root.scale).toBe(1);
                const close = ui.root.entries().find(entry => entry.element.kind === 'button' && (entry.element.props['label'] === 'X' || (entry.element.label.startsWith('Close') && entry.element.props['label'] === undefined)))!.element;
                expect(close.rect.width, `${state} close width`).toBeGreaterThan(0);
                expect(close.rect.x + close.rect.width, `${state} close right`).toBeLessThanOrEqual(width);
                expect(close.rect.y + close.rect.height, `${state} close bottom`).toBeLessThanOrEqual(height);
                expect(close.rect.height, `${state} close height`).toBeGreaterThan(0);
                expect(close.clip.width, `${state} close ${JSON.stringify(close.rect)}`).toBe(close.rect.width);
                expect(close.clip.height).toBe(close.rect.height);
                const directory = process.env['ORCHARD_NPC_EVIDENCE'];
                if (directory && dpr === 1.25) {
                    mkdirSync(directory, { recursive: true });
                    writeFileSync(`${directory}/${state}-${width}-scale${scale}.png`, image.toBuffer('image/png'));
                }
            }
});
it('owns one touch pointer across the blocking merchant and does not accept a secondary commit', () => { const { ui, callbacks } = fixture(); press(ui, 'merchant.plus:axe'); const commit = node(ui, 'merchant.commit'); ui.root.focus.set(commit, 'keyboard'); ui.root.arrange(); const point = { x: commit.rect.x + 3, y: commit.rect.y + 3 }; ui.root.pointer({ type: 'down', point, pointerId: 7, button: 0, pointerType: 'touch', isPrimary: true }); ui.root.pointer({ type: 'down', point, pointerId: 8, button: 0, pointerType: 'touch', isPrimary: false }); ui.root.pointer({ type: 'up', point, pointerId: 8, button: 0, pointerType: 'touch', isPrimary: false }); expect(callbacks.buy).not.toHaveBeenCalled(); ui.root.pointer({ type: 'up', point, pointerId: 7, button: 0, pointerType: 'touch', isPrimary: true }); expect(callbacks.buy).toHaveBeenCalledOnce(); });
it('forwards actual NPC identity and a bounded portrait viewport into retained dialogue paint', () => { const portrait = vi.fn(), ui = new NpcInteractionUi(art, itemArt as OverworldUiItemArt, { chooseDialogueOption: vi.fn(), closeDialogue: vi.fn(), buy: vi.fn(), sell: vi.fn() }, portrait); hosts.push(ui); ui.update({ interactionSessionKey: 'portrait:1', width: 320, height: 240, npcId: 42n, dialogueId: 'tool_merchant', nodeId: 'greeting', balanceBronze: 0n, inventory: [], contentRegistry: registry }); const context = canvas(320, 240).getContext('2d'); ui.draw(context as unknown as CanvasRenderingContext2D); expect(portrait).toHaveBeenCalledOnce(); expect(portrait.mock.calls[0]![1]).toBe(42n); const bounds = portrait.mock.calls[0]![2]; expect(bounds.width).toBe(44); expect(bounds.height).toBe(44); expect(bounds.x).toBeGreaterThan(0); expect(bounds.x + bounds.width).toBeLessThan(320); });
it('does not retarget a held purchase into a prepared sell cart when the tab changes', () => {
    const { ui, callbacks } = fixture({ inventory: [{ container: 'backpack', index: 0, itemKind: 'wood', quantity: 3 }] });
    press(ui, 'merchant.plus:axe');
    press(ui, 'merchant.sell'); pick(ui, 'backpack', 0, true); press(ui, 'merchant.buy');
    const commit = node(ui, 'merchant.commit'); ui.root.focus.set(commit, 'keyboard'); ui.root.arrange();
    const point = { x: commit.rect.x + 2, y: commit.rect.y + 2 };
    ui.root.pointer({ type: 'down', point, pointerId: 41, button: 0 });
    ui.root.key({ key: '2' }); expect(ui.shopState.tab).toBe('sell');
    ui.root.pointer({ type: 'up', point, pointerId: 41, button: 0 });
    expect(callbacks.buy).not.toHaveBeenCalled(); expect(callbacks.sell).not.toHaveBeenCalled();
    press(ui, 'merchant.commit'); expect(callbacks.sell).toHaveBeenCalledExactlyOnceWith([{ itemKind: 'wood', quantity: 1 }]);
});
it('cancels a held commit when its live price changes, preserving harmless updates', () => {
    const { ui, model, callbacks } = fixture(); press(ui, 'merchant.plus:axe');
    const commit = node(ui, 'merchant.commit'); ui.root.focus.set(commit, 'keyboard'); ui.root.arrange();
    const point = { x: commit.rect.x + 2, y: commit.rect.y + 2 };
    ui.root.pointer({ type: 'down', point, pointerId: 42, button: 0 });
    const axe = registry.items.get('item:axe')!;
    const contentRegistry = buildContentRegistry(bootstrapContentRows().map(row => row.id === 'item:axe' ? { ...row, json: { ...axe, economy: { ...axe.economy, buy: 900 } } } : row)).registry;
    ui.update({ ...model, contentRegistry });
    ui.root.pointer({ type: 'up', point, pointerId: 42, button: 0 });
    expect(callbacks.buy).not.toHaveBeenCalled(); expect(ui.shopState.totalBronze).toBe(900n);
    const refreshed = node(ui, 'merchant.commit'); expect(refreshed).toBe(commit);
    ui.root.focus.set(refreshed, 'keyboard'); ui.root.arrange();
    const freshPoint = { x: refreshed.rect.x + 2, y: refreshed.rect.y + 2 };
    ui.root.pointer({ type: 'down', point: freshPoint, pointerId: 43, button: 0 });
    ui.update({ ...model, contentRegistry, balanceBronze: 99000n });
    expect(ui.root.focus.current).toBe(refreshed);
    ui.root.pointer({ type: 'up', point: freshPoint, pointerId: 43, button: 0 });
    expect(callbacks.buy).toHaveBeenCalledExactlyOnceWith([{ itemKind: 'axe', quantity: 1 }]);
});

it('cancels a held sell after authoritative ownership reclamps its quantities', () => {
    const { ui, model, callbacks } = fixture({ inventory: [{ container: 'backpack', index: 0, itemKind: 'wood', quantity: 3 }] });
    press(ui, 'merchant.sell'); pick(ui, 'backpack', 0);
    const commit = node(ui, 'merchant.commit'); ui.root.focus.set(commit, 'keyboard'); ui.root.arrange();
    const point = { x: commit.rect.x + 2, y: commit.rect.y + 2 };
    ui.root.pointer({ type: 'down', point, pointerId: 44, button: 0 });
    ui.update({ ...model, inventory: [{ container: 'backpack', index: 0, itemKind: 'wood', quantity: 2 }] });
    ui.root.pointer({ type: 'up', point, pointerId: 44, button: 0 });
    expect(callbacks.sell).not.toHaveBeenCalled(); expect(ui.shopState.lines).toEqual([{ itemKind: 'wood', quantity: 2 }]);
    press(ui, 'merchant.commit'); expect(callbacks.sell).toHaveBeenCalledExactlyOnceWith([{ itemKind: 'wood', quantity: 2 }]);
});
it('sells from the shared player inventory pane: its filter, every empty cell, disabled unsellable items (BUG-067)', () => {
    const { ui } = fixture({ backpackSlotCapacity: 12, inventory: [{ container: 'hotbar', index: 0, itemKind: 'marlow_book', quantity: 1 }, { container: 'backpack', index: 2, itemKind: 'stone', quantity: 5 }, { container: 'backpack', index: 5, itemKind: 'wood', quantity: 9 }] });
    press(ui, 'merchant.sell');
    const ids = new Set(ui.root.entries().map(entry => entry.element.id));
    expect(ids.has('merchant.backpack.filter')).toBe(true);
    // The same header as every pane: filter and sort (disabled here, where the host offers no sort).
    expect(node(ui, 'merchant.backpack.sort').disabled).toBe(true);
    expect(node(ui, 'merchant.hotbar').parent?.parent?.children[0]?.kind).toBe('window-divider');
    // Selling filters with the pane's own filter; the Buy tab's search field is hidden.
    expect(ui.root.entries().some(entry => entry.element.id === 'merchant.filter')).toBe(false);
    press(ui, 'merchant.buy'); expect(node(ui, 'merchant.filter').visible).toBe(true); press(ui, 'merchant.sell');
    const shown = () => Array.from({ length: 20 }, (_, cell) => cell).filter(cell => shownCell(ui, `merchant.backpack.slot.${cell}`));
    expect(shown()).toEqual(Array.from({ length: 12 }, (_, cell) => cell));
    expect(node(ui, 'merchant.hotbar.slot.0').disabled).toBe(true);
    // Nothing picked yet: the ledger asks the player to pick; a press adds the stack, a secondary press one more.
    expect(ui.shopState.lines).toEqual([]);
    pick(ui, 'backpack', 2); pick(ui, 'backpack', 5, true);
    expect(ui.shopState.lines).toEqual([{ itemKind: 'stone', quantity: 5 }, { itemKind: 'wood', quantity: 1 }]);
    // Picking never goes past what is carried.
    pick(ui, 'backpack', 2); expect(ui.shopState.lines[0]).toEqual({ itemKind: 'stone', quantity: 5 });
});
it('sorts the backpack from the Sell pane when the host offers it, and not while a sale is in flight (BUG-067)', () => {
    const sortBackpack = vi.fn();
    const { ui } = fixture({ inventory: [{ container: 'backpack', index: 2, itemKind: 'stone', quantity: 5 }] }, { sortBackpack });
    press(ui, 'merchant.sell');
    expect(node(ui, 'merchant.backpack.sort').disabled).toBe(false);
    press(ui, 'merchant.backpack.sort');
    expect(sortBackpack).toHaveBeenCalledOnce();
});
it('filters the Sell pane by the live content names and marks the selected hotbar slot (BUG-067)', () => {
    const renamed = buildContentRegistry(bootstrapContentRows().map(row => row.id === 'item:stone' ? { ...row, json: { ...registry.items.get('item:stone')!, displayName: 'Moon Rock' } } : row)).registry;
    const { ui } = fixture({ contentRegistry: renamed, selectedSlot: 2, inventoryRevision: 1, inventory: [{ container: 'backpack', index: 2, itemKind: 'stone', quantity: 5 }, { container: 'backpack', index: 3, itemKind: 'wood', quantity: 2 }] });
    press(ui, 'merchant.sell');
    expect(node(ui, 'merchant.hotbar').props['selected']).toBe(2);
    // A bag of one or two rows keeps its filter behind the round search button (UI-D4).
    press(ui, 'merchant.backpack.search');
    const filter = node(ui, 'merchant.backpack.filter'); ui.root.focus.set(filter, 'keyboard'); ui.root.text('moon'); ui.root.arrange();
    expect(shownCell(ui, 'merchant.backpack.slot.2')).toBe(true);
    expect(shownCell(ui, 'merchant.backpack.slot.3')).toBe(false);
});

it.each([[240, 400], [400, 180]])('reaches replies and close by touch alone at %ix%i', (width, height) => {
    const { ui, callbacks } = fixture({ width, height, touchControls: true, dialogueId: 'willow_innkeeper', nodeId: 'greeting', socialGreeting: 'That delivery you brought through made my day easier.' });
    expect(node(ui, 'dialogue.speech').label).toMatch(/^That delivery you brought through made my day easier\. .+/);
    const gesture = (x: number, y: number, dy = 0) => {
        for (const type of ['down', 'move', 'up'] as const)
            ui.root.pointer({ type, pointerType: 'touch', pointerId: 1, button: 0, point: { x, y: type === 'down' ? y : y + dy } });
        ui.root.arrange();
    };
    const reach = (id: string) => {
        const target = node(ui, id);
        for (let i = 0; i < 10 && target.rect.y + target.rect.height > height - 6; i++)
            gesture(width / 2, height - 40, -60);
        const { x, y, width: w, height: h } = target.rect;
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y + h).toBeLessThanOrEqual(height);
        expect(x + w).toBeLessThanOrEqual(width);
        gesture(x + w / 2, y + h / 2);
    };
    reach('dialogue.reveal');
    const replies = ui.root.entries().filter(e => e.element.id.startsWith('dialogue:'));
    const last = replies.at(-1)!.element;
    expect(last.rect.height).toBeGreaterThanOrEqual(32);
    if (width > height) {
        const first = replies[0]!.element.rect;
        gesture(width / 2, Math.min(height - 40, first.y + 16), -45);
        expect(node(ui, 'game.dialogue').children[0]!.scroll.y).toBeGreaterThan(0);
    }
    expect(callbacks.chooseDialogueOption).not.toHaveBeenCalled();
    reach(last.id);
    expect(callbacks.chooseDialogueOption).toHaveBeenCalledExactlyOnceWith(last.id.slice('dialogue:'.length));
    reach('game.dialogue.close');
    expect(callbacks.closeDialogue).toHaveBeenCalledOnce();
});

it.each([[320,568],[390,844],[568,320],[844,390]])('keeps phone quantity targets separate and preserves the cart on rotation at %ix%i', (width, height) => {
    const { ui, model, callbacks } = fixture({ width, height, touchControls: true });
    const step = (direction: 'plus' | 'minus') => {
        const control = node(ui, 'merchant.' + direction + ':axe');
        ui.root.focus.set(control, 'keyboard');
        ui.root.arrange();
        expect(control.clip).toEqual(control.rect);
        expect(Math.min(control.rect.width, control.rect.height)).toBeGreaterThanOrEqual(32);
        const point = { x: control.rect.x + 3, y: control.rect.y + 4 };
        for (const type of ['down', 'up'] as const) ui.root.pointer({ type, pointerType: 'touch', point, pointerId: 1, button: 0 });
    };
    step('plus');
    expect(ui.shopState.lines).toHaveLength(1);
    ui.update({ ...model, width: height, height: width });
    step('minus');
    expect(ui.shopState.lines).toEqual([]);
    expect(callbacks.buy).not.toHaveBeenCalled();
});

it.each([[320,568],[390,844],[568,320],[844,390]])('can add and adjust a sale by touch at %ix%i', (width, height) => {
    const { ui, callbacks } = fixture({ width, height, touchControls: true, inventory: [
        { container: 'backpack', index: 0, itemKind: 'wood', quantity: 4 },
    ] });
    for (const id of ['merchant.sell', 'merchant.backpack.slot.0', 'merchant.minus:wood', 'merchant.plus:wood', 'merchant.commit']) {
        const control = node(ui, id);
        expect(control.clip, id).toEqual(control.rect);
        const point = { x: control.rect.x + control.rect.width / 2, y: control.rect.y + control.rect.height / 2 };
        for (const type of ['down', 'up'] as const) ui.root.pointer({ type, pointerType: 'touch', point, pointerId: 1, button: 0 });
    }
    expect(callbacks.sell).toHaveBeenCalledTimes(1);
});
describe('what a person says for a quest', () => {
    const menu = [{ id: 'quest/letter/at_bram', label: 'I have a letter', sign: 'complete' }, { id: 'quest/roses/ask', label: 'Three Roses', sign: 'offer' }];
    const page = { speaker: 'Bram, quietly', body: 'From Ada?', answers: [
        { id: 'sealed', label: 'Here it is, unread.', final: true }, { id: 'open', label: 'I have read it.', lacks: 'You cannot read', final: false }, { id: 'later', label: 'Later.', tone: 'decline', final: false },
    ] };
    it('gives the wait for full pay in hours or minutes', () => {
        const minute = 60_000_000n;
        expect(contractNote('Half pay', 421n * minute, minute)).toBe('Half pay · Full pay again in 7 h');
        expect(contractNote('Done', 41n * minute, minute)).toBe('Done · Full pay again in 40 min');
        expect(contractNote('Done', minute, minute)).toBe('Done');
    });
    it('keeps paid and available contracts in the posted order on the board', () => {
        const slips = [
            { id: 'notice/ashguard_shore', label: 'White · Ash Shore', sign: 'done', note: 'Done today' },
            { id: 'quest/ashguard_roost/a', label: 'White · Skull Roost', sign: 'offer' },
            { id: 'quest/ashguard_road/c', label: 'Yellow · Shore and Roost', sign: 'complete' },
        ];
        const { ui } = fixture({ npcId: BigInt(registry.npcs.get('npc:ashguard_garci')!.runtimeId), dialogueId: 'ashguard_garci', nodeId: 'greeting', questTalk: { nodeId: 'greeting', menu: slips } });
        ui.root.key({ key: 'Enter' }); ui.root.arrange();
        const lines = ui.root.entries().flatMap(({ element }) => element.id.startsWith('dialogue:') ? [element.id] : []);
        expect(lines.slice(0, 3)).toEqual(slips.map(slip => 'dialogue:' + slip.id));
    });
    it('puts what one came back for first, then what is new, before orders and work', () => {
        const { ui } = fixture({ nodeId: 'greeting', questTalk: { nodeId: 'greeting', menu: [menu[1]!, { id: 'quest/oats/wait', label: 'About the oats' }, menu[0]!] } });
        ui.root.key({ key: 'Enter' }); ui.root.arrange();
        const lines = ui.root.entries().flatMap(({ element }) => element.id.startsWith('dialogue:') ? [element.id] : []);
        expect(lines.slice(0, 2)).toEqual(['dialogue:quest/letter/at_bram', 'dialogue:quest/roses/ask']);
        expect(lines.indexOf('dialogue:quest/oats/wait')).toBeGreaterThan(lines.indexOf('dialogue:quest_offer'));
    });
    it('stands above the answers of the person, and not in the menu of somebody else', () => {
        const { ui, model } = fixture({ nodeId: 'greeting', questTalk: { nodeId: 'greeting', menu } }), choices = () => ui.root.entries().flatMap(({ element }) => element.id.startsWith('dialogue:') ? [element.id] : []);
        ui.root.key({ key: 'Enter' }); ui.root.arrange();
        expect(choices().slice(0, 3)).toEqual(['dialogue:quest/letter/at_bram', 'dialogue:quest/roses/ask', 'dialogue:quest_offer']);
        ui.update({ ...model, questTalk: { nodeId: 'quest/letter/at_bram/first', menu } });
        ui.root.arrange();
        expect(choices()[0]).toBe('dialogue:quest_offer');
    });
    it('shows a page, says what an answer lacks, and gives only an answer that can be given', () => {
        const { ui, callbacks } = fixture({ nodeId: 'quest/letter/at_bram/first', questTalk: { nodeId: 'quest/letter/at_bram/first', menu: [], page } });
        ui.root.key({ key: 'Enter' }); ui.root.arrange();
        const words = ui.root.entries().map(({ element }) => element.label);
        expect(words).toContain('2. I have read it. - You cannot read');
        expect(words).toContain('1. Here it is, unread. - Cannot be changed later');
        ui.root.key({ key: '2' });
        expect(callbacks.chooseDialogueOption).not.toHaveBeenCalled();
        ui.root.key({ key: '1' });
        expect(callbacks.chooseDialogueOption).toHaveBeenCalledExactlyOnceWith('sealed');
    });
    it('opens the watch book by keyboard, keeps the time running, and returns to the same answers', () => {
        const book = { entries: Array.from({ length: 12 }, () => ({ heading: 'Day 1, 6:00', deed: 'Took the goblet.', price: '200 bronze' })), total: 'Total 2000 bronze' };
        const talk = { nodeId: 'watch:1', menu: [], time: { left: .8, hurry: false }, page: { ...page, book, body: '[[page:watch-book|And the list just goes on.]]',
            answers: [{ id: 'watch:pay', label: 'I will pay.', note: '2000 bronze', final: false }] } };
        const { ui, model, callbacks } = fixture({ nodeId: talk.nodeId, questTalk: talk });
        ui.root.key({ key: 'Enter' }); ui.root.arrange(); ui.root.key({ key: 'ArrowDown' });
        expect(ui.root.focus.current?.id).toBe('dialogue.speech');
        ui.root.key({ key: 'Enter' });
        ui.update({ ...model, questTalk: { ...talk, time: { left: .1, hurry: true } } });
        const entries = ui.root.entries().map(({ element }) => element);
        expect(entries.some(e => e.id === 'watch.book')).toBe(true);
        const list = entries.find(e => e.id === 'watch.entries')!;
        expect(list.scroll.maxY).toBeGreaterThan(0);
        ui.root.key({ key: 'PageDown' }); expect(list.scroll.y).toBeGreaterThan(0);
        ui.root.key({ key: 'End' }); expect(list.scroll.y).toBe(list.scroll.maxY);
        ui.root.key({ key: 'Home' }); expect(list.scroll.y).toBe(0);
        expect(entries.some(e => e.id === 'dialogue.time' && e.props['hurry'] === true)).toBe(true);
        ui.root.key({ key: 'Escape' }); expect(callbacks.closeDialogue).not.toHaveBeenCalled();
        ui.root.key({ key: '1' }); expect(callbacks.chooseDialogueOption).toHaveBeenCalledExactlyOnceWith('watch:pay');
    });
    it('stays when its window is closed on a question, and points at the answer that was meant', () => {
        const time = { left: .5, hurry: false }, talk = { nodeId: 'scene:6', menu: [], page, time }, { ui, model, callbacks } = fixture({ nodeId: 'scene:6', questTalk: talk });
        ui.root.key({ key: 'Enter' }); ui.root.arrange(); expect(ui.root.entries().some(({ element }) => element.id === 'dialogue.time' && element.label === 'Time to answer')).toBe(true);
        ui.root.key({ key: 'Escape' }); expect(callbacks.closeDialogue).toHaveBeenCalledOnce(); ui.pointAt('scene:silence');
        ui.update({ ...model, questTalk: { ...talk, page: { ...page, answers: [...page.answers, { id: 'scene:silence', label: 'Say nothing', final: false }] } } });
        expect(ui.root.focus.current?.id).toBe('dialogue:scene:silence'); expect(callbacks.chooseDialogueOption).not.toHaveBeenCalled();
        ui.root.key({ key: 'Enter' }); expect(callbacks.chooseDialogueOption).toHaveBeenCalledExactlyOnceWith('scene:silence');
    });
    it('opens with other first words, and lets a stand-in offer the work and nothing that is personal', () => {
        const talk = { nodeId: 'greeting', menu: [], greeting: 'Sample: have you heard?' }, { ui, model } = fixture({ nodeId: 'greeting', socialGreeting: 'Sample: you again.', questTalk: talk });
        const words = () => { ui.root.key({ key: 'Enter' }); ui.root.arrange(); return ui.root.entries().map(({ element }) => element.label ?? '').join('\n'); }, choices = () => ui.root.entries().flatMap(({ element }) => element.id.startsWith('dialogue:') ? [element.id.slice('dialogue:'.length)] : []);
        expect(words()).toContain('Sample: have you heard?'); expect(words()).not.toContain('you again'); expect(choices()).toEqual(expect.arrayContaining(['offer', 'trade', 'island', 'goodbye']));
        ui.update({ ...model, questTalk: { ...talk, standIn: 'Sample Helper' } });
        expect(words()).toContain('Sample Helper'); expect(choices()).toEqual(expect.arrayContaining(['offer', 'goodbye'])); expect(choices()).not.toContain('trade'); expect(choices()).not.toContain('island');
    });
    it('has no welcome for somebody whom they ask for a quiet moment, and keeps the answers', () => {
        const words = (socialGreeting: string) => { const { ui } = fixture({ nodeId: 'greeting', socialGreeting }); return { said: node(ui, 'dialogue.speech').label ?? '', choices: ui.root.entries().filter(({ element }) => element.id.startsWith('dialogue:')).length }; };
        const plain = words(''), friendly = words('Good day to you.');
        expect(friendly.said).toBe(`Good day to you. ${plain.said}`);
        for (const greeting of Object.values(QUIET_GREETINGS)) expect(words(greeting)).toEqual({ said: greeting, choices: friendly.choices });
    });
    it('can be ended when nobody asks for an answer', () => {
        const { ui, callbacks } = fixture({ nodeId: 'quest/letter/at_bram/gone', questTalk: { nodeId: 'quest/letter/at_bram/gone', menu: [], page: { speaker: 'Bram', body: 'Thank you.', answers: [] } } });
        ui.root.key({ key: 'Enter' }); ui.root.arrange(); press(ui, 'dialogue.end');
        expect(callbacks.closeDialogue).toHaveBeenCalledOnce();
    });
});
it('says where its window begins, so that a refusal is read above it', () => {
    const { ui, model } = fixture({ nodeId: 'greeting' });
    ui.root.arrange();
    const dialogue = ui.root.entries().find(({ element }) => element.id === 'game.dialogue')?.element ?? null;
    expect(ui.windowTop).toBeGreaterThan(0);
    expect(ui.windowTop).toBeLessThan(model.height);
    if (dialogue) expect(ui.windowTop).toBe(dialogue.rect.y);
    ui.update(null);
    expect(ui.windowTop).toBeNull();
});

it('trades individual offers outside the bag through the shop and switches tabs', () => {
    const shop = { tab: 'buy' as const, offers: { buy: 'Sell', sell: 'Keep', empty: 'Come back soon.' }, notice: '',
        rows: [{ offerId: 'first', itemKind: 'gold_goblet', name: 'Gold Goblet', unitPrice: 420, maximumQuantity: 1, quantity: 0 },
            { offerId: 'second', itemKind: 'gold_goblet', name: 'Gold Goblet', unitPrice: 420, maximumQuantity: 0, quantity: 0 }] };
    const page = { speaker: 'Night Buyer', body: 'Let me see.', answers: [], shop };
    const { ui, callbacks, model } = fixture({ nodeId: 'trade', questTalk: { nodeId: 'trade', menu: [], page } });
    expect(ui.shopOpen).toBe(true);
    expect(node(ui, 'merchant.slot:first')).toBeDefined();
    expect(node(ui, 'merchant.offer:second').disabled).toBe(true);
    tap(ui, 'merchant.offer:first', 'touch');
    expect(callbacks.chooseDialogueOption).toHaveBeenCalledExactlyOnceWith('first');
    tap(ui, 'merchant.sell', 'touch');
    expect(callbacks.chooseDialogueOption).toHaveBeenLastCalledWith('shop:sell');
    ui.root.key({ key: '1' });
    expect(callbacks.chooseDialogueOption).toHaveBeenLastCalledWith('shop:buy');
    ui.update({ ...model, questTalk: { nodeId: 'trade', menu: [], page: { ...page, shop: { ...shop, rows: [] } } } });
    expect(ui.root.entries().some(entry => entry.element.label === 'Come back soon.')).toBe(true);
    ui.root.key({ key: 'Escape' });
    expect(callbacks.chooseDialogueOption).toHaveBeenLastCalledWith('back');
});

it('shows a local word beside speech and preserves personal greetings', () => {
    const { ui, model } = fixture({ nodeId: 'greeting', standing: { name: 'Willowharbour', word: 'Friend', greeting: 'Good to see you.' } });
    expect(node(ui, 'dialogue.standing').label).toBe('Willowharbour · Friend');
    expect(node(ui, 'dialogue.speech').label).toMatch(/^Good to see you\./u);
    ui.update({ ...model, socialGreeting: 'Thanks for the help.' });
    expect(node(ui, 'dialogue.speech').label).toMatch(/^Thanks for the help\./u);
    ui.update({ ...model, standing: undefined });
    expect(shownCell(ui, 'dialogue.standing')).toBe(false);
});

it('reads a letter on paper and closes it by key without choosing a dialogue answer', () => {
    const questTalk = { nodeId: 'note', menu: [], page: { speaker: 'A note', letter: true, body: 'A short page.', answers: [] } };
    const { ui, callbacks } = fixture({ nodeId: questTalk.nodeId, questTalk });
    expect(node(ui, 'talk.letter').rect.width).toBeGreaterThan(0);
    expect(ui.windowTop).not.toBeNull();
    ui.root.key({ key: 'Escape' });
    expect(callbacks.closeDialogue).toHaveBeenCalledTimes(1);
    expect(callbacks.chooseDialogueOption).not.toHaveBeenCalled();
});

describe('the quest mark on answers', () => {
    const talk = dialogueDefinition('farmer_bob')!, signs = (nodeId: string, quests: Parameters<typeof dialogueChoiceSign>[2]) => {
        const at = dialogueNode(talk, nodeId);
        return at?.mode !== 'dialogue' ? [] : at.choices.map((choice) => [choice, dialogueChoiceSign(talk, choice, quests, registry)] as const);
    };
    it('marks the answer that takes a quest and every answer on the way there, and no other', () => {
        const seen = signs('strawberry_request', []), takes = seen.filter(([choice]) => choice.quest?.action === 'accept');
        expect(takes.length).toBeGreaterThan(0);
        expect(takes.every(([, sign]) => sign === 'offer')).toBe(true);
        const ways = seen.filter(([choice]) => choice.quest === undefined && choice.nextNodeId !== null
            && dialogueNode(talk, choice.nextNodeId)?.mode === 'dialogue');
        for (const [choice, sign] of ways) {
            const next = dialogueNode(talk, choice.nextNodeId!)!;
            const leads = next.mode === 'dialogue' && next.choices.some((then) => then.quest?.action === 'accept' && dialogueChoiceIsAvailable(then, [], registry));
            if (leads) expect(sign, choice.label).toBe('offer');
        }
        expect(seen.filter(([choice]) => choice.nextNodeId === null && choice.quest === undefined).every(([, sign]) => sign === undefined)).toBe(true);
    });
    it('keeps a written mark, never goes back through the first words, and has none for a quest that is under way', () => {
        const [first] = signs('strawberry_request', []).filter(([choice]) => choice.quest?.action === 'accept').map(([choice]) => choice);
        expect(dialogueChoiceSign(talk, { ...first!, questMarker: 'complete' }, [], registry)).toBe('complete');
        expect(dialogueChoiceSign(talk, { id: 'back', label: 'Something else', nextNodeId: talk.initialNodeId }, [], registry)).toBeUndefined();
        const active = [{ questId: first!.quest!.questId, state: 'active' }] as unknown as Parameters<typeof dialogueChoiceSign>[2];
        expect(dialogueChoiceSign(talk, first!, active, registry)).toBeUndefined();
    });
});
