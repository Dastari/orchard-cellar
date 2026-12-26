import type { ItemStack, Spell, SpellContentDefinition } from '@orchard/sim';
import { isHotbarSlot, isSpellBarSlot } from '@orchard/sim/inventory-layout';
import type { UiSlotCooldown, UiSlotLack } from './kit/components/inventory.js';
import type { UiSlotAuthority, UiSlotRef, UiSlotSource } from './kit/components/slot-controller.js';

/** One learned spell as the bars show it. `slot` is a hotbar index, a place on a spell bar (`barSlot`), or -1 off the bars. */
export interface SpellBarEntry {
  readonly spell: Spell;
  /** Its name, price, icon and target. */
  readonly row: SpellContentDefinition;
  readonly slot: number;
  readonly cooldown?: UiSlotCooldown | null;
  /** What is missing to cast it: too little Mana, no staff or wand (`tool`), none of its ingredient (`item`), or its grimoire is not carried (`book`). */
  readonly lack?: UiSlotLack | null;
  /** Casts the opened ingredient and those carried are good for. Null for a spell that costs only Mana. */
  readonly uses?: number | null;
  /** The name of its ingredient. */
  readonly ingredient?: string;
  /** The name of the grimoire holding this chapter when the book is not carried (e.g. `"Field Grimoire"`). */
  readonly book?: string;
}

export const OFF_BAR = -1;
/** The container id of the row of known spells beside the hotbar: a place to take spells from, never one for items. */
export const SPELL_CONTAINER = 'spells';
/** The container id of the spell bars: places for spells, never for items. A ref's index is the stored number, so every
 * place of every bar has a ref of its own and two bars can be on screen at once. */
export const SPELL_BAR_CONTAINER = 'spellbar';
const PREFIX = 'spell:';

/** A spell in an item slot. Slots draw stacks, so a spell shows as a stack with a kind no item has. It only exists on
 * screen: it is never sent to the server and never enters a container. */
export function spellStack(spell: Spell): ItemStack { return { itemKind: PREFIX + spell, quantity: 1 }; }
export function spellOfKind(itemKind: string | undefined): Spell | null {
  return itemKind?.startsWith(PREFIX) ? itemKind.slice(PREFIX.length) : null;
}
/** The slot label of a spell. */
export function spellLabel({ name, price }: SpellContentDefinition, ingredient?: string, book?: string): string {
  const casts = price.ingredient?.casts ?? 1;
  return `${name} · ${price.manaCenti / 100} Mana${ingredient === undefined ? '' : ` · 1 ${ingredient}${casts === 1 ? '' : ` for ${casts} casts`}`}${book === undefined ? '' : ` · in your ${book}`}`;
}

/**
 * The spells on the hotbar and the spell being carried, shared by every window that lets the player move one: the
 * inventory windows go through `spellSlots`, other hosts (the skill window) call `take`, `dropAt`, `putOnBar` and
 * `remove`. The server owns the layout; a move shows at once and falls back if the server refuses it.
 */
export class SpellHand {
  /** The spell under the pointer. */
  held: Spell | null = null;
  private heldFrom = OFF_BAR;
  private rows: readonly SpellBarEntry[] = [];
  /** Moves sent and not yet answered, newest last. */
  private readonly moving: { readonly spell: Spell; readonly slot: number; readonly from: number }[] = [];

  constructor(
    private readonly send: (spell: Spell, slot: number) => void | Promise<void>,
    /** The hotbar index under a point, for `dropAt`. */
    private readonly slotAt: (point: { readonly x: number; readonly y: number }) => number | null = () => null,
  ) {}

  update(rows: readonly SpellBarEntry[]): void {
    this.rows = rows;
    if (this.held !== null && !rows.some(row => row.spell === this.held)) this.putDown();
  }

  /** The learned spells in bar order, where each one is shown now. */
  known(): readonly SpellBarEntry[] {
    if (this.moving.length === 0) return this.rows;
    const slots = new Map(this.rows.map(row => [row.spell, row.slot]));
    for (const move of this.moving) {
      const other = [...slots].find(([spell, slot]) => slot === move.slot && spell !== move.spell);
      if (other && move.slot >= 0) slots.set(other[0], slots.get(move.spell) ?? OFF_BAR);
      slots.set(move.spell, move.slot);
    }
    return this.rows.map(row => ({ ...row, slot: slots.get(row.spell)! }));
  }
  entryAt(slot: number): SpellBarEntry | null { return this.known().find(row => row.slot === slot) ?? null; }
  at(slot: number): Spell | null { return this.entryAt(slot)?.spell ?? null; }
  entryOf(ref: UiSlotRef): SpellBarEntry | null {
    if (onBar(ref)) return this.entryAt(ref.index);
    return ref.container === SPELL_CONTAINER ? this.known()[ref.index] ?? null : null;
  }

  take(spell: Spell): void {
    const row = this.known().find(entry => entry.spell === spell); if (!row) return;
    this.held = spell; this.heldFrom = row.slot;
  }
  putDown(): void { this.held = null; this.heldFrom = OFF_BAR; }
  /** Puts a spell on a place of the hotbar or a spell bar. What stood there swaps with it: the server states the rule for items. */
  place(spell: Spell, slot: number): void {
    const from = this.known().find(row => row.spell === spell)?.slot;
    if (from === undefined || from === slot) return;
    const move = { spell, slot, from };
    this.moving.push(move);
    const settle = () => { const at = this.moving.indexOf(move); if (at >= 0) this.moving.splice(at, 1); };
    void Promise.resolve(this.send(spell, slot)).then(settle, settle);
  }
  remove(spell: Spell): void { this.place(spell, OFF_BAR); }
  /** Places the held spell on a hotbar slot. */
  placeHeld(slot: number): void { if (this.held !== null) { const spell = this.held; this.putDown(); this.place(spell, slot); } }
  /** Lets go of the held spell in empty space: one from the bar leaves it. */
  dropHeld(): void { const spell = this.held, from = this.heldFrom; this.putDown(); if (spell !== null && from >= 0) this.remove(spell); }
  /** Ends a drag at a point: over a hotbar slot the spell lands there. Anywhere else it is only let go. */
  dropAt(point: { readonly x: number; readonly y: number }): boolean {
    const slot = this.slotAt(point);
    if (slot === null || this.held === null) { this.putDown(); return false; }
    this.placeHeld(slot); return true;
  }
  /** Puts a spell on the first of these slots that `free` allows; false when the bar is full. */
  putOnBar(spell: Spell, free: (slot: number) => boolean, slots: number | readonly number[]): boolean {
    for (const slot of typeof slots === 'number' ? Array.from({ length: slots }, (_, index) => index) : slots) if (this.at(slot) === null && free(slot)) { this.place(spell, slot); return true; }
    return false;
  }
  /** A spell was sent to this slot and the server has not answered. */
  arriving(slot: number): boolean { return this.moving.some(move => move.slot === slot); }
  /** The slot whose item a leaving spell swaps with: until the server answers, that item shows in the spell's old slot. */
  swapSource(slot: number): number | null {
    return this.moving.find(move => move.from === slot && isHotbarSlot(move.slot))?.slot ?? null;
  }
}

/** A place a spell can stand on: a hotbar cell or a place on a spell bar. */
function onBar(ref: UiSlotRef): boolean {
  return ref.container === 'hotbar' || (ref.container === SPELL_BAR_CONTAINER && isSpellBarSlot(ref.index));
}

/** Adds spells to an inventory window's slot gestures: the same press, drag, Shift-click and keys that move an item
 * move a spell, and the item gestures never see one. An item placed on a spell takes its slot (the server moves the
 * spell aside); when the item came from another hotbar slot, the spell goes there, so the two swap. A spell bar
 * refuses items: the gestures flash the slot and the item stays in hand. `shown` names the slots a Shift-click from the
 * list of known spells fills. */
export function spellSlots(
  hand: SpellHand, source: UiSlotSource, authority: UiSlotAuthority, hotbarSlots: number,
  shown: () => readonly number[] = () => Array.from({ length: hotbarSlots }, (_, slot) => slot),
): { readonly source: UiSlotSource; readonly authority: UiSlotAuthority } {
  let itemOrigin: number | null = null;
  const itemAt = (index: number) => source.stack({ container: 'hotbar', index });
  const free = (slot: number) => !isHotbarSlot(slot) || itemAt(slot) === null;
  const spellAt = (ref: UiSlotRef): Spell | null => {
    if (ref.container !== 'hotbar') return hand.entryOf(ref)?.spell ?? null;
    // An item in the cell wins, except while the spell is on its way there.
    return free(ref.index) || hand.arriving(ref.index) ? hand.at(ref.index) : null;
  };
  const stack = (ref: UiSlotRef): ItemStack | null => {
    const spell = spellAt(ref);
    if (spell !== null) return hand.held === spell && onBar(ref) ? null : spellStack(spell);
    if (ref.container === SPELL_BAR_CONTAINER) return null;
    const swap = ref.container === 'hotbar' ? hand.swapSource(ref.index) : null;
    return source.stack(ref) ?? (swap === null ? null : itemAt(swap));
  };
  /** A place no item ever enters or leaves. */
  const spellsOnly = (container: string) => container === SPELL_CONTAINER || container === SPELL_BAR_CONTAINER;
  return {
    source: {
      cursor: () => hand.held === null ? source.cursor() : spellStack(hand.held),
      has: ref => ref.container === SPELL_CONTAINER ? hand.entryOf(ref) !== null : ref.container === SPELL_BAR_CONTAINER ? onBar(ref) : source.has(ref),
      stack,
      accepts: (ref, itemKind) => spellOfKind(itemKind) !== null ? onBar(ref) || ref.container === SPELL_CONTAINER
        : !spellsOnly(ref.container) && source.accepts(ref, itemKind),
      maxStack: itemKind => spellOfKind(itemKind) !== null ? 1 : source.maxStack(itemKind),
      // A held spell is its own click region, so taking one and quickly placing it is never a double-click.
      quickMoveSources: container => hand.held !== null || spellsOnly(container) ? [container, SPELL_CONTAINER] : source.quickMoveSources(container),
      slotAt: point => source.slotAt(point),
    },
    authority: {
      click: (ref, button) => {
        const spell = spellAt(ref);
        if (hand.held !== null) {
          if (onBar(ref)) hand.placeHeld(ref.index);
          else if (ref.container === SPELL_CONTAINER) hand.dropHeld();
          else return false;
          return true;
        }
        const carrying = source.cursor() !== null;
        if (!carrying && spell !== null) { hand.take(spell); return true; }
        if (spellsOnly(ref.container)) return false;
        if (carrying && spell !== null && itemOrigin !== null && itemOrigin !== ref.index && stack({ container: 'hotbar', index: itemOrigin }) === null) {
          hand.place(spell, itemOrigin);
        }
        const clicked = authority.click(ref, button);
        if (clicked) itemOrigin = !carrying && ref.container === 'hotbar' && button === 'left' ? ref.index : null;
        return clicked;
      },
      // A spell dragged with the button down lands where it is let go. (An item stays held: its next click places it.)
      release: (ref, inside) => {
        if (hand.held === null) return;
        if (ref !== null && onBar(ref)) hand.placeHeld(ref.index);
        else if (ref === null && !inside) hand.dropHeld();
        else hand.putDown();
      },
      previewSpread: (targets, mode) => { if (hand.held === null) authority.previewSpread(targets, mode); },
      cancelSpread: () => authority.cancelSpread(),
      spread: (targets, mode) => {
        const last = targets.at(-1);
        if (hand.held === null) authority.spread(targets, mode);
        else if (last && onBar(last)) hand.placeHeld(last.index);
      },
      quickMove: ref => {
        const spell = spellAt(ref);
        if (spell === null) authority.quickMove(ref);
        else if (onBar(ref)) hand.remove(spell);
        else hand.putOnBar(spell, free, shown());
      },
      quickMoveAll: (itemKind, container) => { if (spellOfKind(itemKind) === null) authority.quickMoveAll(itemKind, container); },
      collect: () => { if (hand.held === null) authority.collect(); },
      drop: button => { if (hand.held === null) authority.drop(button); else hand.dropHeld(); },
      open: ref => hand.held === null && spellAt(ref) === null && authority.open?.(ref) === true,
      return: () => { if (hand.held === null) authority.return(); else hand.putDown(); },
    },
  };
}
