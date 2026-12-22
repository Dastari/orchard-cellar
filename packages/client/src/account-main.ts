import {
  beginOidcLogin,
  completeOidcCallback,
  ensureOidcSession,
  hasOidcCallback,
  localProfilesEnabled,
  oidcConfigured,
  signOutOidc,
} from '@orchard/auth';
import { openCamp, setLoadingScreenStage, takeCamp } from '@orchard/engine/loading-screen';
import { clientErrorReporter } from './client-error-reporter.js';
import { AccountDesk } from './account-desk.js';
import { rememberPlaying } from './camp-session.js';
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
setLoadingScreenStage({ title: 'Opening the orchard', detail: 'Asking for your account', progress: 55 });
if (loggingOut) await signOutOidc();
const { session, error } = loggingOut ? { session: null, error: null }
  : callbackResult !== null ? await callbackResult : { session: await ensureOidcSession(), error: null };

const version = `Version ${import.meta.env.VITE_CLIENT_VERSION}`;
/** On to the characters without loading the page again, so the fire keeps burning. */
async function toCharacters(profile: string | null): Promise<void> {
  const search = profile === null ? '/' : `/?${new URLSearchParams({ slot: profile }).toString()}`;
  history.replaceState(null, '', search);
  try { await (await import('./camp-main.js')).openCharacterCamp(); } catch (error) {
    clientErrorReporter.capture('error', error); history.replaceState(null, '', '/?menu=1');
    throw error;
  }
}

// Whoever has just signed in wants to play, so the characters come at once.
if (session !== null && callbackResult !== null) await toCharacters(null);
else {
  const { stage } = await openCamp();
  const desk = new AccountDesk({
    configured: oidcConfigured, localProfiles: localProfilesEnabled, storage: localStorage, version,
    signIn: intent => beginOidcLogin(intent), signOut: () => { titleMusic.leave(() => { void signOutOidc(); }); },
    enter: toCharacters, changed: () => stage.refresh(),
  }, session, error);
  const host = document.querySelector<HTMLElement>('#game-shell');
  await stage.prepare(host?.clientWidth || innerWidth, host?.clientHeight || innerHeight, 'signin');
  stage.show(back => desk.screen(back));
  await takeCamp({ onKey: () => titleMusic.wake(), onPress: () => titleMusic.wake() });
  document.querySelector('#game')?.setAttribute('aria-label', 'Orchard and Cellar account');
  titleMusic.wake();
}
