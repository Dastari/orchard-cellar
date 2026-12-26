import {
  ALCHEMY_JARS, alchemyStepsOf, drawOff, endGrinding, lightStill, openTap, pourIn, pumpFire, putInPot, shutTap, strokeMortar, takeOffFire, traitKey,
  type AlchemyBase, type AlchemyGoods, type AlchemyKnown, type AlchemyLore, type AlchemyNotes, type AlchemyRefusal, type AlchemyResult, type AlchemySize, type AlchemyWork,
} from './alchemy.js';

/** All that one character has standing at the alchemy bench: what is in hand and the jars that settle. It belongs to the
 * character and not to the bench, so two can work at one, and what settles can be fetched at any other. */
export interface AlchemyDesk {
  readonly nextId: number; readonly work: AlchemyWork | null; readonly jars: readonly AlchemyWork[];
  /** The bench makes a mixture as last time, until a tick. */ readonly repeat: AlchemyRepeatWork | null;
}
export interface AlchemyRepeatWork { readonly mixtureId: string; readonly size: AlchemySize; /** Absent: water. */ readonly base?: AlchemyBase; readonly startTick: bigint; readonly endsTick: bigint }
export const EMPTY_ALCHEMY_DESK: AlchemyDesk = Object.freeze({ nextId: 1, work: null, jars: [], repeat: null });

/** What the hands can do. The end of mixing is not here, for it also fills the vials. */
export const ALCHEMY_ACTS = ['stroke', 'ground', 'pump', 'put', 'off', 'light', 'tap', 'shut', 'draw', 'pour'] as const;
export type AlchemyAct = typeof ALCHEMY_ACTS[number];
export type AlchemyDeskResult = { readonly ok: true; readonly desk: AlchemyDesk } | { readonly ok: false; readonly code: AlchemyRefusal | 'nothing_at_the_bench' | 'hands_are_full' };

/** Lays new work on the bench. The caller has seen to the goods. */
export const deskIsFree = (desk: AlchemyDesk): boolean => desk.work === null && desk.repeat === null;
export const deskHasRoom = (desk: AlchemyDesk): boolean => desk.jars.length < ALCHEMY_JARS;

/** One movement of the hands. `at` says which of the goods goes into the pot, or which jar is drawn off. Work that comes
 * to settling leaves the hands and stands with the jars. */
export function atDesk(desk: AlchemyDesk, act: AlchemyAct, at: number, lore: Pick<AlchemyLore, 'traits'>, now: bigint): AlchemyDeskResult {
  if (act === 'draw') {
    const jar = desk.jars[at];
    if (jar === undefined) return { ok: false, code: 'nothing_at_the_bench' };
    if (!deskIsFree(desk)) return { ok: false, code: 'hands_are_full' };
    const drawn = drawOff(jar, now);
    return drawn.ok ? { ok: true, desk: { ...desk, work: drawn.work, jars: desk.jars.filter((_, index) => index !== at) } } : drawn;
  }
  const work = desk.work;
  if (work === null) return { ok: false, code: 'nothing_at_the_bench' };
  const one = at === 1 ? 1 : 0;
  const done = ((): AlchemyResult => {
    switch (act) {
      case 'stroke': return strokeMortar(work, now);
      case 'ground': return endGrinding(work, lore, now);
      case 'pump': return pumpFire(work, lore, now);
      case 'put': return putInPot(work, lore, one, now);
      case 'off': return takeOffFire(work, lore, now);
      case 'light': return lightStill(work, now);
      case 'tap': return openTap(work, now);
      case 'shut': return shutTap(work, lore, now);
      case 'pour': return pourIn(work, now);
    }
  })();
  if (!done.ok) return done;
  return { ok: true, desk: done.work.step === 'settle' ? { ...desk, work: null, jars: [...desk.jars, done.work] } : { ...desk, work: done.work } };
}
/** Nothing has been worked through yet, so the goods can still go back into the bag. */
export const isUntouched = (work: AlchemyWork): boolean => work.steps.length === 0 && work.step === alchemyStepsOf(work)[0]
  && work.fire === 0 && work.goods.every((goods) => goods.grain === 0 && !goods.inPot);

/** The bench as its owner sees it. How far something in the pot is, one sees only with goods one knows: without the
 * marks, the time it had its own heat would give them away. */
export function deskSeenBy(desk: AlchemyDesk, notes: Pick<AlchemyNotes, 'traits'>): AlchemyDesk {
  const goods = (one: AlchemyGoods): AlchemyGoods => notes.traits.includes(traitKey(one.itemKind, one.way)) ? one : { ...one, cookedTicks: 0, scaldTicks: 0 };
  const seen = (work: AlchemyWork): AlchemyWork => ({ ...work, goods: [goods(work.goods[0]), goods(work.goods[1])] });
  return { ...desk, work: desk.work === null ? null : seen(desk.work), jars: desk.jars.map(seen) };
}

// ---- how it is kept and sent ----

/** What a player is sent about the bench, and nothing else is. */
export interface OwnAlchemy {
  readonly coating?: { readonly weapon: string; readonly item: string; readonly left: number };
  readonly desk: AlchemyDesk; readonly known: AlchemyKnown;
  /** Hands that are forgiven one slip. */ readonly forgiven: readonly string[];
}
const TICKS = new Set(['tasteTick', 'fireTick', 'runTick', 'tapTick', 'settleTick', 'freeTick', 'startTick', 'endsTick']);
export const alchemyToJson = (value: AlchemyDesk | AlchemyNotes | OwnAlchemy): string => JSON.stringify(value, (_key, part: unknown) => typeof part === 'bigint' ? part.toString() : part);
export const alchemyFromJson = <T extends AlchemyDesk | AlchemyNotes | OwnAlchemy>(json: string, empty: T): T =>
  json === '' ? empty : { ...empty, ...JSON.parse(json, (key, part: unknown) => TICKS.has(key) && typeof part === 'string' ? BigInt(part) : part) as T };
