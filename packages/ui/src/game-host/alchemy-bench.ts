import type { ContentRegistry, ItemStack } from '@orchard/sim';
import {
  ALCHEMY_BASES, ALCHEMY_DREGS, ALCHEMY_VIAL, ALCHEMY_WAYS, alchemyBaseAmount, alchemyPortion, alchemyRepeat, alchemyStepsOf, alchemyYield, cookedBy, endMixing, fireAt, HAND_TICKS, isCooked, mixtureOf, MIX_MARK, pairKey, runAt, SCALD_TICKS, SETTLE_MARK, settledAt, SETTLE_TICKS, slipsOf, traitKey, TURN_TICKS,
  type AlchemyBase, type AlchemyProperty, type AlchemyGoods, type AlchemyMark, type AlchemyMixture, type AlchemySize, type AlchemyTrait, type AlchemyWay, type AlchemyWork,
} from '@orchard/sim/alchemy';
import { isUntouched, type OwnAlchemy } from '@orchard/sim/alchemy-desk';
import type { NotebookModel } from '../kit/components/alchemy-notebook.js';
import type { UiAlchemyAction, UiAlchemyChoosing, UiAlchemyGoods, UiAlchemyModel, UiAlchemyMotion, UiAlchemyOption, UiAlchemyWorking } from '../kit/components/alchemy-bench.js';
import type { UiAlchemyPicture } from '../kit/skin/alchemy-pictures.js';
import { sentenceCase } from '../wording.js';

/** What the open Alchemy Bench has to say, from the player's own notes and work. Nothing else reaches the client, so
 * what is not known here is not known to it either. */
export interface AlchemyFacts {
  readonly registry: ContentRegistry; readonly title: string; readonly alchemy: OwnAlchemy | null;
  readonly count: (itemKind: string) => number; readonly carried: readonly ItemStack[]; readonly level: (track: string) => number;
}
export interface AlchemyCommands {
  readonly study?: (itemKind: string) => void;
  readonly begin: (batch: { readonly first: string; readonly firstWay: string; readonly second: string; readonly secondWay: string; readonly base: string; readonly size: number; readonly again: boolean }) => void;
  readonly hand: (act: string, at: number) => void; readonly fill: () => void; readonly take: () => void; readonly putAway: () => void;
}
export const ALCHEMY_INGREDIENT = 'alchemy.ingredient';
const TRY = 'try', LEVELS = [1, 8, 15] as const, SIZES = ['Minor', 'Standard', 'Greater'] as const, TPS = 20, TICK_MS = 50;
const HOW: Readonly<Record<AlchemyWay, string>> = { ground: 'ground', heated: 'heated', distilled: 'distilled' }, DO: Readonly<Record<AlchemyWay, string>> = { ground: 'Grind', heated: 'Heat', distilled: 'Distil' };
const GRAIN = [{ word: 'Whole', to: 240 }, { word: 'Coarse', to: 450 }, { word: 'Fine', to: 645 }, { word: 'Finest', to: 860 }, { word: 'Dust', to: 1_000 }];
const FIRE = [{ word: 'Cold', to: 240 }, { word: 'Warm', to: 475 }, { word: 'Simmer', to: 730 }, { word: 'Boil', to: 1_000 }];
const RUN = [{ word: 'First cloud', to: 300 }, { word: 'Heart', to: 700 }, { word: 'Last drops', to: 1_000 }], POUR = [{ word: 'Thin', to: 400 }, { word: 'Right', to: 680 }, { word: 'Strong', to: 1_000 }];
interface Pick { readonly itemKind: string; readonly way: AlchemyWay }
type Pair = readonly [Pick | null, Pick | null];
const within = (value: number, mark: AlchemyMark): boolean => value >= mark.from && value <= mark.to;
const seconds = (ticks: number): string => ticks >= 60 * TPS ? `${Math.ceil(ticks / TPS / 60)} min` : `${Math.max(1, Math.ceil(ticks / TPS))} s`;

/** The mind behind the window: what is chosen, and what the hands do next. */
export class AlchemyBench {
  private chosen: string | null = null; private pair: Pair = [null, null]; private next: 0 | 1 = 0; private base: AlchemyBase = 'water'; private size: AlchemySize = 0;
  private facts: AlchemyFacts | null = null; private moved = Number.NEGATIVE_INFINITY; private waiting: string | null = null;
  private seen: { readonly traits: readonly string[]; readonly mixtures: readonly string[] } | null = null; private news: { readonly text: string; readonly until: number } | null = null; /** What the vials get, from the press until the bench is empty. */ private filled: AlchemyWork | null = null;
  constructor(private readonly commands: AlchemyCommands, private readonly tick: () => bigint, private readonly now: () => number, private readonly changed: () => void) {}
  update(facts: AlchemyFacts | null): void {
    const known = facts?.alchemy?.known; this.facts = facts;
    if (known === undefined) { if (facts === null) { this.seen = null; this.news = null; this.filled = null; } return; }
    const traits = Object.keys(known.traits), mixtures = known.mixtures.map(({ id }) => id);
    const filled = facts!.alchemy!.desk.work === null ? this.filled : null; if (filled !== null) this.filled = null;
    if (this.seen !== null) {
      const recipe = mixtures.find((id) => !this.seen!.mixtures.includes(id)), learnt = traits.filter((key) => !this.seen!.traits.includes(key)).map((key) => sentenceCase(known.traits[key]!.property));
      if (recipe !== undefined) { this.news = { text: `Found out: ${this.nameOf(known.mixtures.find(({ id }) => id === recipe)!.outputs[0]!)}`, until: this.now() + 8_000 }; this.chosen = recipe; this.pair = [null, null]; }
      else if (filled !== null) {
        // Only now are the newly discovered properties known. Count the final pour too.
        const mixture = mixtureOf(known, filled.goods, filled.base);
        const forgiven = mixture && facts!.alchemy!.forgiven.includes(mixture.hand) ? 1 : 0;
        const made = mixture && alchemyYield(mixture, filled.size, Math.max(0, slipsOf(filled) - forgiven), filled.base);
        const text = made ? `In your bag: ${made.quantity} ${this.nameOf(made.itemKind)}` : `Only ${this.nameOf(ALCHEMY_DREGS)}. Four make Compost`;
        this.news = { text, until: this.now() + 8_000 };
      }
      else if (learnt.length > 0) this.news = { text: `Learnt: ${learnt.join(', ')}`, until: this.now() + 8_000 };
    }
    this.seen = { traits, mixtures };
  }
  private nameOf(itemKind: string): string { return this.facts?.registry.items.get(`item:${itemKind}`)?.displayName ?? sentenceCase(itemKind.replaceAll('_', ' ')); }
  private priceOf(itemKind: string): number { return this.facts?.registry.items.get(`item:${itemKind}`)?.economy?.sell ?? 0; }
  private trait({ itemKind, way }: Pick): AlchemyTrait | undefined { return this.facts?.alchemy?.known.traits[traitKey(itemKind, way)]; }
  private get mixtures() { return this.facts?.alchemy?.known.mixtures ?? []; }
  private get mixture() { const id = this.chosen; return this.mixtures.find((one) => one.id === id) ?? null; }
  /** The ways one knows to bring out a property, what the bag has enough of first. */
  private waysTo(property: string, base: AlchemyBase): readonly Pick[] {
    const oil = base === 'sunflower_oil', count = this.facts!.count;
    return Object.entries(this.facts?.alchemy?.known.traits ?? {}).filter(([, trait]) => trait.property === property).map(([key]) => { const [itemKind, way] = key.split(':') as [string, AlchemyWay]; return { itemKind, way }; })
      .filter(({ itemKind }) => !oil || this.facts!.alchemy!.known.oilGoods.includes(itemKind)).sort((a, b) => Number(count(b.itemKind) > 0) - Number(count(a.itemKind) > 0) || this.priceOf(a.itemKind) - this.priceOf(b.itemKind));
  }
  private picked(): Pair {
    const mixture = this.mixture; if (mixture === null) return this.pair;
    const [a, b] = mixture.pair.map((property) => this.waysTo(property, mixture.bases[0]!)), pick = (list: readonly Pick[], chosen: Pick | null) => list.find((one) => one.itemKind === chosen?.itemKind && one.way === chosen.way) ?? list[0] ?? null;
    return [pick(a!, this.pair[0]), pick(b!, this.pair[1])];
  }
  private baseNow(): AlchemyBase { const mixture = this.mixture; return mixture === null || mixture.bases.includes(this.base) ? this.base : mixture.bases[0]!; }
  private sizeNow(): AlchemySize { const mixture = this.mixture; if (mixture === null || mixture.outputs.length === 1) return 0; const level = this.facts!.level(mixture.track); return ([2, 1, 0] as const).find((size) => size <= this.size && level >= LEVELS[size]) ?? 0; }
  /** Everything one batch takes, with what is in the bag. */
  private needs(pair: Pair, base: AlchemyBase, size: AlchemySize, mixture: AlchemyMixture | null): Map<string, number> {
    const needs = new Map<string, number>(), add = (itemKind: string, count: number) => needs.set(itemKind, (needs.get(itemKind) ?? 0) + count);
    for (const pick of pair) if (pick !== null) add(pick.itemKind, alchemyPortion(this.priceOf(pick.itemKind), base, size) ?? 1);
    add(base, alchemyBaseAmount(base)); if (size === 2) for (const { itemKind, quantity } of mixture?.fine ?? []) add(itemKind, quantity);
    return needs;
  }
  private missing(needs: ReadonlyMap<string, number>): string | null { for (const [itemKind, count] of needs) { const short = count - this.facts!.count(itemKind); if (short > 0) return `Missing ${short} ${this.nameOf(itemKind)}`; } return null; }

  notebook(): NotebookModel | null {
    const facts = this.facts, known = facts?.alchemy?.known;
    if (!facts || !known) return null;
    const numb = (known.tasteTick ?? 0n) > this.tick();
    const properties = (itemKind: string) => ALCHEMY_WAYS.map((way) => known.traits[traitKey(itemKind, way)]?.property ?? null);
    const plants = [...new Set(Object.keys(known.traits).map((key) => key.split(':')[0]!))].map((itemKind) => ({
      itemKind, name: this.nameOf(itemKind), properties: properties(itemKind),
    }));
    const mixtures = known.mixtures.map(({ outputs, pair, bases, clean }) => ({
      itemKind: outputs[0]!, name: this.nameOf(outputs[0]!), pair, clean, bases: bases.map((base) => this.nameOf(base)).join(' / '),
    }));
    const trials = known.barren.map((entry) => {
      const [pair, base] = entry.split('@') as [string, string];
      return { pair: pair.split('+') as AlchemyProperty[], base: this.nameOf(base), wrongBase: known.wrongBase?.includes(entry) ?? false };
    });
    const studies: NotebookModel['studies'][number][] = [];
    for (const { itemKind, quantity } of facts.carried) {
      const tags = facts.registry.items.get(`item:${itemKind}`)?.tags ?? [];
      const info = { itemKind, quantity, name: this.nameOf(itemKind) };
      if (itemKind === 'herbal') studies.push({ ...info, kind: 'book', gifts: [], done: known.herbalComplete === true });
      else if (tags.includes(ALCHEMY_INGREDIENT)) {
        const gifts = properties(itemKind);
        studies.push({ ...info, kind: 'taste', gifts, done: gifts[0] !== null });
      } else if (tags.includes('alchemy.mixture') || tags.includes('alchemy.vial')) {
        const learnt = known.mixtures.find((one) => one.outputs.some((output) => output === itemKind || `long_${output}` === itemKind));
        studies.push({ ...info, kind: 'vial', gifts: learnt?.pair ?? [], done: !!learnt });
      }
    }
    studies.sort((a, b) => Number(a.done) - Number(b.done));
    const coating = facts.alchemy?.coating;
    return { plants, mixtures, trials, studies, numb, stirs: known.stirs, ...(coating ? {
      coating: `${this.nameOf(coating.weapon)} · ${this.nameOf(coating.item)} · ${coating.left} hits left`,
    } : {}) };
  }

  model(): UiAlchemyModel {
    const facts = this.facts!, own = facts.alchemy, head = { id: 'alchemy', title: facts.title };
    if (own === null) return { ...head, working: null, choosing: { choices: [], chosen: '', name: facts.title, line: 'Nobody here knows this craft yet', output: null, goods: [null, null], ways: [[], []], way: ['', ''], bases: [], base: '', sizes: [], size: '', more: '', bag: [], jars: [], status: { state: 'off', text: 'Not ready yet' }, begin: false, again: null } };
    return own.desk.work === null ? { ...head, working: null, choosing: this.choosing(own) } : { ...head, choosing: null, working: this.working(own, own.desk.work) };
  }
  private choosing(own: OwnAlchemy): UiAlchemyChoosing {
    if (this.chosen === null || (this.chosen !== TRY && this.mixture === null)) this.chosen = this.mixtures[0]?.id ?? TRY;
    const facts = this.facts!, mixture = this.mixture, base = this.baseNow(), size = this.sizeNow(), pair = this.picked(), needs = this.needs(pair, base, size, mixture), short = pair.includes(null) ? null : this.missing(needs), { desk } = own, now = this.tick();
    const goods = (pick: Pick | null): UiAlchemyGoods | null => {
      if (pick === null) return null; const count = alchemyPortion(this.priceOf(pick.itemKind), base, size) ?? 1, carried = facts.count(pick.itemKind);
      return { itemKind: pick.itemKind, name: this.nameOf(pick.itemKind), count, carried, property: this.trait(pick)?.property ?? null, how: HOW[pick.way], state: `Have ${carried}`, done: carried >= needs.get(pick.itemKind)! };
    };
    const ways = (pick: Pick | null): readonly UiAlchemyOption[] => mixture !== null || pick === null ? [] : ALCHEMY_WAYS.map((way) => ({ id: way, label: DO[way] }));
    const choices = [{ id: TRY, name: 'Try something', output: null, able: true }, ...this.mixtures.map((one) => {
      const picks = one.pair.map((property) => this.waysTo(property, one.bases[0]!)[0] ?? null) as unknown as Pair, able = !picks.includes(null) && this.missing(this.needs(picks, one.bases[0]!, 0, one)) === null;
      return { id: one.id, name: this.nameOf(one.outputs[0]!), output: { itemKind: one.outputs[0]!, quantity: 1 }, able };
    })];
    const unknown = mixture !== null && pair.includes(null), made = mixture === null ? null : alchemyYield(mixture, size, 0, base), found = mixture === null && pair[0] !== null && pair[1] !== null && this.trait(pair[0]) && this.trait(pair[1]) ? this.pairNote(own, pair as readonly [Pick, Pick], base) : null;
    const repeat = desk.repeat, wait = repeat === null ? 0 : Number(repeat.endsTick - now), glass = made === null ? 4 : made.quantity, glassShort = glass - facts.count(ALCHEMY_VIAL);
    const status = repeat !== null ? wait > 0 ? { state: 'working' as const, text: `As last time: ${seconds(wait)}` } : { state: 'ready' as const, text: 'Finished. Take it' }
      : this.news !== null && this.now() < this.news.until ? { state: 'ready' as const, text: this.news.text }
        : desk.jars.length >= 3 ? { state: 'needs' as const, text: 'All three jars are full' } : unknown ? { state: 'needs' as const, text: 'Find out what gives this' } : pair.includes(null) ? { state: 'off' as const, text: 'Choose two goods' }
          : short !== null ? { state: 'needs' as const, text: short } : glassShort > 0 ? { state: 'needs' as const, text: `Missing ${glassShort} ${this.nameOf(ALCHEMY_VIAL)}` } : found !== null ? { state: 'waiting' as const, text: found } : { state: 'ready' as const, text: 'You have all it needs' };
    const level = mixture === null ? 0 : facts.level(mixture.track), clean = mixture !== null && 'clean' in mixture && mixture.clean === true, last = mixture === null || size > 1 ? null : alchemyRepeat(mixture, size, base);
    return {
      choices, chosen: this.chosen, name: mixture === null ? 'Try something' : this.nameOf(mixture.outputs[size]!), line: mixture === null ? 'Two goods, one base. The notebook keeps what you find.' : `${made!.quantity} at once, when every step is clean`, output: made,
      goods: [goods(pair[0]), goods(pair[1])], ways: [ways(pair[0]), ways(pair[1])], way: [pair[0]?.way ?? '', pair[1]?.way ?? ''],
      bases: (mixture?.bases ?? ALCHEMY_BASES).filter((one) => one === 'water' || mixture !== null || facts.count(one) > 0).map((one) => ({ id: one, label: one === 'sunflower_oil' ? 'Oil' : one === 'water' ? 'Water' : 'Spirit' })), base,
      sizes: mixture === null || mixture.outputs.length === 1 ? [] : SIZES.map((label, at) => ({ id: String(at), label, disabled: level < LEVELS[at]! })), size: String(size),
      more: size === 2 ? `Also ${(mixture?.fine ?? []).map(({ itemKind, quantity }) => `${quantity} ${this.nameOf(itemKind)}`).join(', ')}. Only by hand, and only when clean.` : '',
      bag: facts.carried.filter(({ itemKind }) => facts.registry.items.get(`item:${itemKind}`)?.tags.includes(ALCHEMY_INGREDIENT) === true),
      jars: desk.jars.map((jar) => { const left = Number((jar.settleTick ?? 0n) + SETTLE_TICKS[jar.size]! - now), known = this.outcome(jar); return { name: known === null ? jar.goods.map(({ itemKind }) => this.nameOf(itemKind)).join(' and ') : this.nameOf(known.outputs[jar.size] ?? known.outputs[0]!), itemKind: jar.goods[0].itemKind, text: left > 0 ? seconds(left) : 'Clear', clear: left <= 0 }; }),
      status, begin: repeat === null && desk.jars.length < 3 && !pair.includes(null) && short === null,
      again: repeat !== null ? { label: wait > 0 ? 'Working' : 'Take it', able: wait <= 0, ready: wait <= 0 } : !clean || last === null ? null : { label: 'As last time', able: short === null && facts.count(ALCHEMY_VIAL) >= last.quantity && !pair.includes(null), ready: false },
    };
  }
  /** What the notes say about a pair whose properties are both known. */
  private pairNote(own: OwnAlchemy, [a, b]: readonly [Pick, Pick], base: AlchemyBase): string | null {
    const first = this.trait(a)!.property, second = this.trait(b)!.property;
    if (own.known.mixtures.some((one) => pairKey(...one.pair) === pairKey(first, second) && one.bases.includes(base))) return null;
    return own.known.barren.includes(`${pairKey(first, second)}@${base}`) ? 'These two do nothing together' : 'Nobody has told you of this pair';
  }
  /** The mixture this work will be, if the player knows it. */
  private outcome(work: AlchemyWork): AlchemyMixture | null { const known = this.facts?.alchemy?.known; return known === undefined ? null : mixtureOf(known, work.goods, work.base); }

  private working(own: OwnAlchemy, work: AlchemyWork): UiAlchemyWorking {
    const mixture = this.outcome(work), steps = alchemyStepsOf(work), slips = slipsOf(work), at = work.goods[work.at], trait = this.trait(at), hands = mixture !== null && own.forgiven.includes(mixture.hand) ? 1 : 0;
    const promised = mixture === null ? null : alchemyYield(mixture, work.size, Math.max(0, slips - hands), work.base), cooked = cookedBy(work, own.known, this.tick());
    const goods = (index: 0 | 1): UiAlchemyGoods => { const one = work.goods[index]; return { itemKind: one.itemKind, name: this.nameOf(one.itemKind), count: alchemyPortion(this.priceOf(one.itemKind), work.base, work.size) ?? 1, property: this.trait(one)?.property ?? null, how: HOW[one.way], ...this.stateOf(work, index, cooked[index]) }; };
    const [aside, primary] = this.actions(work);
    return {
      name: mixture === null ? 'Something new' : this.nameOf(mixture.outputs[work.size] ?? mixture.outputs[0]!), line: mixture === null ? 'You are trying this out' : 'You know this mixture', output: promised,
      step: work.step, steps: steps.map((step) => ({ step, clean: work.steps.find((one) => one.step === step)?.clean ?? null })),
      caption: work.step === 'grind' ? this.nameOf(at.itemKind) : work.step === 'heat' ? 'The fire' : work.step === 'distil' ? 'What comes over' : 'Into the base', words: work.step === 'grind' ? GRAIN : work.step === 'heat' ? FIRE : work.step === 'distil' ? RUN : POUR,
      mark: work.step === 'grind' ? trait?.grain ?? null : work.step === 'heat' ? this.heatMark(work, cooked) : work.step === 'distil' ? trait?.heart ?? null : MIX_MARK,
      goods: [goods(0), goods(1)], put: [0, 1].map((index) => work.step === 'heat' && work.goods[index]!.way === 'heated' && !work.goods[index]!.inPot) as unknown as readonly [boolean, boolean],
      promise: hands > 0 && slips > 0 ? 'One slip is forgiven' : slips === 0 ? 'So far all clean' : slips === 1 ? 'One slip' : `${slips} slips`, promised: promised === null ? '' : `${promised.quantity} at the end`, away: isUntouched(work) ? 'Put away' : 'Pour away', aside, primary,
    };
  }
  /** The heat of what still has to cook, and of all that is in the pot when that can be met at once. */
  private heatMark(work: AlchemyWork, cooked: readonly [AlchemyGoods, AlchemyGoods]): AlchemyMark | null {
    const marks = cooked.flatMap((goods) => { const trait = this.trait(goods); return goods.way !== 'heated' || trait?.heat === undefined ? [] : [{ goods, trait, heat: trait.heat }]; }), open = marks.filter(({ goods, trait }) => !isCooked(goods, trait));
    // The one that takes longest goes in first, so its heat is shown first.
    const inPot = open.filter(({ goods }) => goods.inPot), next = (inPot.length > 0 ? inPot : open).sort((a, b) => b.trait.turns! - a.trait.turns!)[0] ?? marks[0];
    if (next === undefined) return null; const other = inPot.find((one) => one !== next); if (other === undefined) return next.heat;
    const from = Math.max(next.heat.from, other.heat.from), to = Math.min(next.heat.to, other.heat.to); return to > from ? { from, to } : next.heat;
  }
  private stateOf(work: AlchemyWork, index: 0 | 1, cooked: AlchemyGoods): { readonly state: string; readonly done: boolean } {
    const { way } = cooked, trait = this.trait(cooked), steps = alchemyStepsOf(work), here = steps.indexOf(work.step), last = steps.indexOf(way === 'ground' ? 'grind' : way === 'heated' ? 'heat' : 'distil');
    if (here > last || (work.step === 'grind' && way !== 'heated' && index < work.at) || (work.step === 'distil' && way === 'distilled' && index < work.at)) return { state: 'Its gift is out', done: true };
    if (way !== 'heated') return { state: work.step === 'grind' ? index === work.at ? 'In the mortar' : 'Waits' : work.step === 'distil' && index === work.at && work.runTick !== null ? 'Runs over' : work.step === 'heat' ? 'Ground' : 'Waits', done: false };
    if (work.step !== 'heat' || !cooked.inPot) return { state: 'Waits', done: false };
    if (trait === undefined) return { state: 'In the pot', done: false };
    if (cooked.scaldTicks > SCALD_TICKS) return { state: 'Boiled away', done: false };
    return isCooked(cooked, trait) ? { state: 'Ready', done: true } : { state: `${Math.floor(cooked.cookedTicks / TURN_TICKS)} of ${trait.turns!} turns`, done: false };
  }
  private actions(work: AlchemyWork): readonly [UiAlchemyAction | null, UiAlchemyAction] {
    if (work.step === 'grind') return [{ id: 'ground', label: 'Enough', icon: 'check' }, { id: 'stroke', label: 'Grind' }];
    if (work.step === 'heat') return [{ id: 'off', label: 'Take off', disabled: work.goods.some(({ way, inPot }) => way === 'heated' && !inPot) }, { id: 'pump', label: 'Pump', icon: 'flame' }];
    if (work.step === 'distil') return [null, work.runTick === null ? { id: 'light', label: 'Light it', icon: 'flame' } : work.tapTick === null ? { id: 'tap', label: 'Open the tap', icon: 'drop' } : { id: 'shut', label: 'Shut the tap', icon: 'drop' }];
    return [{ id: 'fill', label: 'Fill', icon: 'collect', disabled: work.poured === 0 }, { id: 'pour', label: 'Pour', icon: 'drop' }];
  }

  /** Asked for on every picture: the needle, the picture and one line about what to do now. */
  motion(): UiAlchemyMotion {
    const own = this.facts?.alchemy, work = own?.desk.work, now = this.tick(), turn = Math.floor(this.now() / 260) % 2, busy = this.now() - this.moved < Number(HAND_TICKS) * TICK_MS;
    const says = (state: UiAlchemyMotion['status']['state'], text: string) => ({ state, text });
    if (!own || !work) return { needle: 0, note: '', picture: 'whole', frame: 0, status: says('off', '') };
    const goods = work.goods[work.at], trait = this.trait(goods);
    if (work.step === 'grind') {
      const mark = trait?.grain, { grain } = goods, picture: UiAlchemyPicture = grain < 240 ? 'whole' : grain < 450 ? 'coarse' : 'fine';
      return { needle: grain, note: grain === 0 ? '' : `${Math.round(grain / 90)} strokes`, picture, frame: busy ? 1 : 0, status: mark === undefined ? says('waiting', 'How fine? You do not know yet') : grain < mark.from ? says('working', 'Finer') : within(grain, mark) ? says('ready', 'Just right. Enough') : says('full', 'Too fine: this is a slip') };
    }
    if (work.step === 'heat') {
      const fire = fireAt(work, now), cooked = cookedBy(work, own.known, now), mark = this.heatMark(work, cooked), heated = cooked.filter(({ way }) => way === 'heated'), wait = heated.filter(({ inPot }) => !inPot), traits = heated.map((one) => this.trait(one));
      const picture: UiAlchemyPicture = fire < 60 ? 'cold' : fire < 475 ? 'warm' : fire < 730 ? 'simmer' : 'boil', ready = heated.every((one, at) => traits[at] !== undefined && one.inPot && isCooked(one, traits[at])), first = [...wait].sort((a, b) => (this.trait(b)?.turns ?? 0) - (this.trait(a)?.turns ?? 0))[0];
      const inPot = heated.find((one) => one.inPot), left = inPot && this.trait(inPot) ? this.trait(inPot)!.turns! * TURN_TICKS - inPot.cookedTicks : 0, later = wait[0] && this.trait(wait[0])?.turns;
      const status = ready ? says('ready', 'Done. Take it off') : wait.length === heated.length ? says('working', first && this.trait(first) ? `Put in the ${this.nameOf(first.itemKind)} first` : 'Put something into the pot') : later !== undefined && left <= later * TURN_TICKS ? says('working', `Now the ${this.nameOf(wait[0]!.itemKind)}`)
        : mark === null ? says('waiting', 'How hot? You do not know yet') : fire < mark.from ? says('needs', 'Too cold: pump') : within(fire, mark) ? says('working', 'Just right. Hold it there') : says('full', 'Too hot: let it sink');
      return { needle: fire, note: 'sinks by itself', picture, frame: picture === 'cold' ? 0 : turn, status };
    }
    if (work.step === 'distil') {
      const run = runAt(work, now), heart = trait?.heart, open = work.tapTick !== null, tapped = open ? runAt(work, work.tapTick!) : 0;
      const status = work.runTick === null ? says('off', `Light it under the ${this.nameOf(goods.itemKind)}`) : heart === undefined ? says('waiting', open ? 'Shut it when it seems right' : 'Which part? You do not know yet') : run < heart.from ? says(open ? 'full' : 'waiting', open ? 'Cloudy: too early' : 'Wait for the heart') : run <= heart.to ? says('working', open ? run > heart.to - 120 ? 'Shut it now' : 'Clear: this is the heart' : 'Open it now') : says('full', 'Last drops: shut it');
      return { needle: run, note: open ? `open since ${Math.round(tapped / 10)}` : '', picture: work.runTick === null ? 'still' : open ? 'catch' : 'run', frame: work.runTick === null ? 0 : turn, status };
    }
    const { poured } = work, frame = Math.min(4, Math.floor(poured / 160));
    return { needle: poured, note: '', picture: 'pour', frame, status: poured < MIX_MARK.from ? says('working', 'Pour up to the mark') : within(poured, MIX_MARK) ? says('ready', 'The right strength. Fill it') : says('full', 'Too strong: this is a slip') };
  }

  // ---- what the player does ----
  choose(id: string): void { if (this.chosen === id) return; this.chosen = id; this.pair = [null, null]; this.next = 0; this.news = null; this.changed(); }
  pick(itemKind: string): void {
    const mixture = this.mixture;
    if (mixture !== null) {
      // Something else that brings the same property takes the place; anything else begins a try of its own.
      const at = mixture.pair.findIndex((property) => this.waysTo(property, this.baseNow()).some((one) => one.itemKind === itemKind));
      if (at >= 0) { const way = this.waysTo(mixture.pair[at]!, this.baseNow()).find((one) => one.itemKind === itemKind)!; this.pair = at === 0 ? [way, this.picked()[1]] : [this.picked()[0], way]; this.changed(); return; }
      this.chosen = TRY; this.pair = [null, null]; this.next = 0;
    }
    const known = ALCHEMY_WAYS.find((way) => this.trait({ itemKind, way }) !== undefined) ?? 'ground', one = { itemKind, way: known };
    this.pair = this.next === 0 ? [one, this.pair[1]] : [this.pair[0], one]; this.next = this.next === 0 ? 1 : 0; this.changed();
  }
  /** A press on one of the two goods: the next way one knows, or out with it. */
  goods(at: 0 | 1): void {
    const mixture = this.mixture;
    if (mixture === null) { this.pair = at === 0 ? [null, this.pair[1]] : [this.pair[0], null]; this.next = at; this.changed(); return; }
    const list = this.waysTo(mixture.pair[at], this.baseNow()), pair = this.picked(), here = list.findIndex((one) => one.itemKind === pair[at]?.itemKind && one.way === pair[at]?.way), next = list[(here + 1) % Math.max(1, list.length)] ?? null;
    this.pair = at === 0 ? [next, pair[1]] : [pair[0], next]; this.changed();
  }
  way(at: 0 | 1, way: string): void { const pick = this.pair[at]; if (pick === null) return; const next = { ...pick, way: way as AlchemyWay }; this.pair = at === 0 ? [next, this.pair[1]] : [this.pair[0], next]; this.changed(); }
  setBase(id: string): void { this.base = id as AlchemyBase; this.changed(); }
  setSize(id: string): void { this.size = Number(id) as AlchemySize; this.changed(); }
  begin(again: boolean): void {
    if (again && this.facts?.alchemy?.desk.repeat) { this.commands.take(); return; }
    const [a, b] = this.picked(); if (a === null || b === null) return; this.news = null;
    this.commands.begin({ first: a.itemKind, firstWay: a.way, second: b.itemKind, secondWay: b.way, base: this.baseNow(), size: this.sizeNow(), again });
  }
  jar(at: number): void { this.commands.hand('draw', at); }
  put(at: 0 | 1): void { this.commands.hand('put', at); }
  away(): void { this.filled = null; this.commands.putAway(); }
  /** A stroke, a pump and a splash take their time; a press meanwhile is kept, never lost. */
  act(id: string): void {
    if (id === 'fill') {
      const work = this.facts?.alchemy?.desk.work;
      if (!work) return;
      const mixed = endMixing(work);
      if (!mixed.ok) return;
      this.filled = mixed.work;
      this.commands.fill(); return;
    }
    if (id !== 'stroke' && id !== 'pump' && id !== 'pour') { this.commands.hand(id, 0); return; }
    if (!this.free()) { this.waiting = id; return; }
    this.moved = this.now(); this.waiting = null; this.commands.hand(id, 0);
  }
  private free(): boolean { return this.now() - this.moved >= Number(HAND_TICKS) * TICK_MS && this.tick() >= (this.facts?.alchemy?.desk.work?.freeTick ?? 0n); }
  /** Lets a kept press happen as soon as the hands are free. */
  step(): void { if (this.waiting !== null && this.free()) { const id = this.waiting; this.waiting = null; if (this.facts?.alchemy?.desk.work && this.actions(this.facts.alchemy.desk.work)[1].id === id) this.act(id); } }
  /** The space bar does the next thing, E ends a step, 1 and 2 put the goods into the pot. */
  key(key: string): boolean {
    const work = this.facts?.alchemy?.desk.work; if (!work) return false; const [aside, primary] = this.actions(work);
    if (key === ' ') { this.act(primary.id); return true; }
    if (key.toLowerCase() === 'e') { if (aside && aside.disabled !== true) this.act(aside.id); return true; }
    if (key === '1' || key === '2') { const at = key === '1' ? 0 : 1; if (work.step === 'heat' && work.goods[at].way === 'heated' && !work.goods[at].inPot) this.put(at); return true; }
    return false;
  }
}
/** The mark of a settled jar, for whoever paints one. */
export const jarShare = (work: AlchemyWork, now: bigint): number => settledAt(work, now) / SETTLE_MARK.from;
