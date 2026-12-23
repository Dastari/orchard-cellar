import { spellNumbers, TILE_SIZE_FIXED, type Direction, type ItemStack, type Spell, type SpellBook, type SpellContentDefinition, type SpellTargetKind } from '@orchard/sim';
import { bestFocus, focuses, type CarriedFocus } from '@orchard/sim/pixel-magic';
import { SPELL_POUCH_ITEM } from '@orchard/sim/spell-pouch';
import { directionFromAim } from '@orchard/sim/ranged';
import type { SpellBarEntry } from '@orchard/ui';
import type { CastGesture } from '@orchard/ui/wardrobe';
import type { MagicCast } from '@orchard/world-bindings/types';

const TICKS_PER_SECOND = 20;

export interface OwnSpell { readonly spell: string; readonly learned: boolean; readonly slot: number; readonly readyTick: bigint; readonly cooldownTicks: number }
export interface CasterState {
  readonly tick: bigint;
  readonly manaCenti: number;
  /** Ranks of what the character learned: training can make a spell cheaper. */
  readonly trained?: ReadonlyMap<string, number>;
  readonly carried: readonly CarriedFocus[];
  /** What lies in the Spell Pouch: a spell takes its ingredient there first. */
  readonly pouch?: readonly { readonly itemKind: string; readonly quantity: number }[];
  readonly offHand: ItemStack | null | undefined;
  /** Casts left in the ingredient opened for a spell. */
  readonly opened?: ReadonlyMap<string, number>;
  /** Inside a delve no ingredient is asked for. */
  readonly delve?: boolean;
  readonly itemName?: (itemKind: string) => string;
}

/** The learned spells as the hotbar shows them. The staff or wand is chosen by the server's own rule. */
export function spellBarEntries(rows: Iterable<OwnSpell>, state: CasterState, book: SpellBook): SpellBarEntry[] {
  const order = (kind: string) => (kind === 'equipment' ? 0 : kind === 'hotbar' ? 1 : 2);
  const cells = state.carried.filter(cell => (cell.container === 'equipment' ? cell.index === 3 : cell.container === 'hotbar' || cell.container === 'backpack'))
    .sort((left, right) => order(left.container) - order(right.container) || left.index - right.index);
  const focus = bestFocus(cells, !state.offHand?.quantity);
  const entries: SpellBarEntry[] = [];
  for (const { spell, learned, slot, readyTick, cooldownTicks } of rows) {
    const row = book.spells.get(spell);
    if (!learned || !row) continue;
    const left = Number(readyTick - state.tick), ingredient = state.delve ? undefined : row.price.ingredient;
    const kind = ingredient?.item.slice('item:'.length);
    const uses = ingredient === undefined ? null : (state.opened?.get(spell) ?? 0) + ingredient.casts * [...cells, ...state.pouch ?? []].reduce((sum, { itemKind, quantity }) => sum + (itemKind === kind ? quantity : 0), 0);
    entries.push({
      spell, row, slot, lack: !focus ? 'tool' : uses === 0 ? 'item' : state.manaCenti < spellNumbers(row, state.trained).manaCenti ? 'mana' : null,
      ...(kind === undefined ? {} : { uses, ingredient: state.itemName?.(kind) ?? kind }),
      cooldown: left > 0 ? { fraction: Math.min(1, left / Math.max(1, cooldownTicks)), seconds: left / TICKS_PER_SECOND } : null,
    });
  }
  return entries.sort((left, right) => left.row.order - right.row.order);
}

/** How a character stands while they cast: the staff or wand in their hand, drawn back or raised, and where they look. */
export interface CastStance { readonly focus: string; readonly gesture: CastGesture; /** The spell has left the hand. */ readonly released: boolean; /** Null: they look where they looked. */ readonly facing: Direction | null }
/** Null when they stand as always. A scroll is drawn by the spell itself. */
export function castStance(casts: Iterable<MagicCast>, ownerHex: string, tick: bigint, book: SpellBook): CastStance | null {
  for (const cast of casts) {
    if (cast.owner.toHexString() !== ownerHex || !Object.hasOwn(focuses, cast.focus)) continue;
    if (tick >= cast.start && (!cast.release || tick < cast.release + CAST_HOLD_TICKS)) {
      const kind = book.spells.get(cast.spell)?.target.kind;
      return { focus: cast.focus, gesture: kind !== undefined && THROWN.has(kind) ? 'thrust' : 'call', released: cast.release > 0n, facing: directionFromAim(cast.aimX - cast.x, cast.aimY - cast.y) };
    }
  }
  return null;
}
/** The spell a character is charging now. */
export function chargingSpell(casts: Iterable<MagicCast>, ownerHex: string | null): Spell | null {
  for (const cast of casts) if (!cast.release && cast.owner.toHexString() === ownerHex) return cast.spell;
  return null;
}

/** What reading the selected item asks of the server: a primer teaches, a scroll casts once. The Spell Pouch is put on
 * by the same request as a primer. */
export function magicItemRequest(itemKind: string, book: SpellBook): 'learn' | 'scroll' | null {
  return itemKind === SPELL_POUCH_ITEM || book.primers.has(itemKind) ? 'learn' : book.scrolls.has(itemKind) ? 'scroll' : null;
}
export function magicItemPrompt(itemKind: string, book: SpellBook, name = 'scroll', wearsPouch = false): string | null {
  return itemKind === SPELL_POUCH_ITEM ? wearsPouch ? null : `[F] Put on ${name}` : magicItemRequest(itemKind, book) === null ? null : `[F] Read ${name}`;
}
export function spellTargetPrompt({ name, target }: SpellContentDefinition, touch: boolean): string {
  return `${name}: ${touch ? 'tap' : 'click'} ${target.prompt ?? ''}`;
}

/** What is under the pointer, for a spell that is about to be cast. */
export interface SpellPointer {
  /** In fixed units on the ground; null when nothing was pointed at. */
  readonly point: { readonly x: number; readonly y: number } | null;
  readonly npc: { readonly id: bigint; readonly x: number; readonly y: number; readonly health: number } | null;
  readonly player: string | null;
  readonly object: bigint | null;
}
/** Whom or what a cast names, as the server reads it. */
export interface SpellAimed { readonly x: number; readonly y: number; readonly target: bigint; readonly subject: string }
/** Reads the pointer as the row's target asks; the answer is a sentence for the player when nothing fits. The server
 * decides. `chosen` spells are cast by the window that offers the choice. */
export function aimSpell({ target }: SpellContentDefinition, { point, npc, player, object }: SpellPointer): SpellAimed | string {
  const at = { x: point?.x ?? 0, y: point?.y ?? 0, target: 0n, subject: '' };
  switch (target.kind) {
    case 'self': case 'chosen': return at;
    case 'friend': return { ...at, subject: player ?? '' };
    case 'enemy': case 'fallen':
      return npc && npc.health > 0 === (target.kind === 'enemy') ? { ...at, x: npc.x, y: npc.y, target: npc.id } : `Aim at ${target.prompt}`;
    case 'object': return object === null ? `Aim at ${target.prompt}` : { ...at, target: object };
    case 'tile': case 'direction': return point ? at : 'Choose a place on the ground';
  }
}

/** Blink goes as far as it can towards a point that is further away: nobody counts tiles in a fight. The server takes the
 * middle of the tile, which must be in reach. Fixed units. */
export function blinkPoint(from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, range: number): { readonly x: number; readonly y: number } {
  const away = Math.hypot(to.x - from.x, to.y - from.y), middle = (value: number) => (Math.floor(value / TILE_SIZE_FIXED) + .5) * TILE_SIZE_FIXED;
  for (let reach = Math.min(away, range); reach > 0; reach -= TILE_SIZE_FIXED / 8) {
    const point = { x: Math.round(from.x + (to.x - from.x) * reach / away), y: Math.round(from.y + (to.y - from.y) * reach / away) };
    if (Math.hypot(middle(point.x) - from.x, middle(point.y) - from.y) <= range) return point;
  }
  return to;
}

/** How long the staff or wand stays in hand after a spell leaves it. */
const CAST_HOLD_TICKS = 10n;
/** Spells that are thrown at something; the others are called up. */
const THROWN: ReadonlySet<SpellTargetKind> = new Set(['enemy', 'fallen', 'direction', 'object']);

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
    const { name, target } = entry.row;
    if (entry.lack === 'tool') this.deps.tell('You need a staff or wand. A staff also needs an empty off hand');
    else if (entry.lack === 'item') this.deps.tell(`${name} needs ${entry.ingredient}`);
    else if (entry.lack === 'mana') this.deps.tell(`Not enough Mana for ${name}`);
    else if (target.kind !== 'self' && target.kind !== 'chosen') this.request = { spell };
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
