import { SenderError, table, t } from 'spacetimedb/server';
import {
  chaptersInGrimoires,
  EMPTY_GRIMOIRE_RECORD,
  grimoireCatalogue,
  grimoireSpellPagesEnabled,
  pageFoundKey,
  pageMendMaterials,
  pageMendTicks,
  pageSpotKey,
  runtimeItemDefinition,
  spellBook,
  TILE_SIZE_FIXED,
  type CharacterGrimoireRecord,
  type ContentRegistry,
} from '@orchard/sim';
export { containerHoldsSpellChapter } from './filled-containers.js';
import type { WorldReducerContext as Context } from './index.js';

/**
 * Per-character grimoire progress and Bookbinder's Bench mending/binding jobs
 * (wiki: Roadmap/Grimoire and Spell Pages).
 *
 * Everything is switched off for players when `balance:grimoire_spell_pages_enabled` is 0.
 * Finding, unsealing, mending, binding, and grimoire casting are decided strictly by the world.
 */

export const player_grimoire = table(
  { name: 'player_grimoire' },
  {
    identity: t.identity().primaryKey(),
    /** Discovery spots already claimed by this character (`<trailSlug>:<spotId>`). */
    claimedSpots: t.array(t.string()),
    /** Pages found by this character (`<trailSlug>:<pageNumber>`). Halves do not count until joined. */
    foundPages: t.array(t.string()),
    /** Pages found directly by this character (not traded), enforced against `trail.minSelfFound`. */
    selfFoundPages: t.array(t.string()),
    /** Sealed pages this character has opened (`<trailSlug>:<pageNumber>`). */
    unsealedPages: t.array(t.string()),
    /** Spell trail slugs whose chapter this character has bound. Somebody else's chapter casts nothing. */
    boundChapters: t.array(t.string()),
    /** Optional followed trail slug, or `''`. */
    followedTrail: t.string().default(''),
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

export const ownGrimoireRow = t.object('OwnGrimoireRecord', {
  claimedSpots: t.array(t.string()),
  foundPages: t.array(t.string()),
  selfFoundPages: t.array(t.string()),
  unsealedPages: t.array(t.string()),
  boundChapters: t.array(t.string()),
  followedTrail: t.string(),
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

type Db = Context['db'];
type Identity = Context['sender'];
export type GrimoireRow = NonNullable<ReturnType<Db['player_grimoire']['identity']['find']>>;
export type BookbindingJobRow = NonNullable<ReturnType<Db['bookbinding_job']['placeableId']['find']>>;
type PlaceableRow = NonNullable<ReturnType<Db['world_placeable']['id']['find']>>;
type CarriedCell = { readonly itemKind: string; readonly quantity: number; readonly contents?: bigint | undefined };
type StoredInput = { readonly itemKind: string; readonly quantity: number };

const slugOf = (id: string): string => id.slice(id.indexOf(':') + 1);
const addUnique = (list: readonly string[], value: string): string[] => (list.includes(value) ? [...list] : [...list, value]);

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
  moonIsUp(ctx: Context): boolean;
  rainFallsIn(ctx: Context, spaceId: number): boolean;
  spaceIsOutdoor(ctx: Context, spaceId: number): boolean;
  flameNear(ctx: Context, identity: Identity, position: { readonly spaceId: number; readonly x: number; readonly y: number }): boolean;
  ensureBoundSpellSlot(ctx: Context, identity: Identity, spell: string): void;
}

export function grimoireRecord(db: Pick<Db, 'player_grimoire'>, identity: Identity): CharacterGrimoireRecord {
  const row = db.player_grimoire.identity.find(identity);
  return row ?? EMPTY_GRIMOIRE_RECORD;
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
  };
  if (db.player_grimoire.identity.find(identity) === null) db.player_grimoire.insert(row);
  else db.player_grimoire.identity.update(row);
}

export function ownGrimoireRows(
  db: { readonly player_grimoire: { readonly identity: { find(identity: Identity): GrimoireRow | null | undefined } } },
  identity: Identity,
) {
  const row = db.player_grimoire.identity.find(identity);
  return row == null ? [] : [{
    claimedSpots: [...row.claimedSpots],
    foundPages: [...row.foundPages],
    selfFoundPages: [...row.selfFoundPages],
    unsealedPages: [...row.unsealedPages],
    boundChapters: [...row.boundChapters],
    followedTrail: row.followedTrail,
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

/** World-authoritative pickup of a spell page spot (`world_tile`, `surface`, or `dig`).
 * If pocket and bag are full, throws `inventory_full` without marking the spot claimed so the trail is never blocked. */
export function claimSpellPageSpot(ctx: Context, s: GrimoireServices, trailSlug: string, spotId: string): void {
  const registry = s.contentRegistry(ctx);
  requireEnabled(registry);
  const position = ctx.db.player_position.identity.find(ctx.sender);
  if (position === null) throw new SenderError('player_not_ready');
  const key = pageSpotKey(trailSlug, spotId);
  const entry = grimoireCatalogue(registry).bySpotKey.get(key);
  if (entry === undefined || entry.spot.kind === 'enemy_drop') throw new SenderError('spell_page_not_found');
  const { page, spot } = entry;
  if (position.spaceId !== spot.spaceId || spot.tileX === undefined || spot.tileY === undefined
    || !withinReachTiles(position, spot.tileX, spot.tileY, spot.reachTiles ?? 2)) {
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
  const itemKind = slugOf(spot.item);
  if (!s.insertPageOrCarried(ctx, ctx.sender, itemKind, 1)) throw new SenderError('inventory_full');
  const foundKey = pageFoundKey(trailSlug, page.number);
  const countsAsFound = page.state !== 'torn';
  saveGrimoireRecord(ctx.db, ctx.sender, {
    ...current,
    claimedSpots: addUnique(current.claimedSpots, key),
    foundPages: countsAsFound ? addUnique(current.foundPages, foundKey) : current.foundPages,
    selfFoundPages: countsAsFound ? addUnique(current.selfFoundPages, foundKey) : current.selfFoundPages,
  });
}

/** Server-side enemy defeat hook: awards any unclaimed `enemy_drop` page spots for this enemy to the killer.
 * If bag and grimoire pocket are full, leaves the spot unclaimed so fighting again still grants it. */
export function grantEnemySpellPageDrops(ctx: Context, s: GrimoireServices, killer: Identity, enemyDefId: string): void {
  const registry = s.contentRegistry(ctx);
  if (!grimoireSpellPagesEnabled(registry)) return;
  const spots = grimoireCatalogue(registry).byEnemy.get(enemyDefId);
  if (spots === undefined || spots.length === 0) return;
  let current = grimoireRecord(ctx.db, killer);
  let changed = false;
  for (const { trailSlug, page, spot } of spots) {
    const key = pageSpotKey(trailSlug, spot.id);
    if (current.claimedSpots.includes(key)) continue;
    if (!s.insertPageOrCarried(ctx, killer, slugOf(spot.item), 1)) continue;
    const foundKey = pageFoundKey(trailSlug, page.number);
    const countsAsFound = page.state !== 'torn';
    current = {
      ...current,
      claimedSpots: addUnique(current.claimedSpots, key),
      foundPages: countsAsFound ? addUnique(current.foundPages, foundKey) : current.foundPages,
      selfFoundPages: countsAsFound ? addUnique(current.selfFoundPages, foundKey) : current.selfFoundPages,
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
  const record = grimoireRecord(ctx.db, ctx.sender);
  const selfFoundForTrail = record.selfFoundPages.filter((key) => key.startsWith(`${trailSlug}:`)).length;
  if (selfFoundForTrail < (trail.minSelfFound ?? 0)) throw new SenderError('more_self_found_pages_required');

  const inputs = mergeInputs([
    ...trail.pages.map((page) => ({ itemKind: slugOf(page.item), quantity: 1 })),
    ...trail.binding.materials.map(({ item, count }) => ({ itemKind: slugOf(item), quantity: count })),
  ]);
  if (!s.consumeCarriedAndPouches(ctx, ctx.sender, inputs)) throw new SenderError('missing_bookbinding_materials');
  const outputItemKind = slugOf(trail.chapter);
  const endsTick = tick + BigInt(trail.binding.ticks);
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
  for (const { itemKind, quantity } of inputs) {
    const isPage = runtimeItemDefinition(registry, itemKind)?.tags.includes('spell.page') === true;
    s.insertCarriedOrOverflow(ctx, ctx.sender, itemKind, quantity, isPage);
  }
  ctx.db.bookbinding_job.placeableId.delete(placeableId);
  ctx.db.world_placeable.id.update({
    ...bench,
    processStartTick: undefined,
    processStartedBy: undefined,
    processInputKind: undefined,
  });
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

  const catalogue = grimoireCatalogue(registry);
  const trail = catalogue.trails.get(job.trailSlug);
  s.insertCarriedOrOverflow(ctx, ctx.sender, job.outputItemKind, 1, job.kind === 'mend');

  const current = grimoireRecord(ctx.db, ctx.sender);
  if (job.kind === 'mend') {
    const page = trail?.pages.find((entry) => entry.number === job.pageNumber);
    if (page !== undefined && page.state === 'torn') {
      const foundKey = pageFoundKey(job.trailSlug, job.pageNumber);
      const claimedAnyHalf = (page.spots ?? []).some((spot) => current.claimedSpots.includes(pageSpotKey(job.trailSlug, spot.id)));
      saveGrimoireRecord(ctx.db, ctx.sender, {
        ...current,
        foundPages: addUnique(current.foundPages, foundKey),
        selfFoundPages: claimedAnyHalf ? addUnique(current.selfFoundPages, foundKey) : current.selfFoundPages,
      });
    }
  } else if (job.kind === 'bind') {
    saveGrimoireRecord(ctx.db, ctx.sender, {
      ...current,
      boundChapters: addUnique(current.boundChapters, job.trailSlug),
    });
    if (trail !== undefined) s.ensureBoundSpellSlot(ctx, ctx.sender, slugOf(trail.spell));
  }

  ctx.db.bookbinding_job.placeableId.delete(placeableId);
  ctx.db.world_placeable.id.update({
    ...bench,
    processStartTick: undefined,
    processStartedBy: undefined,
    processInputKind: undefined,
  });
}

/** True when the grimoire system is on and `identity` has bound the chapter for `spell`. */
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
  if (!carried.has(chapterKind)) return `Carry your grimoire to cast ${spellName}`;
  const minLevel = entry.trail.minLevel ?? spellRow?.learn.level ?? 0;
  if (minLevel > 0 && s.skillLevel(ctx, identity, 'magic') < minLevel) {
    return `You need Magic level ${minLevel} to cast ${spellName}`;
  }
  return 'ok';
}
