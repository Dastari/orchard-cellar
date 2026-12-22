import type { ItemStack } from '@orchard/sim';
import { bestFocus, focuses, isSpell, primers, scrolls, spells, type CarriedFocus, type Spell } from '@orchard/sim/pixel-magic';
import type { SpellBarEntry } from '@orchard/ui';
import type { MagicCast } from '@orchard/world-bindings/types';

const TICKS_PER_SECOND = 20;

export interface OwnSpell { readonly spell: string; readonly learned: boolean; readonly slot: number; readonly readyTick: bigint; readonly cooldownTicks: number }
export interface CasterState {
  readonly tick: bigint;
  readonly manaCenti: number;
  readonly carried: readonly CarriedFocus[];
  readonly offHand: ItemStack | null | undefined;
}

/** The learned spells as the hotbar shows them. The staff or wand is chosen by the server's own rule. */
export function spellBarEntries(rows: Iterable<OwnSpell>, state: CasterState): SpellBarEntry[] {
  const order = (kind: string) => (kind === 'equipment' ? 0 : kind === 'hotbar' ? 1 : 2);
  const cells = state.carried.filter(cell => (cell.container === 'equipment' ? cell.index === 3 : cell.container === 'hotbar' || cell.container === 'backpack'))
    .sort((left, right) => order(left.container) - order(right.container) || left.index - right.index);
  const focus = bestFocus(cells, !state.offHand?.quantity);
  const entries: SpellBarEntry[] = [];
  for (const { spell, learned, slot, readyTick, cooldownTicks } of rows) {
    if (!learned || !isSpell(spell)) continue;
    const left = Number(readyTick - state.tick);
    entries.push({
      spell, slot, lack: !focus ? 'tool' : state.manaCenti < spells[spell].cost ? 'mana' : null,
      cooldown: left > 0 ? { fraction: Math.min(1, left / Math.max(1, cooldownTicks)), seconds: left / TICKS_PER_SECOND } : null,
    });
  }
  const all = Object.keys(spells);
  return entries.sort((left, right) => all.indexOf(left.spell) - all.indexOf(right.spell));
}

/** The staff or wand to draw in a character's hand while they cast; null when they hold what they held. A scroll is
 * drawn by the spell itself. */
export function castFocus(casts: Iterable<MagicCast>, ownerHex: string, tick: bigint): string | null {
  for (const cast of casts) {
    if (cast.owner.toHexString() !== ownerHex || !Object.hasOwn(focuses, cast.focus)) continue;
    if (tick >= cast.start && (!cast.release || tick < cast.release + CAST_HOLD_TICKS)) return cast.focus;
  }
  return null;
}
/** The spell a character is charging now. */
export function chargingSpell(casts: Iterable<MagicCast>, ownerHex: string | null): Spell | null {
  for (const cast of casts) if (!cast.release && cast.owner.toHexString() === ownerHex && isSpell(cast.spell)) return cast.spell;
  return null;
}

/** What reading the selected item asks of the server: a primer teaches, a scroll casts once. */
export function magicItemRequest(itemKind: string): 'learn' | 'scroll' | null {
  return Object.hasOwn(primers, itemKind) ? 'learn' : Object.hasOwn(scrolls, itemKind) ? 'scroll' : null;
}
export function magicItemPrompt(itemKind: string, name = 'scroll'): string | null {
  return magicItemRequest(itemKind) === null ? null : `[F] Read ${name}`;
}
export function spellTargetPrompt(spell: Spell, touch: boolean): string {
  return `${spells[spell].name}: ${touch ? 'tap' : 'click'} ${spells[spell].target === 'enemy' ? 'an enemy' : 'your dry crops'}`;
}

/** How long the staff or wand stays in hand after a spell leaves it. */
const CAST_HOLD_TICKS = 6n;

export interface SpellCasterDeps {
  /** Casts at the pointer, or on the caster. */
  cast(spell: Spell): void;
  /** Stops the charge that is running. */
  cancel(): void;
  tell(message: string): void;
  /** The learned spells as shown now. */
  entries(): readonly SpellBarEntry[];
  /** The spell being charged. */
  charging(): Spell | null;
}

/**
 * What a press on a spell's hotbar slot does, by key, click or tap. A spell with a target is armed and cast at the next
 * point chosen; one without is cast at once. A second press takes it back, also while it charges. The selected item
 * stays selected throughout.
 */
export class SpellCaster {
  private request: { readonly spell: Spell } | null = null;
  constructor(private readonly deps: SpellCasterDeps) {}

  get armed(): Spell | null { return this.request?.spell ?? null; }
  disarm(): void { this.request = null; }

  press(spell: Spell): void {
    const again = this.armed === spell;
    this.disarm();
    if (this.deps.charging() === spell) { this.deps.cancel(); return; }
    const entry = this.deps.entries().find(row => row.spell === spell);
    if (again || !entry) return;
    const { name, target } = spells[spell];
    if (entry.lack === 'tool') this.deps.tell('You need a staff or wand. A staff also needs an empty off hand');
    else if (entry.lack === 'mana') this.deps.tell(`Not enough Mana for ${name}`);
    else if (target !== 'self') this.request = { spell };
    else if (entry.cooldown) this.deps.tell(`${name} is not ready yet`);
    else this.deps.cast(spell);
  }

  /** Casts the armed spell at the point just chosen; false when none is armed. */
  target(): boolean {
    const spell = this.armed;
    if (spell === null) return false;
    this.disarm();
    this.deps.cast(spell);
    return true;
  }
  /** The same for a touch, which casts when the finger lifts. It belongs to this arming: a later one, or a cancelled
   * touch, never casts it (BUG-114). */
  get pendingTarget(): (() => void) | undefined {
    const request = this.request;
    return request === null ? undefined : () => { if (this.request === request) this.target(); };
  }
}
