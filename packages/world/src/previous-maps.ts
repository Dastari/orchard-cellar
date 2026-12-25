/** The maps that were live before this one, for whoever may publish a map: when, by whom, and whether the world can put one back by itself. */
import { LIVE_ISLAND_MAP_ID, TOPSIDE_SPACE_ID } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';

export const PREVIOUS_MAPS_MAX = 30;
export interface PreviousMap {
  /** The number `bringBackLiveMap` and `previousLiveMapDocument` take. */ readonly id: string;
  readonly revision: number;
  /** Milliseconds since 1970. */ readonly at: number;
  readonly by: string;
  /** What whoever published it said about it; empty when nothing. */ readonly words: string;
  /** `ready`: the world puts it back by itself. `rebuild`: pictures or content have changed since, so Studio lays it out again and publishes it as any change.
   * `gone`: nothing of it is kept. */
  readonly state: 'ready' | 'rebuild' | 'gone';
}

export const MAP_WORDS_MAX = 120;
/** One line of plain words, or null when it is empty, too long or holds anything that does not print. */
export function mapWords(words: string): string | null {
  const plain = words.trim().replace(/\s+/gu, ' ');
  return plain.length === 0 || plain.length > MAP_WORDS_MAX || /[\p{Cc}\p{Cf}]/u.test(plain) ? null : plain;
}

const assetRevision = (manifestJson: string): unknown => {
  try { return (JSON.parse(manifestJson) as { assetRevision?: unknown } | null)?.assetRevision; } catch { return undefined; }
};

type Tables = Pick<WorldReducerContext['db'], 'live_map_document' | 'live_map_revision' | 'live_map_chunk_revision' | 'live_map_words' | 'world_chunk_shadow' | 'player_public'>;
/** All that the list is made of, read in one transaction. A manifest is a MB of text: the clock of the world does not wait until thirty are parsed (BUG-228). */
export function rowsOfPreviousMaps(db: Tables, limit: number) {
  const live = db.live_map_document.mapId.find(LIVE_ISLAND_MAP_ID)?.revision ?? 0, shadow = db.world_chunk_shadow.spaceId.find(BigInt(TOPSIDE_SPACE_ID));
  // Rarely asked, and never by the game: a look through all revisions is fine.
  const rows = [...db.live_map_revision.by_map.filter(LIVE_ISLAND_MAP_ID)].filter(({ revision }) => revision < live).sort((a, b) => b.revision - a.revision || (a.id < b.id ? 1 : -1));
  const listed = rows.slice(0, Math.max(1, Math.min(PREVIOUS_MAPS_MAX, limit))).map(row => ({ row, kept: db.live_map_chunk_revision.id.find(row.id),
    by: db.player_public.identity.find(row.actor)?.displayName ?? '', words: db.live_map_words.revision.find(row.revision)?.words ?? '' }));
  return { live, shadow, listed, more: rows.length > listed.length };
}

/** Newest first, without the map that is live. */
export function previousMaps({ live, shadow, listed, more }: ReturnType<typeof rowsOfPreviousMaps>, contentHash: string): { readonly live: number; readonly maps: readonly PreviousMap[]; readonly more: boolean } {
  const art = shadow === null ? undefined : assetRevision(shadow.manifestJson);
  const maps = listed.map(({ row, kept, by, words }): PreviousMap => ({ id: row.id.toString(), revision: row.revision, at: Number(row.occurredAt.microsSinceUnixEpoch / 1_000n), by, words,
    state: kept === null ? row.documentJson.length > 0 ? 'rebuild' : 'gone' : kept.registryContentHash === contentHash && art !== undefined && assetRevision(kept.manifestJson) === art ? 'ready' : 'rebuild' }));
  return { live, maps, more };
}
