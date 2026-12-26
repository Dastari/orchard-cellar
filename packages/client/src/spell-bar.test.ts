import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, spellBook, type Spell, type SpellContentDefinition } from '@orchard/sim';
import { registryWithTestGrimoire, TEST_GRIMOIRE_CHAPTER_KIND, TEST_GRIMOIRE_SPELL_SLUG, TEST_GRIMOIRE_TRAIL_SLUG } from '@orchard/sim/grimoire-fixture';
import type { MagicCast } from '@orchard/world-bindings/types';
import { aimSpell, blinkPoint, castStance, chargingSpell, magicItemPrompt, magicItemRequest, slotRests, SpellCaster, spellBarEntries, spellTargetPrompt } from './spell-bar.js';

const book = spellBook(bootstrapContentRegistry()), of = (spell: string) => book.spells.get(spell)!;
const row = (spell: string, slot = 0, readyTick = 0n) => ({ spell, slot, learned: true, readyTick, cooldownTicks: 40 });
const wand = { container: 'backpack', index: 4, itemKind: 'ash_wand', quantity: 1, durability: 9 };

describe('what rests in a slot, by the clock of the world', () => {
  const registry = bootstrapContentRegistry(), pause = (kind: string, from: bigint, to: bigint) => ({ kind, startedTick: from, readyTick: to });
  it('gives a scroll the rest of its spell, also when the spell was never learned', () => {
    const rest = slotRests(100n, [{ ...row('wisp', -1, 120n), learned: false }], null, registry, book);
    expect(rest('spell:wisp', false)).toEqual({ fraction: .5, seconds: 1 });
    expect(rest('wisp_scroll', false)).toEqual({ fraction: .5, seconds: 1 });
    for (const kind of ['mend_scroll', 'spell:fire', 'sword', 'apple', 'aether_primer', 'toString']) expect(rest(kind, true), kind).toBeNull();
    expect(slotRests(120n, [row('wisp', 0, 120n)], null, registry, book)('wisp_scroll', false)).toBeNull();
  });
  it('shows the pause after a spell on spells, scrolls and the weapon in the hand, without a number', () => {
    const rest = slotRests(100n, [row('wisp', 0, 130n)], pause('recovery', 99n, 104n), registry, book), short = { fraction: .8 };
    expect([rest('spell:fire', false), rest('mend_scroll', false), rest('sword', true)]).toEqual([short, short, short]);
    // What rests longer by itself keeps its own time; what no spell or blow holds up shows nothing.
    expect(rest('spell:wisp', false)).toEqual({ fraction: .75, seconds: 1.5 });
    expect([rest('sword', false), rest('apple', true), rest('axe', false)]).toEqual([null, null, null]);
    expect(slotRests(100n, [], pause('block', 99n, 104n), registry, book)('spell:fire', false)).toBeNull();
    // A broken guard: three seconds, long enough for a number.
    expect(slotRests(100n, [row('wisp', 0, 110n)], pause('recovery', 80n, 140n), registry, book)('spell:wisp', false)).toEqual({ fraction: 40 / 60, seconds: 2 });
  });
});

describe('spell bar entries', () => {
  const state = { tick: 100n, manaCenti: 1000, carried: [wand], offHand: null };
  it('gives cooldown, missing Mana and a missing staff or wand', () => {
    const entries = spellBarEntries([row('wisp', 2, 110n), row('fire', 1), row('unknown'), { ...row('rain'), learned: false }], state, book);
    expect(entries).toEqual([
      { spell: 'fire', row: of('fire'), slot: 1, lack: 'mana', cooldown: null },
      { spell: 'wisp', row: of('wisp'), slot: 2, lack: null, cooldown: { fraction: 0.25, seconds: 0.5 } },
    ]);
    const cheaper = of('rain').training.find(training => training.percent?.manaCenti !== undefined)!, rain = (manaCenti: number, trained?: ReadonlyMap<string, number>) =>
      spellBarEntries([row('rain')], { ...state, manaCenti, trained }, book)[0]!.lack;
    expect([rain(2300), rain(2400), rain(2300, new Map([[cheaper.capability, cheaper.ranks]]))]).toEqual(['mana', null, null]);
    expect(spellBarEntries([row('wisp')], { ...state, carried: [{ ...wand, durability: 0 }] }, book)[0]!.lack).toBe('tool');
    expect(spellBarEntries([row('wisp')], { ...state, carried: [{ ...wand, container: 'stash' }] }, book)[0]!.lack).toBe('tool');
    const staff = { ...wand, itemKind: 'ash_staff' };
    expect(spellBarEntries([row('wisp')], { ...state, carried: [staff], offHand: { itemKind: 'torch', quantity: 1 } }, book)[0]!.lack).toBe('tool');
  });
  it('counts the casts in the open ingredient and in those carried, and marks a spell that has none', () => {
    const dust = (quantity: number, container = 'hotbar') => ({ container, index: 3, itemKind: 'charged_dust', quantity, durability: 0 });
    const frost = (carried: readonly typeof wand[], more = {}) => spellBarEntries([row('frost_shard')], { ...state, manaCenti: 9000, carried: [wand, ...carried], itemName: () => 'Charged Dust', ...more }, book)[0]!;
    expect(frost([dust(2)], { opened: new Map([['frost_shard', 7]]) })).toMatchObject({ lack: null, uses: 47, ingredient: 'Charged Dust' });
    expect(frost([], { pouchGoods: [{ itemKind: 'charged_dust', quantity: 3 }] })).toMatchObject({ lack: null, uses: 60, ingredient: 'Charged Dust' });
    expect(frost([dust(2)], { pouchGoods: [{ itemKind: 'charged_dust', quantity: 3 }], opened: new Map([['frost_shard', 5]]) })).toMatchObject({ lack: null, uses: 105 });
    expect(frost([], { opened: new Map([['frost_shard', 1]]) })).toMatchObject({ lack: null, uses: 1 });
    expect(frost([])).toMatchObject({ lack: 'item', uses: 0 });
    expect(frost([], { delve: true })).toEqual({ spell: 'frost_shard', row: of('frost_shard'), slot: 0, lack: null, cooldown: null });
  });

  it('shows bound grimoire spells as active when carried and grey with the book name when stored away', () => {
    const grimoireReg = registryWithTestGrimoire(bootstrapContentRegistry(), { enabled: true });
    const grimoireBook = spellBook(grimoireReg);
    const trailsBySpell = new Map([[TEST_GRIMOIRE_SPELL_SLUG, { trailSlug: TEST_GRIMOIRE_TRAIL_SLUG, chapterItemKind: TEST_GRIMOIRE_CHAPTER_KIND }]]);
    const barRows = [row('fire', 0), { ...row(TEST_GRIMOIRE_SPELL_SLUG, 4), learned: false }];

    // When switched off, only ordinary learned spells appear.
    const offEntries = spellBarEntries(barRows, {
      ...state, manaCenti: 5000,
      grimoire: { enabled: false, trailsBySpell, boundTrails: new Set([TEST_GRIMOIRE_TRAIL_SLUG]), carriedChapters: new Map() },
    }, grimoireBook);
    expect(offEntries.map((e) => e.spell)).toEqual(['fire']);

    // When on and carried in a Field Grimoire, the bound spell is active on its bar slot.
    const carriedEntries = spellBarEntries(barRows, {
      ...state, manaCenti: 5000,
      grimoire: {
        enabled: true, trailsBySpell, boundTrails: new Set([TEST_GRIMOIRE_TRAIL_SLUG]),
        carriedChapters: new Map([[TEST_GRIMOIRE_CHAPTER_KIND, { bookName: 'Field Grimoire' }]]),
      },
    }, grimoireBook);
    expect(carriedEntries.find((e) => e.spell === TEST_GRIMOIRE_SPELL_SLUG)).toMatchObject({ slot: 4, lack: null });

    // When the grimoire is left in a chest, the spell keeps its bar slot, turns grey (`lack: 'book'`), and names the book.
    const storedEntries = spellBarEntries(barRows, {
      ...state, manaCenti: 5000,
      grimoire: {
        enabled: true, trailsBySpell, boundTrails: new Set([TEST_GRIMOIRE_TRAIL_SLUG]),
        carriedChapters: new Map(),
        stowedChapters: new Map([[TEST_GRIMOIRE_CHAPTER_KIND, { bookName: 'Field Grimoire' }]]),
      },
    }, grimoireBook);
    const stored = storedEntries.find((e) => e.spell === TEST_GRIMOIRE_SPELL_SLUG)!;
    expect(stored).toMatchObject({ slot: 4, lack: 'book', book: 'Field Grimoire' });

    const tell = vi.fn(), cast = vi.fn();
    const caster = new SpellCaster({ cast, cancel: vi.fn(), tell, entries: () => storedEntries, charging: () => null });
    caster.press(TEST_GRIMOIRE_SPELL_SLUG);
    expect(cast).not.toHaveBeenCalled();
    expect(tell).toHaveBeenCalledWith('Test Prism Spark is in your Field Grimoire');
  });
});

describe('SpellCaster', () => {
  function fixture(entries = [{ spell: 'fire', row: of('fire'), slot: 0 }, { spell: 'wisp', row: of('wisp'), slot: 1 }] as ReturnType<typeof spellBarEntries>) {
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
    const f = fixture([{ spell: 'fire', row: of('fire'), slot: 0, lack: 'tool' }, { spell: 'rain', row: of('rain'), slot: 1, lack: 'mana' }, { spell: 'wisp', row: of('wisp'), slot: 2, cooldown: { fraction: 1, seconds: 1 } },
      { spell: 'charge', row: of('charge'), slot: 3, lack: 'item', uses: 0, ingredient: 'Charged Dust' }]);
    for (const spell of ['fire', 'rain', 'wisp', 'charge'] as const) f.caster.press(spell);
    expect(f.tell.mock.calls.map(([message]) => message)).toEqual([
      'You need a staff or wand. A staff also needs an empty off hand', 'Not enough Mana for Summon Rain', 'Wisp Light is not ready yet', `${of('charge').name} needs Charged Dust`]);
    expect(f.caster.armed).toBeNull(); expect(f.cast).not.toHaveBeenCalled();
  });
  it('keeps a touch to the arming it began with (BUG-114)', () => {
    const f = fixture(); f.caster.press('fire'); const first = f.caster.pendingTarget!;
    f.caster.disarm(); f.caster.press('fire'); first(); expect(f.cast).not.toHaveBeenCalled();
    f.caster.pendingTarget!(); expect(f.cast).toHaveBeenCalledOnce(); expect(f.caster.pendingTarget).toBeUndefined();
  });
});

it('draws the staff or wand from the start of a charge until just after the release, never a scroll', () => {
  const cast = (over: Partial<MagicCast>) => ({ owner: { toHexString: () => 'me' }, spell: 'fire', focus: 'ash_wand', start: 10n, release: 0n, x: 100, y: 100, aimX: 100, aimY: 100, ...over }) as unknown as MagicCast;
  const stance = (over: Partial<MagicCast>, who = 'me', tick = 12n) => castStance([cast(over)], who, tick, book);
  expect(stance({})).toEqual({ focus: 'ash_wand', gesture: 'thrust', released: false, facing: null });
  expect(stance({}, 'other')).toBeNull();
  expect(stance({ release: 16n }, 'me', 25n)).toMatchObject({ focus: 'ash_wand', released: true });
  expect(stance({ release: 16n }, 'me', 26n)).toBeNull();
  expect(stance({ focus: 'wisp_scroll' })).toBeNull();
  // They turn to what they aim at, throw what flies and call up the rest.
  expect(stance({ aimX: 40 })?.facing).toBe('left'); expect(stance({ aimY: 900 })?.facing).toBe('down');
  expect(['fire', 'spark', 'frost_shard', 'kindle', 'rain', 'wisp', 'mend', 'quicken_growth'].map(spell => stance({ spell })?.gesture)).toEqual([...Array<string>(4).fill('thrust'), ...Array<string>(4).fill('call')]);
  expect([chargingSpell([cast({})], 'me'), chargingSpell([cast({ release: 16n })], 'me'), chargingSpell([cast({})], null)]).toEqual(['fire', null, null]);
});

it('reads primers and scrolls with the normal item key', () => {
  expect(['aether_primer', 'wisp_scroll', 'axe', 'toString'].map(kind => magicItemRequest(kind, book))).toEqual(['learn', 'scroll', null, null]);
  expect(magicItemPrompt('aether_primer', book, 'Aether Primer')).toBe('[F] Read Aether Primer');
  expect([spellTargetPrompt(of('fire'), false), spellTargetPrompt(of('rain'), true)]).toEqual(['Firebolt: click an enemy', 'Summon Rain: tap your dry crops']);
});

it('lets Firebolt aim at a straw mark only in the yard', () => {
  const pointer = { point: { x: 460.5 * 256, y: 406 * 256 }, spaceId: 0, npc: null, player: null, object: null };
  expect(aimSpell(of('fire'), pointer)).toEqual({ ...pointer.point, target: 0n, subject: '' });
  expect(aimSpell(of('fire'), { ...pointer, spaceId: 1 })).toBe('Aim at an enemy');
  expect(aimSpell({ ...of('fire'), id: 'spell:frost_shard' }, pointer)).toBe('Aim at an enemy');
});

it('reads the pointer as each kind of target asks', () => {
  const at = (target: SpellContentDefinition['target'], under: Partial<Parameters<typeof aimSpell>[1]> = {}) =>
    aimSpell({ ...of('fire'), target }, { point: { x: 5, y: 6 }, npc: null, player: null, object: null, ...under });
  const enemy = { id: 7n, x: 1, y: 2, health: 3 }, range = 32;
  expect(at({ kind: 'enemy', range, prompt: 'an enemy' }, { npc: enemy })).toEqual({ x: 1, y: 2, target: 7n, subject: '' });
  expect(at({ kind: 'enemy', range, prompt: 'an enemy' }, { npc: { ...enemy, health: 0 } })).toBe('Aim at an enemy');
  expect(at({ kind: 'fallen', range, prompt: 'a fallen enemy' }, { npc: { ...enemy, health: 0 } })).toMatchObject({ target: 7n });
  expect(at({ kind: 'friend', range, prompt: 'yourself or a friend' }, { player: 'ab' })).toMatchObject({ subject: 'ab' });
  expect(at({ kind: 'friend', range, prompt: 'yourself or a friend' })).toMatchObject({ subject: '' });
  expect(at({ kind: 'object', range, prompt: 'a fire', objects: ['campfire'] }, { object: 9n })).toMatchObject({ target: 9n });
  expect(at({ kind: 'object', range, prompt: 'a fire', objects: ['campfire'] })).toBe('Aim at a fire');
  expect(at({ kind: 'direction', range, prompt: 'a direction' })).toMatchObject({ x: 5, y: 6 });
  expect(at({ kind: 'tile', range, prompt: 'a place' }, { point: null })).toBe('Choose a place on the ground');
  expect(at({ kind: 'self' }, { point: null })).toMatchObject({ x: 0, y: 0 });
});

describe('where a Blink goes', () => {
  const T = 256, range = 56 * 16, from = { x: 10.5 * T, y: 10 * T };
  const reaches = (to: { x: number; y: number }) => { const { x, y } = blinkPoint(from, to, range), tile = [Math.floor(x / T), Math.floor(y / T)] as const; return { tile, away: Math.hypot((tile[0] + .5) * T - from.x, (tile[1] + .5) * T - from.y) }; };
  it('takes the tile that was chosen when it is near enough', () => { expect(reaches({ x: 12.2 * T, y: 9.4 * T }).tile).toEqual([12, 9]); });
  it('goes as far as it can towards a point that is further away, and always to a tile in reach', () => {
    expect(reaches({ x: 30 * T, y: 9.6 * T }).tile).toEqual([13, 9]);
    for (let turn = 0; turn < 32; turn += 1) { const angle = turn / 32 * Math.PI * 2, { away } = reaches({ x: from.x + Math.cos(angle) * 20 * T, y: from.y + Math.sin(angle) * 20 * T }); expect(away, String(turn)).toBeLessThanOrEqual(range); expect(away, String(turn)).toBeGreaterThan(2.2 * T); }
  });
  it('stays where it is asked to stay', () => { expect(blinkPoint(from, from, range)).toEqual(from); });
});
