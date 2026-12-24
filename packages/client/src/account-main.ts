import { GAME_NAME } from '@orchard/sim/game-name';
import {
  completeOidcCallback,
  endOidcSession,
  ensureOidcSession,
  hasOidcCallback,
  localProfilesEnabled,
  oidcConfigured,
} from '@orchard/auth';
import { openCamp, takeCamp } from '@orchard/engine/loading-screen';
import { clientErrorReporter } from './client-error-reporter.js';
import { AccountDesk } from './account-desk.js';
import { offerCampSettings } from './camp-settings.js';
import { rememberPlaying } from './camp-session.js';
import { signInAtCamp } from './sign-in-start.js';
import { titleMusic } from './title-music.js';

// Remove authorization codes and provider errors from the address bar before
// loading assets or making the token request. NPM is separately configured to
// log only $uri (never $request_uri) on this host.
const initialSearch = location.search;
const oidcCallback = hasOidcCallback(initialSearch);
const loggingOut = new URLSearchParams(initialSearch).has('logout');
if (oidcCallback || loggingOut) history.replaceState(null, '', '/');
// The sign-in code expires quickly, so spend it before any art loads: a hidden tab
// can take a minute to fetch art (BUG-087). A failure is shown once the screen exists.
const callbackResult = oidcCallback && !loggingOut
  ? completeOidcCallback(initialSearch).then(
    (session) => ({ session, error: null }),
    (error: unknown) => ({ session: null, error: error instanceof Error ? error.message : 'Signing in did not work. Please try again.' }),
  ) : null;
rememberPlaying(false);
if (loggingOut) await endOidcSession();
const { session, error } = loggingOut ? { session: null, error: null }
  : callbackResult !== null ? await callbackResult : { session: await ensureOidcSession(), error: null };

/** On to the characters without loading the page again, so the fire keeps burning. */
async function toCharacters(profile: string | null): Promise<void> {
  titleMusic.setScreen('camp');
  const search = profile === null ? '/' : `/?${new URLSearchParams({ slot: profile }).toString()}`;
  history.replaceState(null, '', search);
  try { await (await import('./camp-main.js')).openCharacterCamp(); } catch (error) {
    clientErrorReporter.capture('error', error); history.replaceState(null, '', '/?menu=1');
    throw error;
  }
}

// Whoever is signed in wants to play, so the characters come at once.
if (session !== null && (callbackResult !== null || !localProfilesEnabled)) await toCharacters(null);
else if (oidcConfigured && !localProfilesEnabled) { history.replaceState(null, '', '/'); await signInAtCamp({ trouble: error !== null }); }
else {
  // Only while developing: profiles of this browser, or a game without an account server.
  const { stage } = await openCamp();
  const desk = new AccountDesk({
    configured: oidcConfigured, localProfiles: localProfilesEnabled, storage: localStorage, version: `Version ${import.meta.env.VITE_CLIENT_VERSION}`,
    signIn: () => signInAtCamp(), signOut: () => endOidcSession().then(() => location.assign('/?menu=1')),
    enter: toCharacters, changed: () => stage.refresh(),
  }, session, error);
  const host = document.querySelector<HTMLElement>('#game-shell');
  await stage.prepare(host?.clientWidth || innerWidth, host?.clientHeight || innerHeight, { hour: 'night', empty: true });
  offerCampSettings(stage);
  stage.show(back => desk.screen(back));
  await takeCamp({ onKey: () => titleMusic.wake('title'), onPress: () => titleMusic.wake('title') });
  document.querySelector('#game')?.setAttribute('aria-label', `${GAME_NAME}, signing in`);
  titleMusic.wake('title');
}
