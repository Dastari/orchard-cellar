import { accountScreen, CanvasTextEditor, type Backdrop, type CampScreen } from '@orchard/ui/camp';
import type { OidcEntryIntent, OidcSession } from '@orchard/auth';
import { readLocalProfiles, rememberLocalProfile, validLocalProfileName } from './account-profile.js';

export interface AccountDeskHost {
  readonly configured: boolean; readonly localProfiles: boolean;
  readonly storage: Pick<Storage, 'getItem' | 'setItem'>;
  readonly signIn: (intent: OidcEntryIntent) => Promise<void>;
  /** Leaves the page. */
  readonly signOut: () => void;
  /** On to the characters of the account, or of a local profile. */
  readonly enter: (profile: string | null) => void;
  readonly changed: () => void;
  readonly version: string;
}
const NAME_RULE = 'Use 3 to 20 letters or numbers';

/** The first screen: who plays, with an account or with a local profile. */
export class AccountDesk {
  private busy: string | undefined;
  private local: boolean;
  private profiles: ReturnType<typeof readLocalProfiles>;
  private selected: number;
  private refused = '';
  readonly name = new CanvasTextEditor({ maxLength: 20 });
  constructor(private readonly host: AccountDeskHost, private readonly session: Pick<OidcSession, 'displayName'> | null, private problem: string | null = null) {
    this.local = host.localProfiles && !host.configured;
    this.profiles = readLocalProfiles(host.storage);
    this.selected = Math.max(0, this.profiles.names.findIndex(name => name === this.profiles.lastUsed));
  }
  get waiting(): boolean { return this.busy !== undefined; }

  screen(back: Backdrop): CampScreen {
    const { host, session, profiles } = this, typed = this.name.snapshot().value;
    return accountScreen(back, {
      configured: host.configured, canSwitch: host.configured && host.localProfiles, version: host.version,
      ...(this.busy && { busy: this.busy }), ...(this.problem && { problem: this.problem }), ...(session && { signedIn: session.displayName }),
      ...(this.local && { local: { names: profiles.names, selected: this.selected, editor: this.name, ...(this.refused !== '' && this.refused === typed && { note: ['bad', NAME_RULE] as const }) } }),
    }, {
      signIn: () => { void this.ask('login'); }, register: () => { void this.ask('register'); }, recover: () => { void this.ask('recover'); },
      enter: () => this.go('Walking to the fire', () => host.enter(null)), signOut: () => this.go('Signing out', host.signOut),
      toggleLocal: () => { if (this.busy !== undefined) return; this.local = !this.local; this.problem = null; host.changed(); },
      select: index => { if (profiles.names[index] === undefined) return; this.selected = index; this.name.setValue(''); host.changed(); },
      playLocal: () => this.playLocal(),
    });
  }
  private playLocal(): void {
    const typed = this.name.snapshot().value.trim().replace(/\s+/gu, ' '), name = typed === '' ? this.profiles.names[this.selected] : typed;
    if (name === undefined || !validLocalProfileName(name)) { this.refused = this.name.snapshot().value; this.host.changed(); return; }
    this.go('Walking to the fire', () => {
      this.profiles = rememberLocalProfile(this.host.storage, name);
      this.host.enter(this.profiles.lastUsed ?? name);
    });
  }
  /** Leads away from here, so nothing can be pressed a second time. */
  private go(busy: string, run: () => void): void {
    if (this.busy !== undefined) return;
    this.busy = busy; this.problem = null;
    this.host.changed(); run();
  }
  private async ask(intent: OidcEntryIntent): Promise<void> {
    if (this.busy !== undefined) return;
    this.busy = 'Opening the account page'; this.problem = null;
    this.host.changed();
    try { await this.host.signIn(intent); } catch (error) {
      this.busy = undefined;
      this.problem = error instanceof Error && error.message !== '' ? error.message : 'The account page did not open. Please try again.';
      this.host.changed();
    }
  }
}
