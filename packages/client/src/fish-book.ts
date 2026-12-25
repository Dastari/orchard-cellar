import { fishKinds, fishTimesInWords, type ContentRegistry, type FishingHour } from '@orchard/sim';
import type { GameFishBookRow } from '@orchard/ui/game';

export const ANGLERS_NOTEBOOK = 'anglers_notebook';
interface FishRecordRow { readonly itemKind: string; readonly caught: number; readonly heaviestGrams: number; readonly lastGrams: number }

/** "350 g", "3.2 kg", "41 kg" */
export function fishWeight(grams: number): string {
  if (grams < 1_000) return `${grams} g`;
  return grams < 10_000 ? `${(Math.floor(grams / 100) / 10).toFixed(1)} kg` : `${Math.floor(grams / 1_000)} kg`;
}

/** The lines of the notebook, in the order of the content. */
export function fishBookRows(registry: ContentRegistry, records: Iterable<FishRecordRow>, best: Iterable<{ readonly itemKind: string; readonly grams: number; readonly name: string }>, hour: FishingHour): readonly GameFishBookRow[] {
  const own = new Map([...records].map((row) => [row.itemKind, row])), heaviest = new Map([...best].map((row) => [row.itemKind, row]));
  return fishKinds(registry).map((kind) => {
    const itemKind = kind.item.id.slice('item:'.length), record = own.get(itemKind), of = heaviest.get(itemKind);
    return { itemKind, name: kind.item.displayName, when: fishTimesInWords(kind), caught: record === undefined ? null : { heaviest: fishWeight(record.heaviestGrams), count: record.caught }, best: of === undefined || of.name === '' ? null : `Heaviest of all: ${fishWeight(of.grams)}, ${of.name}`,
      now: kind.bites.some(({ season, night, rain }) => (season ?? hour.season) === hour.season && (night ?? hour.night) === hour.night && (rain ?? hour.rain) === hour.rain) };
  });
}

/** Says what hangs on the line when a fish with a weight is caught, and whether it is the heaviest one yet. */
export class FishNews {
  private session: string | null = null;
  private known = new Map<string, FishRecordRow>();
  read(session: string, registry: ContentRegistry, records: Iterable<FishRecordRow>): string | null {
    const before = this.session === session ? this.known : null, now = new Map([...records].map((row) => [row.itemKind, row]));
    this.session = session; this.known = now;
    // What was in the book before somebody came is no news.
    if (before === null) return null;
    const row = [...now.values()].find(({ itemKind, caught }) => caught > (before.get(itemKind)?.caught ?? 0));
    if (row === undefined) return null;
    const name = (registry.items.get(`item:${row.itemKind}`)?.displayName ?? row.itemKind).toLowerCase(), weight = fishWeight(row.lastGrams), old = before.get(row.itemKind);
    if (old === undefined) return `Your first ${name}: ${weight}`;
    return `${/^[aeiou]/u.test(name) ? 'An' : 'A'} ${name} of ${weight}${row.lastGrams > old.heaviestGrams ? ', your heaviest yet' : ''}`;
  }
}
