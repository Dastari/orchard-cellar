import { bootstrapContentRegistry, spellBook } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { SpellHand } from './spell-bar.js';
import { BAR_HOVER_MS, BarHover, SpellBars } from './spell-bars.js';

const { spells } = spellBook(bootstrapContentRegistry());
function bars(slots: Readonly<Record<string, number>>) {
  const send = vi.fn(() => new Promise<void>(() => {})), hand = new SpellHand(send);
  hand.update(Object.entries(slots).map(([spell, slot]) => ({ spell, slot, row: spells.get(spell)! })));
  return { send, hand, bars: new SpellBars(hand) };
}

describe('SpellBars', () => {
  it('goes round all four bars with the arrows, empty ones too', () => {
    const b = bars({ fire: 0 }).bars, seen = () => { b.turn(1); return b.shown; };
    expect([seen(), seen(), seen(), seen()]).toEqual([1, 2, 3, 0]);
    b.turn(-1); expect(b.shown).toBe(3);
  });
  it('passes empty spell bars by with the wheel and the key, and stays when there is nowhere to go', () => {
    const b = bars({ fire: 0, rain: 98 }).bars;
    expect([b.turn(1, true), b.shown, b.turn(1, true), b.shown, b.turn(-1, true), b.shown]).toEqual([true, 3, true, 0, true, 3]);
    const alone = bars({ fire: 0, rain: -1 }).bars;
    expect([alone.turn(1, true), alone.shown]).toEqual([false, 0]);
  });
  it('stops at an empty bar while a spell is carried, so it can be put there', () => {
    const b = bars({ fire: 0 }); b.hand.take('fire');
    expect([b.bars.turn(1, true), b.bars.shown, b.hand.held]).toEqual([true, 1, 'fire']);
  });
  it('gives each place of the bar shown its own number', () => {
    const b = bars({ fire: 0 }).bars; expect(b.slot(4)).toBe(4);
    b.show(2); expect([b.slot(4), b.slots().length, b.slots()[9]]).toEqual([68, 10, 73]);
    b.show(7); expect(b.shown).toBe(2);
  });
  it('is the item bar only for a character without spells', () => {
    const b = bars({}); b.bars.show(1);
    expect([b.bars.usable, b.bars.shown, b.bars.turn(1)]).toEqual([false, 0, false]);
  });
  it('puts a spell on the first free place of the bar shown', () => {
    const b = bars({ fire: -1, rain: 32, wisp: 1 });
    expect(b.bars.put('fire', index => index > 1)).toBe(true); expect(b.send).toHaveBeenLastCalledWith('fire', 2);
    b.bars.show(1); b.bars.put('wisp', () => false); expect(b.send).toHaveBeenLastCalledWith('wisp', 33);
    b.bars.show(0); expect(b.bars.put('rain', () => false)).toBe(false);
  });
});

it('turns the bar while a spell rests on an arrow, once per rest', () => {
  const hover = new BarHover(), end = 100 + BAR_HOVER_MS;
  expect([hover.over(1, 100), hover.over(1, end - 1), hover.over(1, end), hover.over(1, end + 1), hover.over(1, end + BAR_HOVER_MS)]).toEqual([null, null, 1, null, 1]);
  expect([hover.over(null, 2000), hover.over(-1, 2001), hover.over(1, 2399), hover.over(1, 2500)]).toEqual([null, null, null, null]);
});
