import { FOOT_HALF, FOOT_SOLE, objectBounds, objectBoundsFaults, type FootBox, type ObjectBounds, type ObjectBoundsFault } from '@orchard/sim';

const KEPT = 'orchard:studio:footprints', EMPTY: ObjectBounds = { line: 0, feet: [] };
interface Step { readonly asset: string; readonly name: string; readonly before: ObjectBounds | undefined; readonly after: ObjectBounds | undefined; /** One long pull is one step. */ readonly pull: number | null }
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Footprints, foot lines and heights that somebody changes by hand. They are part of the game's own files, like the drawings they
 * belong to: the work waits here, and is handed over as the lines the file needs. */
export class Footprints {
  readonly #mine = new Map<string, ObjectBounds>(); #steps: Step[] = []; #undone: Step[] = [];
  constructor(readonly store: Pick<Storage, 'getItem' | 'setItem'>, readonly changed: () => void) {
    try { for (const [asset, bounds] of Object.entries(JSON.parse(store.getItem(KEPT) ?? '{}') as Record<string, ObjectBounds>)) if (Array.isArray(bounds.feet) && Number.isFinite(bounds.line) && !same(bounds, objectBounds(asset))) this.#mine.set(asset, bounds); } catch { /* A draft nobody can read is no draft. */ }
  }
  of(asset: string): ObjectBounds { return this.#mine.get(asset) ?? objectBounds(asset) ?? EMPTY; }
  /** The things that differ from the game. */
  get assets(): readonly string[] { return [...this.#mine.keys()].sort(); }
  get undoName(): string | null { return this.#steps.at(-1)?.name ?? null; }
  get redoName(): string | null { return this.#undone.at(-1)?.name ?? null; }
  change(asset: string, name: string, next: ObjectBounds, pull: number | null = null): void {
    const before = this.#mine.get(asset), last = this.#steps.at(-1); if (same(this.of(asset), next)) return;
    const after = same(next, objectBounds(asset) ?? EMPTY) ? undefined : next; this.#undone = [];
    if (pull !== null && last?.pull === pull && last.asset === asset) this.#steps[this.#steps.length - 1] = { ...last, after }; else this.#steps.push({ asset, name, before, after, pull });
    this.#put(asset, after);
  }
  /** The thing as the game has it. */
  forget(asset: string): void { const before = this.#mine.get(asset); if (!before) return; this.#steps.push({ asset, name: 'as it was', before, after: undefined, pull: null }); this.#undone = []; this.#put(asset, undefined); }
  undo(): string | null { const step = this.#steps.pop(); if (!step) return null; this.#undone.push(step); this.#put(step.asset, step.before); return step.asset; }
  redo(): string | null { const step = this.#undone.pop(); if (!step) return null; this.#steps.push(step); this.#put(step.asset, step.after); return step.asset; }
  #put(asset: string, bounds: ObjectBounds | undefined): void { if (bounds) this.#mine.set(asset, bounds); else this.#mine.delete(asset); this.store.setItem(KEPT, JSON.stringify(Object.fromEntries(this.#mine))); this.changed(); }
  /** What goes into `object-bounds.json`, one line a thing, as the file writes it. */
  lines(): string { return this.assets.map(asset => `    ${JSON.stringify(asset)}: ${boundsLine(this.of(asset))},`).join('\n'); }
}
const boundsLine = (bounds: ObjectBounds): string => `{ ${Object.entries(bounds).filter(([, value]) => value !== undefined).map(([key, value]) => `"${key}": ${JSON.stringify(value).replaceAll(',', ', ')}`).join(', ')} }`;

/** One pull at a box: its sides that move, or all of it. Boxes keep at least one pixel. */
export interface BoxGrip { readonly left: boolean; readonly top: boolean; readonly right: boolean; readonly bottom: boolean }
export function pullBox([l, t, r, b]: FootBox, grip: BoxGrip, dx: number, dy: number): FootBox {
  if (!grip.left && !grip.top && !grip.right && !grip.bottom) return [l + dx, t + dy, r + dx, b + dy];
  return [grip.left ? Math.min(l + dx, r - 1) : l, grip.top ? Math.min(t + dy, b - 1) : t, grip.right ? Math.max(r + dx, l + 1) : r, grip.bottom ? Math.max(b + dy, t + 1) : b];
}
/** Which box is meant at a point, and by what one holds it. `reach`: how near to a side counts as the side. */
export function gripAt(boxes: readonly FootBox[], x: number, y: number, reach: number, first = 0): { readonly index: number; readonly grip: BoxGrip } | null {
  const order = boxes.map((_box, index) => index).sort((a, b) => Number(b === first) - Number(a === first));
  for (const index of order) {
    const [l, t, r, b] = boxes[index]!; if (x < l - reach || x > r + reach || y < t - reach || y > b + reach) continue;
    // In a small box the nearer of two sides is meant, and its middle moves all of it.
    const near = (at: number, low: number, high: number) => { const room = Math.min(reach, (high - low) / 4), to = at - low, from = high - at; return to <= room && to <= from ? [true, false] as const : from <= room ? [false, true] as const : [false, false] as const; }, [left, right] = near(x, l, r), [top, bottom] = near(y, t, b);
    return { index, grip: { left, top, right, bottom } };
  }
  return null;
}
/** The widest open way between the parts that stand on the ground, where somebody fits through. */
export function openWay(feet: readonly FootBox[]): readonly [left: number, right: number] | null {
  const across = [...feet].sort((a, b) => a[0] - b[0]); let end = across[0]?.[2] ?? 0, best: readonly [number, number] | null = null;
  for (const [left, , right] of across.slice(1)) { if (left - end >= FOOT_HALF * 2 && left - end > (best ? best[1] - best[0] : 0)) best = [end, left]; end = Math.max(end, right); }
  return best;
}
/** A fault of a footprint in words, and what mends it. */
export function faultWords(fault: ObjectBoundsFault): { readonly title: string; readonly words: string; readonly mend: ((bounds: ObjectBounds) => ObjectBounds) | null } {
  const above = (from: FootBox, make: (box: FootBox) => readonly FootBox[]) => ({ under: old = [], ...bounds }: ObjectBounds): ObjectBounds => { const under = old.flatMap(one => same(one, from) ? make(one) : [one]); return under.length > 0 ? { ...bounds, under } : bounds; };
  const box = (from: FootBox, make: (box: FootBox) => FootBox) => (bounds: ObjectBounds): ObjectBounds => ({ ...bounds, feet: bounds.feet.map(one => same(one, from) ? make(one) : one) });
  switch (fault.kind) {
    case 'line': return { title: 'It has no foot line', words: 'Nobody knows when somebody is behind it.', mend: bounds => ({ ...bounds, line: Math.max(0, ...bounds.feet.map(one => one[3])) }) };
    case 'feet': return { title: 'It has no footprint', words: 'Everybody walks through it.', mend: null };
    case 'empty': return { title: 'A part has no size', words: 'It blocks nothing.', mend: bounds => ({ ...bounds, feet: bounds.feet.filter(one => !same(one, fault.box)) }) };
    case 'north': return { title: 'People behind show in front', words: 'The back of the footprint lies too near to the foot line.', mend: fault.most < fault.box[3] ? box(fault.box, ([l, , r, b]) => [l, fault.most, r, b]) : bounds => ({ ...bounds, line: fault.box[1] + FOOT_SOLE + 1 }) };
    case 'south': return { title: 'It covers people in front', words: 'The front of the footprint ends too far above the foot line.', mend: box(fault.box, ([l, t, r]) => [l, t, r, fault.least]) };
    case 'above-empty': return { title: 'A part above has no size', words: 'Nobody walks below it.', mend: above(fault.box, () => []) };
    case 'above-low': return { title: 'It hangs too low', words: 'The part above people reaches down to their feet.', mend: above(fault.box, ([l, t, r]) => t < fault.most ? [[l, t, r, fault.most]] : []) };
    case 'above-blocked': return { title: 'The way below is blocked', words: 'A part above people belongs over open ground, between the posts.', mend: bounds => { const way = openWay(bounds.feet); return above(fault.box, ([, t, , b]) => way ? [[way[0], t, way[1], b]] : [])(bounds); } };
    case 'use': return { title: 'Out of reach', words: `People who use it stop ${Number.isFinite(fault.short) ? `${fault.short} pixels` : 'far'} short of its ${{ north: 'back', south: 'front', east: 'right side', west: 'left side' }[fault.side]}.`, mend: null };
  }
}
export { objectBoundsFaults };
