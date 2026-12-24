import { endOidcSession, oidcAccountEmail, openOidcFrame, OidcSessionRecoveryError, type OidcFormPage, type OidcFrame, type OidcSession } from '@orchard/auth';
import { arrivalScreen, signInScreen, type Backdrop, type CampFrameRoom, type CampHero, type CampScreen, type CampSignInModel } from '@orchard/ui/camp';
import { onSmoothLetters, readSmoothLetters } from '@orchard/ui';

export interface SignInCardHost {
  readonly canvas: HTMLCanvasElement;
  /** Something to draw changed. */
  readonly changed: () => void;
  readonly done: (session: OidcSession) => void;
  /** To the account server's own page, for a browser that does not show the form here. */
  readonly leave: () => void;
  /** The form was used: a press, so far as the browser is concerned. */
  readonly pressed?: () => void;
  readonly version?: string;
}
export type SignInPlace = ({ readonly at: 'camp'; readonly hero?: CampHero } | { readonly at: 'world' }) & { /** Whose game it is. */ readonly account?: string };
/** So long the camp stands there without a card, because most players are signed in already. */
const QUIET_MS = 1_500, FADE_MS = 220;
const coarse = (): boolean => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;

const hole = (x: number, y: number, under: NonNullable<CampFrameRoom['under']>): string => {
  const left = under.x - x, top = under.y - y, right = left + under.w, foot = top + under.h;
  return [[left, top], [left, foot], [right, foot], [right, top], [left, top]].map(([a, b]) => `${a}px ${b}px`).join(', ');
};

/** Signing in, on a card of the game. The card, its title and the scene are the game's; the fields are the account
 * server's own form, laid exactly into the card. Nothing that is typed there passes through here. */
export class SignInCard {
  private state: 'asking' | 'form' | 'done' | 'failed' | 'refused' = 'asking';
  private form: OidcFormPage | null = null;
  private frame: OidcFrame | null = null;
  private offline = false;
  private retried = false;
  private patience: ReturnType<typeof setTimeout> | undefined;
  private waited = false;
  private laid = '';
  private stopSmooth: (() => void) | null = null;
  constructor(private readonly host: SignInCardHost, private readonly place: SignInPlace, private readonly refused?: 'world' | 'page') {
    if (refused) this.state = 'refused'; else this.open();
  }
  /** Another page of the form is another screen. */
  get key(): string { return `${this.state}:${this.form?.page ?? ''}:${this.form?.title ?? ''}:${this.form?.height ?? 0}:${this.waited}`; }

  screen(back: Backdrop): CampScreen {
    const { state, form } = this, { version } = this.host, bare = this.place.at === 'world', hero = this.place.at === 'camp' ? this.place.hero : undefined;
    const base = { ...(version && { version }), bare, ...(hero && { hero }) }, title = bare || hero ? 'Sign in again' : 'Sign in';
    if (state === 'form' && form) return signInScreen(back, { ...base, name: `sign-in-${form.page}`, title: form.page === 'login' ? title : form.title || title, form: { height: form.height, place: room => this.lay(room) } });
    this.hide();
    if (state === 'failed') return signInScreen(back, { ...base, ...this.trouble(), title });
    if (state === 'refused') return signInScreen(back, { ...base, name: 'sign-in-refused', title, problem: { says: 'refused', ...(this.refused === 'page' ? { title: 'That did not work', text: 'Signing in was not finished. Please try again.' } : { title: 'The world did not let you in', text: 'Sign in once more, or with another account.' }) },
      main: { id: 'go', label: 'Sign in', run: () => { this.state = 'asking'; this.waited = true; this.host.changed(); void endOidcSession().then(() => this.open()); } } });
    if (!bare && !hero && (state === 'done' || !this.waited)) return arrivalScreen(back);
    return signInScreen(back, { ...base, name: 'sign-in-wait', title, wait: 'One moment…' });
  }
  close(): void {
    clearTimeout(this.patience);
    this.stopSmooth?.(); this.stopSmooth = null;
    const { frame } = this;
    this.frame = null;
    if (frame === null) return;
    // the fields leave with the card
    frame.element.style.opacity = '0'; frame.element.style.pointerEvents = 'none';
    setTimeout(() => frame.close(), FADE_MS);
  }

  private open(): void {
    this.frame?.close(); this.laid = ''; this.form = null; this.state = 'asking'; this.offline = false;
    const frame = this.frame = openOidcFrame(document.body, {
      page: form => {
        this.form = form; this.state = 'form'; this.host.changed();
        if (form.fresh && !coarse()) requestAnimationFrame(() => { if (this.frame === frame) frame.write(); });
      },
      busy: () => this.host.pressed?.(),
      done: session => { this.state = 'done'; this.host.changed(); this.close(); this.host.done(session); },
      failed: error => {
        const offline = error instanceof OidcSessionRecoveryError;
        // a slow answer is asked for once more before anybody hears of it
        if (offline && !this.retried) { this.retried = true; frame.again(); return; }
        this.offline = offline; this.state = 'failed'; this.host.changed(); },
    }, { ...(this.place.account !== undefined && { hint: this.place.account }), smooth: readSmoothLetters });
    this.stopSmooth?.();
    this.stopSmooth = onSmoothLetters(() => this.frame?.smooth(readSmoothLetters()));
    Object.assign(frame.element.style, { position: 'fixed', left: '0', top: '0', width: '368px', height: '320px', border: '0', background: 'transparent', colorScheme: 'dark',
      visibility: 'hidden', transformOrigin: '0 0', transition: `opacity ${FADE_MS}ms` });
    clearTimeout(this.patience);
    this.patience = setTimeout(() => { this.waited = true; this.host.changed(); }, QUIET_MS);
  }
  private trouble(): Pick<CampSignInModel, 'name' | 'problem' | 'main' | 'other'> {
    const again = { id: 'again', label: 'Try again', run: () => { this.waited = true; this.open(); this.host.changed(); } };
    if (this.offline) return { name: 'sign-in-offline', problem: { says: 'refused', title: 'No answer', text: 'Check your connection, then try again.' }, main: again };
    return { name: 'sign-in-refused-frame', problem: { says: 'trouble', title: 'The form did not open here', text: 'Your browser may block it. It also has a page of its own.' },
      main: { id: 'go', label: 'Open the page', run: this.host.leave }, other: again };
  }
  /** Lays the form into the card: the same design pixels, so letters and edges are as sharp as the game's own. */
  private lay({ x, y, w, h, across, under }: CampFrameRoom): void {
    const { frame } = this;
    if (frame === null) return;
    const box = this.host.canvas.getBoundingClientRect(), scale = box.width / across, key = [box.left + x * scale, box.top + y * scale, w, h, scale].map(value => value.toFixed(3)).join(' ') + (under ? ` ${under.x} ${under.y} ${under.w} ${under.h}` : '');
    if (key === this.laid) return;
    this.laid = key;
    Object.assign(frame.element.style, { left: `${box.left + x * scale}px`, top: `${box.top + y * scale}px`, width: `${w}px`, height: `${h}px`, transform: scale === 1 ? 'none' : `scale(${scale})`, visibility: 'visible',
      // the page lies over the canvas: where the settings are open it lets them through, and it waits meanwhile
      opacity: under ? '.5' : '1', clipPath: under ? `polygon(evenodd, 0 0, ${w}px 0, ${w}px ${h}px, 0 ${h}px, 0 0, ${hole(x, y, under)})` : 'none' });
    frame.element.inert = under !== undefined;
  }
  private hide(): void { if (this.frame !== null && this.laid !== '') { this.laid = ''; this.frame.element.style.visibility = 'hidden'; } }
}

/** The card for a game that is already open: it comes by itself when the account server wants the player again. */
export class SignInAgain {
  private card: SignInCard | null = null;
  private account: string | null = null;
  private name: string | undefined;
  private doneAt = -Infinity;
  constructor(private readonly host: Omit<SignInCardHost, 'done'> & { readonly go: () => void; /** Somebody else signed in. */ readonly other: () => void }) {}
  get key(): string { return this.card?.key ?? ''; }
  /** Remembers whose game this is. */
  know(session: OidcSession | null): void { if (session) { this.account = session.subject; this.name = oidcAccountEmail(session); } }
  screen(back: Backdrop, place: SignInPlace): CampScreen { return this.open(place).screen(back); }
  open(place: SignInPlace): SignInCard {
    // the same account that was just refused would be let through again and again without anybody seeing a form
    return this.card ??= new SignInCard({ ...this.host, done: session => {
      this.doneAt = performance.now(); this.card = null;
      if (this.account !== null && session.subject !== this.account) this.host.other(); else { this.account = session.subject; this.host.go(); }
    } }, { ...place, ...(this.name !== undefined && { account: this.name }) }, performance.now() - this.doneAt < 30_000 ? 'world' : undefined);
  }
  close(): void { this.card?.close(); this.card = null; }
}
