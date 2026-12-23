import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./oidc-token.js', async original => ({ ...await original<typeof import('./oidc-token.js')>(), verifyIdTokenSignature: vi.fn(async () => undefined) }));

const issuer = 'https://auth.orchard.dastari.net/realms/orchard', account = 'https://auth.orchard.dastari.net', game = 'https://orchard.dastari.net';
class Memory implements Storage {
  private readonly values = new Map<string, string>();
  get length(): number { return this.values.size; }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
  getItem(name: string): string | null { return this.values.get(name) ?? null; }
  setItem(name: string, value: string): void { this.values.set(name, value); }
  removeItem(name: string): void { this.values.delete(name); }
  clear(): void { this.values.clear(); }
}
class Channel extends EventTarget {
  static readonly all = new Set<Channel>();
  constructor(readonly name: string) { super(); Channel.all.add(this); }
  postMessage(data: unknown): void { for (const other of Channel.all) if (other !== this && other.name === this.name) other.dispatchEvent(Object.assign(new Event('message'), { data })); }
  close(): void { Channel.all.delete(this); }
}
type Child = EventTarget & { readonly tag: string; readonly contentWindow: { readonly postMessage: ReturnType<typeof vi.fn> }; src: string; name: string; action: string; children: Child[]; value: string; [key: string]: unknown };
/** Real time for the browser's own arithmetic (PKCE), while the waiting times of the code stand still. */
const real = setTimeout, flush = async (): Promise<void> => { for (let turn = 0; turn < 4; turn += 1) { await new Promise(resolve => real(resolve, 4)); await vi.advanceTimersByTimeAsync(0); } };

let body: Child, storage: Memory, requests: { url: string; body: URLSearchParams }[], order: string[], auth: typeof import('./index.js');
function element(tag: string): Child {
  const children: Child[] = [];
  return Object.assign(new EventTarget(), { tag, src: '', name: '', action: '', value: '', style: {}, children, contentWindow: { postMessage: vi.fn() }, setAttribute: vi.fn(), focus: vi.fn(),
    append(child: Child) { children.push(child); (child as { parent?: Child }).parent = this as unknown as Child; }, submit() { order.push('server asked to end the session'); },
    remove() { const { parent } = this as { parent?: Child }; if (parent) parent.children.splice(parent.children.indexOf(this as unknown as Child), 1); } }) as unknown as Child;
}
const token = (claims: object = {}): string => ['{"alg":"RS256","kid":"test"}', JSON.stringify({ iss: issuer, sub: 'player', aud: 'orchard-web', exp: 9_999_999_999, email: 'wren@example.com', ...claims }), 'x'].map(btoa).join('.');
/** What the page hears from a frame. */
const says = (frame: Child, data: unknown, origin = account): void => { window.dispatchEvent(Object.assign(new Event('message'), { source: frame.contentWindow, origin, data })); };
const answer = (frame: Child, search: string): void => says(frame, { type: auth.OIDC_FRAME_MESSAGE, search }, game);
const asked = (frame: Child): URLSearchParams => new URL(frame.src).searchParams;

beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); vi.stubEnv('VITE_OIDC_CLIENT_ID', 'orchard-web');
  body = element('body'); storage = new Memory(); requests = []; order = []; Channel.all.clear();
  vi.stubGlobal('location', { origin: game }); vi.stubGlobal('sessionStorage', storage); vi.stubGlobal('BroadcastChannel', Channel);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { innerHeight: 720, setTimeout, clearTimeout }));
  vi.stubGlobal('document', { createElement: element, body });
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: { body?: URLSearchParams }) => {
    if (url.endsWith('/.well-known/openid-configuration')) return Response.json({ issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys`, end_session_endpoint: `${issuer}/logout` });
    requests.push({ url, body: options?.body ?? new URLSearchParams() });
    return Response.json({ id_token: token({ nonce: nonce ?? undefined }), refresh_token: 'refresh' });
  }));
  auth = await import('./index.js');
});
let nonce: string | null = null;
afterEach(() => { nonce = null; vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function open(hint?: string) {
  const hooks = { page: vi.fn(), busy: vi.fn(), done: vi.fn(), failed: vi.fn(), escape: vi.fn() }, frame = auth.openOidcFrame(body as unknown as HTMLElement, hooks, { storage, ...(hint !== undefined && { hint }) });
  return { hooks, frame, element: frame.element as unknown as Child };
}

describe('the account server\'s form inside the card', () => {
  it('asks with PKCE for the game\'s own address, the only one the account server knows', async () => {
    const { element: frame } = open('wren@example.com'); await flush();
    const query = asked(frame);
    expect(query.get('redirect_uri')).toBe(`${game}/`); expect(query.get('code_challenge_method')).toBe('S256'); expect(query.get('login_hint')).toBe('wren@example.com');
    expect(query.get('state')).toMatch(/^frame\../); expect(query.has('prompt')).toBe(false);
  });
  it('trades the answer for a session, with the verifier of this very question', async () => {
    const { hooks, element: frame } = open(); await flush(); nonce = asked(frame).get('nonce');
    answer(frame, `?state=${asked(frame).get('state')}&code=abc`); await flush();
    expect(hooks.done).toHaveBeenCalledOnce(); expect(requests).toHaveLength(1);
    expect(requests[0]!.body.get('code')).toBe('abc'); expect(requests[0]!.body.get('redirect_uri')).toBe(`${game}/`); expect(requests[0]!.body.get('code_verifier')).toHaveLength(64);
    expect(auth.readOidcSession(storage)?.subject).toBe('player');
    // the same answer a second time is nothing
    answer(frame, `?state=${asked(frame).get('state')}&code=abc`); await flush(); expect(requests).toHaveLength(1);
  });
  it('throws the answer to another tab\'s question away and asks afresh, but not for ever', async () => {
    const { hooks, element: frame } = open(); await flush(); const first = asked(frame).get('state');
    answer(frame, '?state=frame.of-another-tab&code=not-ours'); await flush();
    expect(requests).toHaveLength(0); expect(asked(frame).get('state')).not.toBe(first); expect(hooks.failed).not.toHaveBeenCalled();
    answer(frame, `?state=${asked(frame).get('state')}&error=temporarily_unavailable`); await flush();
    answer(frame, '?state=frame.of-another-tab&code=not-ours'); await flush();
    expect(requests).toHaveLength(0); expect(hooks.failed).toHaveBeenCalledOnce();
  });
  it('listens to the account server and to its own frame only', async () => {
    const { hooks, element: frame } = open(); await flush();
    const page = { type: `${auth.OIDC_FORM_MESSAGE}page`, page: 'login', title: 'Sign in', height: 300.2, fresh: true };
    says(frame, page, 'https://evil.example'); says(element('iframe'), page); says(frame, { ...page, height: Number.NaN }); expect(hooks.page).not.toHaveBeenCalled();
    says(frame, page); expect(hooks.page).toHaveBeenCalledExactlyOnceWith({ page: 'login', title: 'Sign in', height: 301, fresh: true });
    says(frame, { type: `${auth.OIDC_FORM_MESSAGE}escape` }); expect(hooks.escape).toHaveBeenCalledOnce();
    expect(frame.contentWindow.postMessage).toHaveBeenCalledWith({ type: 'orchard:sign-in:room', low: false }, account);
  });
  it('says so when no form speaks, so the player gets the server\'s own page', async () => {
    const refused = open(); await flush(); refused.element.dispatchEvent(new Event('load')); await vi.advanceTimersByTimeAsync(4_100); expect(refused.hooks.failed).toHaveBeenCalledOnce();
    // Firefox and Safari do not even say that something was loaded
    const silent = open(); await flush(); await vi.advanceTimersByTimeAsync(10_100); expect(silent.hooks.failed).toHaveBeenCalledOnce();
    const closed = open(); await flush(); closed.frame.close(); await vi.advanceTimersByTimeAsync(20_000); expect(closed.hooks.failed).not.toHaveBeenCalled(); expect(body.children).not.toContain(closed.element);
  });
});

describe('a question nobody sees', () => {
  it('asks for a session without a form, and takes only its own answer', async () => {
    const session = auth.silentOidcSession(); await flush(); const frame = body.children[0]!;
    expect(asked(frame).get('prompt')).toBe('none'); nonce = asked(frame).get('nonce');
    answer(frame, '?state=frame.of-another-tab&code=not-ours'); answer(frame, `?state=${asked(frame).get('state')}&code=abc`); await flush();
    expect((await session)?.subject).toBe('player'); expect(requests[0]!.body.get('code')).toBe('abc'); expect(body.children).toHaveLength(0);
  });
  it('is no session when the account server wants to see the player', async () => {
    const session = auth.silentOidcSession(); await flush(); answer(body.children[0]!, `?state=${asked(body.children[0]!).get('state')}&error=login_required`);
    expect(await session).toBeNull(); expect(requests).toHaveLength(0);
  });
});

describe('signing out', () => {
  const signedIn = { idToken: 'id', refreshToken: 'refresh', expiresAt: 9_999_999_999_000, subject: 'player', issuer, displayName: 'Wren', emailVerified: true };
  it('tells the other tabs only after the account server has ended the session', async () => {
    storage.setItem('orchard:oidc:session:v1', JSON.stringify(signedIn)); const stop = auth.onOidcSessionEnded(() => { order.push('other tabs told'); });
    const done = auth.endOidcSession(storage); await flush();
    expect(auth.readOidcSession(storage)).toBeNull(); expect(order).toEqual(['server asked to end the session']);
    await vi.advanceTimersByTimeAsync(4_100); await done; expect(order).toEqual(['server asked to end the session', 'other tabs told']);
    expect(requests.at(-1)?.url).toBe(`${issuer}/logout`); expect(requests.at(-1)?.body.get('refresh_token')).toBe('refresh'); stop();
  });
  it('lets go of the player even when the account server is away', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    storage.setItem('orchard:oidc:session:v1', JSON.stringify(signedIn)); const told = vi.fn(), stop = auth.onOidcSessionEnded(told);
    await auth.endOidcSession(storage); expect(auth.readOidcSession(storage)).toBeNull(); expect(told).toHaveBeenCalledOnce(); stop();
  });
});

describe('an answer in the address', () => {
  it('belongs to this tab only when this tab has asked (BUG-143)', () => {
    expect(auth.oidcCallbackIsOurs('?state=mine&code=abc', storage)).toBe(false);
    storage.setItem('orchard:oidc:pending:v1', JSON.stringify({ state: 'mine', nonce: 'n', verifier: 'v', redirectUri: `${game}/` }));
    expect(auth.oidcCallbackIsOurs('?state=mine&code=abc', storage)).toBe(true); expect(auth.oidcCallbackIsOurs('?state=frame.other&code=abc', storage)).toBe(false); expect(auth.oidcCallbackIsOurs('?code=abc', storage)).toBe(false);
  });
});
