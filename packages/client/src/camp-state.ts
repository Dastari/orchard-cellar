import {
  CanvasTextEditor, cardScreen, checkOf, chooseScreen, createScreen, deleteScreen, loadingScreen, looksChoices, nameTyped, renameCheck, renameScreen, turned,
  type Backdrop, type CampCharacter, type CampGarment, type CampHero, type CampLooksModel, type CampLooksPart, type CampLooksTab, type CampOpen,
  type CampRenameModel, type CampScreen,
} from '@orchard/ui/camp';
import { ACCOUNT_CHARACTER_LIMIT, type Direction } from '@orchard/sim';
import { CHARACTER_NAME_MAX_LENGTH, normalizeCharacterName } from '@orchard/sim/character-name';
import { campPeople, heroOf, lastPlayed, nameIsTaken, PLAIN_LOOKS, refusalWords } from './camp-people.js';
import type { CampConnection, CampLooks } from './net/camp-connection.js';
import { recoveryCard, waitWords, type ConnectionRecoveryAction, type ConnectionRecoveryState } from './world-gap.js';

export type CampWorld = Pick<CampConnection, 'rows' | 'elsewhere' | 'state' | 'waiting' | 'enter' | 'remove' | 'restore' | 'rename' | 'dress' | 'create'>;
export interface CampDeskHost {
  readonly world: CampWorld;
  /** Something changed: the screen has to be made again. */
  readonly changed: () => void;
  /** The server let the character in. */
  readonly enterWorld: (hero: CampHero, number: number) => void;
  readonly act: (action: ConnectionRecoveryAction) => void;
  readonly signOut: () => void;
  readonly update: { readonly ready: () => boolean; readonly busy: () => boolean; readonly load: () => void };
  readonly catalogue: Readonly<Record<'hairKinds' | 'shirtKinds' | 'pantsKinds' | 'shoesKinds', readonly string[]>>;
  readonly account?: string; readonly version: string;
  readonly now?: () => number; readonly random?: () => number;
}
/** What the mirror shows and the world is told: the clothes, without the gear worn over them. */
const ownClothes = ({ hairKind, shirtKind, pantsKind, shoesKind }: CampLooks): CampLooks => ({ hairKind, shirtKind, pantsKind, shoesKind });
type View = 'choose' | 'create' | 'looks' | 'rename' | 'delete';
const editor = (value = ''): CanvasTextEditor => new CanvasTextEditor({ value, maxLength: CHARACTER_NAME_MAX_LENGTH });

/** What happens at the camp: who is chosen, which screen is open, and what the server is asked. */
export class CampDesk {
  private view: View = 'choose';
  /** Number of the chosen character; the rows may change around it. */
  private chosen: number | null = null;
  private facing: Direction = 'down';
  private open: CampOpen | undefined;
  private busy: string | undefined;
  private problem: string | undefined;
  private taken: string | undefined;
  private written = editor();
  private looks: CampLooks = PLAIN_LOOKS;
  private tab: CampLooksTab = 'hair';
  private garment: CampGarment = 'shirtKind';
  private greeted = false;
  private later = false;
  private entered = false;
  constructor(private readonly host: CampDeskHost) {}

  get people(): readonly CampCharacter[] { return campPeople(this.host.world.rows, this.host.world.elsewhere, this.now()); }
  get who(): CampCharacter | undefined { const { people } = this; return people.find(({ number }) => number === this.chosen) ?? people[0]; }
  get showing(): View { return this.view; }

  /** New rows, or another state of the connection. */
  worldChanged(): void {
    const { world } = this.host;
    if (!this.greeted && world.state === 'ready') {
      this.greeted = true;
      this.chosen = lastPlayed(world.rows) ?? null;
      // nobody yet, not even a deleted one: the first character is made right away
      if (this.people.length === 0) this.make();
    }
    if (this.chosen !== null && !this.people.some(({ number }) => number === this.chosen)) this.chosen = lastPlayed(world.rows) ?? null;
    if (this.view !== 'choose' && this.view !== 'create' && this.who === undefined) this.view = 'choose';
    this.host.changed();
  }

  screen(back: Backdrop): CampScreen {
    const { world, account, version, update } = this.host, away = world.state !== 'ready';
    if (world.state === 'sign-in-required' || world.state === 'update-required') return this.card(back, world.state);
    if (!this.greeted) {
      return world.state === 'offline' || world.state === 'reconnecting' ? this.card(back, world.state)
        : loadingScreen(back, { step: 'Looking for your characters', value: 36, version, hour: 'night', ...(account && { account }) });
    }
    if (update.ready() && !this.later && this.view === 'choose' && this.busy === undefined) {
      const { who } = this;
      return cardScreen(back, {
        name: 'update', title: 'Update ready', version, ...(who && { hero: heroOf(who) }),
        notice: { says: 'working', icon: 'load', title: 'A new version is here', text: 'Loading it takes a moment. You come back to this place.' },
        main: { id: 'go', label: 'Load it', run: update.load, disabled: update.busy() }, other: { id: 'later', label: 'Later', run: this.does(() => { this.later = true; }) },
      });
    }
    if (this.view === 'create' || this.view === 'looks') return createScreen(back, this.looksModel(), {
      tab: tab => this.set(() => { this.tab = tab; }), garment: garment => this.set(() => { this.garment = garment; }),
      pick: (part, kind) => this.set(() => { this.looks = { ...this.looks, [part]: kind }; }), turn: steps => this.set(() => { this.facing = turned(this.facing, steps); }),
      random: this.does(() => { this.looks = this.anyLooks(); }), undo: this.does(() => { if (this.who) this.looks = ownClothes(this.who.looks); }),
      save: () => { void this.save(); }, back: this.does(() => { this.leave(); }), settings: () => undefined,
    });
    const under = chooseScreen(back, {
      characters: this.people, selected: Math.max(0, this.people.findIndex(({ number }) => number === this.who?.number)), facing: this.facing,
      limit: ACCOUNT_CHARACTER_LIMIT, away, settings: false, ...(account && { account }), ...(this.open && { open: this.open }),
      ...(this.busy && { busy: this.busy }), ...(this.problem && this.view === 'choose' && { problem: this.problem }),
    }, {
      select: index => this.select(index), turn: steps => this.set(() => { this.facing = turned(this.facing, steps); }),
      enter: () => { void this.enter(); }, make: this.does(() => this.make()), restore: () => { void this.restore(); },
      looks: this.does(() => { if (this.who) { this.go('looks'); this.looks = ownClothes(this.who.looks); } }),
      rename: this.does(() => { if (this.who) { this.go('rename'); this.written = editor(this.who.name); this.written.setSelection(0, this.who.name.length); } }),
      remove: this.does(() => { if (this.who) { this.go('delete'); this.written = editor(); } }),
      settings: () => undefined, signOut: this.host.signOut, open: what => this.set(() => { this.open = what; }),
    });
    const character = this.who;
    if (character === undefined || this.view === 'choose') return under;
    const cancel = this.does(() => this.leave());
    if (this.view === 'rename') return renameScreen(under, this.renameModel(character), { go: () => { void this.rename(); }, cancel });
    return deleteScreen(under, { character, typed: this.written, away, busy: this.busy !== undefined, ...(this.problem && { problem: this.problem }) }, { go: () => { void this.remove(); }, cancel });
  }

  // ---------- what the server is asked ----------
  enter(): Promise<void> {
    const { who } = this;
    if (who === undefined || who.daysLeft !== undefined || this.entered) return Promise.resolve();
    return this.ask('Opening the gate', async () => { await this.host.world.enter(who.number); this.entered = true; this.host.enterWorld(heroOf(who), who.number); });
  }
  restore(): Promise<void> {
    const { who } = this;
    return who?.daysLeft === undefined ? Promise.resolve() : this.ask('Calling them back', () => this.host.world.restore(who.number));
  }
  rename(): Promise<void> {
    const { who } = this, name = normalizeCharacterName(this.written.snapshot().value);
    if (who === undefined || name === null || renameCheck(this.renameModel(who)).why !== undefined) return Promise.resolve();
    return this.ask('Writing the name', async () => { await this.host.world.rename(who.number, name); this.leave(); }, name);
  }
  remove(): Promise<void> {
    const { who } = this;
    if (who === undefined || !nameTyped({ character: who, typed: this.written })) return Promise.resolve();
    return this.ask('Saying goodbye', async () => { await this.host.world.remove(who.number, who.name); this.chosen = lastPlayed(this.host.world.rows) ?? null; this.leave(); });
  }
  save(): Promise<void> {
    const { who, looks } = this, model = this.looksModel(), name = normalizeCharacterName(this.written.snapshot().value);
    if (checkOf(model).why !== undefined) return Promise.resolve();
    if (this.view === 'looks') return who === undefined ? Promise.resolve() : this.ask('Changing clothes', async () => { await this.host.world.dress(who.number, looks); this.leave(); });
    if (name === null) return Promise.resolve();
    return this.ask('Making room at the fire', async () => {
      await this.host.world.create(name, looks);
      this.chosen = this.people.find(person => person.daysLeft === undefined && person.name.toLowerCase() === name.toLowerCase())?.number ?? this.chosen;
      this.leave();
    }, name);
  }
  private async ask(busy: string, run: () => Promise<void>, name?: string): Promise<void> {
    if (this.busy !== undefined) return;
    this.busy = busy; this.problem = undefined; this.open = undefined;
    this.host.changed();
    try { await run(); } catch (error) {
      if (name !== undefined && nameIsTaken(error)) this.taken = name; else this.problem = refusalWords(error);
    }
    if (!this.entered) this.busy = undefined;
    this.host.changed();
  }
  /** The way into the world failed after the server had let the character in. */
  cameBack(problem: string): void { this.entered = false; this.busy = undefined; this.problem = problem; this.host.changed(); }

  // ---------- the player's own steps ----------
  private select(index: number): void {
    const { people } = this;
    if (people.length === 0) return;
    this.set(() => { this.chosen = people[(index + people.length) % people.length]!.number; this.facing = 'down'; this.problem = undefined; });
  }
  private make(): void { this.go('create'); this.written = editor(); this.looks = this.anyLooks(); this.tab = 'hair'; }
  private go(view: View): void { this.view = view; this.open = undefined; this.problem = undefined; this.taken = undefined; this.facing = 'down'; }
  private leave(): void { this.go('choose'); }
  private set(change: () => void): void { if (this.busy !== undefined) return; change(); this.host.changed(); }
  private does(change: () => void): () => void { return () => this.set(change); }
  private now(): number { return this.host.now?.() ?? Date.now(); }
  private anyLooks(): CampLooks {
    const { catalogue: { hairKinds, shirtKinds, pantsKinds, shoesKinds }, random = Math.random } = this.host;
    const any = (kinds: readonly string[], otherwise: string): string => kinds[Math.min(kinds.length - 1, Math.floor(random() * kinds.length))] ?? otherwise;
    return { hairKind: any(hairKinds, PLAIN_LOOKS.hairKind), shirtKind: any(shirtKinds, PLAIN_LOOKS.shirtKind), pantsKind: any(pantsKinds, PLAIN_LOOKS.pantsKind), shoesKind: any(shoesKinds, PLAIN_LOOKS.shoesKind) };
  }
  private renameModel(character: CampCharacter): CampRenameModel {
    return { character, name: this.written, away: this.host.world.state !== 'ready', busy: this.busy !== undefined, ...(this.taken && { taken: this.taken }), ...(this.problem && { problem: this.problem }) };
  }
  private looksModel(): CampLooksModel {
    const { catalogue: { hairKinds, shirtKinds, pantsKinds, shoesKinds }, account, world } = this.host, { who } = this;
    const choices: Record<CampLooksPart, ReturnType<typeof looksChoices>> = { hairKind: looksChoices(hairKinds), shirtKind: looksChoices(shirtKinds), pantsKind: looksChoices(pantsKinds), shoesKind: looksChoices(shoesKinds) };
    return { looks: this.looks, facing: this.facing, tab: this.tab, garment: this.garment, choices, name: this.written, settings: false,
      away: world.state !== 'ready', busy: this.busy !== undefined, ...(this.view === 'looks' && who && { change: who }), ...(account && { account }),
      ...(this.taken && { taken: this.taken }), ...(this.problem && { problem: this.problem }) };
  }
  private card(back: Backdrop, state: Exclude<ConnectionRecoveryState, 'content-incompatible'>): CampScreen {
    return cardScreen(back, { name: `recovery-${state}`, version: this.host.version, ...recoveryCard(state, waitWords(this.host.world.waiting, this.now()), this.host.act) });
  }
}
