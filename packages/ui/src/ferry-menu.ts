import type { HearthFerryDock, HearthFerryRegistry } from '@orchard/sim';
import { hearthFerryDestinations, runtimeHearthFerryNetwork } from '@orchard/sim/hearth-travel';
import type { UiFerryModel } from './kit/components/ferry-window.js';

/** What the ferry of a dock offers, and the one crossing that is under way. Its window is the kit's (`uiFerryWindow`). */
export class FerryMenu {
  private source: HearthFerryDock = '';
  private pending = false;
  private error = '';
  constructor(private readonly travel: (from: HearthFerryDock, to: HearthFerryDock) => Promise<void>, private readonly arrived: () => void,
    private readonly registry: () => HearthFerryRegistry | undefined) {}
  open(source: HearthFerryDock): void { if (!this.pending) { this.source = source; this.error = ''; } }
  private network() { const content = this.registry(); return content === undefined ? null : runtimeHearthFerryNetwork(content); }
  depart(index: number): void {
    const network = this.network(), destination = network === null ? undefined : hearthFerryDestinations(network, this.source)[index];
    if (this.pending || destination === undefined) return;
    this.pending = true; this.error = '';
    void Promise.resolve().then(() => this.travel(this.source, destination.id)).then(() => { this.pending = false; this.arrived(); }).catch((error: unknown) => {
      this.pending = false; const message = error instanceof Error ? error.message : String(error);
      this.error = message.includes('out_of_reach') ? 'Move closer to the ferry.' : message.includes('landing_blocked') ? 'The other dock is blocked. Try again.'
        : message.includes('preparing') ? 'The other shore is not ready yet. Try again.' : message.includes('boat_cannot') ? 'Leave your boat before you take the ferry.' : 'The ferry cannot sail now. Please try again.';
    });
  }
  /** The number keys choose a shore. */
  key(code: string): boolean { const index = /^Digit([1-9])$/.exec(code)?.[1]; if (index === undefined || Number(index) > this.model().shores.length) return false; this.depart(Number(index) - 1); return true; }
  model(): UiFerryModel {
    const network = this.network(), from = network?.byId.get(this.source);
    return { from: from?.name ?? '', pending: this.pending, error: this.error,
      shores: network === null || from === undefined ? [] : hearthFerryDestinations(network, this.source).map(({ id, name, dangerous }) => ({ id, name, dangerous: dangerous === true })) };
  }
}
