import type { CharacterGrimoireRecord, ContentRegistry, ItemStack } from '@orchard/sim';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import {
  EMPTY_GRIMOIRE_RECORD,
  grimoireCatalogue,
  grimoireSpellPagesEnabled,
  groupedPocketPages,
  pageMendMaterials,
  spellTrailProgress,
} from '@orchard/sim/grimoire';
import { HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import type { OpenPouch } from './pouches.js';
import type { OverworldUiInventorySlot } from './overworld-ui.js';
import type { SpellBarEntry } from './spell-bar.js';
import type {
  UiGrimoireChapter,
  UiGrimoirePageEntry,
  UiGrimoirePocketTrail,
  UiGrimoireSelection,
  UiGrimoireWindowModel,
} from './kit/components/grimoire-window.js';

const sentenceCase = (text: string): string => text.length === 0 ? text : `${text[0]!.toUpperCase()}${text.slice(1)}`;

function grimoireParts(openPouch: OpenPouch): {
  readonly chapterStart: number;
  readonly chapterCapacity: number;
  readonly pocketStart: number;
  readonly pocketCapacity: number;
} | null {
  const parts = openPouch.holds.parts;
  if (parts === undefined || parts.length === 0) return null;
  let offset = 0;
  let chapterStart = -1;
  let chapterCapacity = 0;
  let pocketStart = -1;
  let pocketCapacity = 0;
  for (const part of parts) {
    if (chapterStart < 0 && part.takes.includes('spell.chapter')) {
      chapterStart = offset;
      chapterCapacity = part.places;
    } else if (pocketStart < 0 && part.takes.includes('spell.page')) {
      pocketStart = offset;
      pocketCapacity = part.places;
    }
    offset += part.places;
  }
  if (chapterStart < 0) return null;
  return { chapterStart, chapterCapacity, pocketStart: Math.max(0, pocketStart), pocketCapacity };
}

/**
 * True when an opened pouch is a carried grimoire AND `balance:grimoire_spell_pages_enabled` is switched on.
 * With the switch off, carried grimoires stay ordinary two-part pouches so nothing looks or works differently.
 */
export function isCarriedGrimoirePouch(
  registry: ContentRegistry | undefined,
  openPouch: OpenPouch | null,
): openPouch is OpenPouch {
  if (registry === undefined || openPouch === null || openPouch.look !== undefined) return false;
  if (!grimoireSpellPagesEnabled(registry)) return false;
  return grimoireParts(openPouch) !== null;
}

/** First open `backpack` or `hotbar` slot for taking chapters or pages out of a grimoire. */
export function firstOpenPlayerSlot(
  inventory: readonly OverworldUiInventorySlot[],
  backpackCapacity: number,
  reserved: ReadonlySet<string> = new Set(),
): { readonly container: 'backpack' | 'hotbar'; readonly index: number } | null {
  const occupied = new Set(inventory.filter((s) => s.quantity > 0).map((s) => `${s.container}:${s.index}`));
  for (let i = 0; i < backpackCapacity; i += 1) {
    const key = `backpack:${i}`;
    if (!occupied.has(key) && !reserved.has(key)) return { container: 'backpack', index: i };
  }
  for (let i = 0; i < HOTBAR_SLOT_COUNT; i += 1) {
    const key = `hotbar:${i}`;
    if (!occupied.has(key) && !reserved.has(key)) return { container: 'hotbar', index: i };
  }
  return null;
}

/** First carried `spell.chapter` stack in backpack or hotbar that can be put into an empty grimoire chapter slot. */
export function findPuttableChapterSlot(
  registry: ContentRegistry,
  inventory: readonly OverworldUiInventorySlot[],
): { readonly container: 'backpack' | 'hotbar'; readonly index: number; readonly itemKind: string; readonly name: string } | null {
  for (const container of ['backpack', 'hotbar'] as const) {
    const rows = inventory
      .filter((s) => s.container === container && s.quantity > 0)
      .sort((a, b) => a.index - b.index);
    for (const row of rows) {
      const def = registry.items.get(`item:${row.itemKind}`);
      if (def?.tags.includes('spell.chapter')) {
        return { container, index: row.index, itemKind: row.itemKind, name: def.displayName };
      }
    }
  }
  return null;
}

/** Pairs carried `spell.page` stacks in backpack/hotbar with matching or empty pocket slots in the open grimoire. */
export function findPuttablePageMoves(
  registry: ContentRegistry,
  inventory: readonly OverworldUiInventorySlot[],
  openPouch: OpenPouch,
): readonly { readonly fromContainer: 'backpack' | 'hotbar'; readonly fromIndex: number; readonly toIndex: number; readonly quantity: number }[] {
  const layout = grimoireParts(openPouch);
  if (layout === null || layout.pocketCapacity <= 0) return [];
  const pocketBySlot = new Map<number, { itemKind: string; quantity: number }>();
  for (const cell of openPouch.cells) {
    if (cell.index >= layout.pocketStart && cell.index < layout.pocketStart + layout.pocketCapacity && cell.quantity > 0) {
      pocketBySlot.set(cell.index, { itemKind: cell.itemKind, quantity: cell.quantity });
    }
  }
  const moves: { fromContainer: 'backpack' | 'hotbar'; fromIndex: number; toIndex: number; quantity: number }[] = [];
  for (const container of ['backpack', 'hotbar'] as const) {
    const rows = inventory
      .filter((s) => s.container === container && s.quantity > 0)
      .sort((a, b) => a.index - b.index);
    for (const row of rows) {
      const def = registry.items.get(`item:${row.itemKind}`);
      if (!def?.tags.includes('spell.page')) continue;
      const maxStack = Math.max(1, def.maxStack);
      let toIndex = -1;
      for (let i = layout.pocketStart; i < layout.pocketStart + layout.pocketCapacity; i += 1) {
        const existing = pocketBySlot.get(i);
        if (existing !== undefined && existing.itemKind === row.itemKind && existing.quantity < maxStack) {
          toIndex = i;
          existing.quantity = Math.min(maxStack, existing.quantity + row.quantity);
          break;
        }
      }
      if (toIndex < 0) {
        for (let i = layout.pocketStart; i < layout.pocketStart + layout.pocketCapacity; i += 1) {
          if (!pocketBySlot.has(i)) {
            toIndex = i;
            pocketBySlot.set(i, { itemKind: row.itemKind, quantity: row.quantity });
            break;
          }
        }
      }
      if (toIndex >= 0) {
        moves.push({ fromContainer: container, fromIndex: row.index, toIndex, quantity: row.quantity });
      }
    }
  }
  return moves;
}

/** Pocket slot indices currently holding loose pages belonging to `trailSlug`. */
export function trailPocketSlotIndices(
  registry: ContentRegistry,
  openPouch: OpenPouch,
  trailSlug: string,
): readonly { readonly index: number; readonly quantity: number }[] {
  const layout = grimoireParts(openPouch);
  if (layout === null || layout.pocketCapacity <= 0) return [];
  const catalogue = grimoireCatalogue(registry);
  const out: { index: number; quantity: number }[] = [];
  for (const cell of openPouch.cells) {
    if (cell.index < layout.pocketStart || cell.index >= layout.pocketStart + layout.pocketCapacity || cell.quantity <= 0) continue;
    const owner = catalogue.byPageItem.get(cell.itemKind);
    if (owner?.trailSlug === trailSlug) out.push({ index: cell.index, quantity: cell.quantity });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** First free hotbar slot (no carried item and no spell already placed there). */
export function firstFreeHotbarSpellSlot(
  inventory: readonly OverworldUiInventorySlot[],
  spells: readonly SpellBarEntry[],
): number | null {
  const used = new Set<number>();
  for (const row of inventory) if (row.container === 'hotbar' && row.quantity > 0) used.add(row.index);
  for (const spell of spells) if (spell.slot >= 0 && spell.slot < HOTBAR_SLOT_COUNT) used.add(spell.slot);
  for (let i = 0; i < HOTBAR_SLOT_COUNT; i += 1) if (!used.has(i)) return i;
  return null;
}

/** Builds the live `UiGrimoireWindowModel` for an open carried grimoire pouch. */
export function buildGrimoireWindowModel(params: {
  readonly registry: ContentRegistry;
  readonly openPouch: OpenPouch;
  readonly inventory: readonly OverworldUiInventorySlot[];
  readonly grimoire: CharacterGrimoireRecord | null | undefined;
  readonly spells: readonly SpellBarEntry[];
  readonly resting: boolean;
  readonly selection: UiGrimoireSelection | null;
  readonly phoneView?: 'index' | 'detail';
}): UiGrimoireWindowModel | null {
  const { registry, openPouch, inventory, spells, resting } = params;
  const layout = grimoireParts(openPouch);
  if (layout === null) return null;
  const record = params.grimoire ?? EMPTY_GRIMOIRE_RECORD;
  const catalogue = grimoireCatalogue(registry);
  const boundSet = new Set(record.boundChapters);
  const onBar = new Set(spells.filter((s) => s.slot >= 0).map((s) => s.spell));

  const nameOf = (itemKind: string): string => registry.items.get(`item:${itemKind}`)?.displayName ?? itemKind;

  // 1. Chapters lying in the book's chapter slots.
  const chapters: UiGrimoireChapter[] = [];
  for (const cell of openPouch.cells) {
    if (cell.index < layout.chapterStart || cell.index >= layout.chapterStart + layout.chapterCapacity || cell.quantity <= 0) continue;
    const entry = catalogue.byChapterItem.get(cell.itemKind);
    const spell = entry ? registry.spells.get(entry.trail.spell) : undefined;
    const spellSlug = entry ? entry.trail.spell.slice('spell:'.length) : cell.itemKind;
    const trailSlug = entry?.trailSlug ?? spellSlug;
    const road = sentenceCase(spell?.road ?? 'fire');
    chapters.push({
      slotIndex: cell.index - layout.chapterStart,
      trailSlug,
      spellSlug,
      spellName: spell?.name ?? nameOf(cell.itemKind),
      road,
      rank: 'plain',
      chapterItem: { itemKind: cell.itemKind, quantity: cell.quantity },
      boundByYou: entry !== undefined && boundSet.has(entry.trailSlug),
      description: spell?.target.prompt
        ? `${spell.name}: ${spell.target.prompt}.`
        : `${nameOf(cell.itemKind)} — works while this grimoire is carried.`,
      mana: spell ? Math.round(spell.price.manaCenti / 100) : 0,
      cooldownSeconds: spell ? spell.cooldownTicks / AUTHORITY_HZ : 0,
      rangeTiles: spell?.target.range ? Math.round(spell.target.range / 16) : 0,
      minLevel: entry?.trail.minLevel ?? 0,
      onSpellBar: onBar.has(spellSlug),
    });
  }
  chapters.sort((a, b) => a.slotIndex - b.slotIndex);

  // 2. Pocket loose pages grouped per spell (all pages of one spell appear as ONE place with a count).
  const pocketCells = openPouch.cells.filter(
    (c) => c.index >= layout.pocketStart && c.index < layout.pocketStart + layout.pocketCapacity && c.quantity > 0,
  );
  const grouped = groupedPocketPages(registry, openPouch.holds, openPouch.cells);
  const groupedByTrail = new Map(grouped.map((g) => [g.trailSlug, g] as const));

  // Count carried items across bag + pocket so trail progress accurately reflects held pages.
  const carriedCounts = new Map<string, number>();
  for (const cell of [...inventory, ...openPouch.cells]) {
    if (cell.quantity <= 0) continue;
    carriedCounts.set(cell.itemKind, (carriedCounts.get(cell.itemKind) ?? 0) + cell.quantity);
  }
  const countOf = (itemKind: string) => carriedCounts.get(itemKind) ?? 0;

  // Include every trail that has loose pages in the pocket OR is currently selected in trail view.
  const trailSlugs = new Set<string>(grouped.map((g) => g.trailSlug));
  if (params.selection?.kind === 'trail' && catalogue.trails.has(params.selection.trailSlug)) {
    trailSlugs.add(params.selection.trailSlug);
  }

  const pocketTrails: UiGrimoirePocketTrail[] = [];
  for (const trailSlug of trailSlugs) {
    const trail = catalogue.trails.get(trailSlug);
    if (trail === undefined) continue;
    const progress = spellTrailProgress(trail, record, countOf);
    const spell = registry.spells.get(trail.spell);
    const road = sentenceCase(spell?.road ?? 'fire');
    const group = groupedByTrail.get(trailSlug);
    const carriedCount = group?.totalItems ?? 0;
    const firstSlotCell = group?.pageSlots[0] === undefined
      ? undefined
      : pocketCells.find((c) => c.index === group.pageSlots[0]);
    const iconItem: ItemStack = {
      itemKind: firstSlotCell?.itemKind ?? trail.pages[0]!.item.slice('item:'.length),
      quantity: Math.max(1, carriedCount),
    };
    const pages: UiGrimoirePageEntry[] = progress.pages.map((p) => {
      const status = p.status === 'ready'
        ? 'read'
        : p.status === 'faded'
          ? 'faded'
          : p.status === 'sealed'
            ? 'sealed'
            : p.status === 'half_only' || p.status === 'torn_ready'
              ? 'half'
              : 'missing';
      const itemKind = p.status === 'ready'
        ? p.page.item.slice('item:'.length)
        : p.status === 'faded' && p.page.fadedItem !== undefined
          ? p.page.fadedItem.slice('item:'.length)
          : p.status === 'sealed' && p.page.sealedItem !== undefined
            ? p.page.sealedItem.slice('item:'.length)
            : (p.status === 'half_only' || p.status === 'torn_ready') && p.page.halves !== undefined
              ? p.page.halves[0].slice('item:'.length)
              : null;
      const mendMat = pageMendMaterials(p.page)[0];
      const clue = p.status === 'sealed'
        ? p.page.seal?.kind === 'road'
          ? `Sealed with ${p.page.seal.road} wax. Cast a spell of that road nearby.`
          : p.page.seal?.kind === 'flame'
            ? 'Sealed with flame wax. Hold close to a lamp or fire.'
            : 'Sealed with moon wax. Open under the night sky.'
        : p.status === 'faded'
          ? `Faded page: restore with ${mendMat ? `${mendMat.count} ${nameOf(mendMat.item.slice('item:'.length))}` : '1 Ink'} at a Bookbinder\u2019s Bench.`
          : p.status === 'half_only'
            ? 'One half of a torn page: find the other half, then join at a Bookbinder\u2019s Bench.'
            : p.status === 'torn_ready'
              ? `Both torn halves carried: join with ${mendMat ? `${mendMat.count} ${nameOf(mendMat.item.slice('item:'.length))}` : '1 Glue'} at a Bookbinder\u2019s Bench.`
              : null;
      return {
        number: p.page.number,
        status,
        item: itemKind === null ? null : { itemKind, quantity: 1 },
        hint: p.earnedHint,
        clue,
      };
    });
    pocketTrails.push({
      trailSlug,
      spellName: spell?.name ?? sentenceCase(trailSlug.replaceAll('_', ' ')),
      road,
      iconItem,
      foundCount: progress.foundCount,
      totalPages: trail.pageCount,
      carriedCount,
      following: record.followedTrail === trailSlug,
      pages,
    });
  }

  const puttableChapter = findPuttableChapterSlot(registry, inventory);
  const puttableMoves = findPuttablePageMoves(registry, inventory, openPouch);
  const puttablePagesCount = puttableMoves.reduce((sum, move) => sum + move.quantity, 0);

  return {
    id: `grimoire.${openPouch.key}`,
    bookName: openPouch.title,
    chapterCapacity: layout.chapterCapacity,
    pocketCapacity: layout.pocketCapacity,
    pocketUsed: pocketCells.length,
    resting,
    chapters,
    pocketTrails,
    selection: params.selection,
    ...(params.phoneView === undefined ? {} : { phoneView: params.phoneView }),
    puttableChapterName: puttableChapter?.name ?? null,
    puttablePagesCount,
  };
}
