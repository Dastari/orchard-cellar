import { describe, expect, it, vi } from 'vitest';
import type { Spell } from '@orchard/sim/pixel-magic';
import type { MagicCast } from '@orchard/world-bindings/types';
import { castFocus, chargingSpell, magicItemPrompt, magicItemRequest, SpellCaster, spellBarEntries, spellTargetPrompt } from './spell-bar.js';

const row = (spell: string, slot = 0, readyTick = 0n) => ({ spell, slot, learned: true, readyTick, cooldownTicks: 40 });
const wand = { container: 'backpack', index: 4, itemKind: 'ash_wand', quantity: 1, durability: 9 };

describe('spell bar entries', () => {
  const state = { tick: 100n, manaCenti: 1000, carried: [wand], offHand: null };
  it('gives cooldown, missing Mana and a missing staff or wand', () => {
    const entries = spellBarEntries([row('wisp', 2, 110n), row('fire', 1), row('unknown'), { ...row('rain'), learned: false }], state);
    expect(entries).toEqual([
      { spell: 'fire', slot: 1, lack: 'mana', cooldown: null },
      { spell: 'wisp', slot: 2, lack: null, cooldown: { fraction: 0.25, seconds: 0.5 } },
    ]);
    expect(spellBarEntries([row('wisp')], { ...state, carried: [{ ...wand, durability: 0 }] })[0]!.lack).toBe('tool');
    expect(spellBarEntries([row('wisp')], { ...state, carried: [{ ...wand, container: 'stash' }] })[0]!.lack).toBe('tool');
    const staff = { ...wand, itemKind: 'ash_staff' };
    expect(spellBarEntries([row('wisp')], { ...state, carried: [staff], offHand: { itemKind: 'torch', quantity: 1 } })[0]!.lack).toBe('tool');
  });
});

describe('SpellCaster', () => {
  function fixture(entries = [{ spell: 'fire', slot: 0 }, { spell: 'wisp', slot: 1 }] as ReturnType<typeof spellBarEntries>) {
    let charging: Spell | null = null;
    const cast = vi.fn(), cancel = vi.fn(), tell = vi.fn();
    const caster = new SpellCaster({ cast, cancel, tell, entries: () => entries, charging: () => charging });
    return { caster, cast, cancel, tell, charge: (spell: Spell | null) => { charging = spell; } };
  }
  it('arms a spell with a target, casts it once at the point chosen, and a second press takes it back', () => {
    const f = fixture();
    f.caster.press('fire'); expect(f.caster.armed).toBe('fire'); expect(f.cast).not.toHaveBeenCalled();
    f.caster.press('fire'); expect(f.caster.armed).toBeNull(); expect(f.caster.target()).toBe(false);
    f.caster.press('fire'); expect(f.caster.target()).toBe(true); expect(f.caster.target()).toBe(false);
    expect(f.cast.mock.calls).toEqual([['fire']]);
  });
  it('casts a spell without a target at once, and stops a charge with a second press', () => {
    const f = fixture();
    f.caster.press('wisp'); expect(f.cast.mock.calls).toEqual([['wisp']]);
    f.charge('wisp'); f.caster.press('wisp'); expect(f.cancel).toHaveBeenCalledOnce(); expect(f.cast).toHaveBeenCalledOnce();
  });
  it('says what is missing instead of casting', () => {
    const f = fixture([{ spell: 'fire', slot: 0, lack: 'tool' }, { spell: 'rain', slot: 1, lack: 'mana' }, { spell: 'wisp', slot: 2, cooldown: { fraction: 1, seconds: 1 } }]);
    for (const spell of ['fire', 'rain', 'wisp'] as const) f.caster.press(spell);
    expect(f.tell.mock.calls.map(([message]) => message)).toEqual([
      'You need a staff or wand. A staff also needs an empty off hand', 'Not enough Mana for Summon Rain', 'Wisp Light is not ready yet']);
    expect(f.caster.armed).toBeNull(); expect(f.cast).not.toHaveBeenCalled();
  });
  it('keeps a touch to the arming it began with (BUG-114)', () => {
    const f = fixture(); f.caster.press('fire'); const first = f.caster.pendingTarget!;
    f.caster.disarm(); f.caster.press('fire'); first(); expect(f.cast).not.toHaveBeenCalled();
    f.caster.pendingTarget!(); expect(f.cast).toHaveBeenCalledOnce(); expect(f.caster.pendingTarget).toBeUndefined();
  });
});

it('draws the staff or wand from the start of a charge until just after the release, never a scroll', () => {
  const cast = (over: Partial<MagicCast>) => ({ owner: { toHexString: () => 'me' }, spell: 'fire', focus: 'ash_wand', start: 10n, release: 0n, ...over }) as unknown as MagicCast;
  expect(castFocus([cast({})], 'me', 12n)).toBe('ash_wand');
  expect(castFocus([cast({})], 'other', 12n)).toBeNull();
  expect(castFocus([cast({ release: 16n })], 'me', 21n)).toBe('ash_wand');
  expect(castFocus([cast({ release: 16n })], 'me', 22n)).toBeNull();
  expect(castFocus([cast({ focus: 'wisp_scroll' })], 'me', 12n)).toBeNull();
  expect([chargingSpell([cast({})], 'me'), chargingSpell([cast({ release: 16n })], 'me'), chargingSpell([cast({})], null)]).toEqual(['fire', null, null]);
});

it('reads primers and scrolls with the normal item key', () => {
  expect(['aether_primer', 'wisp_scroll', 'axe', 'toString'].map(magicItemRequest)).toEqual(['learn', 'scroll', null, null]);
  expect(magicItemPrompt('aether_primer', 'Aether Primer')).toBe('[F] Read Aether Primer');
  expect([spellTargetPrompt('fire', false), spellTargetPrompt('rain', true)]).toEqual(['Firebolt: click an enemy', 'Summon Rain: tap your dry crops']);
});
