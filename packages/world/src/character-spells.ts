import { SenderError, table, t } from 'spacetimedb/server';
import {
  barOfSlot, barSlot, HOTBAR_SLOT_COUNT, isHotbarSlot, isSpellBarSlot, moveItemStacks, quickMoveItemStack, spellBook, type SlotRestriction, type Spell, type SpellBook,
} from '@orchard/sim';
import { playerContainerRows } from './container-cells.js';
import type { SpellBarServices, WorldReducerContext as Context } from './index.js';

/**
 * The spells a character knows and where each one stands on the hotbar or on one of the spell bars.
 *
 * One row per character and spell, so a spell has one place at most: like an item, it moves when it is dragged. A
 * second copy would show the same cooldown and only use up a slot. `slot` is a hotbar index, a place
 * on a spell bar (`isSpellBarSlot`), or -1 off the bars. A row with `learned: false` only keeps the cooldown of someone
 * who cast from a scroll.
 *
 * Items and spells share the hotbar cells:
 * - a cell that shows a spell accepts no item, so pickups, quick moves, sorting, crafting and drains pass it by;
 * - an item the player places on it by hand takes the cell, and the spell steps aside to the first free cell, or off
 *   the bar (it stays known). `settleSpellSlots` applies this after every hotbar write, so the two never overlap;
 * - a spell placed on an item swaps with it: the item goes to the spell's old cell, else to the first free cell of the
 *   hotbar or bag. With no room, nothing moves.
 * A spell bar holds spells only, so none of this touches it: a spell placed there only trades places with a spell.
 */
export const character_spell = table(
  {
    name: 'character_spell',
    indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }],
  },
  {
    id: t.string().primaryKey(),
    identity: t.identity(),
    spell: t.string(),
    learned: t.bool(),
    slot: t.i8(),
    readyTick: t.u64(),
    cooldownTicks: t.u32(),
    /** Casts left in the ingredient that was opened for this spell. */
    castsLeft: t.u16().default(0),
  },
);

export const OFF_BAR = -1;
type Db = Context['db'];
type Identity = Context['sender'];
type SpellDb = Pick<Db, 'character_spell'>;
type BarDb = Pick<Db, 'character_spell' | 'player_container_cell'>;
export type SpellRow = NonNullable<ReturnType<Db['character_spell']['id']['find']>>;

/** What a view may do too: views get a read-only database. */
type SpellReader = { readonly character_spell: { readonly by_identity: { filter(identity: Identity): Iterable<SpellRow> } } };

const rowId = (identity: Identity, spell: string) => `${identity.toHexString()}:${spell}`;

export function spellRow(db: SpellDb, identity: Identity, spell: Spell): SpellRow | null {
  return db.character_spell.id.find(rowId(identity, spell)) ?? null;
}

export function spellRows(db: SpellReader, identity: Identity): SpellRow[] {
  return [...db.character_spell.by_identity.filter(identity)];
}

/** The hotbar cells that show a spell, as cells no item may enter. `placedByHand` is the one cell the player is
 * placing an item on: that item may take it, and the spell steps aside. */
export function spellSlotRestrictions(
  db: SpellReader, identity: Identity, placedByHand?: number,
): Readonly<Record<number, SlotRestriction>> | undefined {
  const slots = spellRows(db, identity).filter(row => isHotbarSlot(row.slot) && row.slot !== placedByHand);
  return slots.length === 0 ? undefined : Object.fromEntries(slots.map(row => [row.slot, { acceptedKinds: [] }]));
}

function occupiedByItems(db: BarDb, identity: Identity): Set<number> {
  return new Set(playerContainerRows(db, identity, 'hotbar').filter(cell => cell.quantity > 0).map(cell => cell.index));
}

function firstFreeSlot(taken: ReadonlySet<number>, bar = 0): number {
  for (let index = 0; index < HOTBAR_SLOT_COUNT; index += 1) if (!taken.has(barSlot(bar, index))) return barSlot(bar, index);
  return OFF_BAR;
}

/** Moves every spell off a hotbar cell an item now holds. */
export function settleSpellSlots(db: BarDb, identity: Identity): void {
  const rows = spellRows(db, identity).filter(row => isHotbarSlot(row.slot));
  if (rows.length === 0) return;
  const items = occupiedByItems(db, identity);
  const taken = new Set([...items, ...rows.map(row => row.slot)]);
  for (const row of rows) {
    if (!items.has(row.slot)) continue;
    const slot = firstFreeSlot(taken);
    if (slot >= 0) taken.add(slot);
    db.character_spell.id.update({ ...row, slot });
  }
}

/** Learns each spell once and puts the new ones on free hotbar cells in order. A spell the character already knows
 * keeps its place, so taking one off the bar lasts. */
export function learnSpells(db: BarDb, identity: Identity, taught: readonly Spell[]): void {
  const known = spellRows(db, identity);
  const unknown = taught.filter(spell => !known.some(row => row.spell === spell && row.learned));
  if (unknown.length === 0) return;
  const taken = occupiedByItems(db, identity);
  for (const row of known) if (row.slot >= 0) taken.add(row.slot);
  for (const spell of unknown) {
    const slot = firstFreeSlot(taken);
    if (slot >= 0) taken.add(slot);
    const scrollRow = known.find(row => row.spell === spell);
    if (scrollRow) db.character_spell.id.update({ ...scrollRow, learned: true, slot });
    else db.character_spell.insert({
      id: rowId(identity, spell), identity, spell, learned: true, slot, readyTick: 0n, cooldownTicks: 0, castsLeft: 0,
    });
  }
}

// A lesson survives a reset even when a skill can also teach the same spell.
// Store the receipt on the character with the other permanent quest flags.
const lessonId = (identity: Identity, spell: Spell) => `${identity.toHexString()}:lesson:${spell}`;

export function learnQuestSpell(db: BarDb & Pick<Db, 'player_quest_flag'>, identity: Identity, spell: Spell): void {
  const id = lessonId(identity, spell);
  if (!db.player_quest_flag.id.find(id)) db.player_quest_flag.insert({ id, identity, flag: `lesson:${spell}` });
  learnSpells(db, identity, [spell]);
}

/** The first primer. `spell_book.learned` says that a character read it, also before spells had rows. */
export const FIRST_PRIMER = 'aether_primer';

/** Brings the known spells in line with what the character read and trained. A spell learned by a skill is known for as
 * long as the player has a rank in it; one from a primer stays. */
export function ensureLearnedSpells(
  db: BarDb & Pick<Db, 'spell_book' | 'player_quest_flag'>, identity: Identity, book: SpellBook, ranks: Readonly<Record<string, number>>,
): void {
  const trained = [...book.spells].filter(([, { learn }]) => learn.skill !== undefined && (ranks[learn.skill] ?? 0) > 0).map(([spell]) => spell);
  const read = db.spell_book.identity.find(identity)?.learned ? book.primers.get(FIRST_PRIMER) ?? [] : [];
  learnSpells(db, identity, [...read, ...trained]);
  for (const row of spellRows(db, identity)) {
    const learn = book.spells.get(row.spell)?.learn;
    if (row.learned && learn?.skill !== undefined && learn.primer === undefined && !trained.includes(row.spell)
      && !db.player_quest_flag?.id.find(lessonId(identity, row.spell))) {
      db.character_spell.id.update({ ...row, learned: false, slot: OFF_BAR });
    }
  }
}

export function startCooldown(db: SpellDb, identity: Identity, spell: Spell, tick: bigint, cooldownTicks: number): void {
  const row = spellRow(db, identity, spell);
  const cooldown = { readyTick: tick + BigInt(cooldownTicks), cooldownTicks };
  if (row) db.character_spell.id.update({ ...row, ...cooldown });
  else db.character_spell.insert({
    id: rowId(identity, spell), identity, spell, learned: false, slot: OFF_BAR, ...cooldown, castsLeft: 0,
  });
}

/** Notes how many casts the opened ingredient of a spell still holds. The row exists: the cooldown was just noted. */
export function keepCasts(db: SpellDb, identity: Identity, spell: Spell, castsLeft: number): void {
  const row = spellRow(db, identity, spell);
  if (row && row.castsLeft !== castsLeft) db.character_spell.id.update({ ...row, castsLeft });
}

/** Keeps a bound grimoire spell's bar place without writing `learned: true`: the spell works only while the book is
 * carried, and stays grey in its slot when the book lies elsewhere. */
export function ensureBoundSpellRow(db: BarDb, identity: Identity, spell: Spell): void {
  if (spellRow(db, identity, spell) !== null) return;
  const taken = occupiedByItems(db, identity);
  for (const row of spellRows(db, identity)) if (row.slot >= 0) taken.add(row.slot);
  const slot = firstFreeSlot(taken);
  db.character_spell.insert({
    id: rowId(identity, spell), identity, spell, learned: false, slot, readyTick: 0n, cooldownTicks: 0, castsLeft: 0,
  });
}

/** Puts a known spell on a hotbar cell or a place of a spell bar, or takes it off the bars with -1. */
export function placeSpell(ctx: Context, s: SpellBarServices, spell: string, slot: number): void {
  const identity = ctx.sender;
  const book = spellBook(s.contentRegistry(ctx));
  ensureLearnedSpells(ctx.db, identity, book, s.playerSkillRanks(ctx, identity));
  const existing = book.spells.has(spell) ? spellRow(ctx.db, identity, spell) : null;
  const bound = book.spells.has(spell) && s.hasBoundSpell?.(ctx, identity, spell) === true;
  if (!existing?.learned && !bound) throw new SenderError('spell_not_learned');
  const row = existing ?? ctx.db.character_spell.insert({
    id: rowId(identity, spell), identity, spell, learned: false, slot: OFF_BAR, readyTick: 0n, cooldownTicks: 0, castsLeft: 0,
  });
  if (slot !== OFF_BAR && !isHotbarSlot(slot) && !isSpellBarSlot(slot)) throw new SenderError('index_out_of_capacity');
  if (row.slot === slot) return;
  if (slot === OFF_BAR) {
    ctx.db.character_spell.id.update({ ...row, slot });
    return;
  }
  const other = spellRows(ctx.db, identity).find(candidate => candidate.slot === slot);
  if (other) {
    // Two spells trade places. One that comes from off the bar sends the other to a free cell of the same
    // bar, or off the bars.
    const taken = occupiedByItems(ctx.db, identity);
    for (const candidate of spellRows(ctx.db, identity)) if (candidate.slot >= 0) taken.add(candidate.slot);
    ctx.db.character_spell.id.update({ ...other, slot: row.slot >= 0 ? row.slot : firstFreeSlot(taken, barOfSlot(slot) ?? 0) });
    ctx.db.character_spell.id.update({ ...row, slot });
    return;
  }
  if (isSpellBarSlot(slot)) {
    ctx.db.character_spell.id.update({ ...row, slot });
    return;
  }
  // The spell leaves its old cell first, so that cell is free for the item it swaps with.
  ctx.db.character_spell.id.update({ ...row, slot: OFF_BAR });
  const inventory = s.loadPlayerInventory(ctx, identity);
  if (inventory.containers.hotbar.slots[slot]) {
    const content = s.activeItemContainerContent(ctx);
    const after = isHotbarSlot(row.slot)
      ? swapCells(inventory.containers, slot, row.slot, content)
      : makeRoom(inventory.containers, slot, content);
    if (!after) throw new SenderError('no_room_for_item');
    s.writePlayerInventory(ctx, inventory, inventory.containers, after);
    s.updateEquippedForIdentity(ctx, identity, after);
  }
  ctx.db.character_spell.id.update({ ...row, slot });
}

type Containers = Parameters<typeof quickMoveItemStack>[0];
type Content = Parameters<typeof quickMoveItemStack>[2];
/** Moves the item out of one hotbar cell to the rest of the hotbar, then to the bag. The whole stack must fit. */
function makeRoom(containers: Containers, slot: number, content: Content): Containers | null {
  const hotbar = containers['hotbar']!;
  const moved = quickMoveItemStack({
    ...containers,
    moving: { id: 'moving', capacity: 1, slots: [hotbar.slots[slot] ?? null] },
    hotbar: {
      ...hotbar,
      slots: hotbar.slots.map((stack, index) => (index === slot ? null : stack)),
      restrictions: { ...hotbar.restrictions, [slot]: { acceptedKinds: [] } },
    },
  }, { fromContainer: 'moving', fromIndex: 0, toContainers: ['hotbar', 'backpack'] }, content);
  return moved.ok && !moved.containers['moving']!.slots[0] ? moved.containers : null;
}

function swapCells(containers: Containers, from: number, to: number, content: Content): Containers | null {
  const moved = moveItemStacks(containers, {
    fromContainer: 'hotbar', fromIndex: from, toContainer: 'hotbar', toIndex: to,
    quantity: containers['hotbar']!.slots[from]!.quantity,
  }, content);
  return moved.ok && !moved.containers['hotbar']!.slots[from] ? moved.containers : null;
}

/** What the bar needs to know, for the character's own view. */
export const ownSpellRow = t.object('OwnSpell', {
  spell: t.string(), learned: t.bool(), slot: t.i8(), readyTick: t.u64(), cooldownTicks: t.u32(),
});

/** Opened ingredients, for the character's own view: a view of its own, so clients that know only `own_spells` go on. */
export const ownSpellCastsRow = t.object('OpenedSpellIngredient', { spell: t.string(), castsLeft: t.u16() });
export function ownSpellCastsRows(db: SpellReader, identity: Identity) {
  return spellRows(db, identity).filter(row => row.castsLeft > 0).map(({ spell, castsLeft }) => ({ spell, castsLeft }));
}

export function ownSpellRows(db: SpellReader, identity: Identity, book: SpellBook) {
  const order = [...book.spells.keys()];
  return spellRows(db, identity)
    .filter(row => book.spells.has(row.spell))
    .sort((left, right) => order.indexOf(left.spell) - order.indexOf(right.spell))
    .map(({ spell, learned, slot, readyTick, cooldownTicks }) => ({ spell, learned, slot, readyTick, cooldownTicks }));
}
