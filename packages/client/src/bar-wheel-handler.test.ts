import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, spellBook, type Spell } from '@orchard/sim';
import { SpellHand } from '../../ui/src/spell-bar.js';
import { SpellBars, type BarStep } from '../../ui/src/spell-bars.js';
import { BarWheel, nextItemSlot, SlotWheel } from './bar-input.js';

const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
/** The game's own listeners, from the watch on the key to the end of the wheel's part for the bars. */
const from = source.indexOf('const barWheel = new BarWheel();'), to = source.indexOf('\n  if (!interfaceHidden) {', from);
const code = ts.transpileModule(`${source.slice(from, to)}\n  zoom();\n});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const { spells } = spellBook(bootstrapContentRegistry());

type Handler = (event: object) => void;
/** `slots`: where the character's spells stand, in stored numbers. 0 to 9 is the item bar, from 32 on come the spell bars. */
function game(slots: readonly number[], { interfaceHidden = false, openWindow = null as string | null, panel = false } = {}) {
  const hand = new SpellHand(() => new Promise<void>(() => {})), spellBars = new SpellBars(hand);
  hand.update((['fire', 'rain', 'wisp'] as readonly Spell[]).slice(0, slots.length).map((spell, index) => ({ spell, slot: slots[index]!, row: spells.get(spell)! })));
  const heard = new Map<string, Handler>(), listen = { addEventListener: (name: string, handler: Handler) => { heard.set(name, handler); } };
  let zoomed = 0, kept = 0, now = 0, held = 0;
  new Function('BarWheel', 'SlotWheel', 'nextItemSlot', 'HOTBAR_SLOT_COUNT', 'optimisticSelectedSlot', 'latestSnapshot', 'selectSlotOptimistically', 'window', 'canvas', 'pointerUiPosition', 'interfaceHidden', 'overworldUi', 'retainedUi', 'retainedUiAvailable', 'zoom', code)(
    BarWheel, SlotWheel, nextItemSlot, 10, null, { survival: { get selectedSlot() { return held; } } }, (slot: number) => { held = slot; }, listen, listen, () => [100, 100], interfaceHidden, { openWindow, spellBars, barSpell: (index: number) => slots.includes(index) ? 'fire' : null, turnBar: (step: BarStep, passEmpty: boolean) => spellBars.turn(step, passEmpty) },
    { panelAt: () => panel }, () => true, () => { zoomed += 1; });
  const control = (down: boolean) => heard.get(down ? 'keydown' : 'keyup')!({ ctrlKey: down });
  const turn = (event: object) => { now += 300; heard.get('wheel')!({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, shiftKey: false, metaKey: false, ...event, timeStamp: now, preventDefault: () => { kept += 1; } }); };
  const notch = (deltaY: number, ctrlKey = true) => { turn({ deltaY, ctrlKey }); return spellBars.shown; };
  const shifted = (delta: { readonly deltaX?: number; readonly deltaY?: number }) => { turn({ ...delta, shiftKey: true }); return held; };
  return { control, notch, shifted, blur: () => heard.get('blur')!({}), get zoomed() { return zoomed; }, get kept() { return kept; } };
}

describe('Ctrl and the wheel in the game', () => {
  it('turns through the bars with spells and back, and neither the map nor the page zooms', () => {
    const g = game([1, 32, 64]); g.control(true);
    expect([g.notch(100), g.notch(100), g.notch(100), g.notch(-100)]).toEqual([1, 2, 0, 2]);
    expect([g.zoomed, g.kept]).toEqual([0, 4]);
  });
  it('passes empty bars by, and stays when no spell stands on a spell bar', () => {
    const some = game([1, 64]); some.control(true); expect([some.notch(100), some.notch(100)]).toEqual([2, 0]);
    const none = game([1]); none.control(true); expect(none.notch(100)).toBe(0); expect(none.zoomed).toBe(0);
  });
  it('leaves the wheel without the key to the map, and a pinch to nobody', () => {
    const g = game([32]); expect(g.notch(100, false)).toBe(0); expect(g.zoomed).toBe(1);
    expect(g.notch(100)).toBe(0); expect(g.zoomed).toBe(1);
    g.control(true); g.control(false); expect(g.notch(100)).toBe(0); g.control(true); g.blur(); expect(g.notch(100)).toBe(0);
  });
  it('stays still over a panel, with a window open, with the interface hidden and without spells', () => {
    for (const [slots, state] of [[[32], { panel: true }], [[32], { openWindow: 'inventory' }], [[32], { interfaceHidden: true }], [[], {}]] as const) {
      const g = game(slots, state); g.control(true); expect(g.notch(100)).toBe(0); expect(g.zoomed).toBe(1);
    }
  });
});

describe('Shift and the wheel in the game', () => {
  it('takes the next thing of the item bar in hand, round the end, past the places of spells', () => {
    const g = game([1, 32]);
    expect([g.shifted({ deltaY: 100 }), g.shifted({ deltaY: 100 }), g.shifted({ deltaY: -100 }), g.shifted({ deltaY: -100 })]).toEqual([2, 3, 2, 0]);
    expect(g.shifted({ deltaY: -100 })).toBe(9); expect(g.zoomed).toBe(0);
  });
  it('hears a wheel that the system has turned sideways', () => { expect(game([]).shifted({ deltaX: 100 })).toBe(1); });
  it('leaves the wheel to a window, to a panel and to a hidden interface', () => {
    for (const state of [{ panel: true }, { openWindow: 'inventory' }, { interfaceHidden: true }]) {
      const g = game([], state); expect(g.shifted({ deltaY: 100 })).toBe(0); expect(g.zoomed).toBe(1);
    }
  });
});
