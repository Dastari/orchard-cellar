import type { ContentRegistry } from '@orchard/sim';

type Quests = Pick<ContentRegistry, 'quests' | 'dialogues' | 'npcs'>;
const takers = new WeakMap<object, ReadonlyMap<string, readonly string[]>>();
/** Who takes a quest back in an old dialogue, by quest. */
function dialogueTakers(registry: Quests): ReadonlyMap<string, readonly string[]> {
  const known = takers.get(registry.dialogues); if (known) return known;
  const people = new Map<string, string[]>(), found = new Map<string, string[]>();
  for (const npc of registry.npcs.values()) if (npc.retired !== true && npc.dialogue !== undefined) people.set(npc.dialogue, [...people.get(npc.dialogue) ?? [], npc.id]);
  for (const { id, nodes } of registry.dialogues.values()) for (const { choices } of nodes) for (const { quest } of choices ?? [])
    if (quest?.action === 'turn_in') found.set(quest.quest, [...new Set([...found.get(quest.quest) ?? [], ...people.get(id) ?? []])]);
  takers.set(registry.dialogues, found); return found;
}

/** Whom a quest wants its player to speak with once there is nothing else to do in this stage: the person whose talk leads
 * on. Null when it goes on in another way, or when it is somebody that only this quest knows and whose name is its own. */
export function questNextPerson(registry: Quests, questId: string, stageId: string | undefined): `npc:${string}` | null {
  const quest = registry.quests.get(`quest:${questId}`), stage = quest?.stages.find(({ id }) => id === (stageId ?? quest.start));
  if (!quest || !stage) return null;
  const leads = (stage.talks ?? []).filter(({ pages }) => pages.some(({ answers }) => answers?.some(({ pulls }) => pulls !== undefined))).map(({ npc }) => npc);
  if (leads.length > 0) return new Set(leads).size === 1 && leads[0]!.startsWith('npc:') ? leads[0] as `npc:${string}` : null;
  if (!stage.lines.some(({ trigger }) => trigger.kind === 'handIn')) return null;
  const take = dialogueTakers(registry).get(quest.id) ?? [], met = stage.goals.flatMap(goal => goal.kind === 'talk' ? goal.npcs : []);
  return (take.find(npc => (met as readonly string[]).includes(npc)) ?? (take.length === 0 || take.includes(quest.giver) ? quest.giver : take[0])) as `npc:${string}`;
}
