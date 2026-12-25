import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { DUES_DAY_MICROS as DAY, farmersUnion } from '@orchard/sim/farmers-union';
import { unionPanel, type GuildStanding } from './farmers-union-panel.js';
import type { UiKitArt } from './kit/components/art.js';
import { NpcInteractionUi, type NpcInteractionModel } from './npc-interaction-ui.js';

const registry = bootstrapContentRegistry(), rules = farmersUnion(registry)!, NOW = 1_800_000_000_000_000n, TAVI = BigInt(registry.npcs.get('npc:willow_storekeeper')!.runtimeId), SMITH = BigInt(registry.npcs.get('npc:willow_smith')!.runtimeId);
const member = (days: number, state: GuildStanding['state'] = 'member'): GuildStanding => ({ guildId: rules.guild, state, rank: 1, standing: 40, paidUntilMicros: NOW + BigInt(days) * DAY });
const panel = (guilds: GuildStanding[], step: Parameters<typeof unionPanel>[0]['step'] = null, balanceBronze = 5_000n) => unionPanel({ registry, guilds, npcId: TAVI, nowMicros: NOW, balanceBronze, step, pending: false, notice: '' })!;

describe('the window of the farmers’ union', () => {
  it('says how things stand, what members have and what joining costs', () => {
    const open = panel([]);
    expect(open.rows.map(({ id }) => id)).toEqual(['pay:1', 'pay:2', `pay:${rules.mostPeriods}`]);
    expect(open.lines.join(' ')).toMatch(/10% less for seeds and produce.*5% more.*up to 10% by rank.*Saffron Bulbs, Valerian Seeds and Union Sign/u);
    expect(panel([member(9)]).lines[0]).toBe('Your dues are paid for 9 days.');
    expect(panel([member(1)]).lines[0]).toBe('Your dues run out in 1 day.');
    expect(panel([member(-2)]).lines[0]).toMatch(/late/u);
    expect(panel([member(-60)]).lines[0]).toMatch(/rests\. You owe nothing/u);
    expect(panel([member(9)]).lines).toContain('Rank: Hand. Standing: 40');
    expect(panel([member(rules.duesDays * rules.mostPeriods)]).rows.map(({ id }) => id)).toEqual(['leave']);
    expect(panel([member(5, 'left')]).rows[0]).toMatchObject({ id: 'pay:0', label: 'Join again' });
    expect(unionPanel({ registry, guilds: [], npcId: SMITH, nowMicros: NOW, balanceBronze: 0n, step: null, pending: false, notice: '' })).toBeNull();
  });
  it('shows the amount before it is paid, and does not offer it to a purse that is too light', () => {
    expect(panel([], { kind: 'pay', periods: 2 })).toMatchObject({ confirmLabel: 'Join', canConfirm: true });
    expect(panel([], { kind: 'pay', periods: 2 }).lines.join(' ')).toMatch(/28 days from now/u);
    expect(panel([], { kind: 'pay', periods: 1 }, 10n)).toMatchObject({ canConfirm: false });
  });
});

function shop(nodeId: string, guilds: GuildStanding[] = []) {
  const payUnionDues = vi.fn(async () => {}), leaveGuild = vi.fn(async () => {});
  const ui = new NpcInteractionUi({} as UiKitArt, {} as never, { chooseDialogueOption: vi.fn(), closeDialogue: vi.fn(), buy: vi.fn(), sell: vi.fn(), payUnionDues, leaveGuild });
  const model: NpcInteractionModel = { interactionSessionKey: 'a', width: 640, height: 360, npcId: TAVI, dialogueId: 'willow_storekeeper', shopId: 'willow_storekeeper', nodeId, balanceBronze: 5_000n, contentRegistry: registry, guilds, realMicros: NOW,
    inventory: [{ container: 'hotbar', index: 0, itemKind: 'potato', quantity: 50 }] as unknown as NpcInteractionModel['inventory'], shopSale: { meters: [], spared: {}, vintageRank: 0, nowMicros: NOW } };
  ui.update(model); ui.focus(); return { ui, payUnionDues, leaveGuild };
}
const key = (ui: NpcInteractionUi, name: string) => { ui.focus(); ui.root.key({ key: name }); ui.root.arrange(); };
const press = (ui: NpcInteractionUi, id: string) => { ui.root.arrange(); const element = ui.root.entries().find((entry) => entry.element.id === id)?.element; expect(element, id).toBeDefined(); ui.root.focus.set(element!, 'keyboard'); ui.root.key({ key: 'Enter' }); ui.root.arrange(); };

describe('at a shop of the union', () => {
  it('is asked for at the beginning of a talk, before the goodbye, and never between a question and its answers', () => {
    const lines = (nodeId: string) => { const { ui } = shop(nodeId); key(ui, 'Enter'); return ui.root.entries().map(({ element }) => element.id ?? '').filter((id) => id.startsWith('dialogue:')); };
    const dialogue = registry.dialogues.get('dialogue:willow_storekeeper')!, first = lines(dialogue.initialNodeId), other = dialogue.nodes.find((node) => node.id !== dialogue.initialNodeId && node.mode === 'dialogue' && node.choices.length > 0)!;
    expect(first.indexOf('dialogue:__union')).toBe(first.length - 2);
    expect(lines(other.id).length).toBeGreaterThan(0); expect(lines(other.id)).not.toContain('dialogue:__union');
  });
  it('asks once more before anything is paid', async () => {
    const { ui, payUnionDues } = shop('greeting'); key(ui, 'Enter');
    press(ui, 'dialogue:__union'); press(ui, 'merchant.panel.offer:pay:1'); expect(payUnionDues).not.toHaveBeenCalled();
    press(ui, 'merchant.panel.confirm'); await Promise.resolve(); expect(payUnionDues).toHaveBeenCalledExactlyOnceWith(1);
  });
  it('shows the prices of members and their shelf to members alone', () => {
    const rows = (guilds: GuildStanding[]) => (shop('shop', guilds).ui as unknown as { allShopRows(tab: 'buy'): { itemKind: string; unitPrice: number }[] }).allShopRows('buy');
    const price = (guilds: GuildStanding[], kind: string) => rows(guilds).find(({ itemKind }) => itemKind === kind)?.unitPrice, plain = registry.items.get('item:wheat_seeds')!.economy.buy!;
    expect([price([], 'wheat_seeds'), price([member(-60)], 'wheat_seeds'), price([member(5)], 'wheat_seeds')]).toEqual([plain, plain, Math.round(plain * .9)]);
    expect([price([], 'saffron_seeds'), price([member(-60)], 'saffron_seeds'), price([member(5)], 'saffron_seeds')]).toEqual([undefined, undefined, 36]);
  });
});
