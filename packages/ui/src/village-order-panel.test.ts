import { it, expect, vi } from 'vitest';
import { bootstrapContentRegistry, villageOrderQuote, villageOrders } from '@orchard/sim';
import { NpcInteractionUi } from './npc-interaction-ui.js';
import type { UiKitArt } from './kit/components/art.js';
function fixture() {
    const registry = bootstrapContentRegistry(), quote = villageOrderQuote(registry, 'market_carrots', 0)!;
    const offer = { ...quote, npcId: BigInt(registry.npcs.get(quote.npc)!.runtimeId), revision: 0n, contentHash: registry.contentHash };
    const send = vi.fn(async () => { }), choose = vi.fn();
    const ui = new NpcInteractionUi({} as UiKitArt, {} as never, { chooseDialogueOption: choose, closeDialogue: vi.fn(), buy: vi.fn(), sell: vi.fn(), fulfillVillageOrder: send });
    const model = { interactionSessionKey: 'alice:1:true', width: 320, height: 180, npcId: offer.npcId, dialogueId: 'willow_storekeeper', nodeId: 'greeting', balanceBronze: 0n, inventory: [], contentRegistry: registry, villageOrders: [offer], orderSessionKey: 'a' };
    ui.update(model);
    ui.focus();
    return { ui, model, send, choose, offer };
}
function openOrders(ui: NpcInteractionUi) {
    key(ui, 'Enter');
    expect(ui.root.entries().some(entry => entry.element.id === 'dialogue:__village_orders')).toBe(true);
    key(ui, '1');
    expect(ui.root.entries().some(entry => entry.element.id === 'game.merchant.panel')).toBe(true);
}
it('opens orders from dialogue, requires a separate review and guards pending delivery across close/reopen', async () => {
    const f = fixture();
    key(f.ui, '1');
    expect(f.ui.root.entries().some(entry => entry.element.id === 'dialogue.reveal')).toBe(true);
    openOrders(f.ui);
    expect(f.choose).not.toHaveBeenCalled();
    expect(f.send).not.toHaveBeenCalled();
    key(f.ui, '1');
    expect(f.ui.orderFlow.review?.id).toBe(f.offer.id);
    expect(f.send).not.toHaveBeenCalled();
    key(f.ui, 'Enter');
    await Promise.resolve();
    expect(f.send).toHaveBeenCalledOnce();
    key(f.ui, 'Escape');
    openOrders(f.ui);
    expect(f.ui.orderFlow.pending).toBe(true);
    key(f.ui, 'Enter');
    expect(f.send).toHaveBeenCalledOnce();
    f.ui.update({ ...f.model, villageOrders: [{ ...f.offer, revision: 1n }] });
    expect(f.ui.orderFlow.review).toBeNull();
});
it('places compact review controls within the frame and uses separate pointer targets', () => {
    const f = fixture();
    openOrders(f.ui);
    const row = control(f.ui, `merchant.panel.offer:${f.offer.id}`), point = { x: row.rect.x + 4, y: row.rect.y + 4 };
    f.ui.root.pointer({ type: 'down', point, pointerId: 1, button: 0 });
    expect(f.ui.orderFlow.review).toBeNull();
    f.ui.root.pointer({ type: 'up', point, pointerId: 1, button: 0 });
    expect(f.ui.orderFlow.review).not.toBeNull();
    expect(f.send).not.toHaveBeenCalled();
    const frame = control(f.ui, 'game.merchant.panel');
    expect(frame.rect.x).toBeGreaterThanOrEqual(0);
    expect(frame.rect.x + frame.rect.width).toBeLessThanOrEqual(320);
    expect(frame.rect.y + frame.rect.height).toBeLessThanOrEqual(180);
    press(f.ui, 'merchant.panel.confirm');
    expect(f.send).toHaveBeenCalledOnce();
});
it('lists every order of a person, however many there are', () => {
    const f = fixture(), registry = f.model.contentRegistry, all = villageOrders(registry), asked = all.filter(order => order.npc === 'npc:willow_storekeeper');
    expect(asked.length).toBeGreaterThan(3);
    f.ui.update({ ...f.model, villageOrders: asked.map(order => ({ ...f.offer, ...villageOrderQuote(registry, order.id, 0)! })) });
    openOrders(f.ui);
    for (const order of asked) control(f.ui, `merchant.panel.offer:${order.id}`);
    press(f.ui, `merchant.panel.offer:${asked.at(-1)!.id}`);
    expect(f.ui.orderFlow.review?.id).toBe(asked.at(-1)!.id);
});
function control(ui: NpcInteractionUi, id: string) { ui.root.arrange(); const element = ui.root.entries().find(entry => entry.element.id === id)?.element; expect(element, id).toBeDefined(); ui.root.focus.set(element!, 'keyboard'); ui.root.arrange(); return element!; }
function press(ui: NpcInteractionUi, id: string) { control(ui, id); ui.root.key({ key: 'Enter' }); ui.root.arrange(); }
function key(ui: NpcInteractionUi, key: string) { ui.focus(); ui.root.key({ key }); ui.root.arrange(); }
