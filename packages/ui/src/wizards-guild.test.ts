import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { UiKitArt } from './kit/components/art.js';
import { NpcInteractionUi, type NpcInteractionModel } from './npc-interaction-ui.js';

const registry = bootstrapContentRegistry();

function gate(nodeId: string, member: boolean) {
  const leaveGuild = vi.fn(async () => {});
  const ui = new NpcInteractionUi({} as UiKitArt, {} as never, {
    chooseDialogueOption: vi.fn(), closeDialogue: vi.fn(), buy: vi.fn(), sell: vi.fn(), leaveGuild,
  });
  const model: NpcInteractionModel = {
    interactionSessionKey: 'a', width: 640, height: 360, npcId: BigInt(registry.npcs.get('npc:tower_gate')!.runtimeId),
    dialogueId: 'tower_gate', shopId: 'tower_gate', nodeId, balanceBronze: 500n, contentRegistry: registry, inventory: [],
    guilds: member ? [{ guildId: 'guild:mages', state: 'member', rank: 1, standing: 50, paidUntilMicros: 0n }] : [],
  };
  ui.update(model);
  ui.focus();
  ui.root.key({ key: 'Enter' });
  ui.root.arrange();
  const answer = (id: string) => ui.root.entries().find(entry => entry.element.id === `dialogue:${id}`)?.element;
  return { ui, answer, leaveGuild };
}

it('offers the gate shop to everyone and asks a member twice before leaving', () => {
  const visitor = gate('greeting', false);
  expect(visitor.answer('browse')).toBeDefined();
  expect(visitor.answer('membership')).toBeUndefined();
  const member = gate('greeting', true);
  expect(member.answer('membership')).toBeDefined();
  expect(member.answer('__leave_tower')).toBeUndefined();
  const confirm = gate('membership', true);
  confirm.ui.root.focus.set(confirm.answer('__leave_tower')!, 'keyboard');
  confirm.ui.root.key({ key: 'Enter' });
  expect(confirm.leaveGuild).toHaveBeenCalledExactlyOnceWith('guild:mages');
});
