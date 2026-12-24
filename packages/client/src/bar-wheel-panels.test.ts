import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { bootstrapContentRegistry } from '@orchard/sim';
import { ChatOverlay } from '../../ui/src/chat-overlay.js';
import { GameHud } from '../../ui/src/game-host/hud.js';
import { GameOnlinePlayers } from '../../ui/src/game-host/online-players.js';
import { GameUiRuntime } from '../../ui/src/game-host/runtime.js';
import { HomesteadBuildPalette } from '../../ui/src/homestead-build-palette.js';
import type { UiKitArt } from '../../ui/src/kit/components/art.js';
import { uiTestArt } from '../../ui/src/kit/lab/testing/art.js';
import type { UiRoot } from '../../ui/src/kit/runtime/root.js';
import { NpcInteractionUi } from '../../ui/src/npc-interaction-ui.js';
import type { OverworldUiItemArt } from '../../ui/src/overworld-ui.js';
import { QuestTracker } from '../../ui/src/quest-tracker.js';
import { TradeUi } from '../../ui/src/trade-ui.js';
import { BarWheel } from './bar-input.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterAll(() => vi.unstubAllGlobals());

const registry = bootstrapContentRegistry(), items = {} as OverworldUiItemArt, WIDTH = 480, HEIGHT = 270, BAR = 'hud-hotbarVitals';
const many = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));
/** Every panel that may lie over the world while no window of the bag is open, with a list too long for it. */
const PANELS: Readonly<Record<string, { readonly blocking: boolean; readonly root: () => UiRoot }>> = {
  'player-trade': { blocking: true, root: () => {
    const ui = new TradeUi(art, items, { acceptRequest: vi.fn(), declineRequest: vi.fn(), cancel: vi.fn(), offerItem: vi.fn(), removeItem: vi.fn(), offerBronze: vi.fn(), setAccepted: vi.fn() });
    ui.resize(WIDTH, HEIGHT); ui.update({ contentRegistry: registry, identityHex: 'self', requesterName: 'Ash', recipientName: 'Birch', walletBronze: 0n, offers: [], backpackSlotCapacity: 200, inventorySlots: [],
      session: { id: 'trade', requester: { toHexString: () => 'self' }, recipient: { toHexString: () => 'peer' }, state: 'active', requesterAccepted: false, recipientAccepted: false, requesterBronze: 0n, recipientBronze: 0n, revision: 0n, createdTick: 1n } }); return ui.root;
  } },
  'npc-interaction': { blocking: true, root: () => {
    const ui = new NpcInteractionUi(art, items, { chooseDialogueOption: vi.fn(), closeDialogue: vi.fn(), buy: vi.fn(), sell: vi.fn() });
    ui.update({ interactionSessionKey: 'self:1:true', width: WIDTH, height: HEIGHT, npcId: 2n, dialogueId: 'tool_merchant', shopId: 'general_tools', nodeId: 'shop', balanceBronze: 0n, inventory: [], contentRegistry: registry }); return ui.root;
  } },
  'online-players': { blocking: true, root: () => {
    const ui = new GameOnlinePlayers(art, { onManage: vi.fn(), onClose: vi.fn() }); ui.setBounds({ x: 10, y: 10, width: 300, height: 200 }, WIDTH, HEIGHT);
    ui.update({ scopeKey: 'self', identityHex: 'self', visible: true, canManage: false, players: many(40, index => ({ identityHex: `peer-${index}`, displayName: `Player ${index}`, self: false, idleMinutes: null, homesteadRole: null })) }); return ui.root;
  } },
  'build-palette': { blocking: false, root: () => {
    const ui = new HomesteadBuildPalette(art, {}); ui.setModel({ scope: 'self', width: 640, height: HEIGHT, furnishing: true, counts: {}, upgrades: [], upgradeRanks: {}, balanceBronze: 0n, residenceRank: 0, residenceOwner: true,
      entries: many(64, index => ({ itemKind: `piece_${index}`, displayName: `Piece ${index}`, layer: 'prop', iconAnimation: 'base' })) }); return ui.root;
  } },
  chat: { blocking: false, root: () => {
    const ui = new ChatOverlay(art, async () => {}, vi.fn(), { read: () => null, write: () => {} });
    ui.update({ sessionKey: 'self', width: WIDTH, height: HEIGHT, connected: true, canAdministerWorld: false, onlinePlayerNames: [], replyPlayerName: null, messages: many(40, index => ({ id: BigInt(index + 1), channelName: 'General', senderDisplayName: 'Ash', kind: 'chat', body: `Line ${index}`, itemLinksJson: '[]' })) }, 1000); return ui.root;
  } },
  'quest-tracker': { blocking: false, root: () => {
    const ui = new QuestTracker(art, () => {}, null); ui.update({ width: 260, height: 180, entries: many(10, index => ({ id: `quest-${index}`, title: `Quest ${index}`, complete: false, objectives: ['0/1 Look', '0/1 Listen'] })) }); return ui.root;
  } },
};

function scene(id: string) {
  const runtime = new GameUiRuntime(), { blocking, root: make } = PANELS[id]!, root = make(), wheel = new BarWheel(); wheel.modifier({ ctrlKey: true });
  runtime.register({ id, priority: 100, root, active: () => true, blocking: () => blocking });
  const list = () => { root.arrange(); return root.entries().map(({ element }) => element).filter(node => node.scroll.maxY > 0).sort((a, b) => b.scroll.maxY - a.scroll.maxY)[0]!; };
  let now = 0;
  /** One notch with Ctrl held, as the game hands it on. */
  const notch = (point: { x: number; y: number }, deltaY: number) => { now += 300; const answer = wheel.wheel({ deltaY, deltaMode: 0, ctrlKey: true, metaKey: false, timeStamp: now }, runtime.panelAt(point, BAR));
    if (answer === 'panel') runtime.wheel({ point, deltaX: 0, deltaY }, id); return answer; };
  return { runtime, root, list, notch, blocking };
}

describe('BUG-192: Ctrl and the wheel over a panel', () => {
  it.each(Object.keys(PANELS))('scrolls %s, also at the end of its list, and never turns the bar', id => {
    const { root, runtime, list, notch } = scene(id), node = list(); expect(node, `${id} has a list that scrolls`).toBeDefined();
    const at = { x: node.clip.x + node.clip.width / 2, y: node.clip.y + node.clip.height / 2 };
    // The chat starts at its end, the others at their beginning.
    const away = node.scroll.y > 0 ? -100 : 100, before = node.scroll.y; expect(notch(at, away)).toBe('panel'); expect(list().scroll.y).not.toBe(before);
    for (const way of [100, -100]) for (let count = 0; count < 60; count += 1) expect(notch(at, way)).toBe('panel');
    expect(list().scroll.y).toBe(0); runtime.dispose(); root.dispose();
  });
  it.each(Object.keys(PANELS))('beside %s it turns the bar only while one can still play', id => {
    const { root, runtime, notch, blocking } = scene(id); expect(notch({ x: WIDTH / 2, y: HEIGHT - 2 }, 100)).toBe(blocking ? 'panel' : 1); runtime.dispose(); root.dispose();
  });
  it('turns the bar over the bar itself and over the world, not over the round map', () => {
    const runtime = new GameUiRuntime(), noop = vi.fn();
    const hud = new GameHud(art, { selectHotbar: noop, toggleInventory: noop, toggleCrafting: noop, toggleBuild: noop, openSystem: noop, openOnlinePlayers: noop, openFieldMap: noop, clearTarget: noop, focusSurface: noop },
      { itemLabel: stack => stack.itemKind, drawItem: noop, drawPlayerHead: noop, drawTargetPortrait: noop, drawMinimap: noop, drawMoon: noop, drawEffect: noop });
    hud.resize(640, 360); hud.update({ sessionKey: 'self', zone: { title: 'Orchard', onlineCount: 1 }, minimapTrackingEnabled: true, instruments: { compass: true, fieldMap: true },
      inventory: { hotbar: [], mainHand: null, selectedSlot: 0, balanceBronze: 0n }, player: { id: 'self', values: { health: 10, maxHealth: 10 } }, effects: [], ticksPerSecond: 20, controls: { build: true } });
    for (const surface of ['zoneMinimap', 'hotbarVitals', 'targetEffects'] as const) runtime.register({ id: `hud-${surface}`, priority: 50, root: hud.roots[surface], active: () => true, blocking: () => false });
    const middle = (surface: 'zoneMinimap' | 'hotbarVitals', id: string) => { hud.roots[surface].arrange(); const { clip } = hud.roots[surface].entries().find(({ element }) => element.id === id)!.element; return { x: clip.x + clip.width / 2, y: clip.y + clip.height / 2 }; };
    const over = (point: { x: number; y: number }) => runtime.panelAt(point, BAR);
    expect(over(middle('hotbarVitals', 'game.hud.hotbar.slot.2'))).toBe(false); expect(over(middle('zoneMinimap', 'hud.minimap'))).toBe(true);
    // Nothing of the HUD lies unseen over the world.
    for (let x = 20; x < 440; x += 60) for (let y = 20; y < 230; y += 30) expect(over({ x, y }), `${x},${y}`).toBe(false);
    runtime.dispose(); hud.dispose();
  });
  it('a pinch over a panel still does nothing', () => {
    expect(new BarWheel().wheel({ deltaY: 50, deltaMode: 0, ctrlKey: true, metaKey: false, timeStamp: 0 }, true)).toBe('hold');
  });
});
