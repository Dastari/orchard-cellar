import type { UiRewardsModel } from './kit/components/rewards-window.js';

export interface OutdoorRewardEntry {
  readonly id: string; readonly title: string; readonly experience: number; readonly valid: boolean;
  readonly items: readonly { readonly itemKind: string; readonly label: string; readonly quantity: number }[];
}

/** Item receipts remain authoritative until collection succeeds. This never removes inventory or receipt rows locally, including
 * on failed retries. Its window is the kit's (`uiRewardsWindow`). */
export class OutdoorRewards {
  private entries: readonly OutdoorRewardEntry[] = [];
  private blocked = false;
  private pendingId: string | null = null;
  private readonly collected = new Set<string>();
  private failure: { readonly id: string; readonly text: string } | null = null;
  private request = 0;
  constructor(private readonly claim: (id: string) => Promise<void>) {}
  update(entries: readonly OutdoorRewardEntry[], blocked = false): void {
    this.blocked = blocked;
    if (this.entries === entries) return;
    this.entries = entries;
    const gone = (id: string | null | undefined): boolean => id != null && !entries.some((row) => row.id === id);
    if (gone(this.pendingId)) { this.pendingId = null; this.request++; }
    if (gone(this.failure?.id)) this.failure = null;
    for (const id of [...this.collected]) if (gone(id)) this.collected.delete(id);
  }
  private open(entry: OutdoorRewardEntry): boolean { return entry.valid && !this.blocked && this.pendingId === null && !this.collected.has(entry.id); }
  collect(id: string): void {
    const entry = this.entries.find((row) => row.id === id); if (entry === undefined || !this.open(entry)) return;
    const request = ++this.request; this.pendingId = entry.id; this.failure = null;
    void Promise.resolve().then(() => this.claim(entry.id)).then(() => {
      if (request !== this.request) return; this.pendingId = null; this.collected.add(entry.id);
    }).catch((error: unknown) => {
      if (request !== this.request) return; this.pendingId = null;
      const message = error instanceof Error ? error.message : String(error);
      this.failure = { id: entry.id, text: message.includes('reward_inventory_full') ? 'Make space in your bags, then try again.'
        : message.includes('descent_inventory_locked') ? 'Collect it after you leave the delve.' : 'Could not collect it. Please try again.' };
    });
  }
  /** Enter takes the first that can be taken. */
  handleKeyDown(code: string): boolean {
    if (code !== 'Enter') return false;
    const entry = this.entries.find((row) => this.open(row)); if (entry !== undefined) this.collect(entry.id); return true;
  }
  model(): UiRewardsModel {
    return { blocked: this.blocked, rewards: this.entries.map((entry) => ({ id: entry.id, title: entry.title, experience: entry.experience, items: entry.items,
      state: !entry.valid ? 'broken' : this.pendingId === entry.id ? 'pending' : this.collected.has(entry.id) ? 'collected' : this.open(entry) ? 'open' : 'waiting',
      ...(this.failure?.id === entry.id ? { trouble: this.failure.text } : {}) })) };
  }
}
