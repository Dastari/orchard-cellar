import { ui, type UiElement } from '@orchard/ui/studio';
import type { NpcPreview } from '../narrative/model.js';

export function npcConnections(npc: NpcPreview, prefix: string, open: (id: string) => void): UiElement[] {
  const links: UiElement[] = [];
  function link(label: string, id: string) {
    links.push(ui.button({
      id: `${prefix}:${id}`, label, layout: { width: 'grow', shrink: 0 }, onPress: () => open(id),
    }));
  }
  if (npc.dialogue) link('Open dialogue', npc.dialogue.id);
  if (npc.shop) link('Open shop', npc.shop.id);
  for (const quest of npc.quests) link(`Quest · ${quest.title}`, quest.id);
  return links.length ? links : [ui.text('No linked dialogue, shop or quests.', { wrap: true })];
}
