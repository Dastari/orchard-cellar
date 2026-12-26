/** The handwork of alchemy (wiki: Roadmap/Chemistry): grind, heat, distil, settle, mix. This module knows how the bench
 * behaves. It does not know what any plant does: that is a matter of finding out, stays on the server
 * (`AlchemyLore`) and reaches a player only as notes of their own. Every step is one bar from 0 to 1000 with a place on
 * it that is right. Nothing here is luck, and nothing needs a quick hand. */

export const ALCHEMY_WAYS = ['ground', 'heated', 'distilled'] as const;
/** How an ingredient is treated. Each way brings out another property. */
export type AlchemyWay = typeof ALCHEMY_WAYS[number];
export const ALCHEMY_STEPS = ['grind', 'heat', 'distil', 'settle', 'mix'] as const;
export type AlchemyStep = typeof ALCHEMY_STEPS[number];
export const ALCHEMY_PROPERTIES = ['warm', 'cool', 'rousing', 'calming', 'mending', 'cleansing', 'bright', 'feeding', 'lively', 'binding', 'biting', 'numbing'] as const;
export type AlchemyProperty = typeof ALCHEMY_PROPERTIES[number];
/** What the two goods are mixed into. Water and spirit are drunk or poured out, oil sticks to a blade. */
export const ALCHEMY_BASES = ['water', 'sunflower_oil', 'clear_spirit'] as const;
export type AlchemyBase = typeof ALCHEMY_BASES[number];
/** What the experience of a mixture counts for: what it is for decides. */
export const ALCHEMY_TRACKS = ['magic', 'farming', 'combat'] as const;
export type AlchemyTrack = typeof ALCHEMY_TRACKS[number];
/** Whose own part it is. Their members have the better hand at it. */
export const ALCHEMY_HANDS = ['healing', 'mages', 'farmers', 'blades'] as const;
export type AlchemyHand = typeof ALCHEMY_HANDS[number];
export const ALCHEMY_SIZES = ['minor', 'standard', 'greater'] as const;
/** 0 minor, 1 standard, 2 greater. */
export type AlchemySize = 0 | 1 | 2;

/** A place on the bar of a step, from 0 to 1000. */
export interface AlchemyMark { readonly from: number; readonly to: number }
/** What is right for one way of treating one ingredient. */
export interface AlchemyTrait {
  readonly property: AlchemyProperty;
  /** How fine it is ground. Needed when it is ground or distilled. */ readonly grain?: AlchemyMark;
  /** How hot, and for how many turns of the pot. Needed when it is heated. */ readonly heat?: AlchemyMark; readonly turns?: number;
  /** The clear part of what comes over. Needed when it is distilled. */ readonly heart?: AlchemyMark;
}
export interface AlchemyMixture {
  readonly id: string; readonly pair: readonly [AlchemyProperty, AlchemyProperty];
  /** Bases it holds in. */ readonly bases: readonly AlchemyBase[];
  /** Items by size. One entry: it has no sizes, and clean work gives one more instead. */ readonly outputs: readonly string[];
  /** The fine ingredients one batch of the greatest size takes. */ readonly fine?: readonly { readonly itemKind: string; readonly quantity: number }[];
  readonly hand: AlchemyHand; readonly track: AlchemyTrack; readonly experience: number;
  /** Known to everybody who opens a bench. */ readonly first?: boolean;
}
/** Everything there is to find out. Lives in a private table and never reaches a client as a whole. */
export interface AlchemyLore {
  readonly traits: Readonly<Record<string, AlchemyTrait>>;
  readonly mixtures: readonly AlchemyMixture[];
  /** The only goods that keep their gift in oil. */ readonly oilGoods: readonly string[];
  /** The guild whose members have the better hand, by whose part it is. */ readonly guilds?: Readonly<Partial<Record<AlchemyHand, string>>>;
}
export const traitKey = (itemKind: string, way: AlchemyWay): string => `${itemKind}:${way}`;
export const pairKey = (a: AlchemyProperty, b: AlchemyProperty): string => [a, b].sort().join('+');

// ---- amounts: worked out from prices everybody knows, so an amount gives nothing away ----

/** Each of the two goods is worth at least this much for the smallest batch. So no mixture earns money in a shop. */
export const ALCHEMY_PORTION_WORTH = 48;
/** How many vials a batch fills. */
export const ALCHEMY_VIALS = 4, ALCHEMY_FLASKS = 2;
export const ALCHEMY_VIAL = 'glass_tube', ALCHEMY_DREGS = 'alchemy_dregs';
/** Pieces of one ingredient for a batch, or null when a shop pays nothing for it. Oil takes twice as much. */
export function alchemyPortion(sellPrice: number, base: AlchemyBase, size: AlchemySize = 0): number | null {
  return sellPrice > 0 ? Math.ceil(ALCHEMY_PORTION_WORTH / sellPrice) * (base === 'sunflower_oil' ? 2 : 1) * (size + 1) : null;
}
export const alchemyBaseAmount = (base: AlchemyBase): number => base === 'sunflower_oil' ? 2 : 1;

// ---- the work ----

/** One stroke in the mortar, one pump of the bellows, one splash into the base. */
export const GRIND_STROKE = 90, PUMP_HEAT = 170, POUR_SPLASH = 80;
/** The fire sinks this much in a tick. A pump therefore lasts a little more than four seconds. */
export const FIRE_SINKS = 2;
/** One turn of the pot is two seconds at the right heat. */
export const TURN_TICKS = 40;
/** Too hot for longer than this spoils the gift. */
export const SCALD_TICKS = 30;
/** What comes over runs from the first cloud to the last drops in ten seconds. */
export const RUN_PER_TICK = 5;
/** So much of the first cloud or the last drops does no harm. */
export const HEART_SLACK = 70;
/** A stroke, pump or splash may follow the last one after this. */
export const HAND_TICKS = 6n;
/** How long a jar needs to clear, by size. */
export const SETTLE_TICKS: readonly bigint[] = [1_200n, 2_400n, 3_600n];
export const ALCHEMY_JARS = 3;
/** "As last time": one batch while somebody stands there. */
export const REPEAT_TICKS = 300n;
/** The clear part of the bar while a jar settles, and the right strength in the base. */
export const SETTLE_MARK: AlchemyMark = { from: 667, to: 1_000 }, MIX_MARK: AlchemyMark = { from: 400, to: 680 };

export interface AlchemyGoods {
  readonly itemKind: string; readonly way: AlchemyWay;
  /** Where the grain stands. */ readonly grain: number;
  /** Whether it is in the pot, how long it had its own heat, and how long it was too hot. */
  readonly inPot: boolean; readonly cookedTicks: number; readonly scaldTicks: number;
}
export interface AlchemyWork {
  readonly id: number; readonly base: AlchemyBase; readonly size: AlchemySize;
  readonly goods: readonly [AlchemyGoods, AlchemyGoods];
  readonly step: AlchemyStep;
  /** Which of the goods is in hand while grinding or at the still. */ readonly at: 0 | 1;
  /** The fire as it was at `fireTick`. */ readonly fire: number; readonly fireTick: bigint;
  /** When the still began to run, and when its tap was opened. */ readonly runTick: bigint | null; readonly tapTick: bigint | null;
  readonly settleTick: bigint | null;
  readonly poured: number;
  /** The steps that are done, and whether each was clean. */ readonly steps: readonly { readonly step: AlchemyStep; readonly clean: boolean }[];
  /** When the hands are free again. */ readonly freeTick: bigint;
}
export type AlchemyRefusal = 'hands_are_busy' | 'wrong_step' | 'already_in_the_pot' | 'nothing_in_the_pot' | 'tap_is_open' | 'tap_is_shut' | 'nothing_poured';
export type AlchemyResult = { readonly ok: true; readonly work: AlchemyWork } | { readonly ok: false; readonly code: AlchemyRefusal };
const no = (code: AlchemyRefusal): AlchemyResult => ({ ok: false, code });
const inside = (value: number, mark: AlchemyMark): boolean => value >= mark.from && value <= mark.to;
const traitOf = (lore: Pick<AlchemyLore, 'traits'>, goods: AlchemyGoods): AlchemyTrait | undefined => lore.traits[traitKey(goods.itemKind, goods.way)];

/** The steps this work goes through. What is only heated is never ground, and without a still nothing comes over. */
export function alchemyStepsOf(work: Pick<AlchemyWork, 'goods'>): readonly AlchemyStep[] {
  const ways = work.goods.map(({ way }) => way);
  return ALCHEMY_STEPS.filter((step) => step === 'grind' ? ways.some((way) => way !== 'heated') : step === 'heat' ? ways.includes('heated') : step === 'distil' ? ways.includes('distilled') : true);
}
const needsStep = (goods: AlchemyGoods, step: AlchemyStep): boolean =>
  step === 'grind' ? goods.way !== 'heated' : step === 'heat' ? goods.way === 'heated' : step === 'distil' && goods.way === 'distilled';

export function beginAlchemy(id: number, first: { readonly itemKind: string; readonly way: AlchemyWay }, second: { readonly itemKind: string; readonly way: AlchemyWay }, base: AlchemyBase, size: AlchemySize, now: bigint): AlchemyWork {
  const goods = ({ itemKind, way }: { readonly itemKind: string; readonly way: AlchemyWay }): AlchemyGoods => ({ itemKind, way, grain: 0, inPot: false, cookedTicks: 0, scaldTicks: 0 });
  const both = [goods(first), goods(second)] as const, step = alchemyStepsOf({ goods: both })[0]!;
  return { id, base, size, goods: both, step, at: needsStep(both[0], step) ? 0 : 1, fire: 0, fireTick: now, runTick: null, tapTick: null, settleTick: null, poured: 0, steps: [], freeTick: now };
}

const handsBusy = (work: AlchemyWork, now: bigint): boolean => now < work.freeTick;
const withGoods = (work: AlchemyWork, at: 0 | 1, change: Partial<AlchemyGoods>): readonly [AlchemyGoods, AlchemyGoods] =>
  at === 0 ? [{ ...work.goods[0], ...change }, work.goods[1]] : [work.goods[0], { ...work.goods[1], ...change }];

/** Goes on to the next step, remembering how this one went. */
function nextStep(work: AlchemyWork, clean: boolean, now: bigint): AlchemyWork {
  const order = alchemyStepsOf(work), step = order[order.indexOf(work.step) + 1] ?? 'mix';
  return { ...work, step, at: needsStep(work.goods[0], step) || !needsStep(work.goods[1], step) ? 0 : 1, steps: [...work.steps, { step: work.step, clean }], fire: 0, fireTick: now, runTick: null, tapTick: null, ...(step === 'settle' ? { settleTick: now } : {}) };
}

// grind
export function strokeMortar(work: AlchemyWork, now: bigint): AlchemyResult {
  if (work.step !== 'grind') return no('wrong_step');
  if (handsBusy(work, now)) return no('hands_are_busy');
  return { ok: true, work: { ...work, goods: withGoods(work, work.at, { grain: Math.min(1_000, work.goods[work.at].grain + GRIND_STROKE) }), freeTick: now + HAND_TICKS } };
}
/** The grain is as wanted: the second of the goods comes into the mortar, or the step is over. */
export function endGrinding(work: AlchemyWork, lore: Pick<AlchemyLore, 'traits'>, now: bigint): AlchemyResult {
  if (work.step !== 'grind') return no('wrong_step');
  if (work.at === 0 && needsStep(work.goods[1], 'grind')) return { ok: true, work: { ...work, at: 1 } };
  const clean = work.goods.every((goods) => { const grain = traitOf(lore, goods)?.grain; return !needsStep(goods, 'grind') || grain === undefined || inside(goods.grain, grain); });
  return { ok: true, work: nextStep(work, clean, now) };
}

// heat
export const fireAt = (work: Pick<AlchemyWork, 'fire' | 'fireTick'>, now: bigint): number => Math.max(0, work.fire - FIRE_SINKS * Number(now > work.fireTick ? now - work.fireTick : 0n));
/** Ticks that a sinking fire spent inside a mark, and above it. */
export function fireSpent(fire: number, ticks: number, mark: AlchemyMark): { readonly inside: number; readonly above: number } {
  const until = (level: number) => Math.min(ticks, Math.max(0, Math.ceil((fire - level) / FIRE_SINKS)));
  const above = until(mark.to), under = Math.min(ticks, Math.max(0, Math.floor((fire - mark.from) / FIRE_SINKS) + 1));
  return { above, inside: Math.max(0, (fire < mark.from ? 0 : under) - above) };
}
/** What the pot has done to its goods by now. A gift that is ready no longer grows, but it can still be scalded. */
export function cookedBy(work: AlchemyWork, lore: Pick<AlchemyLore, 'traits'>, now: bigint): readonly [AlchemyGoods, AlchemyGoods] {
  const ticks = Number(now > work.fireTick ? now - work.fireTick : 0n);
  const cook = (goods: AlchemyGoods): AlchemyGoods => {
    const mark = traitOf(lore, goods)?.heat; if (!goods.inPot || mark === undefined) return goods;
    const spent = fireSpent(work.fire, ticks, mark);
    return { ...goods, cookedTicks: goods.cookedTicks + spent.inside, scaldTicks: goods.scaldTicks + spent.above };
  };
  return [cook(work.goods[0]), cook(work.goods[1])];
}
const settleFire = (work: AlchemyWork, lore: Pick<AlchemyLore, 'traits'>, now: bigint): AlchemyWork => ({ ...work, goods: cookedBy(work, lore, now), fire: fireAt(work, now), fireTick: now });
export function pumpFire(work: AlchemyWork, lore: Pick<AlchemyLore, 'traits'>, now: bigint): AlchemyResult {
  if (work.step !== 'heat') return no('wrong_step');
  if (handsBusy(work, now)) return no('hands_are_busy');
  const now_ = settleFire(work, lore, now);
  return { ok: true, work: { ...now_, fire: Math.min(1_000, now_.fire + PUMP_HEAT), freeTick: now + HAND_TICKS } };
}
export function putInPot(work: AlchemyWork, lore: Pick<AlchemyLore, 'traits'>, at: 0 | 1, now: bigint): AlchemyResult {
  if (work.step !== 'heat' || !needsStep(work.goods[at], 'heat')) return no('wrong_step');
  if (work.goods[at].inPot) return no('already_in_the_pot');
  const burning = settleFire(work, lore, now);
  return { ok: true, work: { ...burning, goods: withGoods(burning, at, { inPot: true }) } };
}
export const isCooked = (goods: AlchemyGoods, trait: AlchemyTrait | undefined): boolean => goods.cookedTicks >= (trait?.turns ?? 0) * TURN_TICKS;
/** Takes the pot off the fire. */
export function takeOffFire(work: AlchemyWork, lore: Pick<AlchemyLore, 'traits'>, now: bigint): AlchemyResult {
  if (work.step !== 'heat') return no('wrong_step');
  if (work.goods.some((goods) => needsStep(goods, 'heat') && !goods.inPot)) return no('nothing_in_the_pot');
  const done = settleFire(work, lore, now);
  return { ok: true, work: nextStep(done, done.goods.every((goods) => !needsStep(goods, 'heat') || (isCooked(goods, traitOf(lore, goods)) && goods.scaldTicks <= SCALD_TICKS)), now) };
}

// distil
/** How far what comes over has run. */
export const runAt = (work: Pick<AlchemyWork, 'runTick'>, now: bigint): number => work.runTick === null || now < work.runTick ? 0 : Math.min(1_000, RUN_PER_TICK * Number(now - work.runTick));
export function lightStill(work: AlchemyWork, now: bigint): AlchemyResult {
  if (work.step !== 'distil' || work.runTick !== null) return no('wrong_step');
  return { ok: true, work: { ...work, runTick: now } };
}
export function openTap(work: AlchemyWork, now: bigint): AlchemyResult {
  if (work.step !== 'distil' || work.runTick === null) return no('wrong_step');
  if (work.tapTick !== null) return no('tap_is_open');
  return { ok: true, work: { ...work, tapTick: now } };
}
/** Whether what ran into the glass between two moments is the heart and little else. */
export function isHeart(from: number, to: number, heart: AlchemyMark): boolean {
  const caught = Math.max(0, Math.min(to, heart.to) - Math.max(from, heart.from));
  return from >= heart.from - HEART_SLACK && to <= heart.to + HEART_SLACK && caught * 5 >= (heart.to - heart.from) * 3;
}
export function shutTap(work: AlchemyWork, lore: Pick<AlchemyLore, 'traits'>, now: bigint): AlchemyResult {
  if (work.step !== 'distil') return no('wrong_step');
  if (work.tapTick === null) return no('tap_is_shut');
  const heart = traitOf(lore, work.goods[work.at])?.heart, clean = heart === undefined || isHeart(runAt(work, work.tapTick), runAt(work, now), heart);
  // The second of the goods goes through the still by itself; a slip with either is one slip of this step.
  const more = work.at === 0 && needsStep(work.goods[1], 'distil');
  if (more) return { ok: true, work: { ...work, at: 1, runTick: null, tapTick: null, ...(clean ? {} : { steps: [...work.steps, { step: 'distil', clean: false }] }) } };
  const slipped = work.steps.some(({ step }) => step === 'distil');
  return { ok: true, work: nextStep({ ...work, steps: work.steps.filter(({ step }) => step !== 'distil') }, clean && !slipped, now) };
}

// settle
export const settledAt = (work: Pick<AlchemyWork, 'settleTick' | 'size'>, now: bigint): number => {
  if (work.settleTick === null || now <= work.settleTick) return 0;
  return Math.min(1_000, Math.floor(Number(now - work.settleTick) * SETTLE_MARK.from / Number(SETTLE_TICKS[work.size])));
};
export function drawOff(work: AlchemyWork, now: bigint): AlchemyResult {
  if (work.step !== 'settle') return no('wrong_step');
  return { ok: true, work: nextStep(work, settledAt(work, now) >= SETTLE_MARK.from, now) };
}

// mix
export function pourIn(work: AlchemyWork, now: bigint): AlchemyResult {
  if (work.step !== 'mix') return no('wrong_step');
  if (handsBusy(work, now)) return no('hands_are_busy');
  return { ok: true, work: { ...work, poured: Math.min(1_000, work.poured + POUR_SPLASH), freeTick: now + HAND_TICKS } };
}
export function endMixing(work: AlchemyWork): AlchemyResult {
  if (work.step !== 'mix') return no('wrong_step');
  if (work.poured === 0) return no('nothing_poured');
  return { ok: true, work: { ...work, steps: [...work.steps.filter(({ step }) => step !== 'mix'), { step: 'mix', clean: inside(work.poured, MIX_MARK) }] } };
}
export const slipsOf = (work: Pick<AlchemyWork, 'steps'>): number => work.steps.filter(({ clean }) => !clean).length;

// ---- what comes of it ----

export function mixtureOf(lore: AlchemyLore, goods: readonly [Pick<AlchemyGoods, 'itemKind' | 'way'>, Pick<AlchemyGoods, 'itemKind' | 'way'>], base: AlchemyBase): AlchemyMixture | null {
  const [a, b] = goods.map(({ itemKind, way }) => lore.traits[traitKey(itemKind, way)]?.property);
  if (a === undefined || b === undefined) return null;
  if (base === 'sunflower_oil' && goods.some(({ itemKind }) => !lore.oilGoods.includes(itemKind))) return null;
  return lore.mixtures.find((mixture) => pairKey(...mixture.pair) === pairKey(a, b) && mixture.bases.includes(base)) ?? null;
}
/** Clear Spirit in place of water makes a draught last half as long again. It is an item of its own. */
export const longDraught = (itemKind: string): string => `long_${itemKind}`;
/** What the work gives, by how many steps slipped. Never nothing. */
export function alchemyYield(mixture: Pick<AlchemyMixture, 'outputs' | 'bases'>, size: AlchemySize, slips: number, base: AlchemyBase = 'water'): { readonly itemKind: string; readonly quantity: number } {
  if (base === 'clear_spirit') return alchemyYield({ ...mixture, outputs: mixture.outputs.map(longDraught) }, size, slips);
  if (mixture.outputs.length === 1) {
    const usual = mixture.bases.includes('sunflower_oil') ? ALCHEMY_FLASKS : ALCHEMY_VIALS;
    return { itemKind: mixture.outputs[0]!, quantity: Math.max(1, slips === 0 ? usual + 1 : slips === 1 ? usual : usual - 1) };
  }
  if (slips === 0 || (slips === 1 && size < 2)) return { itemKind: mixture.outputs[size]!, quantity: ALCHEMY_VIALS };
  // Thinner than it was meant to be, so there is more of it.
  if (size > 0) return { itemKind: mixture.outputs[size - 1]!, quantity: ALCHEMY_VIALS + 2 };
  return { itemKind: mixture.outputs[0]!, quantity: ALCHEMY_VIALS - 1 };
}
/** The bench does it as last time: like one slip, and never the greatest size. */
export const alchemyRepeat = (mixture: Pick<AlchemyMixture, 'outputs' | 'bases'>, size: AlchemySize, base: AlchemyBase = 'water') => alchemyYield(mixture, size > 1 ? 1 : size, 1, base);

// ---- the notebook ----

export interface AlchemyNotes {
  /** Known traits, as `item:way`. */ readonly traits: readonly string[];
  readonly mixtures: readonly string[];
  /** Mixtures once made by hand without a slip. */ readonly clean: readonly string[];
  /** Pairs that do nothing in a base, as `pair@base`. */ readonly barren: readonly string[];
  /** Properties of which one knows that they do something with another. */ readonly stirs: readonly AlchemyProperty[];
  /** A taste briefly numbs the tongue. It never changes combat stats. */
  readonly tasteTick?: bigint;
  /** A pair that would hold in another base. No hint about which one. */
  readonly wrongBase?: readonly string[];
  /** Healing batches made by hand. */ readonly healed: number;
}
export const EMPTY_ALCHEMY_NOTES: AlchemyNotes = Object.freeze({ traits: [], mixtures: [], clean: [], barren: [], stirs: [], healed: 0 });
const add = <T extends string>(list: readonly T[], ...more: readonly T[]): readonly T[] => { const fresh = more.filter((one, at) => !list.includes(one) && more.indexOf(one) === at); return fresh.length === 0 ? list : [...list, ...fresh]; };
export const learnTraits = (notes: AlchemyNotes, ...keys: readonly string[]): AlchemyNotes => ({ ...notes, traits: add(notes.traits, ...keys) });
export const learnMixtures = (notes: AlchemyNotes, ...ids: readonly string[]): AlchemyNotes => ({ ...notes, mixtures: add(notes.mixtures, ...ids) });
/** What one learns from a finished work: always what the two goods do, then the mixture or what it is not. */
export function notesAfter(notes: AlchemyNotes, lore: AlchemyLore, work: Pick<AlchemyWork, 'goods' | 'base'>, slips: number): AlchemyNotes {
  const keys = work.goods.map(({ itemKind, way }) => traitKey(itemKind, way)).filter((key) => lore.traits[key] !== undefined), known = learnTraits(notes, ...keys);
  const mixture = mixtureOf(lore, work.goods, work.base);
  if (mixture !== null) return { ...learnMixtures(known, mixture.id), clean: slips === 0 ? add(known.clean, mixture.id) : known.clean };
  const properties = keys.map((key) => lore.traits[key]!.property);
  if (properties.length < 2) return known;
  const pair = pairKey(properties[0]!, properties[1]!), attempt = `${pair}@${work.base}`;
  const elsewhere = lore.mixtures.some((one) => pairKey(...one.pair) === pair && !one.bases.includes(work.base));
  return { ...known, barren: add(known.barren, attempt), ...(elsewhere ? { wrongBase: add(known.wrongBase ?? [], attempt) } : {}), stirs: add(known.stirs, ...properties.filter((property) => lore.mixtures.some(({ pair }) => pair.includes(property)))) };
}
/** Mixtures that a leaflet, a book or a lesson may teach, for content to name as `mixture:<id>`. Only the name is public:
 * what goes into one is told by the world to whoever has learnt it. Not here means that nothing teaches it, not that there is none. */
export const TAUGHT_MIXTURES: readonly string[] = ['slow_mending', 'mana', 'warming', 'cooling', 'spirit', 'antidote', 'yeast', 'tonic', 'poison'];
export const isTaughtMixture = (reference: string): boolean => reference.startsWith('mixture:') && TAUGHT_MIXTURES.includes(reference.slice('mixture:'.length));
/** Which mixtures one can make: the first ones, and those one has found or been taught. */
export const knowsMixture = (notes: Pick<AlchemyNotes, 'mixtures'>, mixture: Pick<AlchemyMixture, 'id' | 'first'>): boolean => mixture.first === true || notes.mixtures.includes(mixture.id);

/** The marks of a player's own notes and nothing more: the only part of the lore that is ever sent. */
export interface AlchemyKnown {
  readonly traits: Readonly<Record<string, AlchemyTrait>>;
  readonly mixtures: readonly (AlchemyMixture & { readonly clean: boolean })[];
  readonly wrongBase?: readonly string[]; readonly tasteTick?: bigint; readonly herbalComplete?: boolean;
  readonly barren: readonly string[]; readonly stirs: readonly AlchemyProperty[];
  /** Which of the goods one knows keep their gift in oil. Empty until one can make something in oil. */ readonly oilGoods: readonly string[];
}
export const EMPTY_ALCHEMY_KNOWN: AlchemyKnown = Object.freeze({ traits: {}, mixtures: [], barren: [], stirs: [], oilGoods: [] });
export function knownLore(notes: AlchemyNotes, lore: AlchemyLore): AlchemyKnown {
  const mixtures = lore.mixtures.filter((mixture) => knowsMixture(notes, mixture)).map((mixture) => ({ ...mixture, clean: notes.clean.includes(mixture.id) }));
  return {
    ...(Object.keys(lore.traits).every((key) => notes.traits.includes(key)) ? { herbalComplete: true } : {}),
    traits: Object.fromEntries(notes.traits.flatMap((key) => lore.traits[key] === undefined ? [] : [[key, lore.traits[key]]])),
    ...(notes.wrongBase ? { wrongBase: notes.wrongBase } : {}), ...(notes.tasteTick !== undefined ? { tasteTick: notes.tasteTick } : {}),
    mixtures, barren: notes.barren, stirs: notes.stirs,
    oilGoods: mixtures.some(({ bases }) => bases.includes('sunflower_oil')) ? lore.oilGoods.filter((itemKind) => notes.traits.some((key) => key.startsWith(`${itemKind}:`))) : [],
  };
}
