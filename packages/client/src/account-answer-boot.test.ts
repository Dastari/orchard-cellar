import { readFileSync } from 'node:fs';
import { FRAME_STATE_PREFIX, OIDC_FRAME_MESSAGE } from '@orchard/auth';
import { describe, expect, it, vi } from 'vitest';

const script = readFileSync(new URL('../public/account-answer-boot.js', import.meta.url), 'utf8'), html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const origin = 'https://orchard.dastari.net';
function run(search: string, framed: boolean) {
  const window: Record<string, unknown> = { stop: vi.fn() }, parent = framed ? { postMessage: vi.fn() } : window; window['parent'] = parent;
  const attributes = new Set<string>(), history = { replaceState: vi.fn() };
  new Function('window', 'document', 'location', 'history', script)(window, { documentElement: { setAttribute: (name: string) => attributes.add(name) } }, { search, origin }, history);
  return { said: (parent as { postMessage?: ReturnType<typeof vi.fn> }).postMessage, stopped: window['stop'], attributes, history };
}

describe('the account server\'s answer inside the sign-in card', () => {
  it('hands it to the game around it, on this origin only, and loads nothing more', () => {
    const search = `?state=${FRAME_STATE_PREFIX}abc&code=def`, at = run(search, true);
    expect(at.said).toHaveBeenCalledExactlyOnceWith({ type: OIDC_FRAME_MESSAGE, search }, origin);
    expect(at.stopped).toHaveBeenCalledOnce(); expect(at.attributes).toContain('data-account-answer'); expect(at.history.replaceState).toHaveBeenCalledWith(null, '', '/');
  });
  it('leaves the game alone everywhere else', () => {
    for (const at of [run('?state=frame.abc&code=def', false), run('', true), run('?state=popup.abc&code=def', true), run('?camp=1', false)]) { expect(at.stopped).not.toHaveBeenCalled(); expect(at.attributes.size).toBe(0); }
  });
  it('comes before everything the page loads', () => {
    const at = html.indexOf('<script src="/account-answer-boot.js"></script>'); expect(at).toBeGreaterThan(0);
    for (const later of ['<link', 'type="module"', 'Content-Security-Policy']) expect(html.indexOf(later)).toBeGreaterThan(at);
  });
  it('may show the account server in a frame, and nobody else', () => {
    expect(/frame-src ([^;]*)/u.exec(html)?.[1]).toBe("'self' https://auth.orchard.dastari.net");
  });
});
