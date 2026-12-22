import { authorizationUrl, clearOidcSession, exchangeOidcCode, newOidcPending, oidcClientId, oidcConfigured, oidcDiscovery, oidcIssuer, oidcRedirectUri, readRawSession, setOidcRenewal, writeSession, type OidcPending, type OidcSession } from './oidc.js';
import { OidcSessionRecoveryError } from './oidc-fetch.js';

/** Signing in without leaving the game: the account server's own form in a frame. Both addresses belong to one site, so
 * the frame has its cookies. The password goes from the form to the account server; this page never sees it. What comes
 * back is the same authorization code, for the same secret verifier, as with a full page (wiki: Architecture/Auth). */

/** Written by `packages/client/public/signed-in.js`. */
export const OIDC_FRAME_MESSAGE = 'orchard:oidc:framed';
/** Written by the theme's `camp.js` on the account server. */
export const OIDC_FORM_MESSAGE = 'orchard:sign-in:';
const FRAME_STATE_PREFIX = 'frame.', ENDED_CHANNEL = 'orchard:oidc:ended:v1';
/** A frame that has loaded but says nothing was refused, or shows a page we do not know. */
const QUIET_MS = 4_000, ANSWER_MS = 20_000, SILENT_MS = 10_000, SIGN_OUT_MS = 4_000;
const TALLEST = 1_200;
/** A window this low is a phone held sideways. */
const LOW = 480;

export interface OidcFormPage { readonly page: string; readonly title: string; readonly height: number; /** It has just been loaded, so the keyboard is nowhere yet. */ readonly fresh: boolean }
export type OidcFormSays = { readonly type: 'page'; readonly form: OidcFormPage } | { readonly type: 'busy' | 'again' | 'escape' };

const issuerOrigin = (): string => new URL(oidcIssuer).origin;
export const oidcFrameRedirectUri = (): string => new URL('/signed-in.html', oidcRedirectUri()).toString();

/** What the form tells about itself. It decides nothing: a title and a height for the card, and what to do next. */
export function readOidcFormMessage(value: unknown): OidcFormSays | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, page, title, height, fresh } = value as Readonly<Record<string, unknown>>;
  if (type === `${OIDC_FORM_MESSAGE}busy` || type === `${OIDC_FORM_MESSAGE}again` || type === `${OIDC_FORM_MESSAGE}escape`) return { type: type.slice(OIDC_FORM_MESSAGE.length) as 'busy' | 'again' | 'escape' };
  if (type !== `${OIDC_FORM_MESSAGE}page` || typeof page !== 'string' || typeof title !== 'string' || typeof height !== 'number' || !Number.isFinite(height)) return null;
  return { type: 'page', form: { page: page.slice(0, 60), title: title.slice(0, 60), height: Math.max(0, Math.min(TALLEST, Math.ceil(height))), fresh: fresh === true } };
}
/** The answer of the account server, if it belongs to this request. */
export function readOidcFrameAnswer(value: unknown, state: string): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, search } = value as Readonly<Record<string, unknown>>;
  return type === OIDC_FRAME_MESSAGE && typeof search === 'string' && new URLSearchParams(search).get('state') === state ? search : null;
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
export interface OidcFrame { readonly element: HTMLIFrameElement; /** Gives the keyboard to the first field. */ write(): void; again(): void; close(): void }

/** Opens the form inside `host`. Whoever is still signed in on the account server never sees it: the answer comes at once. */
export function openOidcFrame(host: HTMLElement, hooks: OidcFrameHooks, { storage = sessionStorage, hint }: { readonly storage?: Storage; /** Whose name the form begins with. */ readonly hint?: string } = {}): OidcFrame {
  const element = makeFrame('Sign in'), account = issuerOrigin(), low = (): boolean => window.innerHeight < LOW;
  if (low()) element.name = 'orchard-account-low';
  const turned = (): void => { element.contentWindow?.postMessage({ type: `${OIDC_FORM_MESSAGE}room`, low: low() }, account); };
  let pending: OidcPending | null = null, closed = false, spoke = false, restarted = false, shown = '', timer: ReturnType<typeof setTimeout> | undefined;
  const wait = (ms: number): void => { clearTimeout(timer); timer = setTimeout(() => { if (!closed && !spoke) hooks.failed(new Error('The sign-in form did not open.')); }, ms); };
  const start = (): void => {
    const mine = pending = newOidcPending(FRAME_STATE_PREFIX, oidcFrameRedirectUri());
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
    const search = readOidcFrameAnswer(event.data, pending.state), mine = pending;
    if (search === null) return;
    // one answer to one question
    pending = null; spoke = true; clearTimeout(timer); hooks.busy();
    // "Signing in went on in another tab" or "that took too long": asked afresh, the account server knows the answer
    if (!restarted && !new URLSearchParams(search).has('code')) { restarted = true; start(); return; }
    void exchangeOidcCode(search, mine).then(session => { if (closed) return; writeSession(session, storage); hooks.done(session); }, (error: unknown) => { if (!closed) hooks.failed(error); });
  };
  const loaded = (): void => { if (!spoke && element.src !== '') wait(QUIET_MS); };
  window.addEventListener('message', heard); element.addEventListener('load', loaded); window.addEventListener('resize', turned);
  host.append(element); start();
  return {
    element, again: start,
    write: () => { element.focus({ preventScroll: true }); element.contentWindow?.postMessage({ type: `${OIDC_FORM_MESSAGE}write` }, account); },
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
        const search = readOidcFrameAnswer(event.data, state);
        if (search !== null) done(search);
      };
      const timer = setTimeout(() => done(null), ms);
      window.addEventListener('message', heard); send(frame);
    });
  } finally { frame.remove(); }
}

/** A new session from the account server's own cookie, or null when it wants the player to sign in. */
export async function silentOidcSession(): Promise<OidcSession | null> {
  if (!oidcConfigured || typeof document === 'undefined') return null;
  const pending = newOidcPending(FRAME_STATE_PREFIX, oidcFrameRedirectUri()), url = await authorizationUrl(pending, 'login', true);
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
  if (typeof BroadcastChannel !== 'undefined') { const channel = new BroadcastChannel(ENDED_CHANNEL); channel.postMessage(session?.subject ?? null); channel.close(); }
  if (session === null || !oidcConfigured) return;
  try {
    const { end_session_endpoint: end } = await oidcDiscovery();
    if (end === undefined) return;
    const state = newOidcPending(FRAME_STATE_PREFIX, '').state;
    await ask(state, SIGN_OUT_MS, frame => {
      const form = document.createElement('form');
      form.method = 'post'; form.action = end; form.target = frame.name; form.hidden = true;
      for (const [name, value] of Object.entries({ id_token_hint: session.idToken, client_id: oidcClientId, post_logout_redirect_uri: oidcFrameRedirectUri(), state })) {
        const input = document.createElement('input'); input.type = 'hidden'; input.name = name; input.value = value; form.append(input);
      }
      document.body.append(form); form.submit(); form.remove();
    });
    if (session.refreshToken !== null) await fetch(end, { method: 'POST', body: new URLSearchParams({ client_id: oidcClientId, refresh_token: session.refreshToken }),
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(SIGN_OUT_MS) }).catch(() => undefined);
  } catch { /* This tab has forgotten the account already; an account server that does not answer must not keep the player here. */ }
}
/** Another tab signed out. */
export function onOidcSessionEnded(ended: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const channel = new BroadcastChannel(ENDED_CHANNEL);
  channel.addEventListener('message', () => { clearOidcSession(); ended(); });
  return () => channel.close();
}
