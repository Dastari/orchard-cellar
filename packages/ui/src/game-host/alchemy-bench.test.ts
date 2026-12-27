import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AlchemyWork } from '@orchard/sim/alchemy';
import { EMPTY_ALCHEMY_DESK, type AlchemyDesk, type OwnAlchemy } from '@orchard/sim/alchemy-desk';
import { uiTestArt } from '../kit/lab/testing/art.js';
import type { UiKitArt } from '../kit/components/art.js';
import { LAB_ALCHEMY_KNOWN, labAlchemyFacts } from '../kit/lab/alchemy-samples.js';
import { AlchemyBench, type AlchemyFacts } from './alchemy-bench.js';
import { TradeBenchWindow, type TradeBenchFacts } from './trade-bench.js';

const own = (desk: Partial<AlchemyDesk> = {}, known = LAB_ALCHEMY_KNOWN): OwnAlchemy => ({ desk: { ...EMPTY_ALCHEMY_DESK, ...desk }, known, forgiven: [] });
const facts = (alchemy: OwnAlchemy | null = own(), more: Partial<AlchemyFacts> = {}): AlchemyFacts => ({ ...labAlchemyFacts('choose'), alchemy, ...more });
function bench(first: AlchemyFacts) {
  const clock = { tick: 1_000n, now: 50_000 }, commands = { begin: vi.fn(), hand: vi.fn(), fill: vi.fn(), take: vi.fn(), putAway: vi.fn() }, changed = vi.fn();
  const mind = new AlchemyBench(commands, () => clock.tick, () => clock.now, changed); mind.update(first); return { mind, commands, clock };
}
const work = (more: Partial<AlchemyWork> = {}): AlchemyWork => ({ id: 1, base: 'water', size: 0, step: 'grind', at: 0, fire: 0, fireTick: 1_000n, runTick: null, tapTick: null, settleTick: null, poured: 0, steps: [], freeTick: 0n,
  goods: [{ itemKind: 'parsley', way: 'ground', grain: 0, inPot: false, cookedTicks: 0, scaldTicks: 0 }, { itemKind: 'fireleaf', way: 'heated', grain: 0, inPot: false, cookedTicks: 0, scaldTicks: 0 }], ...more });

describe('choosing at the Alchemy Bench', () => {
  it('lists what one knows, and never that there is more to find', () => {
    const { mind } = bench(facts()), list = mind.model().choosing!.choices;
    expect(list.map(({ id }) => id)).toEqual(['try', 'lab_draught', 'lab_drops', 'lab_spirit']);
    const none = bench(facts(own({}, { ...LAB_ALCHEMY_KNOWN, mixtures: [] }))).mind.model().choosing!;
    expect(none.choices.map(({ name }) => name)).toEqual(['Try something']);
  });
  it('says plainly when a world has no lore yet', () => {
    const { mind, commands } = bench(facts(null)); expect(mind.model().choosing).toMatchObject({ begin: false, status: { text: 'Not ready yet' } }); mind.begin(false); expect(commands.begin).not.toHaveBeenCalled();
  });
  it('fills in goods with the property a known mixture asks for, by what they are worth', () => {
    const { mind, commands } = bench(facts()); mind.choose('lab_draught'); mind.setSize('0');
    const { goods, begin, size } = mind.model().choosing!;
    expect(size).toBe('0'); expect(goods.map((one) => one!.property)).toEqual(['cool', 'biting']); expect(begin).toBe(true);
    mind.begin(false); expect(commands.begin).toHaveBeenCalledWith({ first: 'parsley', firstWay: 'ground', second: 'fireleaf', secondWay: 'heated', base: 'water', size: 0, again: false });
    mind.goods(0); expect(mind.model().choosing!.goods[0]).toMatchObject({ itemKind: 'valerian' }); expect(mind.model().choosing).toMatchObject({ begin: false, status: { state: 'needs' } });
  });
  it('keeps to the strength that the level allows', () => {
    const at = (level: number) => { const { mind } = bench(facts(own(), { level: () => level })); mind.choose('lab_draught'); mind.setSize('2'); return mind.model().choosing!; };
    expect(at(1).size).toBe('0'); expect(at(8).size).toBe('1'); expect(at(15).size).toBe('2'); expect(at(8).sizes.map(({ disabled }) => disabled)).toEqual([false, false, true]); expect(at(15).more).toContain('1 Crystal Shard');
  });
  it('lets two goods be tried, and says only what the notes say', () => {
    const { mind, commands } = bench(facts()); mind.choose('try'); mind.pick('bone'); mind.pick('garlic');
    expect(mind.model().choosing!.goods.map((one) => one!.property)).toEqual([null, 'warm']); expect(mind.model().choosing!.status.text).toBe('You have all it needs');
    mind.way(0, 'heated'); mind.begin(false); expect(commands.begin).toHaveBeenCalledWith(expect.objectContaining({ first: 'bone', firstWay: 'heated', second: 'garlic', size: 0 }));
    mind.goods(0); mind.pick('parsley'); expect(mind.model().choosing!.status.text).toBe('These two do nothing together');
  });
  it('makes a clean mixture as last time, waits and hands it over', () => {
    const { mind, commands, clock } = bench(facts()); mind.choose('lab_drops'); expect(mind.model().choosing!.again).toBeNull();
    mind.choose('lab_draught'); mind.setSize('0'); expect(mind.model().choosing!.again).toMatchObject({ label: 'As last time', able: true });
    mind.begin(true); expect(commands.begin).toHaveBeenCalledWith(expect.objectContaining({ again: true }));
    mind.update(facts(own({ repeat: { mixtureId: 'lab_draught', size: 0, startTick: 1_000n, endsTick: 1_300n } })));
    expect(mind.model().choosing).toMatchObject({ begin: false, again: { ready: false }, status: { text: 'As last time: 15 s' } }); clock.tick = 1_300n;
    expect(mind.model().choosing!.again).toMatchObject({ label: 'Take it', ready: true }); mind.begin(true); expect(commands.take).toHaveBeenCalledOnce();
  });
  it('tells what was found out', () => {
    const { mind } = bench(facts(own({}, { ...LAB_ALCHEMY_KNOWN, mixtures: LAB_ALCHEMY_KNOWN.mixtures.slice(0, 2) }))); mind.update(facts());
    expect(mind.model().choosing).toMatchObject({ chosen: 'lab_spirit', status: { state: 'ready' } }); expect(mind.model().choosing!.status.text).toContain('Found out');
  });
});

describe('the work in hand', () => {
  it('shows the mark of what one knows, and none for the rest', () => {
    expect(bench(facts(own({ work: work() }))).mind.model().working).toMatchObject({ mark: { from: 450, to: 645 }, away: 'Put away', name: 'Minor Health Potion' });
    const goods = work().goods, unknown = bench(facts(own({ work: work({ goods: [{ ...goods[0], itemKind: 'bone' }, goods[1]] }) }))).mind;
    expect(unknown.model().working).toMatchObject({ mark: null, name: 'Something new', output: null }); expect(unknown.motion().status.text).toBe('How fine? You do not know yet');
  });
  it('keeps a press that comes too early, and does it once when the hands are free', () => {
    const { mind, commands, clock } = bench(facts(own({ work: work() })));
    expect(mind.key(' ')).toBe(true); mind.key(' '); expect(commands.hand).toHaveBeenCalledTimes(1);
    clock.now += 320; clock.tick += 6n; mind.step(); mind.step(); expect(commands.hand.mock.calls).toEqual([['stroke', 0], ['stroke', 0]]);
    mind.key('e'); expect(commands.hand).toHaveBeenLastCalledWith('ground', 0);
  });
  it('puts goods into the pot by number, and only what is heated', () => {
    const { mind, commands } = bench(facts(own({ work: work({ step: 'heat', steps: [{ step: 'grind', clean: true }] }) })));
    expect(mind.model().working!.put).toEqual([false, true]); mind.key('1'); expect(commands.hand).not.toHaveBeenCalled(); mind.key('2'); expect(commands.hand).toHaveBeenCalledWith('put', 1);
    expect(mind.model().working).toMatchObject({ away: 'Pour away', aside: { disabled: true } });
  });
  it('says what went into the bag', () => {
    const { mind } = bench(facts(own({ work: work({ step: 'mix', poured: 480 }) }))); mind.act('fill'); expect(mind.model().working).not.toBeNull();
    mind.update(facts()); expect(mind.model().choosing!.status.text).toMatch(/^In your bag: \d /u);
    const other = work({ step: 'mix', poured: 480 }), failed = bench(facts(own({ work: { ...other, goods: [{ ...other.goods[0], itemKind: 'bone' }, other.goods[1]] } }))).mind; failed.act('fill');
    failed.update(facts()); expect(failed.model().choosing!.status.text).toBe('Only Dregs. Four make Compost');
  });
  it('counts the final pour and reports the actual strength after a slip', () => {
    const { mind } = bench(facts(own({ work: work({ size: 2, step: 'mix', poured: 80 }) })));
    mind.act('fill');
    mind.update(facts());
    expect(mind.model().choosing!.status.text).toBe('In your bag: 6 Health Potion');
  });
  it('does not mistake a first success for dregs before the new observations reach the bag', () => {
    const { mind } = bench(facts(own({ work: work({ step: 'mix', poured: 480 }) }, { ...LAB_ALCHEMY_KNOWN, traits: {} })));
    mind.act('fill'); mind.update(facts());
    expect(mind.model().choosing!.status.text).toBe('In your bag: 4 Minor Health Potion');
  });
  it('fills only when something is poured', () => {
    const { mind, commands } = bench(facts(own({ work: work({ step: 'mix', poured: 0 }) }))); expect(mind.model().working!.aside).toMatchObject({ id: 'fill', disabled: true });
    mind.update(facts(own({ work: work({ step: 'mix', poured: 480 }) }))); expect(mind.motion().status.text).toBe('The right strength. Fill it'); mind.key('e'); expect(commands.fill).toHaveBeenCalledOnce();
  });
});

describe('the window', () => {
  let art: UiKitArt; const open: TradeBenchWindow[] = [];
  beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
  afterEach(() => open.splice(0).forEach((window) => window.dispose())); afterAll(() => vi.unstubAllGlobals());
  const all = (alchemy: OwnAlchemy | null): TradeBenchFacts => { const { registry, title, carried } = labAlchemyFacts('choose'); return { registry, title, station: 'alchemy', made: new Set(), known: new Set(), ranks: {}, alchemy: { own: alchemy, levels: { magic: 9 } },
    carried: { hotbar: { id: 'hotbar', capacity: 10, slots: Array.from({ length: 10 }, () => null) }, backpack: { id: 'backpack', capacity: 24, slots: Array.from({ length: 24 }, (_, index) => carried[index] ?? null) } } }; };
  it.each([{ width: 640, height: 400, touch: false }, { width: 390, height: 780, touch: true }])('opens and closes both leaves of the notebook on %o', (screen) => {
    const study = vi.fn(), close = vi.fn();
    const window = new TradeBenchWindow(art, { make: vi.fn(), close, key: vi.fn(() => true), alchemy: {
      begin: vi.fn(), hand: vi.fn(), fill: vi.fn(), take: vi.fn(), putAway: vi.fn(), study,
    } }, undefined, () => 1_000);
    open.push(window);
    const click = (id: string) => {
      const button = window.root.entries().find(({ element }) => element.id === id)?.element;
      expect(button, id).toBeDefined();
      window.root.focus.set(button!, 'keyboard'); window.root.key({ key: 'Enter' });
    };
    window.update(all(own()), screen);
    click('alchemy.notebook'); click('book.tab.study'); click('alchemy.study.fireleaf');
    expect(study).not.toHaveBeenCalled();
    click('alchemy.confirm');
    expect(study).toHaveBeenCalledWith('fireleaf');
    window.root.key({ key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    expect(window.root.entries().some(({ element }) => element.id === 'alchemy.begin')).toBe(true);
  });
  it.each([['a desk', { width: 640, height: 400, touch: false }], ['a phone', { width: 390, height: 780, touch: true }], ['a phone on its side', { width: 780, height: 360, touch: true }]])('works from choosing to filling on %s', (_name, screen) => {
    const alchemy = { begin: vi.fn(), hand: vi.fn(), fill: vi.fn(), take: vi.fn(), putAway: vi.fn() }, window = new TradeBenchWindow(art, { make: vi.fn(), close: vi.fn(), key: vi.fn(() => true), alchemy }, undefined, () => 1_000); open.push(window);
    const node = (id: string) => window.root.entries().find((entry) => entry.element.id === `alchemy.${id}`)?.element, press = (id: string) => { const element = node(id)!; expect(element, id).toBeDefined(); window.root.focus.set(element, 'keyboard'); window.root.key({ key: 'Enter' }); };
    window.update(all(own()), screen); press('begin'); expect(alchemy.begin).toHaveBeenCalledOnce();
    window.update(all(own({ work: work() })), screen); expect(node('begin')).toBeUndefined(); const first = node('act.first')!;
    expect(first.rect.x + first.rect.width).toBeLessThanOrEqual(window.root.viewport.width); expect(first.rect.y + first.rect.height).toBeLessThanOrEqual(window.root.viewport.height);
    window.root.key({ key: ' ' }); expect(alchemy.hand).toHaveBeenCalledWith('stroke', 0);
    // Starting work changes what can be put away. The stroke button stays under the finger.
    expect(node('away')?.label).toBe('Put away');
    const goods = work().goods; window.update(all(own({ work: work({ goods: [{ ...goods[0], grain: 90 }, goods[1]] }) })), screen); expect(node('act.first')).toBe(first);
    expect(node('away')?.label).toBe('Pour away');
    window.update(all(own({ work: work({ step: 'mix', poured: 480, steps: [{ step: 'grind', clean: true }] }) })), screen); press('act.aside'); expect(alchemy.fill).toHaveBeenCalledOnce();
    press('away'); expect(alchemy.putAway).toHaveBeenCalledOnce();
    // The next batch, and the one after it, stand on the bench just the same.
    for (let batch = 0; batch < 2; batch++) { window.update(all(own()), screen); expect(node('act.first')).toBeUndefined(); expect(node('begin')).toBeDefined(); window.update(all(own({ work: work() })), screen); expect(node('act.first')).toBeDefined(); expect(node('begin')).toBeUndefined(); }
  });
});
