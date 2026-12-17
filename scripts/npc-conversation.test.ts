import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { drawNpcPortrait, type OverworldArt } from '../packages/engine/src/overworld-art.js';
import { loadAuthoredNpcArt } from '../packages/engine/src/authored-npc-art.js';
import { uiTestArt, uiTestAsset } from '../packages/ui/src/kit/lab/testing/art.js';
import { NpcInteractionUi } from '../packages/ui/src/npc-interaction-ui.js';
import type { OverworldUiItemArt } from '../packages/ui/src/overworld-ui.js';

it.each([[320, 240], [480, 270]])('renders Mara and follows both stories to the shop at %ix%i', async (width, height) => {
  const registry = bootstrapContentRegistry();
  const mara = registry.npcs.get('npc:willow_innkeeper')!;
  const npcId = BigInt(mara.runtimeId);
  const art = { rogueEnemies: {} } as OverworldArt;
  await loadAuthoredNpcArt(art, [mara], async name => uiTestAsset(name, 'characters'));
  const npc = { npcKind: mara.runtimeKind ?? 'willow_innkeeper', variant: 0 };
  const choose = vi.fn();
  const ui = new NpcInteractionUi(await uiTestArt(), {} as OverworldUiItemArt, {
    chooseDialogueOption: choose, closeDialogue: vi.fn(), buy: vi.fn(), sell: vi.fn(),
  }, (ctx, id, rect) => {
    expect(id).toBe(npcId);
    drawNpcPortrait(ctx, art, npc, rect, 'head');
  });
  try {
    const canvas = createCanvas(width * 2, height * 2);
    const context = canvas.getContext('2d');
    context.scale(2, 2);
    const draw = vi.spyOn(context, 'drawImage');
    const snapshot = { interactionSessionKey: 'inn', width, height, npcId,
      contentRegistry: registry, dialogueId: 'willow_innkeeper', balanceBronze: 0n, inventory: [] };
    const story = registry.dialogues.get('dialogue:willow_innkeeper')!;
    for (const branch of ['open', 'guess']) {
      let nodeId = story.initialNodeId;
      for (const choice of ['guest', branch, 'continue', 'browse']) {
        ui.update({ ...snapshot, nodeId });
        ui.root.key({ key: 'Enter' });
        context.clearRect(0, 0, width, height);
        draw.mockClear();
        ui.draw(context as unknown as CanvasRenderingContext2D);
        const panel = ui.root.entries().find(entry => entry.element.id === 'game.dialogue')!.element.rect;
        expect(panel.y + panel.height).toBe(height - 6);
        expect(Math.abs(panel.x * 2 + panel.width - width)).toBeLessThanOrEqual(1);
        const image = uiTestAsset(mara.actorAsset, 'characters').image;
        const head = draw.mock.calls.find(args => args[0] === image);
        expect(head).toBeDefined();
        expect(head![4]).toBeGreaterThan(0);
        const folder = process.env['ORCHARD_NPC_EVIDENCE'];
        if (folder) {
          mkdirSync(folder, { recursive: true });
          writeFileSync(`${folder}/mara-${nodeId}-${width}.png`, canvas.toBuffer('image/png'));
        }
        const node = story.nodes.find(n => n.id === nodeId)!;
        const index = node.choices.findIndex(c => c.id === choice);
        expect(index).toBeGreaterThanOrEqual(0);
        ui.root.key({ key: String(index + 1) });
        expect(choose).toHaveBeenCalledExactlyOnceWith(choice);
        choose.mockClear();
        nodeId = node.choices[index]!.nextNodeId!;
      }
      expect(story.nodes.find(n => n.id === nodeId)?.mode).toBe('shop');
    }
    draw.mockClear();
    drawNpcPortrait(context as unknown as CanvasRenderingContext2D, art, npc, { x: 0, y: 0, width: 44, height: 44 });
    const full = draw.mock.calls.at(-1)!;
    drawNpcPortrait(context as unknown as CanvasRenderingContext2D, art, npc, { x: 0, y: 0, width: 44, height: 44 }, 'head');
    expect(draw.mock.calls.at(-1)![4]).toBeLessThan(full[4]!);
  } finally {
    ui.dispose();
    vi.unstubAllGlobals();
  }
});
