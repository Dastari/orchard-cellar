import type { ContentRegistry, ItemStack } from '@orchard/sim';
import { benchWorkTerms, lastGrade, soakedGrade, soakGrades, type SoakPlace } from '@orchard/sim/bench-work';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { madeLabel } from '@orchard/sim/trade-stars';
import type { LoadedAsset } from '../assets.js';
import { uiButton } from '../kit/components/button.js';
import { uiSlot } from '../kit/components/inventory.js';
import { uiFlex } from '../kit/components/layout.js';
import { paintUiBar } from '../kit/components/parts.js';
import { uiSlotArt } from '../kit/components/slot-art.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow, type UiWindowElement } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';

/** Work that takes its time at a trade bench: the small window over the bench while the hands are busy, and the places
 * of the tanning vat. Both leave the world in sight, because the bench itself shows the work. */

/** A piece in hand at this bench, as `own_bench_work` has it. */
export interface BenchWorkFacts { readonly recipeId: string; readonly left: number; readonly made: number; readonly startTick: bigint; readonly endsTick: bigint }

/** How long something takes, in as few words as it needs. */
export function spanText(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  if (whole < 60) return `${whole} s`;
  if (whole < 3_600) return `${Math.ceil(whole / 60)} min`;
  const hours = Math.floor(whole / 3_600), minutes = Math.ceil(whole % 3_600 / 60);
  return minutes === 0 ? `${hours} h` : minutes === 60 ? `${hours + 1} h` : `${hours} h ${minutes} min`;
}

/** A bar that follows the clock by itself. */
const timeBar = (value: () => number): UiElement => new UiElement({ kind: 'bench-time', style: { width: 'grow', height: uiFixed(5), shrink: 0 },
  paint(element, { context, art }) { if (art) paintUiBar(context, art, element.rect, value(), 'work'); } });

export interface BenchViewParts {
  readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly iconAnimation: (item: { readonly itemKind: string }) => string;
  /** The world's tick now. */ readonly tick: () => bigint;
  readonly onClose: () => void;
}
const nameOf = (registry: ContentRegistry, itemKind: string) => registry.items.get(`item:${itemKind}`)?.displayName ?? itemKind.replaceAll('_', ' ');

export interface UiBenchWorkElement extends UiWindowElement { updateWork(work: BenchWorkFacts): void }
/** The piece in hand: what it is, how far it is, how many follow, and a button to put it down. */
export function uiBenchWork(registry: ContentRegistry, title: string, first: BenchWorkFacts, parts: BenchViewParts & { readonly onStop: () => void }): UiBenchWorkElement {
  let work = first;
  const output = registry.compiled.recipes[work.recipeId]!.output, art = uiSlotArt({ artwork: parts.artwork, iconAnimation: parts.iconAnimation });
  const share = () => Number(parts.tick() - work.startTick) / Math.max(1, Number(work.endsTick - work.startTick));
  const count = uiText('', { id: 'bench-work.count', role: 'caption', layout: { width: 'grow' } });
  const words = () => { const all = work.made + work.left; return all === 1 ? 'You work on it now' : `Piece ${work.made + 1} of ${all}`; };
  count.setProps({ text: words() });
  const window = uiWindow({ id: 'bench-work', title, frame: 'workshop', onClose: parts.onClose, children: [
    uiFlex({ direction: 'row', gap: 6, align: 'center', width: uiFixed(212) }, [
      uiSlot({ stack: { ...output, quantity: output.quantity }, art, layout: { width: uiFixed(24), height: uiFixed(24) } }),
      uiFlex({ direction: 'column', gap: 4, width: 'grow', minWidth: uiFixed(0) }, [
        uiText(nameOf(registry, output.itemKind), { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }), timeBar(share), count]),
      uiButton({ id: 'bench-work.stop', label: 'Stop', size: 'sm', tone: 'warning', onPress: parts.onStop }),
    ]),
  ] });
  return Object.assign(window, { updateWork(next: BenchWorkFacts) { work = next; count.setProps({ text: words() }); } });
}

/** One place of the vat, in words. */
export interface VatPlaceView {
  readonly name: string; /** What comes out now, or null for an empty place. */ readonly stack: ItemStack | null;
  readonly line: string; /** Share of the way to the next grade, or null when nothing changes any more. */ readonly share: number | null;
}
/** What lies in each place at a tick, worked out with the rules of the server. */
export function vatPlaceViews(registry: ContentRegistry, station: string, ranks: Readonly<Record<string, number>>, places: readonly SoakPlace[], tick: bigint): readonly VatPlaceView[] {
  const grades = soakGrades(registry, station, ranks), now = Number(tick);
  return places.map((place) => {
    if (place.since === 0) return { name: 'Empty', stack: null, line: 'Room for a hide', share: null };
    const grade = soakedGrade(grades, place, now), last = lastGrade(grades, place), gone = now - place.since;
    const raw = Object.keys(grades[0]?.recipe.kind === 'shapeless' ? grades[0].recipe.inputs : {})[0] ?? 'clean_hide';
    const next = grades.find(({ ticks, liquor }) => liquor <= place.liquor && ticks > gone);
    const label = grade === null ? undefined : madeLabel(registry, grade.recipe, [], ranks);
    const stack: ItemStack = grade === null ? { itemKind: raw, quantity: 1 } : { ...grade.recipe.output, ...(label === undefined ? {} : { label }) };
    const from = grade?.ticks ?? 0;
    return { name: nameOf(registry, stack.itemKind), stack,
      line: next === undefined || last === grade ? 'Ready' : `${nameOf(registry, next.recipe.output.itemKind)} in ${spanText((next.ticks - gone) / AUTHORITY_HZ)}`,
      share: next === undefined ? null : (gone - from) / Math.max(1, next.ticks - from) };
  });
}

export interface VatFacts { readonly places: readonly SoakPlace[]; readonly ranks: Readonly<Record<string, number>>; readonly station: string; /** Hides and liquor carried. */ readonly hides: number; readonly liquor: number }
export interface UiVatElement extends UiWindowElement { updateVat(facts: VatFacts): void; /** Writes the words again when the clock changed them. */ stepVat(): void }
/** The tanning vat: its places, what each hide is now and what it becomes next. The player decides when to take one out. */
export function uiVat(registry: ContentRegistry, title: string, first: VatFacts, parts: BenchViewParts & { readonly onLay: () => void; readonly onTake: (place: number) => void }): UiVatElement {
  let facts = first, shown = '';
  const art = uiSlotArt({ artwork: parts.artwork, iconAnimation: parts.iconAnimation });
  const rows = uiFlex({ direction: 'column', gap: 4, width: uiFixed(236) }), foot = uiFlex({ direction: 'row', gap: 6, align: 'center', width: uiFixed(236) });
  const window = uiWindow({ id: 'tanning-vat', title, frame: 'workshop', onClose: parts.onClose, children: [rows], footer: foot });
  const views = () => vatPlaceViews(registry, facts.station, facts.ranks, facts.places, parts.tick());
  const build = () => {
    const now = views(), key = JSON.stringify([now.map(({ name, line }) => [name, line]), facts.hides, facts.liquor]);
    if (key === shown) return;
    shown = key;
    for (const child of [...rows.children, ...foot.children]) child.dispose();
    now.forEach((view, index) => rows.append(uiFlex({ direction: 'row', gap: 6, align: 'center', width: 'grow' }, [
      uiSlot({ id: `vat.place.${index}`, stack: view.stack, art, layout: { width: uiFixed(24), height: uiFixed(24) } }),
      uiFlex({ direction: 'column', gap: 2, width: 'grow', minWidth: uiFixed(0) }, [
        uiText(view.name, { role: 'body', overflow: 'ellipsis', layout: { width: 'grow' } }),
        ...(view.share === null ? [] : [timeBar(() => views()[index]?.share ?? 1)]),
        uiText(view.line, { role: 'caption', overflow: 'ellipsis', layout: { width: 'grow' } })]),
      ...(view.stack === null ? [] : [uiButton({ id: `vat.take.${index}`, label: 'Take out', size: 'sm', ...(view.line === 'Ready' ? { tone: 'success' as const } : {}), onPress: () => parts.onTake(index) })]),
    ])));
    const free = facts.places.some(({ since }) => since === 0), least = Math.min(...soakGrades(registry, facts.station, facts.ranks).map(({ liquor }) => liquor));
    foot.append(uiText(!free ? 'The vat is full' : facts.hides < 1 ? 'You need a Clean Hide' : facts.liquor < least ? 'You need Tanning Liquor' : 'More liquor lets a hide lie longer', { role: 'caption', wrap: true, layout: { width: 'grow' } }));
    foot.append(uiButton({ id: 'vat.lay', label: 'Lay a hide in', size: 'sm', tone: 'success', disabled: !free || facts.hides < 1 || facts.liquor < least, onPress: parts.onLay }));
  };
  build();
  return Object.assign(window, { updateVat(next: VatFacts) { facts = next; build(); }, stepVat: build });
}

/** Seconds at the bench for one piece with these ranks, or null when it is made at once. */
export function workSecondsOf(registry: ContentRegistry, recipeId: string, ranks: Readonly<Record<string, number>>): number | null {
  const recipe = registry.compiled.recipes[recipeId];
  return recipe?.workSeconds === undefined ? null : benchWorkTerms(registry, recipe, ranks).ticks / AUTHORITY_HZ;
}
