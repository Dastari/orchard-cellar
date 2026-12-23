/**
 * What a content change means for the people of the world, at the moment it goes live. Whoever has a bed walks to a new place or a new bed by
 * themselves. Whoever only stands somewhere has nobody to move them, so the world puts them where the new content wants them. A person who is
 * gone from the content goes from the world too, and a home that cannot be is refused.
 */
import { TILE_SIZE_FIXED, type ContentRegistry, type NpcContentDefinition } from '@orchard/sim';
import { homeFaults, livesHere, type HomeFault } from '@orchard/sim/living/harbour';
import { townKey } from '@orchard/sim/living/towns';
import type { WorldReducerContext } from '../index.js';
import { residentRoster } from '../residents.js';

type NpcRow = NonNullable<ReturnType<WorldReducerContext['db']['world_npc']['id']['find']>>;
type Db = Pick<WorldReducerContext['db'], 'world_npc' | 'world_merchant' | 'resident_routine' | 'town_routine' | 'active_dialogue'>;
const WORDS: Readonly<Record<HomeFault['fault'], string>> = {
  no_bed: 'has no bed at that place', no_cupboard: 'has no cupboard of their own there', bed_taken: 'has a bed that belongs to somebody else',
  cupboard_taken: 'has a cupboard that belongs to somebody else',
};

/** Refuses content that adds an impossible home. What was wrong before does not hold a change back. */
export function requireHomes(before: ContentRegistry, after: ContentRegistry, fail: (message: string) => Error): void {
  const known = new Set(homeFaults(before).map(({ person, fault }) => `${person}/${fault}`));
  const faults = homeFaults(after).filter(({ person, fault }) => !known.has(`${person}/${fault}`));
  if (faults.length > 0) throw fail(`person_without_home: ${faults.map(({ person, fault }) => `${after.npcs.get(person)?.displayName ?? person} ${WORDS[fault]}`).join('; ')}`);
}

const place = ({ home, facing }: NpcContentDefinition): string => [home.spaceId, home.tileX, home.tileY, facing].join('/');

/** Call after the new content is in the tables and new people were made. */
export function settlePeople(db: Db, before: ContentRegistry, after: ContentRegistry, write: (row: NpcRow) => void): void {
  const walkers = new Set(residentRoster(after).filter(({ home }) => home !== null).map(({ id }) => id));
  for (const old of before.npcs.values()) {
    if (!livesHere(old)) continue;
    const id = BigInt(old.runtimeId), now = after.npcs.get(old.id), npc = db.world_npc.id.find(id);
    if (npc === null) continue;
    if (now === undefined || !livesHere(now) || now.runtimeId !== old.runtimeId) {
      if ([...after.npcs.values()].some((other) => other.runtimeId === old.runtimeId && livesHere(other))) continue;
      for (const { identity } of [...db.active_dialogue.by_npc.filter(id)]) db.active_dialogue.identity.delete(identity);
      db.world_merchant.npcId.delete(id);
      db.town_routine.key.delete(townKey('willowharbour', 'resident', old.runtimeId));
      db.resident_routine.role.delete(old.id.replace(/^npc:(willow_)?/u, ''));
      db.world_npc.id.delete(id);
    } else if (!walkers.has(id) && place(now) !== place(old) && npc.rider === undefined) {
      const { spaceId, tileX, tileY } = now.home;
      const x = tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y = tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
      write({ ...npc, spaceId, x, y, facing: now.facing, moving: false, wanderDirection: 'idle' });
    }
  }
}
