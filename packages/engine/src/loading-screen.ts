import type { CampHero, CampScreen, CampStage, Backdrop } from '@orchard/ui/camp';
import { markGatewayFrameStarted } from './gateway-handoff.js';

type Camp = typeof import('@orchard/ui/camp');

/** A step on the way. Only an error is told in its words: else logo, bar and per cent are enough, and a screen reader
 * hears that the game loads and how far it is. */
export interface LoadingScreenStage {
  readonly title: string;
  readonly detail: string;
  readonly progress: number;
  readonly ready?: boolean;
  readonly error?: boolean;
}

export interface WorldLoadingState {
  readonly connected: boolean;
  readonly error: string | null;
  readonly identityReady: boolean;
  readonly worldReady: boolean;
  readonly playerReady: boolean;
  /** Static world S4f: the terrain around the player is resident (chunk mode `on`
   * only; undefined, as in modes off and shadow, means ready). */
  readonly terrainReady?: boolean;
  readonly profileReady: boolean;
}

/** Who is on the way into the world, once the account and the character are known. */
export interface LoadingTraveller {
  readonly hero?: CampHero;
  readonly account?: string;
  /** The way back to the characters, offered when the world takes long. */
  readonly back?: () => void;
}
export interface LoadedCamp { readonly camp: Camp; readonly stage: CampStage }

/** Without any progress for this long the screen says so. */
export const SLOW_LOADING_MS = 20_000;

let dismissed = false;
let lastStageKey = '';
let currentStage: LoadingScreenStage = {
  title: 'Opening the camp', detail: 'Preparing your journey', progress: 8,
};
let stageChangedAt = Date.now();
let slowTimer: ReturnType<typeof setTimeout> | undefined;
let traveller: LoadingTraveller = {};
let opening: Promise<LoadedCamp> | null = null;
let loaded: LoadedCamp | null = null;
let shown = false;
const clientVersion = (): string => `Version ${import.meta.env.VITE_CLIENT_VERSION}`;

export function worldLoadingStage(state: WorldLoadingState): LoadingScreenStage {
  if (state.error !== null) return {
    title: 'No way into the world',
    detail: 'Check your connection, then try again.',
    progress: 100,
    error: true,
  };
  if (!state.connected) return {
    title: 'Sailing to your island', detail: 'Connecting to the shared world', progress: 58,
  };
  if (!state.identityReady) return {
    title: 'Checking the passenger list', detail: 'Confirming your farmer', progress: 68,
  };
  if (!state.worldReady) return {
    title: 'Growing your island', detail: 'Reading terrain, time and weather', progress: 78,
  };
  if (!state.playerReady) return {
    title: 'Finding your farmer', detail: 'Preparing your starting place', progress: 88,
  };
  if (state.terrainReady === false) return {
    title: 'Mapping the shore', detail: 'Loading the land around you', progress: 92,
  };
  if (!state.profileReady) return {
    title: 'Unpacking your things', detail: 'Loading your character and inventory', progress: 95,
  };
  return { title: 'Welcome', detail: 'Your island is ready', progress: 100, ready: true };
}

/** The camp of this page. It is a file of its own, fetched when the first screen is drawn. */
export function openCamp(): Promise<LoadedCamp> {
  opening ??= import('@orchard/ui/camp').then(camp => loaded = { camp, stage: new camp.CampStage() }, (error: unknown) => { opening = null; throw error; });
  return opening;
}
export function openedCamp(): LoadedCamp | null { return loaded; }

export function setLoadingTraveller(next: LoadingTraveller): void { traveller = next; if (shown) loaded?.stage.refresh(); }

/** The loading screen, or what went wrong on the way. Also drawn by the world's own loop before its first picture. */
export function campLoadingScreen({ camp }: LoadedCamp, back: Backdrop, stage: LoadingScreenStage, slow: boolean): CampScreen {
  const { hero, account, back: leave } = traveller, version = clientVersion();
  if (stage.error === true) return camp.cardScreen(back, {
    name: 'trouble', title: stage.title, ...(hero && { hero }), low: true, version,
    notice: { says: 'refused', title: 'That did not work', text: stage.detail },
    main: { id: 'go', label: 'Try again', run: () => location.reload() },
    ...(leave && { other: { id: 'back', label: 'Characters', run: leave } }),
  });
  // before anybody is known the camp simply stands there, and speaks only when that takes a while
  if (!hero) return camp.arrivalScreen(back, slow ? { words: 'This takes longer than usual' } : {});
  return camp.loadingScreen(back, { value: stage.progress, slow, version, hour: 'dawn', hero, ...(account && { account }) }, leave ? { back: leave } : {});
}

export function setLoadingScreenStage(stage: LoadingScreenStage): void {
  if (dismissed) return;
  const stageKey = `${stage.title}\u0000${stage.detail}\u0000${stage.progress}\u0000${stage.error === true}`;
  if (stageKey === lastStageKey) return;
  lastStageKey = stageKey;
  currentStage = stage;
  stageChangedAt = Date.now();
  if (shown) {
    loaded?.stage.refresh();
    clearTimeout(slowTimer);
    slowTimer = setTimeout(() => { if (shown) loaded?.stage.refresh(); }, SLOW_LOADING_MS + 50);
  }
  const root = document.querySelector<HTMLElement>('#loading-screen');
  const title = document.querySelector<HTMLElement>('#loading-title');
  const detail = document.querySelector<HTMLElement>('#loading-detail');
  const progress = document.querySelector<HTMLElement>('#loading-progress');
  if (root === null || title === null || detail === null || progress === null) return;
  const spoken = stage.error === true ? stage.title : 'Loading';
  title.textContent = spoken;
  detail.textContent = stage.error === true ? stage.detail : '';
  const progressValue = Math.max(0, Math.min(100, stage.progress));
  progress.textContent = `${progressValue}%`;
  root.setAttribute('aria-label', stage.error === true ? `${stage.title}. ${stage.detail}` : `${spoken}. ${progressValue}%`);
}

/** Shows the camp and its bar on the page's canvas as soon as its pictures are there. */
export async function initializeLoadingScreen(): Promise<void> {
  const camp = await openCamp(), { stage } = camp;
  if (dismissed || shown) return;
  shown = true;
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (canvas === null) return;
  stage.show(back => campLoadingScreen(camp, back, currentStage, Date.now() - stageChangedAt >= SLOW_LOADING_MS));
  slowTimer = setTimeout(() => { if (shown) stage.refresh(); }, SLOW_LOADING_MS + 50);
  const host = canvas.parentElement;
  await stage.prepare(host?.clientWidth || innerWidth, host?.clientHeight || innerHeight, traveller.hero ? { hour: 'dawn' } : { hour: 'night', empty: true });
  // Another screen may have taken the camp, or the world its canvas, while the pictures were on their way.
  if (!shown || stage.bound) return;
  markGatewayFrameStarted();
  stage.bind(canvas);
}

function hideStatus(): void {
  shown = false;
  clearTimeout(slowTimer);
  document.querySelector<HTMLElement>('#game-shell')?.setAttribute('aria-busy', 'false');
  const root = document.querySelector<HTMLElement>('#loading-screen');
  if (root !== null) root.hidden = true;
}

/** Another screen of the camp goes on where loading ends: the fire burns on, only what stands before it changes. */
export async function takeCamp(hooks: Parameters<CampStage['bind']>[1] = {}): Promise<LoadedCamp> {
  const camp = await openCamp(), canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (canvas === null) throw new Error('Missing game canvas');
  hideStatus();
  markGatewayFrameStarted();
  camp.stage.bind(canvas, hooks);
  return camp;
}

/** Back from another screen of the camp to the loading screen, on the way into the world. */
export async function reopenLoadingScreen(stage: LoadingScreenStage): Promise<void> {
  dismissed = false;
  const root = document.querySelector<HTMLElement>('#loading-screen');
  if (root !== null) root.hidden = false;
  document.querySelector<HTMLElement>('#game-shell')?.setAttribute('aria-busy', 'true');
  loaded?.stage.unbind();
  setLoadingScreenStage(stage);
  await initializeLoadingScreen();
}

/** The world takes the canvas. The camp stays for the world's own loop, which draws it until the first picture and
 * when the connection is lost. */
export function dismissLoadingScreen(): void {
  if (dismissed) return;
  dismissed = true;
  markGatewayFrameStarted();
  loaded?.stage.unbind();
  hideStatus();
}
