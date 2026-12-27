import {
  OUTDOOR_SIGHT_PADDING_TILES, TILE_SIZE_FIXED, moonIsUpAt, isHelper, levelBalance, runtimeHearthEnemyDefinition,
  type ContentRegistry, type HearthEncounterDefinition,
} from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** What becomes of a camp outdoors when new content has given it other people, or has it no more (BUG-250). */
type Db = Context['db'];
type Camp = NonNullable<ReturnType<Db['outdoor_encounter']['id']['find']>>;
type Point = { readonly spaceId: number; readonly x: number; readonly y: number };

/** The camps that have not been compared with the content of today. Only a memory; a restart compares all again. */
export interface CampsToSettle { registry: ContentRegistry | null; readonly ids: Set<string> }

export function campsToSettle(db: Db, registry: ContentRegistry, waiting: CampsToSettle): readonly string[] {
  if (waiting.registry !== registry) {
    waiting.registry = registry;
    waiting.ids.clear();
    for (const { id } of db.outdoor_encounter.iter()) waiting.ids.add(id);
  }
  return [...waiting.ids];
}

/** Whether the people who stand there cannot be those of the camp in the content: such a camp would stand still for good. The next
 * life of a beaten camp takes the people of today by itself. */
export function campHasOtherPeople(db: Db, registry: ContentRegistry, camp: Camp, definition: HearthEncounterDefinition | undefined, firstId: bigint): boolean {
  const people = [...db.outdoor_enemy_profile.by_encounter.filter(camp.id)];
  if (definition === undefined) return people.length > 0;
  if (camp.phase === 'completed') return false;
  const members = people.filter((profile) => !isHelper(profile)), reach = (definition.radiusTiles + 2) * TILE_SIZE_FIXED;
  return members.length !== definition.members.length || members.some((profile) => {
    const body = db.world_npc.id.find(profile.npcId);
    return body === null || profile.generation !== camp.generation || body.spaceId !== definition.spaceId
      || profile.npcId < firstId || profile.npcId >= firstId + BigInt(definition.members.length)
      || runtimeHearthEnemyDefinition(registry, profile.enemyKind) === null
      // The camp has moved so far that its people no longer live in it.
      || Math.abs(body.homeX - (definition.tileX + .5) * TILE_SIZE_FIXED) > reach || Math.abs(body.homeY - (definition.tileY + .5) * TILE_SIZE_FIXED) > reach;
  });
}

/** Whether somebody could see the people of a camp go: as far as everybody must be away before a camp fills up again, which is less
 * for those who have a level. */
export function campIsSeen(db: Db, registry: ContentRegistry, encounterId: string, players: readonly Point[]): boolean {
  return [...db.outdoor_enemy_profile.by_encounter.filter(encounterId)].some(({ npcId, level }) => {
    const body = db.world_npc.id.find(npcId);
    if (body === null) return false;
    const away = (level > 0 ? levelBalance(registry).returnTiles : OUTDOOR_SIGHT_PADDING_TILES) * TILE_SIZE_FIXED;
    return players.some((player) => player.spaceId === body.spaceId && Math.abs(player.x - body.x) <= away && Math.abs(player.y - body.y) <= away);
  });
}

/** Ordinary camps never ask for the clock. A change of watch must not
 * refill a beaten camp or make a creature vanish during a fight. */
export function onWatch(camp: HearthEncounterDefinition, calendar: () => bigint): boolean {
  if (camp.roles.includes('night_watch')) return moonIsUpAt(calendar());
  if (camp.roles.includes('day_watch')) return !moonIsUpAt(calendar());
  return true;
}
