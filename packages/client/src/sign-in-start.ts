import { GAME_NAME } from '@orchard/sim/game-name';
import { beginOidcLogin } from '@orchard/auth';
import { openCamp, setLoadingScreenStage, takeCamp } from '@orchard/engine/loading-screen';
import { clientErrorReporter } from './client-error-reporter.js';
import { offerCampSettings } from './camp-settings.js';
import { SignInCard } from './sign-in-card.js';
import { titleMusic } from './title-music.js';

export function signInFailed(error: unknown): void {
  clientErrorReporter.capture('error', error);
  setLoadingScreenStage({ title: 'Something went astray', detail: 'Please try the journey again.', progress: 100, error: true });
}
/** The camp with nobody at the fire yet. Whoever the account server still knows goes straight on to the characters;
 * everybody else finds the card. `trouble` says that the account server's own page came back without an answer. */
export async function signInAtCamp({ trouble = false }: { readonly trouble?: boolean } = {}): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (canvas === null) throw new Error('Missing game canvas');
  let gone = false;
  document.title = GAME_NAME;
  // the account server is asked before any picture is there, so that nobody waits twice
  const card = new SignInCard({
    canvas, version: `Version ${import.meta.env.VITE_CLIENT_VERSION}`, pressed: () => titleMusic.wake('title'),
    changed: () => { void openCamp().then(({ stage }) => { if (!gone && stage.bound) stage.refresh(); }); },
    leave: () => { void beginOidcLogin('login').catch(signInFailed); },
    done: () => { gone = true; titleMusic.setScreen('camp'); void import('./camp-main.js').then(({ openCharacterCamp }) => openCharacterCamp()).catch(signInFailed); },
  }, { at: 'camp' }, trouble ? 'page' : undefined);
  const { stage } = await openCamp(), host = document.querySelector<HTMLElement>('#game-shell');
  await stage.prepare(host?.clientWidth || innerWidth, host?.clientHeight || innerHeight, { hour: 'night', empty: true });
  if (gone) return;
  offerCampSettings(stage);
  stage.show(back => card.screen(back));
  await takeCamp({ onKey: () => titleMusic.wake('title'), onPress: () => titleMusic.wake('title') });
  canvas.setAttribute('aria-label', `${GAME_NAME}, signing in`);
  titleMusic.wake('title');
  // what the characters need comes while the player is still writing
  void import('./camp-main.js').then(() => stage.wantSlots()).catch(() => undefined);
}
