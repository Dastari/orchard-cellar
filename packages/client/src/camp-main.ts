import { GAME_NAME } from '@orchard/sim/game-name';
import { beginOidcLogin, endOidcSession, localProfilesEnabled, onOidcSessionEnded, readOidcSession } from '@orchard/auth';
import { openCamp, openedCamp, reopenLoadingScreen, setLoadingScreenStage, setLoadingTraveller, takeCamp } from '@orchard/engine/loading-screen';
import { clearGatewayHandoff, saveGatewayHandoff } from '@orchard/engine/gateway-handoff';
import { bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import type { CampHero } from '@orchard/ui/camp';
import { heroOf } from './camp-people.js';
import { CampDesk } from './camp-state.js';
import { offerCampSettings } from './camp-settings.js';
import { campUrl, keepCampUntilWorld, rememberHero, rememberPlaying } from './camp-session.js';
import { clientErrorReporter } from './client-error-reporter.js';
import { installConnectionLifecycle } from './connection-lifecycle.js';
import { fetchWorldCode } from './fetch-ahead.js';
import { CampConnection } from './net/camp-connection.js';
import { pwaClient } from './pwa.js';
import { SignInAgain } from './sign-in-card.js';
import { signInAtCamp, signInFailed } from './sign-in-start.js';
import { titleMusic } from './title-music.js';

const NO_LOOKS = { hairKinds: [], shirtKinds: [], pantsKinds: [], shoesKinds: [], hairColours: [], skins: [], eyes: [], beards: [] };
/** While a card counts down to the next try. */
const COUNTDOWN_MS = 250;

/** Opens the camp with the characters of the account, or of the local profile the address names. */
export async function openCharacterCamp(): Promise<void> {
  titleMusic.setScreen('camp');
  const slot = localProfilesEnabled ? new URLSearchParams(location.search).get('slot') : null, session = readOidcSession(), account = slot ?? session?.displayName;
  document.title = GAME_NAME;
  setLoadingScreenStage({ title: 'Looking for your characters', detail: 'Asking the server', progress: 36 });
  const { stage } = await openCamp(), canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (canvas === null) throw new Error('Missing game canvas');

  const world = new CampConnection(slot, () => { desk.worldChanged(); count(); });
  /** The account server wants the player again: the card comes to the fire, and the camp stays. */
  const again = new SignInAgain({
    canvas, version: `Version ${import.meta.env.VITE_CLIENT_VERSION}`, changed: () => stage.refresh(), pressed: () => titleMusic.wake('camp'),
    leave: () => { void beginOidcLogin('login').catch(signInFailed); }, go: () => world.signedIn(), other: () => location.assign('/'),
  });
  again.know(session);
  const enterWorld = (hero: CampHero): void => {
    rememberPlaying(true); rememberHero(hero);
    stopWatching(); stage.offerSettings(null);
    // the address of the camp would lead back here after a refresh
    history.replaceState(null, '', slot === null ? '/' : `/?${new URLSearchParams({ slot }).toString()}`);
    keepCampUntilWorld(() => world.dispose());
    setLoadingTraveller({ hero, ...(account !== undefined && { account }), back: () => { rememberPlaying(false); saveGatewayHandoff(canvas); location.assign(campUrl('change')); } });
    titleMusic.leave(() => undefined);
    document.title = GAME_NAME;
    canvas.classList.add('custom-cursor');
    canvas.setAttribute('aria-label', `${GAME_NAME}, the world`);
    void reopenLoadingScreen({ title: 'Opening the gate', detail: 'Preparing the world', progress: 24 })
      .then(() => import('./overworld-main.js'))
      .catch((error: unknown) => {
        clientErrorReporter.capture('error', error);
        clearGatewayHandoff();
        setLoadingScreenStage({ title: 'The gate is stuck', detail: 'Check your connection, then try again.', progress: 100, error: true });
      });
  };
  const desk: CampDesk = new CampDesk({
    world, changed: () => stage.refresh(), enterWorld, version: `Version ${import.meta.env.VITE_CLIENT_VERSION}`,
    ...(account !== undefined && { account }), catalogue: runtimePlayerAppearanceCatalog(bootstrapContentRegistry()) ?? NO_LOOKS,
    act: action => {
      if (action === 'retry') world.retry();
      else if (action === 'reload') location.reload();
      else if (action === 'sign-out') signOut();
    },
    signOut: () => signOut(),
    update: { ready: () => pwaClient.status === 'available' || pwaClient.status === 'updating', busy: () => pwaClient.status === 'updating', load: () => pwaClient.applyUpdate(), later: () => pwaClient.postponeUpdate() },
  });
  const signOut = (): void => {
    stopWatching(); world.dispose();
    if (slot !== null) { titleMusic.leave(() => location.assign('/?menu=1')); return; }
    // the people leave the fire, the fire stays
    const { camp } = openedCamp()!;
    stage.show(back => camp.arrivalScreen(back));
    void endOidcSession().then(() => signInAtCamp()).catch(signInFailed);
  };

  let counting: ReturnType<typeof setInterval> | undefined;
  /** The card of a lost connection counts the seconds until the next try. */
  function count(): void {
    const wanted = world.waiting !== null;
    if (wanted && counting === undefined) counting = setInterval(() => stage.refresh(), COUNTDOWN_MS);
    if (!wanted && counting !== undefined) { clearInterval(counting); counting = undefined; }
  }
  const stopLifecycle = installConnectionLifecycle(window, document, {
    suspend: () => world.pause(), resume: () => world.resume(), connectionChanged: () => { world.resume(); stage.refresh(); },
  });
  const stopUpdates = pwaClient.subscribe(() => stage.refresh());
  // signed out in another tab: this one must not go on with what is left of the account
  const stopEnded = slot === null ? onOidcSessionEnded(() => location.assign('/')) : () => undefined;
  function stopWatching(): void { stopLifecycle(); stopUpdates(); stopEnded(); again.close(); clearInterval(counting); counting = undefined; }

  offerCampSettings(stage);
  world.start();
  const host = canvas.parentElement, size = [host?.clientWidth || innerWidth, host?.clientHeight || innerHeight] as const;
  await Promise.all([stage.wantSlots(), stage.prepare(...size, { hour: 'night', nobodyYet: true })]);
  stage.show(back => {
    if (world.state === 'sign-in-required' && slot === null) { const { who } = desk; return again.screen(back, { at: 'camp', ...(who && { hero: heroOf(who) }) }); }
    again.close();
    return desk.screen(back);
  });
  await takeCamp({ onKey: () => titleMusic.wake('camp'), onPress: () => titleMusic.wake('camp') });
  canvas.setAttribute('aria-label', `${GAME_NAME}, your characters`);
  titleMusic.wake('camp');
  // the way into the world, and the fire that burns low when the connection is lost: it cannot be fetched then
  void stage.prepare(...size, { hour: 'dawn' }).then(() => stage.prepare(...size, { hour: 'night', low: true }))
    // and then the code of the world, while the player chooses
    .then(() => fetchWorldCode(), () => fetchWorldCode());
}
