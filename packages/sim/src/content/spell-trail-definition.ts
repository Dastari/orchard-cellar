import type { ItemContentDefinition, ItemDefinitionId, ItemQuantity } from './definitions.js';
import type { EnemyContentDefinition, EnemyDefinitionId } from './outdoor-encounter-definition.js';
import { ContentParseError } from './parse-contract.js';
import type { SpellContentDefinition, SpellDefinitionId } from './spell-definition.js';

/**
 * Spell page trails as content (wiki: Roadmap/Grimoire and Spell Pages).
 *
 * Public `spell_trail` rows hold ONLY what a player may know from the start: the spell,
 * chapter and page items, page count, page states/seals, mending/binding materials & times,
 * and minimum Magic level.
 *
 * Places, enemy drops, margin hints, and `minSelfFound` live ONLY in `SpellTrailSecretDefinition`
 * inside a private world table (edited under Studio scope `world_rules`, never exported to public
 * packs or client caches).
 */
export type SpellTrailDefinitionId = `spell_trail:${string}`;

/** How a loose page turns up in the world before mending or unsealing. */
export const SPELL_PAGE_STATES = ['whole', 'torn', 'faded', 'sealed'] as const;
export type SpellPageState = typeof SPELL_PAGE_STATES[number];

/** What opens a wax-sealed page. */
export const SPELL_PAGE_SEAL_KINDS = ['road', 'flame', 'moon'] as const;
export type SpellPageSealKind = typeof SPELL_PAGE_SEAL_KINDS[number];

/** Where a page (or half-page) can be discovered in the world (stored ONLY in private world tables). */
export const SPELL_PAGE_SPOT_KINDS = ['world_tile', 'surface', 'dig', 'enemy_drop'] as const;
export type SpellPageSpotKind = typeof SPELL_PAGE_SPOT_KINDS[number];

/** Optional weather or night condition for finding a spot (stored ONLY in private world tables). */
export const SPELL_PAGE_SPOT_REQUIRES = ['moon', 'rain'] as const;
export type SpellPageSpotRequires = typeof SPELL_PAGE_SPOT_REQUIRES[number];

/** Number of pages in a found-spell trail (3 uncommon, 6 rare, 12 legendary). */
export const SPELL_PAGE_COUNTS = [3, 6, 12] as const;
export type SpellPageCount = typeof SPELL_PAGE_COUNTS[number];

/** What opens a sealed page's wax seal. */
export interface SpellPageSeal {
  /** Seal kind: a spell of a named road (including a friend's), a flame/lamp, or open-sky night moon. */
  readonly kind: SpellPageSealKind;
  /** Magic road name (fire, storm, rain, light, ways, dark), required when `kind` is `road`. */
  readonly road?: string;
}

/** One page in a public spell trail definition (no places, drops, or unearned hints). */
export interface SpellPageDefinition {
  /** 1-based page number within the trail (1..pageCount). */
  readonly number: number;
  /** Whole readable page item (carries tag `spell.page`). */
  readonly item: ItemDefinitionId;
  /** Condition in which this page is discovered. */
  readonly state: SpellPageState;
  /** Two distinct half-page items (tag `spell.page`) joined at the bench when `state` is `torn`. */
  readonly halves?: readonly [ItemDefinitionId, ItemDefinitionId];
  /** Faded page item (tag `spell.page`) restored with ink at the bench when `state` is `faded`. */
  readonly fadedItem?: ItemDefinitionId;
  /** Sealed page item (tag `spell.page`) opened by its wax seal when `state` is `sealed`. */
  readonly sealedItem?: ItemDefinitionId;
  /** Seal condition, required when `state` is `sealed`. */
  readonly seal?: SpellPageSeal;
  /** Optional custom mending materials (defaults to 1 glue for torn, 1 ink for faded). */
  readonly mendMaterials?: readonly ItemQuantity[];
  /** Authority ticks to mend this page at the Bookbinder's Bench (default 800 = 40 real seconds). */
  readonly mendTicks?: number;
}

/** Bookbinder's Bench materials and work time to bind all pages into a chapter. */
export interface SpellTrailBinding {
  /** Additional materials consumed beside the trail's pages. */
  readonly materials: readonly ItemQuantity[];
  /** Authority ticks required to bind the chapter (20 ticks = 1 real second; defaults by pageCount). */
  readonly ticks?: number;
}

export interface SpellTrailContentDefinition {
  readonly id: SpellTrailDefinitionId;
  readonly kind: 'spell_trail';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: SpellTrailDefinitionId;
  /** The spell unlocked while this chapter is carried in a grimoire. */
  readonly spell: SpellDefinitionId;
  /** The bound chapter item produced at the Bookbinder's Bench (tag `spell.chapter`). */
  readonly chapter: ItemDefinitionId;
  /** Total pages required to bind this chapter (3 uncommon, 6 rare, 12 legendary). */
  readonly pageCount: SpellPageCount;
  /** Minimum Magic level required to cast from a grimoire (defaults to spell.learn.level ?? 0). */
  readonly minLevel?: number;
  /** Ordered public definitions for pages 1..pageCount. */
  readonly pages: readonly SpellPageDefinition[];
  /** Bookbinder's Bench binding requirements for this chapter. */
  readonly binding: SpellTrailBinding;
}

/** Private margin hint earned only when the character finds and can read that page. */
export interface SpellPageHintEntry {
  /** 1-based page number within the trail (1..pageCount). */
  readonly number: number;
  /** Margin hint text shown after this page becomes readable. */
  readonly hint: string;
}

/** One private world-authoritative place or enemy drop awarding a loose page (or torn half). */
export interface SpellPageSpot {
  /** Stable identifier within this trail, saved per character so each hero finds it once. */
  readonly id: string;
  /** 1-based page number within the trail (1..pageCount) this spot belongs to. */
  readonly pageNumber: number;
  /** Discovery method: standing world tile, shelf/surface, dig spot, or enemy defeat. */
  readonly kind: SpellPageSpotKind;
  /** Loose page item (whole, faded, sealed, or half) awarded at this spot. */
  readonly item: ItemDefinitionId;
  /** Space id containing the spot (for world_tile, surface, dig). */
  readonly spaceId?: number;
  /** Tile X coordinate (for world_tile, surface, dig). */
  readonly tileX?: number;
  /** Tile Y coordinate (for world_tile, surface, dig). */
  readonly tileY?: number;
  /** Pickup reach in tiles (defaults to 2). */
  readonly reachTiles?: number;
  /** Enemy definition id whose defeat awards this spot (for enemy_drop). */
  readonly enemy?: EnemyDefinitionId;
  /** Optional world condition required when taking the page (`moon` or `rain`). */
  readonly requires?: SpellPageSpotRequires;
}

/** Private server-only authoring data for a `spell_trail`, never published to public content tables. */
export interface SpellTrailSecretDefinition {
  readonly trailId: SpellTrailDefinitionId;
  /** Minimum pages the binder must have found themselves (e.g. 2 for a 12-page spell). */
  readonly minSelfFound?: number;
  /** Margin hints by page number, delivered to a player only once earned. */
  readonly pageHints: readonly SpellPageHintEntry[];
  /** World places and enemy drops awarding pages of this trail. */
  readonly spots: readonly SpellPageSpot[];
}

function fail(path: string, message: string): never {
  throw new ContentParseError('invalid_type', path, message);
}
function record(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail(path, 'expected object');
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) return fail(`${path}.${unknown}`, 'unknown field');
  return value as Record<string, unknown>;
}
function list<T>(value: unknown, path: string, parse: (entry: unknown, path: string) => T): readonly T[] {
  if (!Array.isArray(value)) return fail(path, 'expected array');
  return value.map((entry, index) => parse(entry, `${path}[${index}]`));
}
function text(value: unknown, path: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fail(path, 'expected non-empty string');
}
function word(value: unknown, path: string): string {
  const parsed = text(value, path);
  return /^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(parsed) ? parsed : fail(path, 'expected lower_case words');
}
function integer(value: unknown, path: string, minimum: number, maximum = 10_000_000): number {
  return Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum
    ? value as number : fail(path, `expected integer from ${minimum} to ${maximum}`);
}
function choice<T extends string | number>(value: unknown, path: string, choices: readonly T[]): T {
  return choices.includes(value as T) ? value as T : fail(path, `expected one of ${choices.join(', ')}`);
}
function prefixedId<P extends string>(value: unknown, path: string, prefix: P): `${P}:${string}` {
  const id = text(value, path);
  if (!id.startsWith(`${prefix}:`)) return fail(path, `expected ${prefix}: id`);
  word(id.slice(prefix.length + 1), path);
  return id as `${P}:${string}`;
}
function optional<K extends string, T>(
  source: Record<string, unknown>, key: K, path: string, parse: (value: unknown, path: string) => T,
): { readonly [P in K]?: T } {
  return source[key] === undefined ? {} : { [key]: parse(source[key], `${path}.${key}`) } as { [P in K]: T };
}
function parseItemQuantity(value: unknown, path: string): ItemQuantity {
  const source = record(value, path, ['item', 'count']);
  return { item: prefixedId(source.item, `${path}.item`, 'item'), count: integer(source.count, `${path}.count`, 1, 1_000) };
}

function parseSeal(value: unknown, path: string): SpellPageSeal {
  const source = record(value, path, ['kind', 'road']);
  const kind = choice(source.kind, `${path}.kind`, SPELL_PAGE_SEAL_KINDS);
  if (kind === 'road' && source.road === undefined) return fail(`${path}.road`, 'a road seal names its road');
  if (kind !== 'road' && source.road !== undefined) return fail(`${path}.road`, `a ${kind} seal has no road`);
  return { kind, ...optional(source, 'road', path, word) };
}

function parsePage(value: unknown, path: string, pageCount: number): SpellPageDefinition {
  const source = record(value, path, [
    'number', 'item', 'state', 'halves', 'fadedItem', 'sealedItem', 'seal', 'mendMaterials', 'mendTicks',
  ]);
  const state = choice(source.state, `${path}.state`, SPELL_PAGE_STATES);
  let halves: readonly [ItemDefinitionId, ItemDefinitionId] | undefined;
  if (source.halves !== undefined) {
    if (!Array.isArray(source.halves) || source.halves.length !== 2) {
      return fail(`${path}.halves`, 'expected exactly two half-page items');
    }
    const first = prefixedId(source.halves[0], `${path}.halves[0]`, 'item');
    const second = prefixedId(source.halves[1], `${path}.halves[1]`, 'item');
    if (first === second) return fail(`${path}.halves`, 'torn halves must be two distinct items');
    halves = [first, second];
  }
  const fadedItem = source.fadedItem === undefined ? undefined : prefixedId(source.fadedItem, `${path}.fadedItem`, 'item');
  const sealedItem = source.sealedItem === undefined ? undefined : prefixedId(source.sealedItem, `${path}.sealedItem`, 'item');
  const seal = source.seal === undefined ? undefined : parseSeal(source.seal, `${path}.seal`);
  if (state === 'torn') {
    if (halves === undefined) return fail(`${path}.halves`, 'a torn page needs two halves');
    if (fadedItem !== undefined || sealedItem !== undefined || seal !== undefined) {
      return fail(path, 'a torn page cannot set faded or sealed fields');
    }
  } else if (state === 'faded') {
    if (fadedItem === undefined) return fail(`${path}.fadedItem`, 'a faded page needs fadedItem');
    if (halves !== undefined || sealedItem !== undefined || seal !== undefined) {
      return fail(path, 'a faded page cannot set torn or sealed fields');
    }
  } else if (state === 'sealed') {
    if (sealedItem === undefined) return fail(`${path}.sealedItem`, 'a sealed page needs sealedItem');
    if (seal === undefined) return fail(`${path}.seal`, 'a sealed page needs seal');
    if (halves !== undefined || fadedItem !== undefined) {
      return fail(path, 'a sealed page cannot set torn or faded fields');
    }
  } else if (halves !== undefined || fadedItem !== undefined || sealedItem !== undefined || seal !== undefined) {
    return fail(path, 'a whole page cannot set torn, faded or sealed fields');
  }
  if (state !== 'torn' && state !== 'faded' && (source.mendMaterials !== undefined || source.mendTicks !== undefined)) {
    return fail(path, 'only torn and faded pages can be mended');
  }
  const pageItem = prefixedId(source.item, `${path}.item`, 'item');
  if (halves?.includes(pageItem)) return fail(`${path}.halves`, 'torn halves must differ from the mended page item');
  if (fadedItem === pageItem) return fail(`${path}.fadedItem`, 'fadedItem must differ from the mended page item');
  if (sealedItem === pageItem) return fail(`${path}.sealedItem`, 'sealedItem must differ from the unsealed page item');
  return {
    number: integer(source.number, `${path}.number`, 1, pageCount),
    item: pageItem,
    state,
    ...(halves === undefined ? {} : { halves }),
    ...(fadedItem === undefined ? {} : { fadedItem }),
    ...(sealedItem === undefined ? {} : { sealedItem }),
    ...(seal === undefined ? {} : { seal }),
    ...optional(source, 'mendMaterials', path, (v, p) => {
      const items = list(v, p, parseItemQuantity);
      if (items.length === 0) return fail(p, 'expected at least one mending material');
      return items;
    }),
    ...optional(source, 'mendTicks', path, (v, p) => integer(v, p, 1, 1_000_000)),
  };
}

/** Reads one public `spell_trail` row. `parseContentDefinition` checked id, kind and schemaVersion before. */
export function parseSpellTrailFields(
  source: Record<string, unknown>,
): Omit<SpellTrailContentDefinition, 'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  record(source, '$', [
    'id', 'kind', 'schemaVersion', 'retired', 'replacement',
    'spell', 'chapter', 'pageCount', 'minLevel', 'pages', 'binding',
  ]);
  const pageCount = choice(source.pageCount, '$.pageCount', SPELL_PAGE_COUNTS);
  const pages = list(source.pages, '$.pages', (entry, path) => parsePage(entry, path, pageCount));
  if (pages.length !== pageCount) return fail('$.pages', `expected exactly ${pageCount} pages`);
  const seenNumbers = new Set<number>();
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index]!;
    if (seenNumbers.has(page.number)) return fail(`$.pages[${index}].number`, `duplicate page number ${page.number}`);
    seenNumbers.add(page.number);
  }
  const bindingSource = record(source.binding, '$.binding', ['materials', 'ticks']);
  const materials = list(bindingSource.materials, '$.binding.materials', parseItemQuantity);
  if (materials.length === 0) return fail('$.binding.materials', 'binding needs at least one material');
  const binding: SpellTrailBinding = {
    materials,
    ...optional(bindingSource, 'ticks', '$.binding', (v, p) => integer(v, p, 1, 1_000_000)),
  };
  return {
    spell: prefixedId(source.spell, '$.spell', 'spell'),
    chapter: prefixedId(source.chapter, '$.chapter', 'item'),
    pageCount,
    ...optional(source, 'minLevel', '$', (v, p) => integer(v, p, 0, 50)),
    pages,
    binding,
  };
}

function parseSpot(value: unknown, path: string): SpellPageSpot {
  const source = record(value, path, [
    'id', 'pageNumber', 'kind', 'item', 'spaceId', 'tileX', 'tileY', 'reachTiles', 'enemy', 'requires',
  ]);
  const kind = choice(source.kind, `${path}.kind`, SPELL_PAGE_SPOT_KINDS);
  const spot: SpellPageSpot = {
    id: word(source.id, `${path}.id`),
    pageNumber: integer(source.pageNumber, `${path}.pageNumber`, 1, 12),
    kind,
    item: prefixedId(source.item, `${path}.item`, 'item'),
    ...optional(source, 'spaceId', path, (v, p) => integer(v, p, 0, 65_535)),
    ...optional(source, 'tileX', path, (v, p) => integer(v, p, -32_768, 32_767)),
    ...optional(source, 'tileY', path, (v, p) => integer(v, p, -32_768, 32_767)),
    ...optional(source, 'reachTiles', path, (v, p) => integer(v, p, 1, 16)),
    ...optional(source, 'enemy', path, (v, p) => prefixedId(v, p, 'enemy')),
    ...optional(source, 'requires', path, (v, p) => choice(v, p, SPELL_PAGE_SPOT_REQUIRES)),
  };
  if (kind === 'enemy_drop') {
    if (spot.enemy === undefined) return fail(`${path}.enemy`, 'enemy_drop spot requires an enemy');
    if (spot.spaceId !== undefined || spot.tileX !== undefined || spot.tileY !== undefined) {
      return fail(path, 'enemy_drop spot must not set tile coordinates');
    }
  } else {
    if (spot.enemy !== undefined) return fail(`${path}.enemy`, `${kind} spot must not set enemy`);
    if (spot.spaceId === undefined || spot.tileX === undefined || spot.tileY === undefined) {
      return fail(path, `${kind} spot requires spaceId, tileX and tileY`);
    }
  }
  return spot;
}

function parseHintEntry(value: unknown, path: string): SpellPageHintEntry {
  const source = record(value, path, ['number', 'hint']);
  return {
    number: integer(source.number, `${path}.number`, 1, 12),
    hint: text(source.hint, `${path}.hint`),
  };
}

/** Parses one private `SpellTrailSecretDefinition` (spots, hints, minSelfFound). */
export function parseSpellTrailSecret(value: unknown): SpellTrailSecretDefinition {
  const source = record(value, '$', ['trailId', 'minSelfFound', 'pageHints', 'spots']);
  const trailId = prefixedId(source.trailId, '$.trailId', 'spell_trail');
  const pageHints = list(source.pageHints ?? [], '$.pageHints', parseHintEntry);
  const seenHints = new Set<number>();
  for (let i = 0; i < pageHints.length; i += 1) {
    const entry = pageHints[i]!;
    if (seenHints.has(entry.number)) return fail(`$.pageHints[${i}].number`, `duplicate hint for page ${entry.number}`);
    seenHints.add(entry.number);
  }
  const spots = list(source.spots ?? [], '$.spots', parseSpot);
  const seenSpots = new Set<string>();
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i]!;
    if (seenSpots.has(spot.id)) return fail(`$.spots[${i}].id`, `duplicate spot id ${spot.id}`);
    seenSpots.add(spot.id);
  }
  return {
    trailId,
    ...optional(source, 'minSelfFound', '$', (v, p) => integer(v, p, 0, 12)),
    pageHints,
    spots,
  };
}

export interface SpellTrailDefinitionIssue {
  readonly id: SpellTrailDefinitionId;
  readonly path: string;
  readonly message: string;
}

/** Cross-definition checks on public `spell_trail` rows: spells, chapter and page items, tags, uniqueness, materials. */
export function spellTrailDefinitionIssues(
  trails: readonly SpellTrailContentDefinition[],
  refs: {
    readonly spells: ReadonlyMap<string, SpellContentDefinition>;
    readonly items: ReadonlyMap<string, ItemContentDefinition>;
  },
): readonly SpellTrailDefinitionIssue[] {
  const issues: SpellTrailDefinitionIssue[] = [];
  const active = trails.filter((trail) => trail.retired !== true);
  const add = (trail: SpellTrailContentDefinition, path: string, message: string) => {
    issues.push({ id: trail.id, path, message });
  };
  const spellsClaimed = new Map<string, SpellTrailDefinitionId>();
  const chaptersClaimed = new Map<string, SpellTrailDefinitionId>();
  const pageItemsClaimed = new Map<string, SpellTrailDefinitionId>();

  const checkItem = (
    trail: SpellTrailContentDefinition, itemId: ItemDefinitionId, path: string, requiredTag?: string,
  ): ItemContentDefinition | null => {
    const item = refs.items.get(itemId);
    if (item === undefined) { add(trail, path, `unknown item ${itemId}`); return null; }
    if (item.retired === true) { add(trail, path, `item ${itemId} is retired`); return null; }
    if (requiredTag !== undefined && !item.tags.includes(requiredTag)) {
      add(trail, path, `item ${itemId} must carry tag ${requiredTag}`);
    }
    return item;
  };

  for (const trail of active) {
    const spell = refs.spells.get(trail.spell);
    if (spell === undefined) add(trail, 'spell', `unknown spell ${trail.spell}`);
    else if (spell.retired === true) add(trail, 'spell', `spell ${trail.spell} is retired`);
    const otherSpell = spellsClaimed.get(trail.spell);
    if (otherSpell !== undefined) add(trail, 'spell', `${otherSpell} already defines the trail for ${trail.spell}`);
    else spellsClaimed.set(trail.spell, trail.id);

    const chapter = checkItem(trail, trail.chapter, 'chapter', 'spell.chapter');
    if (chapter !== null && chapter.maxStack !== 1) add(trail, 'chapter', `chapter ${trail.chapter} must have maxStack 1`);
    const otherChapter = chaptersClaimed.get(trail.chapter);
    if (otherChapter !== undefined) add(trail, 'chapter', `${otherChapter} already uses chapter ${trail.chapter}`);
    else chaptersClaimed.set(trail.chapter, trail.id);

    const claimPageItem = (itemId: ItemDefinitionId, path: string) => {
      checkItem(trail, itemId, path, 'spell.page');
      const other = pageItemsClaimed.get(itemId);
      if (other !== undefined) add(trail, path, `page item ${itemId} is already used by ${other}`);
      else pageItemsClaimed.set(itemId, trail.id);
    };

    trail.pages.forEach((page, index) => {
      const p = `pages[${index}]`;
      claimPageItem(page.item, `${p}.item`);
      if (page.halves !== undefined) {
        claimPageItem(page.halves[0], `${p}.halves[0]`);
        claimPageItem(page.halves[1], `${p}.halves[1]`);
      }
      if (page.fadedItem !== undefined) claimPageItem(page.fadedItem, `${p}.fadedItem`);
      if (page.sealedItem !== undefined) claimPageItem(page.sealedItem, `${p}.sealedItem`);
      page.mendMaterials?.forEach(({ item }, mIndex) => checkItem(trail, item, `${p}.mendMaterials[${mIndex}].item`));
    });

    trail.binding.materials.forEach(({ item }, index) => checkItem(trail, item, `binding.materials[${index}].item`));
  }
  return issues;
}

/** Validates private `SpellTrailSecretDefinition` against its public `spell_trail` and enemy catalog. */
export function spellTrailSecretIssues(
  secret: SpellTrailSecretDefinition,
  trail: SpellTrailContentDefinition,
  refs: { readonly enemies: ReadonlyMap<string, EnemyContentDefinition> },
): readonly SpellTrailDefinitionIssue[] {
  const issues: SpellTrailDefinitionIssue[] = [];
  const add = (path: string, message: string) => issues.push({ id: secret.trailId, path, message });
  if (secret.trailId !== trail.id) add('trailId', `expected ${trail.id}`);
  if (secret.minSelfFound !== undefined && secret.minSelfFound > trail.pageCount) {
    add('minSelfFound', `minSelfFound (${secret.minSelfFound}) exceeds pageCount (${trail.pageCount})`);
  }
  const pageByNumber = new Map(trail.pages.map((page) => [page.number, page]));
  secret.pageHints.forEach((entry, index) => {
    if (!pageByNumber.has(entry.number)) {
      add(`pageHints[${index}].number`, `page ${entry.number} does not exist on ${trail.id}`);
    }
  });
  secret.spots.forEach((spot, index) => {
    const p = `spots[${index}]`;
    const page = pageByNumber.get(spot.pageNumber);
    if (page === undefined) {
      add(`${p}.pageNumber`, `page ${spot.pageNumber} does not exist on ${trail.id}`);
      return;
    }
    const allowedItems = new Set<ItemDefinitionId>(
      page.state === 'torn' ? page.halves!
        : page.state === 'faded' ? [page.fadedItem!]
          : page.state === 'sealed' ? [page.sealedItem!]
            : [page.item],
    );
    if (!allowedItems.has(spot.item)) {
      add(`${p}.item`, `spot item ${spot.item} does not match page ${page.number}'s ${page.state} discovery item`);
    }
    if (spot.enemy !== undefined) {
      const enemy = refs.enemies.get(spot.enemy);
      if (enemy === undefined) add(`${p}.enemy`, `unknown enemy ${spot.enemy}`);
      else if (enemy.retired === true) add(`${p}.enemy`, `enemy ${spot.enemy} is retired`);
    }
  });
  return issues;
}
