import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OidcFrameHooks, OidcSession } from '@orchard/auth';
import { campTestStage } from '../../ui/src/kit/lab/testing/camp.js';

const auth = vi.hoisted(() => ({ frames: [] as { hooks: OidcFrameHooks; hint: string | undefined; element: { style: Record<string, string> }; again: () => void; write: () => void; close: () => void }[], ended: 0 }));
vi.mock('@orchard/auth', async original => ({ ...await original<typeof import('@orchard/auth')>(),
  openOidcFrame: (_host: unknown, hooks: OidcFrameHooks, { hint }: { hint?: string } = {}) => { const frame = { hooks, hint, element: { style: {} }, again: vi.fn(), write: vi.fn(), close: vi.fn() }; auth.frames.push(frame); return frame; },
  endOidcSession: async () => { auth.ended += 1; } }));
const { OidcSessionRecoveryError } = await import('@orchard/auth'), { SignInAgain, SignInCard } = await import('./sign-in-card.js');

const session = (subject = 'player', email = 'wren@example.com'): OidcSession => ({ idToken: `x.${btoa(JSON.stringify({ email }))}.x`, refreshToken: null, expiresAt: 1, subject, displayName: email.slice(0, 20), emailVerified: true, issuer: 'i' });
const canvas = { getBoundingClientRect: () => ({ left: 10, top: 0, width: 1280, height: 720 }) as DOMRect } as HTMLCanvasElement;
const login = { page: 'login', title: 'Sign in', height: 320, fresh: true }, last = () => auth.frames.at(-1)!;
beforeEach(() => { auth.frames.length = 0; auth.ended = 0; vi.stubGlobal('document', { body: {} }); vi.stubGlobal('requestAnimationFrame', (run: () => void) => { run(); }); });
afterEach(() => { vi.unstubAllGlobals(); });

async function card(place: ConstructorParameters<typeof SignInCard>[1] = { at: 'camp' }, refused?: 'world' | 'page') {
  const { stage, draw } = await campTestStage({ width: 1280, height: 720 }), host = { canvas, changed: vi.fn(() => stage.refresh()), done: vi.fn(), leave: vi.fn(), pressed: vi.fn() };
  const at = new SignInCard(host, place, refused); stage.show(back => at.screen(back));
  return { stage, draw, host, at, name: () => { let name = ''; stage.show(back => { const screen = at.screen(back); name = screen.name; return screen; }); return name; }, ids: () => stage.host.controls().map(part => part.id) };
}

describe('signing in on a card of the game', () => {
  it('leaves the camp quiet while the account server is asked, and then lays its form exactly into the card', async () => {
    const at = await card(); expect(at.name()).toBe('arrival');
    last().hooks.page(login); expect(at.name()).toBe('sign-in-login'); await at.draw();
    const { style } = last().element; expect(style['visibility']).toBe('visible'); expect(Number.parseFloat(style['width']!)).toBeGreaterThan(200); expect(style['height']).toBe('320px'); expect(Number.parseFloat(style['left']!)).toBeGreaterThan(10);
    expect(last().write).toHaveBeenCalledOnce(); at.stage.dispose();
  });
  it('lets the settings through where they lie over the form, which waits meanwhile', async () => {
    const at = await card(); at.stage.offerSettings({ volumes: () => ({ master: 1, music: 1, sfx: 1 }), setVolume: vi.fn() }); last().hooks.page(login); await at.draw();
    const element = last().element as { style: Record<string, string>; inert?: boolean }; expect(element.style['clipPath']).toBe('none'); expect(element.inert).toBe(false);
    at.stage.host.press('cog'); await at.draw(); expect(element.style['clipPath']).toContain('polygon(evenodd'); expect(element.style['opacity']).toBe('.5'); expect(element.inert).toBe(true);
    at.stage.host.press('settings-close'); await at.draw(); expect(element.style['clipPath']).toBe('none'); expect(element.style['opacity']).toBe('1'); expect(element.inert).toBe(false); at.stage.dispose();
  });
  it('hands the session on and takes the fields away with the card', async () => {
    const at = await card(); last().hooks.page(login); last().hooks.busy(); expect(at.host.pressed).toHaveBeenCalled(); last().hooks.done(session());
    expect(at.host.done).toHaveBeenCalledOnce(); expect(last().element.style['opacity']).toBe('0'); at.stage.dispose();
  });
  it('offers the account server\'s own page when the form does not open here', async () => {
    const at = await card(); last().hooks.failed(new Error('refused')); expect(at.name()).toBe('sign-in-refused-frame'); expect(at.ids()).toEqual(expect.arrayContaining(['go', 'again']));
    at.stage.host.press('go'); expect(at.host.leave).toHaveBeenCalledOnce(); at.stage.host.press('again'); expect(auth.frames).toHaveLength(2);
    // a form that comes late is still taken
    last().hooks.failed(new Error('slow')); last().hooks.page(login); expect(at.name()).toBe('sign-in-login'); at.stage.dispose();
  });
  it('asks a slow account server once more by itself before it says so', async () => {
    const at = await card(), slow = new OidcSessionRecoveryError(); last().hooks.failed(slow); expect(last().again).toHaveBeenCalledOnce(); expect(at.name()).not.toBe('sign-in-offline');
    last().hooks.failed(slow); expect(at.name()).toBe('sign-in-offline'); expect(at.ids()).toContain('again'); expect(at.ids()).not.toContain('go'); at.stage.dispose();
  });
  it('starts over after a refusal with the old session ended first', async () => {
    const at = await card({ at: 'camp' }, 'page'); expect(auth.frames).toHaveLength(0); expect(at.name()).toBe('sign-in-refused'); at.stage.host.press('go');
    await vi.waitFor(() => { expect(auth.frames).toHaveLength(1); }); expect(auth.ended).toBe(1); at.stage.dispose();
  });
});

describe('signing in again in a game that is open', () => {
  const host = () => ({ canvas, changed: vi.fn(), leave: vi.fn(), go: vi.fn(), other: vi.fn() });
  it('writes the name in and goes on with the same player', () => {
    const at = host(), again = new SignInAgain(at); again.know(session()); again.open({ at: 'world' }); again.open({ at: 'world' }); expect(auth.frames).toHaveLength(1); expect(last().hint).toBe('wren@example.com');
    last().hooks.done(session()); expect(at.go).toHaveBeenCalledOnce(); expect(at.other).not.toHaveBeenCalled(); expect(again.key).toBe('');
    // refused right away: no second form that signs the same account in behind the player's back
    again.open({ at: 'world' }); expect(auth.frames).toHaveLength(1); expect(again.key).toContain('refused');
  });
  it('never lets somebody else take over a running game', () => {
    const at = host(), again = new SignInAgain(at); again.know(session()); again.open({ at: 'world' }); last().hooks.done(session('another'));
    expect(at.other).toHaveBeenCalledOnce(); expect(at.go).not.toHaveBeenCalled();
  });
});
