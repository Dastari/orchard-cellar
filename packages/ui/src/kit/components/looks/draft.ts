import { sameAppearance, type PlayerAppearanceSelection } from '@orchard/sim/appearance';

/** The look a player is choosing in their book. Every choice is sent at once and shown before the answer comes: a refused one goes back to
 * what the server says, and an older answer never takes back a newer choice. The Character and the Looks page share one draft. */
export class LooksDraft {
  private choice: PlayerAppearanceSelection;
  private request = 0;
  private live = true;
  private pending: { readonly generation: number; readonly appearance: PlayerAppearanceSelection; readonly baselines: PlayerAppearanceSelection[]; settled: boolean } | null = null;
  private start: PlayerAppearanceSelection;
  constructor(private authority: PlayerAppearanceSelection, private readonly save: (appearance: PlayerAppearanceSelection) => void | Promise<void>, private readonly changed: () => void = () => {},
    opening?: PlayerAppearanceSelection) { this.choice = authority; this.start = opening ?? authority; }
  /** What the pages show. */
  get shown(): PlayerAppearanceSelection { return this.choice; }
  /** The look when the book was opened: "Undo all" goes back to it. */
  get opening(): PlayerAppearanceSelection { return this.start; }
  get undoable(): boolean { return !sameAppearance(this.choice, this.start); }

  choose(next: PlayerAppearanceSelection): void {
    const previous = this.choice;
    if (sameAppearance(previous, next)) return;
    this.choice = next;
    const generation = ++this.request, baselines = this.pending ? [...this.pending.baselines] : [this.authority];
    if (!baselines.some(seen => sameAppearance(seen, previous))) baselines.push(previous);
    this.pending = { generation, appearance: next, baselines, settled: false };
    this.changed();
    const reject = () => { if (this.live && this.pending?.generation === generation) { this.pending = null; this.choice = this.authority; this.changed(); } };
    const accept = () => { if (this.live && this.pending?.generation === generation) this.pending.settled = true; };
    try { const result = this.save(next); if (result) void result.then(accept, reject); } catch { reject(); }
  }
  undoAll(): void { this.choose(this.start); }
  /** What the server says the player looks like. */
  update(next: PlayerAppearanceSelection): void {
    const { pending } = this;
    if (pending && !pending.settled && !pending.baselines.some(seen => sameAppearance(seen, next))) pending.baselines.push(next);
    this.authority = next;
    if (pending && !sameAppearance(next, pending.appearance) && !(pending.settled && !pending.baselines.some(seen => sameAppearance(seen, next)))) return;
    this.pending = null;
    if (sameAppearance(this.choice, next)) return;
    this.choice = next; this.changed();
  }
  dispose(): void { this.live = false; this.request++; this.pending = null; }
}
