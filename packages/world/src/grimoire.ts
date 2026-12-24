import { SenderError, t, table } from 'spacetimedb/server';
import {
  chaptersInGrimoires,
  EMPTY_GRIMOIRE_RECORD,
  GRIMOIRE_SPELL_PAGES_BALANCE_ID,
  grimoireCatalogue,
  grimoireSpellPagesEnabled,
  pageFoundKey,
  pageMendMaterials,
  pageMendTicks,
  pageSpotKey,
  parseSpellTrailSecret,
  spellBook,
  spellTrailSecretIssues,
  SURVIVAL_CHUNK_TILES,
  TILE_SIZE_FIXED,
  trailBindTicks,
  type CharacterGrimoireRecord,
  type ContentRegistry,
  type SpellPageHintEntry,
  type SpellTrailSecretDefinition,
} from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
export { containerHoldsSpellChapter } from './filled-containers.js';

/**
 * Grimoire & spell page world authority (wiki: Roadmap/Grimoire and Spell Pages).
 *
 * Additive private tables:
 * - `player_grimoire`: per-character claimed spots, found/self-found/unsealed pages, bound chapters,
 *   followed trail, earned hints (ONLY earned hints), and remembered chapter -> grimoire book names.
 * - `bookbinding_job`: active mending or binding job running on a placed Bookbinder's Bench.
 * - `spell_trail_secret`: private per-trail places, enemy drops, unearned hints, and `minSelfFound`.
 *   Edited only via `world_rules` Studio scope; NEVER in public content tables or exported packs.
 * - `spell_page_spot`: indexed mirror of `spell_trail_secret.spots` by `(spaceId, chunkX, chunkY)`,
 *   `enemyDefId`, and `trailId` so nearby views and enemy drops never scan all spots.
 */

export const NEARBY_SPELL_PAGE_TILES = 10;
const ENEMY_DROP_SENTINEL_SPACE = 65_535;

export const player_grimoire = table(
  { name: 'player_grimoire' },
  {
    identity: t.identity().primaryKey(),
    claimedSpots: t.array(t.string()),
    foundPages: t.array(t.string()),
    selfFoundPages: t.array(t.string()),
    unsealedPages: t.array(t.string()),
    boundChapters: t.array(t.string()),
    followedTrail: t.string(),
    /** JSON Record<`${trailSlug}:${pageNumber}`, string> of hints earned by this character. */
    earnedHintsJson: t.string(),
    /** JSON Record<chapterItemKind, bookItemKind> remembering the last grimoire holding each chapter. */
    chapterBooksJson: t.string(),
  },
);

export const bookbinding_job = table(
  {
    name: 'bookbinding_job',
    indexes: [{ accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] }],
  },
  {
    placeableId: t.u64().primaryKey(),
    owner: t.identity(),
    /** `'mend'` or `'bind'`. */
    kind: t.string(),
    trailSlug: t.string(),
    /** 1-based page number for `'mend'`, 0 for `'bind'`. */
    pageNumber: t.u16(),
    outputItemKind: t.string(),
    /** JSON list of `{ itemKind, quantity }` returned in full on cancel ("stop, lose nothing"). */
    inputsJson: t.string(),
    startTick: t.u64(),
    endsTick: t.u64(),
  },
);

export const spell_trail_secret = table(
  { name: 'spell_trail_secret' },
  {
    trailId: t.string().primaryKey(),
    minSelfFound: t.u16(),
    pageHintsJson: t.string(),
    spotsJson: t.string(),
    updatedBy: t.identity(),
    updatedAt: t.timestamp(),
  },
);

export const spell_page_spot = table(
  {
    name: 'spell_page_spot',
    indexes: [
      { accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] },
      { accessor: 'by_enemy', algorithm: 'btree', columns: ['enemyDefId'] },
      { accessor: 'by_trail', algorithm: 'btree', columns: ['trailId'] },
    ],
  },
  {
    key: t.string().primaryKey(),
    trailId: t.string(),
    trailSlug: t.string(),
    spotId: t.string(),
    pageNumber: t.u16(),
    kind: t.string(),
    itemKind: t.string(),
    road: t.string(),
    spaceId: t.u16(),
    chunkX: t.i32(),
    chunkY: t.i32(),
    tileX: t.i32(),
    tileY: t.i32(),
    reachTiles: t.u16(),
    enemyDefId: t.string(),
    requires: t.string(),
  },
);

export const ownGrimoireRow = t.object('OwnGrimoireRecord', {
  claimedSpots: t.array(t.string()),
  foundPages: t.array(t.string()),
  selfFoundPages: t.array(t.string()),
  unsealedPages: t.array(t.string()),
  boundChapters: t.array(t.string()),
  followedTrail: t.string(),
  earnedHints: t.array(t.object('EarnedSpellHint', { key: t.string(), hint: t.string() })),
  chapterBooks: t.array(t.object('GrimoireChapterBook', { chapterKind: t.string(), bookItemKind: t.string() })),
});

export const ownBookbindingJobRow = t.object('OwnBookbindingJobRecord', {
  placeableId: t.u64(),
  kind: t.string(),
  trailSlug: t.string(),
  pageNumber: t.u16(),
  outputItemKind: t.string(),
  startTick: t.u64(),
  endsTick: t.u64(),
});

export const ownNearbySpellPageRow = t.object('OwnNearbySpellPage', {
  trailSlug: t.string(),
  spotId: t.string(),
  road: t.string(),
  kind: t.string(),
  tileX: t.i32(),
  tileY: t.i32(),
  reachTiles: t.u16(),
});

type Db = Context['db'];
type Identity = Context['sender'];
export type GrimoireRow = NonNullable<ReturnType<Db['player_grimoire']['identity']['find']>>;
export type BookbindingJobRow = NonNullable<ReturnType<Db['bookbinding_job']['placeableId']['find']>>;
export type SpellTrailSecretRow = NonNullable<ReturnType<Db['spell_trail_secret']['trailId']['find']>>;
export type SpellPageSpotRow = NonNullable<ReturnType<Db['spell_page_spot']['key']['find']>>;
type PlaceableRow = NonNullable<ReturnType<Db['world_placeable']['id']['find']>>;
type CarriedCell = { readonly itemKind: string; readonly quantity: number; readonly contents?: bigint | undefined };
type StoredInput = { readonly itemKind: string; readonly quantity: number };

const slugOf = (id: string): string => id.slice(id.indexOf(':') + 1);
const addUnique = (list: readonly string[], value: string): string[] => (list.includes(value) ? [...list] : [...list, value]);

function parseStringRecord(json: string | undefined): Record<string, string> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json) as unknown;
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    }
  } catch { /* ignore malformed legacy json */ }
  return {};
}

function parseHintsList(json: string | undefined): readonly SpellPageHintEntry[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed as SpellPageHintEntry[] : [];
  } catch {
    return [];
  }
}

export interface GrimoireServices {
  contentRegistry(ctx: Context): ContentRegistry;
  skillLevel(ctx: Context, identity: Identity, track: 'magic'): number;
  cellsInReach(ctx: Context, identity: Identity): readonly CarriedCell[];
  /** Tries grimoire loose-page pocket first (for `spell.page` items), then hotbar/backpack. Returns false if full. */
  insertPageOrCarried(ctx: Context, identity: Identity, itemKind: string, quantity: number): boolean;
  /** Inserts into carried inventory (or grimoire pocket for `spell.page`), else durable overflow so nothing is lost. */
  insertCarriedOrOverflow(ctx: Context, identity: Identity, itemKind: string, quantity: number, preferPocket: boolean): void;
  /** Atomically consumes items (loose hotbar/backpack first, then carried pouches). Returns false without writing if short. */
  consumeCarriedAndPouches(ctx: Context, identity: Identity, items: readonly StoredInput[]): boolean;
  /** Returns the placed `station.bookbinding` bench when in the player's space and within crafting reach, else null. */
  bookbindingBenchInReach(ctx: Context, identity: Identity, placeableId: bigint): PlaceableRow | null;
  /** Optional page-count cap (`maxBindPages`) authored on the placed bench object. */
  benchMaxBindPages?(ctx: Context, bench: PlaceableRow): number | undefined;
  moonIsUp(ctx: Context): boolean;
  rainFallsIn(ctx: Context, spaceId: number): boolean;
  spaceIsOutdoor(ctx: Context, spaceId: number): boolean;
  flameNear(ctx: Context, identity: Identity, position: { readonly spaceId: number; readonly x: number; readonly y: number }): boolean;
  ensureBoundSpellSlot(ctx: Context, identity: Identity, spell: string): void;
}

export function grimoireRecord(db: Pick<Db, 'player_grimoire'>, identity: Identity): CharacterGrimoireRecord {
  const row = db.player_grimoire.identity.find(identity);
  if (row === null) return EMPTY_GRIMOIRE_RECORD;
  return {
    claimedSpots: row.claimedSpots,
    foundPages: row.foundPages,
    selfFoundPages: row.selfFoundPages,
    unsealedPages: row.unsealedPages,
    boundChapters: row.boundChapters,
    followedTrail: row.followedTrail,
    earnedHints: parseStringRecord(row.earnedHintsJson),
    chapterBooks: parseStringRecord(row.chapterBooksJson),
  };
}

function saveGrimoireRecord(db: Pick<Db, 'player_grimoire'>, identity: Identity, next: CharacterGrimoireRecord): void {
  const row = {
    identity,
    claimedSpots: [...next.claimedSpots],
    foundPages: [...next.foundPages],
    selfFoundPages: [...next.selfFoundPages],
    unsealedPages: [...next.unsealedPages],
    boundChapters: [...next.boundChapters],
    followedTrail: next.followedTrail,
    earnedHintsJson: JSON.stringify(next.earnedHints ?? {}),
    chapterBooksJson: JSON.stringify(next.chapterBooks ?? {}),
  };
  if (db.player_grimoire.identity.find(identity) === null) db.player_grimoire.insert(row);
  else db.player_grimoire.identity.update(row);
}

function secretHintForPage(db: Pick<Db, 'spell_trail_secret'>, trailId: string, pageNumber: number): string | null {
  const secret = db.spell_trail_secret.trailId.find(trailId);
  if (secret === null) return null;
  const entry = parseHintsList(secret.pageHintsJson).find((item) => item.number === pageNumber);
  return entry?.hint ?? null;
}

function withEarnedHint(
  db: Pick<Db, 'spell_trail_secret'>,
  current: CharacterGrimoireRecord,
  trailId: string,
  trailSlug: string,
  pageNumber: number,
): Readonly<Record<string, string>> {
  const hint = secretHintForPage(db, trailId, pageNumber);
  if (hint === null) return current.earnedHints ?? {};
  const key = pageFoundKey(trailSlug, pageNumber);
  if (current.earnedHints?.[key] === hint) return current.earnedHints;
  return { ...(current.earnedHints ?? {}), [key]: hint };
}

export function ownGrimoireRows(
  db: { readonly player_grimoire: { readonly identity: { find(identity: Identity): GrimoireRow | null | undefined } } },
  identity: Identity,
) {
  const row = db.player_grimoire.identity.find(identity);
  if (row == null) return [];
  const earnedHints = Object.entries(parseStringRecord(row.earnedHintsJson)).map(([key, hint]) => ({ key, hint }));
  const chapterBooks = Object.entries(parseStringRecord(row.chapterBooksJson)).map(([chapterKind, bookItemKind]) => ({ chapterKind, bookItemKind }));
  return [{
    claimedSpots: [...row.claimedSpots],
    foundPages: [...row.foundPages],
    selfFoundPages: [...row.selfFoundPages],
    unsealedPages: [...row.unsealedPages],
    boundChapters: [...row.boundChapters],
    followedTrail: row.followedTrail,
    earnedHints,
    chapterBooks,
  }];
}

export function ownBookbindingJobRows(
  db: { readonly bookbinding_job: { readonly by_owner: { filter(identity: Identity): Iterable<BookbindingJobRow> } } },
  identity: Identity,
) {
  return [...db.bookbinding_job.by_owner.filter(identity)].map((row) => ({
    placeableId: row.placeableId,
    kind: row.kind,
    trailSlug: row.trailSlug,
    pageNumber: row.pageNumber,
    outputItemKind: row.outputItemKind,
    startTick: row.startTick,
    endsTick: row.endsTick,
  }));
}

/** Fast PK check for whether `balance:grimoire_spell_pages_enabled` is > 0 without scanning content_definition. */
export function grimoireEnabledInDb(
  db: { readonly content_definition: { readonly id: { find(id: string): { readonly json: string } | null | undefined } } },
): boolean {
  const row = db.content_definition.id.find(GRIMOIRE_SPELL_PAGES_BALANCE_ID);
  if (row == null) return false;
  try {
    const parsed = JSON.parse(row.json) as { readonly retired?: boolean; readonly value?: number };
    return parsed.retired !== true && typeof parsed.value === 'number' && parsed.value > 0;
  } catch {
    return false;
  }
}

/** Caller-scoped nearby unclaimed world page spots, computed strictly via the `(spaceId, chunkX, chunkY)` index.
 * Returns zero spots when switched off, zero enemy drops, zero spots beyond NEARBY_SPELL_PAGE_TILES, and zero claimed spots. */
export function ownNearbySpellPageRows(
  db: {
    readonly content_definition: { readonly id: { find(id: string): { readonly json: string } | null | undefined } };
    readonly player_position: { readonly identity: { find(identity: Identity): { readonly spaceId: number; readonly chunkX: number; readonly chunkY: number; readonly x: number; readonly y: number } | null | undefined } };
    readonly player_grimoire: { readonly identity: { find(identity: Identity): { readonly claimedSpots: readonly string[] } | null | undefined } };
    readonly spell_page_spot: { readonly by_chunk: { filter(key: readonly [number, number, number]): Iterable<SpellPageSpotRow> } };
  },
  identity: Identity,
) {
  if (!grimoireEnabledInDb(db)) return [];
  const position = db.player_position.identity.find(identity);
  if (position == null) return [];
  const claimed = new Set(db.player_grimoire.identity.find(identity)?.claimedSpots ?? []);
  const playerTileX = position.x / TILE_SIZE_FIXED;
  const playerTileY = position.y / TILE_SIZE_FIXED;
  const nearby: {
    trailSlug: string; spotId: string; road: string; kind: string; tileX: number; tileY: number; reachTiles: number;
  }[] = [];
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (const spot of db.spell_page_spot.by_chunk.filter([position.spaceId, position.chunkX + dx, position.chunkY + dy])) {
        if (spot.kind === 'enemy_drop' || claimed.has(spot.key)) continue;
        if (Math.hypot(spot.tileX + 0.5 - playerTileX, spot.tileY + 0.5 - playerTileY) > NEARBY_SPELL_PAGE_TILES) continue;
        nearby.push({
          trailSlug: spot.trailSlug,
          spotId: spot.spotId,
          road: spot.road,
          kind: spot.kind,
          tileX: spot.tileX,
          tileY: spot.tileY,
          reachTiles: spot.reachTiles,
        });
      }
    }
  }
  return nearby;
}

/** Studio-only view returning private trail secrets ONLY when the caller holds the `world_rules` scope. */
export function studioSpellTrailSecretRows(
  db: { readonly spell_trail_secret: { iter(): Iterable<SpellTrailSecretRow> } },
  hasWorldRulesScope: boolean,
): SpellTrailSecretRow[] {
  return hasWorldRulesScope ? [...db.spell_trail_secret.iter()] : [];
}

/** Studio-authoritative upsert of private spell trail secrets (places, drops, hints, minSelfFound).
 * Caller MUST have already verified `requireStudioScope(ctx, 'world_rules')`. */
export function upsertTrailSecret(
  ctx: Pick<Context, 'db' | 'sender' | 'timestamp'>,
  registry: ContentRegistry,
  actorAccount: Identity,
  trailId: string,
  secretJson: string,
): SpellTrailSecretDefinition {
  const trail = registry.spellTrails.get(trailId);
  if (trail === undefined || trail.retired === true) throw new SenderError('spell_trail_not_found');
  let raw: unknown;
  try { raw = JSON.parse(secretJson); } catch { throw new SenderError('invalid_spell_trail_secret_json'); }
  let parsed: SpellTrailSecretDefinition;
  try { parsed = parseSpellTrailSecret(raw); } catch (error) {
    throw new SenderError(error instanceof Error ? error.message : 'invalid_spell_trail_secret');
  }
  const issues = spellTrailSecretIssues(parsed, trail, { enemies: registry.enemies });
  if (issues.length > 0) throw new SenderError(issues[0]!.message);

  const row = {
    trailId: parsed.trailId,
    minSelfFound: parsed.minSelfFound ?? 0,
    pageHintsJson: JSON.stringify(parsed.pageHints),
    spotsJson: JSON.stringify(parsed.spots),
    updatedBy: actorAccount,
    updatedAt: ctx.timestamp,
  };
  if (ctx.db.spell_trail_secret.trailId.find(parsed.trailId) === null) ctx.db.spell_trail_secret.insert(row);
  else ctx.db.spell_trail_secret.trailId.update(row);

  // Rebuild indexed spot rows for this trail.
  for (const existing of [...ctx.db.spell_page_spot.by_trail.filter(parsed.trailId)]) {
    ctx.db.spell_page_spot.key.delete(existing.key);
  }
  const trailSlug = slugOf(parsed.trailId);
  const road = spellBook(registry).spells.get(slugOf(trail.spell))?.road ?? 'light';
  for (const spot of parsed.spots) {
    const isDrop = spot.kind === 'enemy_drop';
    const tileX = spot.tileX ?? 0;
    const tileY = spot.tileY ?? 0;
    ctx.db.spell_page_spot.insert({
      key: pageSpotKey(trailSlug, spot.id),
      trailId: parsed.trailId,
      trailSlug,
      spotId: spot.id,
      pageNumber: spot.pageNumber,
      kind: spot.kind,
      itemKind: slugOf(spot.item),
      road,
      spaceId: isDrop ? ENEMY_DROP_SENTINEL_SPACE : (spot.spaceId ?? 0),
      chunkX: isDrop ? 0 : Math.floor(tileX / SURVIVAL_CHUNK_TILES),
      chunkY: isDrop ? 0 : Math.floor(tileY / SURVIVAL_CHUNK_TILES),
      tileX,
      tileY,
      reachTiles: spot.reachTiles ?? 2,
      enemyDefId: isDrop ? (spot.enemy ?? '') : '',
      requires: spot.requires ?? '',
    });
  }
  return parsed;
}

/** Studio-authoritative delete of private spell trail secrets and indexed spots. */
export function deleteTrailSecret(ctx: Pick<Context, 'db'>, trailId: string): void {
  if (ctx.db.spell_trail_secret.trailId.find(trailId) !== null) {
    ctx.db.spell_trail_secret.trailId.delete(trailId);
  }
  for (const existing of [...ctx.db.spell_page_spot.by_trail.filter(trailId)]) {
    ctx.db.spell_page_spot.key.delete(existing.key);
  }
}

function requireEnabled(registry: ContentRegistry): void {
  if (!grimoireSpellPagesEnabled(registry)) throw new SenderError('grimoire_disabled');
}

function withinReachTiles(
  position: { readonly x: number; readonly y: number },
  tileX: number,
  tileY: number,
  reachTiles: number,
): boolean {
  const cx = (tileX + 0.5) * TILE_SIZE_FIXED;
  const cy = (tileY + 0.5) * TILE_SIZE_FIXED;
  const reach = reachTiles * TILE_SIZE_FIXED;
  return Math.hypot(position.x - cx, position.y - cy) <= reach;
}

/** World-authoritative pickup of a private spell page spot (`world_tile`, `surface`, or `dig`).
 * If pocket and bag are full, throws `inventory_full` without marking the spot claimed so the trail is never blocked. */
export function claimSpellPageSpot(ctx: Context, s: GrimoireServices, trailSlug: string, spotId: string): void {
  const registry = s.contentRegistry(ctx);
  requireEnabled(registry);
  const position = ctx.db.player_position.identity.find(ctx.sender);
  if (position === null) throw new SenderError('player_not_ready');
  const key = pageSpotKey(trailSlug, spotId);
  const spot = ctx.db.spell_page_spot.key.find(key);
  if (spot === null || spot.kind === 'enemy_drop') throw new SenderError('spell_page_not_found');
  const trail = grimoireCatalogue(registry).trails.get(trailSlug);
  const page = trail?.pages.find((entry) => entry.number === spot.pageNumber);
  if (trail === undefined || page === undefined) throw new SenderError('spell_page_not_found');
  if (position.spaceId !== spot.spaceId || !withinReachTiles(position, spot.tileX, spot.tileY, spot.reachTiles)) {
    throw new SenderError('spell_page_out_of_range');
  }
  if (spot.requires === 'moon' && (!s.moonIsUp(ctx) || !s.spaceIsOutdoor(ctx, position.spaceId))) {
    throw new SenderError('spell_page_condition_unmet');
  }
  if (spot.requires === 'rain' && !s.rainFallsIn(ctx, position.spaceId)) {
    throw new SenderError('spell_page_condition_unmet');
  }
  const current = grimoireRecord(ctx.db, ctx.sender);
  if (current.claimedSpots.includes(key)) throw new SenderError('spell_page_already_found');
  if (!s.insertPageOrCarried(ctx, ctx.sender, spot.itemKind, 1)) throw new SenderError('inventory_full');
  const foundKey = pageFoundKey(trailSlug, page.number);
  const countsAsFound = page.state !== 'torn';
  const earnedHints = page.state === 'whole'
    ? withEarnedHint(ctx.db, current, trail.id, trailSlug, page.number)
    : (current.earnedHints ?? {});
  saveGrimoireRecord(ctx.db, ctx.sender, {
    ...current,
    claimedSpots: addUnique(current.claimedSpots, key),
    foundPages: countsAsFound ? addUnique(current.foundPages, foundKey) : current.foundPages,
    selfFoundPages: countsAsFound ? addUnique(current.selfFoundPages, foundKey) : current.selfFoundPages,
    earnedHints,
  });
}

/** Server-side enemy defeat hook: awards any unclaimed `enemy_drop` page spots for this enemy to the killer.
 * Queries strictly via `spell_page_spot.by_enemy`. If bag and grimoire pocket are full, leaves unclaimed. */
export function grantEnemySpellPageDrops(ctx: Context, s: GrimoireServices, killer: Identity, enemyDefId: string): void {
  const registry = s.contentRegistry(ctx);
  if (!grimoireSpellPagesEnabled(registry)) return;
  const spots = [...ctx.db.spell_page_spot.by_enemy.filter(enemyDefId)];
  if (spots.length === 0) return;
  const catalogue = grimoireCatalogue(registry);
  let current = grimoireRecord(ctx.db, killer);
  let changed = false;
  for (const spot of spots) {
    if (spot.kind !== 'enemy_drop' || current.claimedSpots.includes(spot.key)) continue;
    const trail = catalogue.trails.get(spot.trailSlug);
    const page = trail?.pages.find((entry) => entry.number === spot.pageNumber);
    if (trail === undefined || page === undefined) continue;
    if (!s.insertPageOrCarried(ctx, killer, spot.itemKind, 1)) continue;
    const foundKey = pageFoundKey(spot.trailSlug, page.number);
    const countsAsFound = page.state !== 'torn';
    const earnedHints = page.state === 'whole'
      ? withEarnedHint(ctx.db, current, trail.id, spot.trailSlug, page.number)
      : (current.earnedHints ?? {});
    current = {
      ...current,
      claimedSpots: addUnique(current.claimedSpots, spot.key),
      foundPages: countsAsFound ? addUnique(current.foundPages, foundKey) : current.foundPages,
      selfFoundPages: countsAsFound ? addUnique(current.selfFoundPages, foundKey) : current.selfFoundPages,
      earnedHints,
    };
    changed = true;
  }
  if (changed) saveGrimoireRecord(ctx.db, killer, current);
}

/** Opens a wax-sealed page once its world condition is met (`road` spell nearby including a friend's, `flame`, or `moon`). */
export function unsealSpellPage(ctx: Context, s: GrimoireServices, trailSlug: string, pageNumber: number): void {
  const registry = s.contentRegistry(ctx);
  requireEnabled(registry);
  const position = ctx.db.player_position.identity.find(ctx.sender);
  const tick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (position === null || tick === undefined) throw new SenderError('player_not_ready');
  const trail = grimoireCatalogue(registry).trails.get(trailSlug);
  const page = trail?.pages.find((entry) => entry.number === pageNumber);
  if (trail === undefined || page === undefined || page.state !== 'sealed' || page.sealedItem === undefined || page.seal === undefined) {
    throw new SenderError('page_not_sealed');
  }
  const seal = page.seal;
  if (seal.kind === 'moon') {
    if (!s.moonIsUp(ctx) || !s.spaceIsOutdoor(ctx, position.spaceId)) throw new SenderError('seal_condition_unmet');
  } else if (seal.kind === 'flame') {
    if (!s.flameNear(ctx, ctx.sender, position)) throw new SenderError('seal_condition_unmet');
  } else if (seal.kind === 'road') {
    const spells = spellBook(registry);
    const reach = 4 * TILE_SIZE_FIXED;
    const recentRoadSpell = [...ctx.db.magic_cast.iter()].some((cast) => {
      if (cast.spaceId !== position.spaceId || cast.release === 0n || tick < cast.release || tick - cast.release > 200n) return false;
      const def = spells.spells.get(cast.spell);
      if (def === undefined || def.road !== seal.road) return false;
      return Math.hypot(cast.x - position.x, cast.y - position.y) <= reach
        || Math.hypot(cast.aimX - position.x, cast.aimY - position.y) <= reach;
    });
    if (!recentRoadSpell) throw new SenderError('seal_condition_unmet');
  }
  const sealedKind = slugOf(page.sealedItem);
  if (!s.consumeCarriedAndPouches(ctx, ctx.sender, [{ itemKind: sealedKind, quantity: 1 }])) {
    throw new SenderError('missing_sealed_page');
  }
  s.insertCarriedOrOverflow(ctx, ctx.sender, slugOf(page.item), 1, true);
  const current = grimoireRecord(ctx.db, ctx.sender);
  const foundKey = pageFoundKey(trailSlug, pageNumber);
  saveGrimoireRecord(ctx.db, ctx.sender, {
    ...current,
    foundPages: addUnique(current.foundPages, foundKey),
    unsealedPages: addUnique(current.unsealedPages, foundKey),
    earnedHints: withEarnedHint(ctx.db, current, trail.id, trailSlug, pageNumber),
  });
}

/** Chooses the one trail to follow beside the map (`''` clears it). */
export function setFollowedTrail(ctx: Context, s: GrimoireServices, trailSlug: string): void {
  const registry = s.contentRegistry(ctx);
  requireEnabled(registry);
  const current = grimoireRecord(ctx.db, ctx.sender);
  if (trailSlug === '') {
    if (current.followedTrail !== '') saveGrimoireRecord(ctx.db, ctx.sender, { ...current, followedTrail: '' });
    return;
  }
  const catalogue = grimoireCatalogue(registry);
  const trail = catalogue.trails.get(trailSlug);
  if (trail === undefined) throw new SenderError('spell_trail_not_found');
  const hasFound = current.boundChapters.includes(trailSlug)
    || current.foundPages.some((key) => key.startsWith(`${trailSlug}:`));
  const carried = s.cellsInReach(ctx, ctx.sender);
  const hasCarried = carried.some((cell) => {
    if (cell.quantity > 0 && catalogue.byPageItem.get(cell.itemKind)?.trailSlug === trailSlug) return true;
    if (cell.contents === undefined) return false;
    return [...ctx.db.placeable_container_cell.by_placeable.filter(cell.contents)]
      .some((inner) => inner.quantity > 0 && catalogue.byPageItem.get(inner.itemKind)?.trailSlug === trailSlug);
  });
  if (!hasFound && !hasCarried) throw new SenderError('spell_trail_not_started');
  saveGrimoireRecord(ctx.db, ctx.sender, { ...current, followedTrail: trailSlug });
}

/** Syncs remembered chapter -> grimoire book names and earned hints for any carried readable whole pages. */
export function syncCarriedGrimoireState(
  db: Pick<Db, 'player_grimoire' | 'spell_trail_secret' | 'placeable_container_cell'>,
  registry: ContentRegistry,
  identity: Identity,
  carriedCells: readonly CarriedCell[],
): void {
  if (!grimoireSpellPagesEnabled(registry)) return;
  const catalogue = grimoireCatalogue(registry);
  if (catalogue.trails.size === 0) return;

  const carriedChapters = chaptersInGrimoires(
    registry,
    carriedCells,
    (contents) => db.placeable_container_cell.by_placeable.filter(contents),
  );
  const current = grimoireRecord(db, identity);
  let nextBooks: Record<string, string> | null = null;
  for (const [chapterKind, info] of carriedChapters) {
    const match = catalogue.byChapterItem.get(chapterKind);
    if (match === undefined || !current.boundChapters.includes(match.trailSlug)) continue;
    if (current.chapterBooks?.[chapterKind] !== info.bookItemKind) {
      nextBooks ??= { ...(current.chapterBooks ?? {}) };
      nextBooks[chapterKind] = info.bookItemKind;
    }
  }

  let nextHints: Record<string, string> | null = null;
  const noteWholeItem = (itemKind: string) => {
    const entry = catalogue.byPageItem.get(itemKind);
    if (entry === undefined || entry.role !== 'whole') return;
    const key = pageFoundKey(entry.trailSlug, entry.page.number);
    if ((nextHints ?? current.earnedHints)?.[key] !== undefined) return;
    const hint = secretHintForPage(db, entry.trail.id, entry.page.number);
    if (hint === null) return;
    nextHints ??= { ...(current.earnedHints ?? {}) };
    nextHints[key] = hint;
  };
  for (const cell of carriedCells) {
    if (cell.quantity > 0) noteWholeItem(cell.itemKind);
    if (cell.contents !== undefined) {
      for (const inner of db.placeable_container_cell.by_placeable.filter(cell.contents)) {
        if (inner.quantity > 0) noteWholeItem(inner.itemKind);
      }
    }
  }

  if (nextBooks !== null || nextHints !== null) {
    saveGrimoireRecord(db, identity, {
      ...current,
      ...(nextBooks === null ? {} : { chapterBooks: nextBooks }),
      ...(nextHints === null ? {} : { earnedHints: nextHints }),
    });
  }
}

function mergeInputs(inputs: readonly StoredInput[]): StoredInput[] {
  const totals = new Map<string, number>();
  for (const { itemKind, quantity } of inputs) {
    if (quantity <= 0) continue;
    totals.set(itemKind, (totals.get(itemKind) ?? 0) + quantity);
  }
  return [...totals].map(([itemKind, quantity]) => ({ itemKind, quantity }));
}

/** Starts a mending job (torn halves + glue, or faded page + ink) at a placed Bookbinder's Bench. */
export function startBookbindingMend(
  ctx: Context, s: GrimoireServices, placeableId: bigint, trailSlug: string, pageNumber: number,
): void {
  const registry = s.contentRegistry(ctx);
  requireEnabled(registry);
  const tick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (tick === undefined) throw new SenderError('player_not_ready');
  const bench = s.bookbindingBenchInReach(ctx, ctx.sender, placeableId);
  if (bench === null) throw new SenderError('station_required');
  if (ctx.db.bookbinding_job.placeableId.find(placeableId) !== null || bench.processStartTick !== undefined) {
    throw new SenderError('bookbinding_bench_busy');
  }
  const trail = grimoireCatalogue(registry).trails.get(trailSlug);
  const page = trail?.pages.find((entry) => entry.number === pageNumber);
  if (trail === undefined || page === undefined || (page.state !== 'torn' && page.state !== 'faded')) {
    throw new SenderError('page_not_mendable');
  }
  const rawInputs: StoredInput[] = [
    ...(page.state === 'torn' && page.halves !== undefined
      ? [{ itemKind: slugOf(page.halves[0]), quantity: 1 }, { itemKind: slugOf(page.halves[1]), quantity: 1 }]
      : page.state === 'faded' && page.fadedItem !== undefined
        ? [{ itemKind: slugOf(page.fadedItem), quantity: 1 }]
        : []),
    ...pageMendMaterials(page).map(({ item, count }) => ({ itemKind: slugOf(item), quantity: count })),
  ];
  const inputs = mergeInputs(rawInputs);
  if (!s.consumeCarriedAndPouches(ctx, ctx.sender, inputs)) throw new SenderError('missing_bookbinding_materials');
  const outputItemKind = slugOf(page.item);
  const endsTick = tick + BigInt(pageMendTicks(page));
  ctx.db.bookbinding_job.insert({
    placeableId,
    owner: ctx.sender,
    kind: 'mend',
    trailSlug,
    pageNumber,
    outputItemKind,
    inputsJson: JSON.stringify(inputs),
    startTick: tick,
    endsTick,
  });
  ctx.db.world_placeable.id.update({
    ...bench,
    processStartTick: tick,
    processStartedBy: ctx.sender,
    processInputKind: outputItemKind,
  });
}

/** Starts binding a complete set of whole pages + materials into a chapter at a placed Bookbinder's Bench. */
export function startBookbindingChapter(
  ctx: Context, s: GrimoireServices, placeableId: bigint, trailSlug: string,
): void {
  const registry = s.contentRegistry(ctx);
  requireEnabled(registry);
  const tick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (tick === undefined) throw new SenderError('player_not_ready');
  const bench = s.bookbindingBenchInReach(ctx, ctx.sender, placeableId);
  if (bench === null) throw new SenderError('station_required');
  if (ctx.db.bookbinding_job.placeableId.find(placeableId) !== null || bench.processStartTick !== undefined) {
    throw new SenderError('bookbinding_bench_busy');
  }
  const trail = grimoireCatalogue(registry).trails.get(trailSlug);
  if (trail === undefined) throw new SenderError('spell_trail_not_found');

  const maxBindPages = s.benchMaxBindPages?.(ctx, bench);
  if (maxBindPages !== undefined && trail.pageCount > maxBindPages) {
    throw new SenderError('bench_too_small_for_chapter');
  }

  const secret = ctx.db.spell_trail_secret.trailId.find(trail.id);
  const minSelfFound = secret?.minSelfFound ?? 0;
  if (minSelfFound > 0) {
    const record = grimoireRecord(ctx.db, ctx.sender);
    const selfFoundForTrail = record.selfFoundPages.filter((key) => key.startsWith(`${trailSlug}:`)).length;
    if (selfFoundForTrail < minSelfFound) throw new SenderError('more_self_found_pages_required');
  }

  const inputs = mergeInputs([
    ...trail.pages.map((page) => ({ itemKind: slugOf(page.item), quantity: 1 })),
    ...trail.binding.materials.map(({ item, count }) => ({ itemKind: slugOf(item), quantity: count })),
  ]);
  if (!s.consumeCarriedAndPouches(ctx, ctx.sender, inputs)) throw new SenderError('missing_bookbinding_materials');
  const outputItemKind = slugOf(trail.chapter);
  const endsTick = tick + BigInt(trailBindTicks(trail));
  ctx.db.bookbinding_job.insert({
    placeableId,
    owner: ctx.sender,
    kind: 'bind',
    trailSlug,
    pageNumber: 0,
    outputItemKind,
    inputsJson: JSON.stringify(inputs),
    startTick: tick,
    endsTick,
  });
  ctx.db.world_placeable.id.update({
    ...bench,
    processStartTick: tick,
    processStartedBy: ctx.sender,
    processInputKind: outputItemKind,
  });
}

/** "Stop, lose nothing": cancels an active mending/binding job and returns every input item whole. */
export function cancelBookbinding(ctx: Context, s: GrimoireServices, placeableId: bigint): void {
  const registry = s.contentRegistry(ctx);
  requireEnabled(registry);
  const bench = s.bookbindingBenchInReach(ctx, ctx.sender, placeableId);
  if (bench === null) throw new SenderError('station_required');
  const job = ctx.db.bookbinding_job.placeableId.find(placeableId);
  if (job === null) throw new SenderError('bookbinding_job_not_found');
  if (!job.owner.isEqual(ctx.sender)) throw new SenderError('bookbinding_not_owner');
  const inputs = JSON.parse(job.inputsJson) as StoredInput[];
  ctx.db.bookbinding_job.placeableId.delete(placeableId);
  ctx.db.world_placeable.id.update({
    ...bench,
    processStartTick: undefined,
    processStartedBy: undefined,
    processInputKind: undefined,
  });
  for (const { itemKind, quantity } of inputs) {
    const isPage = registry.items.get(`item:${itemKind}`)?.tags.includes('spell.page') === true;
    s.insertCarriedOrOverflow(ctx, ctx.sender, itemKind, quantity, isPage);
  }
}

/** Collects a finished mended page or bound chapter from the Bookbinder's Bench. */
export function collectBookbinding(ctx: Context, s: GrimoireServices, placeableId: bigint): void {
  const registry = s.contentRegistry(ctx);
  requireEnabled(registry);
  const tick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (tick === undefined) throw new SenderError('player_not_ready');
  const bench = s.bookbindingBenchInReach(ctx, ctx.sender, placeableId);
  if (bench === null) throw new SenderError('station_required');
  const job = ctx.db.bookbinding_job.placeableId.find(placeableId);
  if (job === null) throw new SenderError('bookbinding_job_not_found');
  if (!job.owner.isEqual(ctx.sender)) throw new SenderError('bookbinding_not_owner');
  if (tick < job.endsTick) throw new SenderError('bookbinding_not_ready');

  ctx.db.bookbinding_job.placeableId.delete(placeableId);
  ctx.db.world_placeable.id.update({
    ...bench,
    processStartTick: undefined,
    processStartedBy: undefined,
    processInputKind: undefined,
  });

  const current = grimoireRecord(ctx.db, ctx.sender);
  const trail = grimoireCatalogue(registry).trails.get(job.trailSlug);
  if (job.kind === 'mend') {
    s.insertCarriedOrOverflow(ctx, ctx.sender, job.outputItemKind, 1, true);
    const foundKey = pageFoundKey(job.trailSlug, job.pageNumber);
    const page = trail?.pages.find((entry) => entry.number === job.pageNumber);
    const earnedSelf = page?.state === 'torn' && page.halves !== undefined
      ? current.claimedSpots.some((spotKey) => spotKey.startsWith(`${job.trailSlug}:`))
      : false;
    const earnedHints = trail === undefined
      ? (current.earnedHints ?? {})
      : withEarnedHint(ctx.db, current, trail.id, job.trailSlug, job.pageNumber);
    saveGrimoireRecord(ctx.db, ctx.sender, {
      ...current,
      foundPages: addUnique(current.foundPages, foundKey),
      selfFoundPages: earnedSelf ? addUnique(current.selfFoundPages, foundKey) : current.selfFoundPages,
      earnedHints,
    });
    return;
  }

  s.insertCarriedOrOverflow(ctx, ctx.sender, job.outputItemKind, 1, false);
  saveGrimoireRecord(ctx.db, ctx.sender, {
    ...current,
    boundChapters: addUnique(current.boundChapters, job.trailSlug),
  });
  if (trail !== undefined) s.ensureBoundSpellSlot(ctx, ctx.sender, slugOf(trail.spell));
}

/** True when `identity` has bound the chapter for `spell` (even if the grimoire is currently stored away). */
export function hasBoundGrimoireSpell(
  db: Pick<Db, 'player_grimoire'>, registry: ContentRegistry, identity: Identity, spell: string,
): boolean {
  if (!grimoireSpellPagesEnabled(registry)) return false;
  const entry = grimoireCatalogue(registry).bySpell.get(spell);
  if (entry === undefined) return false;
  return grimoireRecord(db, identity).boundChapters.includes(entry.trailSlug);
}

/** Checks whether `identity` may cast `spell` from a carried grimoire right now.
 * Returns `'none'` when this spell is not bound by the character (or the system is switched off),
 * `'ok'` when castable, or a player-facing refusal string when the book is not carried or Magic level is too low. */
export function grimoireCastCheck(
  ctx: Context,
  s: Pick<GrimoireServices, 'contentRegistry' | 'skillLevel' | 'cellsInReach'>,
  identity: Identity,
  spell: string,
): 'ok' | 'none' | string {
  const registry = s.contentRegistry(ctx);
  if (!grimoireSpellPagesEnabled(registry)) return 'none';
  const entry = grimoireCatalogue(registry).bySpell.get(spell);
  if (entry === undefined) return 'none';
  const record = grimoireRecord(ctx.db, identity);
  if (!record.boundChapters.includes(entry.trailSlug)) return 'none';
  const chapterKind = slugOf(entry.trail.chapter);
  const carried = chaptersInGrimoires(
    registry,
    s.cellsInReach(ctx, identity),
    (contents) => ctx.db.placeable_container_cell.by_placeable.filter(contents),
  );
  const spellRow = spellBook(registry).spells.get(spell);
  const spellName = spellRow?.name ?? spell;
  const foundBook = carried.get(chapterKind);
  if (foundBook === undefined) {
    const rememberedKind = record.chapterBooks?.[chapterKind];
    const rememberedName = rememberedKind === undefined ? undefined : registry.items.get(`item:${rememberedKind}`)?.displayName;
    return rememberedName ? `${spellName} is in your ${rememberedName}` : `Carry your grimoire to cast ${spellName}`;
  }
  const minLevel = entry.trail.minLevel ?? spellRow?.learn.level ?? 0;
  if (minLevel > 0 && s.skillLevel(ctx, identity, 'magic') < minLevel) {
    return `You need Magic level ${minLevel} to cast ${spellName}`;
  }
  return 'ok';
}
