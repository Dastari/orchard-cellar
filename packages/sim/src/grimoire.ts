import type { ItemHolds, ItemQuantity } from './content/definitions.js';
import type { ContentRegistry } from './content/registry.js';
import { runtimeItemContainerSize, runtimeItemDefinition, runtimeItemHolds } from './content/runtime.js';
import type {
  SpellPageCount,
  SpellPageDefinition,
  SpellTrailContentDefinition,
} from './content/spell-trail-definition.js';
import type { Spell } from './spell-book.js';

/**
 * Grimoire & spell page trail rules shared across server authority, client, and UI
 * (wiki: Roadmap/Grimoire and Spell Pages).
 */

/** One balance row switches the entire spell-page & grimoire loop on (1) or off (0) for players. */
export const GRIMOIRE_SPELL_PAGES_BALANCE_ID = 'balance:grimoire_spell_pages_enabled' as const;

/** Default real-time durations at the Bookbinder's Bench (20 ticks/sec, approved table):
 * 40s mend; 7.5 min (3 pages), 15 min (6 pages), 45 min (12 pages) chapter binding. */
export const DEFAULT_PAGE_MEND_TICKS = 800;
export const DEFAULT_BIND_TICKS_BY_PAGE_COUNT: Readonly<Record<SpellPageCount, number>> = Object.freeze({
  3: 9_000,
  6: 18_000,
  12: 54_000,
});

export const GRIMOIRE_BOOK_TAG = 'spell.grimoire';
export const GRIMOIRE_CHAPTER_TAG = 'spell.chapter';
export const GRIMOIRE_PAGE_TAG = 'spell.page';

const slugOf = (id: string): string => id.slice(id.indexOf(':') + 1);

/** Whether the spell-page & grimoire system is enabled for players by the balance switch. */
export function grimoireSpellPagesEnabled(registry: Pick<ContentRegistry, 'balances'>): boolean {
  const row = registry.balances.get(GRIMOIRE_SPELL_PAGES_BALANCE_ID);
  return row !== undefined && row.retired !== true && 'value' in row && row.value > 0;
}

/** True when a recipe outputs a grimoire or small binding press (gated by `balance:grimoire_spell_pages_enabled`). */
export function isGrimoireRecipeOutput(
  registry: Pick<ContentRegistry, 'items' | 'objects'>,
  outputItemKind: string,
): boolean {
  if (registry.items.get(`item:${outputItemKind}`)?.tags.includes(GRIMOIRE_BOOK_TAG) === true) return true;
  return registry.objects.get(`object:${outputItemKind}`)?.maxBindPages !== undefined;
}

/** Default Bookbinder's Bench materials for mending a torn or faded page. */
export function pageMendMaterials(page: Pick<SpellPageDefinition, 'state' | 'mendMaterials'>): readonly ItemQuantity[] {
  if (page.mendMaterials !== undefined && page.mendMaterials.length > 0) return page.mendMaterials;
  if (page.state === 'torn') return [{ item: 'item:glue', count: 1 }];
  if (page.state === 'faded') return [{ item: 'item:ink', count: 1 }];
  return [];
}

/** Authority ticks required to mend a page at the Bookbinder's Bench. */
export function pageMendTicks(page: Pick<SpellPageDefinition, 'mendTicks'>): number {
  return page.mendTicks ?? DEFAULT_PAGE_MEND_TICKS;
}

/** Authority ticks required to bind a chapter at the Bookbinder's Bench (real-time table defaults). */
export function trailBindTicks(trail: Pick<SpellTrailContentDefinition, 'pageCount' | 'binding'>): number {
  return trail.binding.ticks ?? DEFAULT_BIND_TICKS_BY_PAGE_COUNT[trail.pageCount];
}

/** Stable key stored in `player_grimoire.claimedSpots` and `spell_page_spot.key`. */
export const pageSpotKey = (trailSlug: string, spotId: string): string => `${trailSlug}:${spotId}`;

/** Stable key stored in `player_grimoire.foundPages`, `selfFoundPages`, `unsealedPages`, and `earnedHints`. */
export const pageFoundKey = (trailSlug: string, pageNumber: number): string => `${trailSlug}:${pageNumber}`;

export type SpellPageItemRole = 'whole' | 'faded' | 'sealed' | 'half_a' | 'half_b';

export interface SpellPageItemEntry {
  readonly trailSlug: string;
  readonly trail: SpellTrailContentDefinition;
  readonly page: SpellPageDefinition;
  readonly role: SpellPageItemRole;
}

/** Compiled public view of all active `spell_trail` definitions in a ContentRegistry.
 * Holds zero places, enemy drops, or unearned hints. */
export interface GrimoireCatalogue {
  /** Active trails by slug (e.g. `test_prism_spark`). */
  readonly trails: ReadonlyMap<string, SpellTrailContentDefinition>;
  /** Active trail by spell slug (`fire`, `test_prism_spark`, ...). */
  readonly bySpell: ReadonlyMap<Spell, { readonly trailSlug: string; readonly trail: SpellTrailContentDefinition }>;
  /** Active trail by chapter item kind (e.g. `test_prism_chapter`). */
  readonly byChapterItem: ReadonlyMap<string, { readonly trailSlug: string; readonly trail: SpellTrailContentDefinition }>;
  /** Every loose page item (whole, faded, sealed, or half) mapped to its trail and role. */
  readonly byPageItem: ReadonlyMap<string, SpellPageItemEntry>;
}

const catalogueCache = new WeakMap<ContentRegistry, GrimoireCatalogue>();

export function grimoireCatalogue(registry: ContentRegistry): GrimoireCatalogue {
  const cached = catalogueCache.get(registry);
  if (cached !== undefined) return cached;
  const trails = new Map<string, SpellTrailContentDefinition>();
  const bySpell = new Map<Spell, { readonly trailSlug: string; readonly trail: SpellTrailContentDefinition }>();
  const byChapterItem = new Map<string, { readonly trailSlug: string; readonly trail: SpellTrailContentDefinition }>();
  const byPageItem = new Map<string, SpellPageItemEntry>();

  for (const trail of registry.spellTrails.values()) {
    if (trail.retired === true) continue;
    const trailSlug = slugOf(trail.id);
    trails.set(trailSlug, trail);
    bySpell.set(slugOf(trail.spell), { trailSlug, trail });
    byChapterItem.set(slugOf(trail.chapter), { trailSlug, trail });
    for (const page of trail.pages) {
      byPageItem.set(slugOf(page.item), { trailSlug, trail, page, role: 'whole' });
      if (page.fadedItem !== undefined) byPageItem.set(slugOf(page.fadedItem), { trailSlug, trail, page, role: 'faded' });
      if (page.sealedItem !== undefined) byPageItem.set(slugOf(page.sealedItem), { trailSlug, trail, page, role: 'sealed' });
      if (page.halves !== undefined) {
        byPageItem.set(slugOf(page.halves[0]), { trailSlug, trail, page, role: 'half_a' });
        byPageItem.set(slugOf(page.halves[1]), { trailSlug, trail, page, role: 'half_b' });
      }
    }
  }
  const built: GrimoireCatalogue = Object.freeze({ trails, bySpell, byChapterItem, byPageItem });
  catalogueCache.set(registry, built);
  return built;
}

/** Slot index ranges of a grimoire container that accept a given tag (`spell.chapter` or `spell.page`). */
export function grimoirePartRanges(holds: ItemHolds, tag: string): readonly { readonly first: number; readonly end: number }[] {
  if (holds.parts !== undefined) {
    const ranges: { readonly first: number; readonly end: number }[] = [];
    let first = 0;
    for (const part of holds.parts) {
      if (part.takes.includes(tag)) ranges.push({ first, end: first + part.places });
      first += part.places;
    }
    return ranges;
  }
  if (holds.places !== undefined && holds.takes?.includes(tag)) {
    return [{ first: 0, end: holds.places }];
  }
  return [];
}

/** True when `index` falls inside a part of `holds` that accepts `tag`. */
export function indexInGrimoirePart(holds: ItemHolds, tag: string, index: number): boolean {
  return grimoirePartRanges(holds, tag).some(({ first, end }) => index >= first && index < end);
}

export interface CarriedChapterBook {
  readonly chapterItemKind: string;
  readonly bookItemKind: string;
  readonly bookName: string;
}

/** Finds every bound chapter currently lying inside the chapter part of any grimoire among `books`.
 * When the same chapter sits in two carried books, the first book found wins (wiki rule). */
export function chaptersInGrimoires(
  registry: ContentRegistry,
  books: Iterable<{ readonly itemKind: string; readonly contents?: bigint | undefined }>,
  cellsOf: (contents: bigint) => Iterable<{ readonly index: number; readonly itemKind: string; readonly quantity: number }>,
): ReadonlyMap<string, CarriedChapterBook> {
  const found = new Map<string, CarriedChapterBook>();
  for (const book of books) {
    if (book.contents === undefined || runtimeItemContainerSize(registry, book.itemKind) !== 'small') continue;
    const def = runtimeItemDefinition(registry, book.itemKind);
    if (!def?.tags.includes(GRIMOIRE_BOOK_TAG)) continue;
    const holds = runtimeItemHolds(registry, book.itemKind);
    if (holds === null) continue;
    const bookName = def.displayName;
    for (const cell of cellsOf(book.contents)) {
      if (cell.quantity <= 0 || found.has(cell.itemKind)) continue;
      if (!indexInGrimoirePart(holds, GRIMOIRE_CHAPTER_TAG, cell.index)) continue;
      if (!runtimeItemDefinition(registry, cell.itemKind)?.tags.includes(GRIMOIRE_CHAPTER_TAG)) continue;
      found.set(cell.itemKind, { chapterItemKind: cell.itemKind, bookItemKind: book.itemKind, bookName });
    }
  }
  return found;
}

/** Groups loose pages inside a grimoire pocket so all pages of one spell show as a single entry with a count. */
export interface GroupedPocketTrail {
  readonly trailSlug: string;
  readonly trail: SpellTrailContentDefinition;
  readonly pageSlots: readonly number[];
  readonly totalItems: number;
  readonly pageNumbers: readonly number[];
}

export function groupedPocketPages(
  registry: ContentRegistry,
  holds: ItemHolds,
  cells: Iterable<{ readonly index: number; readonly itemKind: string; readonly quantity: number }>,
): readonly GroupedPocketTrail[] {
  const catalogue = grimoireCatalogue(registry);
  const byTrail = new Map<string, { trail: SpellTrailContentDefinition; slots: number[]; total: number; numbers: Set<number> }>();
  for (const cell of cells) {
    if (cell.quantity <= 0 || !indexInGrimoirePart(holds, GRIMOIRE_PAGE_TAG, cell.index)) continue;
    const match = catalogue.byPageItem.get(cell.itemKind);
    if (match === undefined) continue;
    let bucket = byTrail.get(match.trailSlug);
    if (bucket === undefined) {
      bucket = { trail: match.trail, slots: [], total: 0, numbers: new Set() };
      byTrail.set(match.trailSlug, bucket);
    }
    bucket.slots.push(cell.index);
    bucket.total += cell.quantity;
    bucket.numbers.add(match.page.number);
  }
  return [...byTrail].map(([trailSlug, bucket]) => ({
    trailSlug,
    trail: bucket.trail,
    pageSlots: bucket.slots.sort((a, b) => a - b),
    totalItems: bucket.total,
    pageNumbers: [...bucket.numbers].sort((a, b) => a - b),
  }));
}

export interface CharacterGrimoireRecord {
  readonly claimedSpots: readonly string[];
  readonly foundPages: readonly string[];
  readonly selfFoundPages: readonly string[];
  readonly unsealedPages: readonly string[];
  readonly boundChapters: readonly string[];
  readonly followedTrail: string;
  /** Margin hints earned by finding/mending/unsealing pages, keyed by `${trailSlug}:${pageNumber}`. */
  readonly earnedHints?: Readonly<Record<string, string>>;
  /** Last grimoire `itemKind` that held each bound chapter, keyed by `chapterItemKind`. */
  readonly chapterBooks?: Readonly<Record<string, string>>;
}

export const EMPTY_GRIMOIRE_RECORD: CharacterGrimoireRecord = Object.freeze({
  claimedSpots: [],
  foundPages: [],
  selfFoundPages: [],
  unsealedPages: [],
  boundChapters: [],
  followedTrail: '',
  earnedHints: {},
  chapterBooks: {},
});

export type PageProgressState = 'missing' | 'half_only' | 'torn_ready' | 'faded' | 'sealed' | 'ready';

export interface SpellPageProgress {
  readonly page: SpellPageDefinition;
  readonly status: PageProgressState;
  /** Whether the hero has found this page on their own record (halves do not count). */
  readonly found: boolean;
  /** Whether the hero found this page themselves (not via trade). */
  readonly selfFound: boolean;
  /** Whether the hero can read this page's margin hint right now. */
  readonly readable: boolean;
  /** Earned margin hint text for this page (only present once earned on the server). */
  readonly earnedHint: string | null;
  /** Whether the player carries the whole page right now (loose or in a grimoire pocket). */
  readonly carriedWhole: boolean;
  /** Whether this page can be mended at the bench with current carried items. */
  readonly canMend: boolean;
}

export interface SpellTrailProgress {
  readonly trailSlug: string;
  readonly trail: SpellTrailContentDefinition;
  readonly pages: readonly SpellPageProgress[];
  readonly foundCount: number;
  readonly selfFoundCount: number;
  readonly readyCount: number;
  readonly bound: boolean;
  readonly missingMaterials: readonly { readonly itemKind: string; readonly needed: number; readonly carried: number }[];
  readonly canBind: boolean;
}

/** Summarizes a character's progress on one spell trail for both the binding window and trail reader. */
export function spellTrailProgress(
  trail: SpellTrailContentDefinition,
  record: CharacterGrimoireRecord,
  carriedCount: (itemKind: string) => number,
): SpellTrailProgress {
  const trailSlug = slugOf(trail.id);
  const foundSet = new Set(record.foundPages);
  const selfFoundSet = new Set(record.selfFoundPages);
  const unsealedSet = new Set(record.unsealedPages);
  const earnedHints = record.earnedHints ?? {};
  const bound = record.boundChapters.includes(trailSlug);

  const pages: SpellPageProgress[] = trail.pages.map((page) => {
    const key = pageFoundKey(trailSlug, page.number);
    const found = foundSet.has(key);
    const selfFound = selfFoundSet.has(key);
    const wholeKind = slugOf(page.item);
    const carriedWhole = carriedCount(wholeKind) > 0;
    const mendNeeds = pageMendMaterials(page);
    const hasMendMaterials = mendNeeds.every(({ item, count }) => carriedCount(slugOf(item)) >= count);

    let status: PageProgressState;
    let canMend = false;
    let readable: boolean;

    if (carriedWhole) {
      status = 'ready';
      readable = true;
    } else if (page.state === 'torn' && page.halves !== undefined) {
      const hasA = carriedCount(slugOf(page.halves[0])) > 0;
      const hasB = carriedCount(slugOf(page.halves[1])) > 0;
      if (hasA && hasB) {
        status = 'torn_ready';
        canMend = hasMendMaterials;
      } else if (hasA || hasB) {
        status = 'half_only';
      } else {
        status = 'missing';
      }
      readable = found;
    } else if (page.state === 'faded' && page.fadedItem !== undefined) {
      const hasFaded = carriedCount(slugOf(page.fadedItem)) > 0;
      status = hasFaded ? 'faded' : 'missing';
      canMend = hasFaded && hasMendMaterials;
      readable = found && !hasFaded;
    } else if (page.state === 'sealed' && page.sealedItem !== undefined) {
      const hasSealed = carriedCount(slugOf(page.sealedItem)) > 0;
      const unsealed = unsealedSet.has(key);
      status = hasSealed ? 'sealed' : 'missing';
      readable = found && unsealed;
    } else {
      status = 'missing';
      readable = found;
    }

    const earnedHint = earnedHints[key] ?? null;
    return { page, status, found, selfFound, readable, earnedHint, carriedWhole, canMend };
  });

  const foundCount = pages.filter((entry) => entry.found).length;
  const selfFoundCount = pages.filter((entry) => entry.selfFound).length;
  const readyCount = pages.filter((entry) => entry.carriedWhole).length;
  const missingMaterials = trail.binding.materials.map(({ item, count }) => {
    const itemKind = slugOf(item);
    return { itemKind, needed: count, carried: carriedCount(itemKind) };
  }).filter((entry) => entry.carried < entry.needed);

  const canBind = readyCount === trail.pageCount && missingMaterials.length === 0;
  return {
    trailSlug,
    trail,
    pages,
    foundCount,
    selfFoundCount,
    readyCount,
    bound,
    missingMaterials,
    canBind,
  };
}
