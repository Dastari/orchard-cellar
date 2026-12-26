import { authorizationUrl, clearOidcSession, exchangeOidcCode, newOidcPending, oidcClientId, oidcConfigured, oidcDiscovery, oidcIssuer, oidcRedirectUri, readRawSession, setOidcRenewal, writeSession, type OidcPending, type OidcSession } from './oidc.js';
import { OidcSessionRecoveryError } from './oidc-fetch.js';

/** Signing in without leaving the game: the account server's own form in a frame. Both addresses belong to one site, so
 * the frame has its cookies. The password goes from the form to the account server; this page never sees it. What comes
 * back is the same authorization code, for the same secret verifier, as with a full page (wiki: Architecture/Auth). */

/** Written by `packages/client/public/account-answer-boot.js`, which knows the game's own address in the frame by the state. */
export const OIDC_FRAME_MESSAGE = 'orchard:oidc:framed';
/** Written by the theme's `camp-1.js` on the account server. */
export const OIDC_FORM_MESSAGE = 'orchard:sign-in:';
export const FRAME_STATE_PREFIX = 'frame.';
const ENDED_CHANNEL = 'orchard:oidc:ended:v1';
/** A frame that has loaded but says nothing was refused, or shows a page we do not know. */
const QUIET_MS = 4_000, ANSWER_MS = 10_000, SILENT_MS = 10_000, SIGN_OUT_MS = 4_000;
const TALLEST = 1_200, RESTARTS = 2;
/** A window this low is a phone held sideways. */
const LOW = 480;

export interface OidcFormPage { readonly page: string; readonly title: string; readonly height: number; /** It has just been loaded, so the keyboard is nowhere yet. */ readonly fresh: boolean }
export type OidcFormSays = { readonly type: 'page'; readonly form: OidcFormPage } | { readonly type: 'busy' | 'again' | 'escape' };

const issuerOrigin = (): string => new URL(oidcIssuer).origin;

/** What the form tells about itself. It decides nothing: a title and a height for the card, and what to do next. */
export function readOidcFormMessage(value: unknown): OidcFormSays | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, page, title, height, fresh } = value as Readonly<Record<string, unknown>>;
  if (type === `${OIDC_FORM_MESSAGE}busy` || type === `${OIDC_FORM_MESSAGE}again` || type === `${OIDC_FORM_MESSAGE}escape`) return { type: type.slice(OIDC_FORM_MESSAGE.length) as 'busy' | 'again' | 'escape' };
  if (type !== `${OIDC_FORM_MESSAGE}page` || typeof page !== 'string' || typeof title !== 'string' || typeof height !== 'number' || !Number.isFinite(height)) return null;
  return { type: 'page', form: { page: page.slice(0, 60), title: title.slice(0, 60), height: Math.max(0, Math.min(TALLEST, Math.ceil(height))), fresh: fresh === true } };
}
/** The answer of the account server, and whether it belongs to this request. */
export function readOidcFrameAnswer(value: unknown, state: string): { readonly search: string; readonly ours: boolean } | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, search } = value as Readonly<Record<string, unknown>>;
  return type === OIDC_FRAME_MESSAGE && typeof search === 'string' ? { search, ours: new URLSearchParams(search).get('state') === state } : null;
}

function makeFrame(title: string): HTMLIFrameElement {
  const frame = document.createElement('iframe'), account = issuerOrigin();
  frame.title = title; frame.referrerPolicy = 'no-referrer'; frame.name = 'orchard-account';
  frame.setAttribute('allow', `publickey-credentials-get ${account}; publickey-credentials-create ${account}`);
  return frame;
}

export interface OidcFrameHooks {
  /** The form shows a page: how the card is called and how high it has to be. */
  readonly page: (form: OidcFormPage) => void;
  /** Something was sent off, or the account is being fetched. */
  readonly busy: () => void;
  readonly done: (session: OidcSession) => void;
  /** No form here: the browser or the server refused the frame, or nothing answered. */
  readonly failed: (error: unknown) => void;
  readonly escape?: () => void;
}
export type OidcFormSmooth = 'off' | 'light' | 'full';
export interface OidcFrame { readonly element: HTMLIFrameElement; /** Gives the keyboard to the first field. */ write(): void; /** Tells the framed sign-in form how letters should be smoothed. */ smooth(mode: OidcFormSmooth): void; again(): void; close(): void }

/** Opens the form inside `host`. Whoever is still signed in on the account server never sees it: the answer comes at once. */
export function openOidcFrame(host: HTMLElement, hooks: OidcFrameHooks, { storage = sessionStorage, hint, smooth }: { readonly storage?: Storage; /** Whose name the form begins with. */ readonly hint?: string; readonly smooth?: () => OidcFormSmooth } = {}): OidcFrame {
  const element = makeFrame('Sign in'), account = issuerOrigin(), low = (): boolean => window.innerHeight < LOW;
  if (low()) element.name = 'orchard-account-low';
  const sendRoom = (mode = smooth?.()): void => {
    element.contentWindow?.postMessage(mode === undefined ? { type: `${OIDC_FORM_MESSAGE}room`, low: low() } : { type: `${OIDC_FORM_MESSAGE}room`, low: low(), smooth: mode }, account);
  };
  const turned = (): void => sendRoom();
  let pending: OidcPending | null = null, closed = false, spoke = false, restarts = 0, shown = '', timer: ReturnType<typeof setTimeout> | undefined;
  const wait = (ms: number): void => { clearTimeout(timer); timer = setTimeout(() => { if (!closed && !spoke) hooks.failed(new Error('The sign-in form did not open.')); }, ms); };
  const start = (): void => {
    const mine = pending = newOidcPending(FRAME_STATE_PREFIX, oidcRedirectUri());
    spoke = false; wait(ANSWER_MS);
    void authorizationUrl(mine, 'login').then(url => { if (closed || pending !== mine) return; if (hint) url.searchParams.set('login_hint', hint); element.src = url.toString(); },
      (error: unknown) => { if (!closed && pending === mine) { clearTimeout(timer); hooks.failed(error); } });
  };
  const heard = (event: MessageEvent<unknown>): void => {
    if (closed || event.source !== element.contentWindow) return;
    if (event.origin === account) {
      const says = readOidcFormMessage(event.data);
      if (says === null) return;
      spoke = true; clearTimeout(timer);
      if (says.type === 'page') { if (says.form.page !== shown) { shown = says.form.page; turned(); } hooks.page(says.form); } else if (says.type === 'busy') hooks.busy(); else if (says.type === 'escape') hooks.escape?.(); else { hooks.busy(); start(); }
      return;
    }
    if (event.origin !== location.origin || pending === null) return;
    const answer = readOidcFrameAnswer(event.data, pending.state), mine = pending;
    if (answer === null) return;
    // one answer to one question
    pending = null; spoke = true; clearTimeout(timer); hooks.busy();
    // "Signing in went on in another tab", "that took too long", or the answer to another tab's question, which is thrown
    // away: asked afresh, the account server knows the player by now
    if (restarts < RESTARTS && !(answer.ours && new URLSearchParams(answer.search).has('code'))) { restarts += 1; start(); return; }
    void exchangeOidcCode(answer.search, mine).then(session => { if (closed) return; writeSession(session, storage); hooks.done(session); }, (error: unknown) => { if (!closed) hooks.failed(error); });
  };
  const loaded = (): void => { if (!spoke && element.src !== '') wait(QUIET_MS); };
  window.addEventListener('message', heard); element.addEventListener('load', loaded); window.addEventListener('resize', turned);
  host.append(element); start();
  return {
    element, again: start,
    write: () => { element.focus({ preventScroll: true }); element.contentWindow?.postMessage({ type: `${OIDC_FORM_MESSAGE}write` }, account); },
    smooth: mode => sendRoom(mode),
    close: () => { if (closed) return; closed = true; clearTimeout(timer); window.removeEventListener('message', heard); window.removeEventListener('resize', turned); element.remove(); },
  };
}

/** One question to the account server that nobody sees. */
async function ask(state: string, ms: number, send: (frame: HTMLIFrameElement) => void): Promise<string | null> {
  const frame = makeFrame('');
  frame.hidden = true; frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.name = `orchard-account-${state.slice(-8)}`;
  document.body.append(frame);
  try {
    return await new Promise<string | null>(resolve => {
      const done = (search: string | null): void => { clearTimeout(timer); window.removeEventListener('message', heard); resolve(search); };
      const heard = (event: MessageEvent<unknown>): void => {
        if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
        const answer = readOidcFrameAnswer(event.data, state);
        if (answer?.ours) done(answer.search);
      };
      const timer = setTimeout(() => done(null), ms);
      window.addEventListener('message', heard); send(frame);
    });
  } finally { frame.remove(); }
}

/** A new session from the account server's own cookie, or null when it wants the player to sign in. */
export async function silentOidcSession(): Promise<OidcSession | null> {
  if (!oidcConfigured || typeof document === 'undefined') return null;
  const pending = newOidcPending(FRAME_STATE_PREFIX, oidcRedirectUri()), url = await authorizationUrl(pending, 'login', true);
  const search = await ask(pending.state, SILENT_MS, frame => { frame.src = url.toString(); });
  if (search === null || !new URLSearchParams(search).has('code')) return null;
  try { return await exchangeOidcCode(search, pending); } catch (error) { if (error instanceof OidcSessionRecoveryError) throw error; return null; }
}

/** For the game only, whose address the account server lets around its form. */
export function enableOidcFrames(): void { setOidcRenewal(silentOidcSession); }

/** Ends the session on the account server too, for every tab and also for a later start of the browser, without leaving
 * the page. The first question also clears the server's cookies; the second one ends the session even where the first one
 * finds no way. */
export async function endOidcSession(storage: Storage = sessionStorage): Promise<void> {
  const session = readRawSession(storage);
  clearOidcSession(storage);
  try {
    if (session === null || !oidcConfigured) return;
    const { end_session_endpoint: end } = await oidcDiscovery();
    if (end === undefined) return;
    const state = newOidcPending(FRAME_STATE_PREFIX, '').state;
    await ask(state, SIGN_OUT_MS, frame => {
      const form = document.createElement('form');
      form.method = 'post'; form.action = end; form.target = frame.name; form.hidden = true;
      for (const [name, value] of Object.entries({ id_token_hint: session.idToken, client_id: oidcClientId, post_logout_redirect_uri: oidcRedirectUri(), state })) {
        const input = document.createElement('input'); input.type = 'hidden'; input.name = name; input.value = value; form.append(input);
      }
      document.body.append(form); form.submit(); form.remove();
    });
    if (session.refreshToken !== null) await fetch(end, { method: 'POST', body: new URLSearchParams({ client_id: oidcClientId, refresh_token: session.refreshToken }),
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(SIGN_OUT_MS) }).catch(() => undefined);
  } catch { /* This tab has forgotten the account already; an account server that does not answer must not keep the player here. */ } finally {
    // only now: a tab that heard of it earlier would ask the account server while it still knows the player, and be signed in again
    if (typeof BroadcastChannel !== 'undefined') { const channel = new BroadcastChannel(ENDED_CHANNEL); channel.postMessage(session?.subject ?? null); channel.close(); }
  }
}
/** Another tab signed out. */
export function onOidcSessionEnded(ended: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const channel = new BroadcastChannel(ENDED_CHANNEL);
  channel.addEventListener('message', () => { clearOidcSession(); ended(); });
  return () => channel.close();
}
