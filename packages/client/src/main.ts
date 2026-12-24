import { GAME_NAME } from '@orchard/sim/game-name';
import { initializeLoadingScreen, setLoadingScreenStage, setLoadingTraveller } from '@orchard/engine/loading-screen';
import { clearGatewayHandoff } from '@orchard/engine/gateway-handoff';
import {
  installGameShellGestureGuards,
  installStandaloneHistoryGuard,
  isStandaloneWebApp,
  pwaClient,
} from './pwa.js';
import { clientErrorReporter } from './client-error-reporter.js';
import { playingInThisTab, rememberedHero } from './camp-session.js';
import { recoverStartupSession } from './startup-session.js';

const { hasOidcCallback: answered, oidcCallbackIsOurs, relayOidcPopupCallback } = await import('@orchard/auth');
const relayed = document.documentElement.hasAttribute('data-account-answer') || relayOidcPopupCallback();
if (isStandaloneWebApp()) document.documentElement.classList.add('installed-web-app');
if (!relayed) {
  setLoadingScreenStage({ title: 'Opening the camp', detail: 'Looking for your account', progress: 12 });
  if (playingInThisTab() && !new URLSearchParams(location.search).has('camp')) setLoadingTraveller({ hero: rememberedHero() });
  // The screen says what goes on, and nothing waits for its pictures. When it cannot open at all, the previous page's
  // frame must not stay up.
  void initializeLoadingScreen().catch((error: unknown) => { clearGatewayHandoff(); clientErrorReporter.capture('error', error); });
  const gameShell = document.querySelector<HTMLElement>('#game-shell');
  if (gameShell !== null) installGameShellGestureGuards(gameShell);
  installStandaloneHistoryGuard();
  void pwaClient.start();
}

function isCanvasInput(target: EventTarget | null): boolean {
  return (target instanceof HTMLInputElement && target.classList.contains('canvas-input'))
    || (target instanceof HTMLTextAreaElement && target.dataset['uiKitInput'] === 'true');
}

// The rendered canvas owns interaction. Keep the hidden native inputs available
// for keyboard editing, selection, clipboard, and IME without exposing browser
// context menus, DOM selection, dragging, or file-drop navigation over the game.
document.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('auxclick', (event) => event.preventDefault());
document.addEventListener('dragstart', (event) => event.preventDefault());
document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', (event) => event.preventDefault());
document.addEventListener('selectstart', (event) => {
  if (!isCanvasInput(event.target)) event.preventDefault();
});

if (location.pathname !== '/') {
  history.replaceState(null, '', `/${location.search}${location.hash}`);
}

// An answer to a question this tab never asked (the button in a letter): it is thrown away and the account server asked
// afresh, which knows the player by now.
if (!relayed && answered() && !oidcCallbackIsOurs()) history.replaceState(null, '', '/');

const parameters = new URLSearchParams(location.search);

async function launchClient(): Promise<void> {
  if (relayed) return;
  const {
    enableOidcFrames,
    ensureOidcSession,
    hasOidcCallback,
    localProfilesEnabled,
    oidcConfigured,
  } = await import('@orchard/auth');

  enableOidcFrames();
  const loggingOut = parameters.has('logout');
  const accountMenuRequested = parameters.has('menu') && localProfilesEnabled;
  const oidcCallback = hasOidcCallback();
  const localDevelopmentSession = localProfilesEnabled && parameters.has('slot');
  const authenticatedSession = await (async (): Promise<boolean> => {
    try {
      return !loggingOut
        && !accountMenuRequested
        && !oidcCallback
        && oidcConfigured
        && await recoverStartupSession(ensureOidcSession, () => {
          setLoadingScreenStage({
            title: 'Waiting for a connection',
            detail: 'You stay signed in',
            progress: 12,
          });
        }) !== null;
    } catch (error: unknown) {
      setLoadingScreenStage({
        title: 'The gate would not open',
        detail: 'Check your connection, then try again.',
        progress: 100,
        error: true,
      });
      throw error;
    }
  })();

  const signedIn = localDevelopmentSession || authenticatedSession;
  if (signedIn && (parameters.has('camp') || parameters.has('menu') || !playingInThisTab())) {
    // A new tab, or "Change character": the camp, where the account's characters are.
    await (await import('./camp-main.js')).openCharacterCamp();
  } else if (signedIn) {
    // A refresh while playing goes on in the world.
    document.title = GAME_NAME;
    setLoadingScreenStage({ title: 'Packing your wagon', detail: 'Preparing the world', progress: 24 });
    const canvas = document.querySelector<HTMLCanvasElement>('#game');
    canvas?.classList.add('custom-cursor');
    canvas?.setAttribute('aria-label', `${GAME_NAME}, the world`);
    await import('./overworld-main.js');
  } else {
    document.title = GAME_NAME;
    await import('./account-main.js');
  }
}

try {
  await launchClient();
} catch (error: unknown) {
  clientErrorReporter.capture('error', error);
  clearGatewayHandoff();
  setLoadingScreenStage({
    title: 'Something went astray',
    detail: 'Please try the journey again.',
    progress: 100,
    error: true,
  });
  throw error;
}
