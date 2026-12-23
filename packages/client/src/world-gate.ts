import type { UnifiedRenderer } from '@orchard/engine/renderer';
import { campLoadingScreen, openedCamp, SLOW_LOADING_MS, type LoadedCamp, type LoadingScreenStage } from '@orchard/engine/loading-screen';
import type { CampHero, MakeCampScreen } from '@orchard/ui/camp';
import { readCampSize, readInterfaceSize } from '@orchard/ui/interface-size';
import type { RecoveryWait } from './net/connection-recovery.js';
import type { SignInAgain, SignInPlace } from './sign-in-card.js';
import { recoveryCard, waitWords, type ConnectionRecoveryAction, type ConnectionRecoveryState, type TerrainWaitReason } from './world-gap.js';

type Renderer = Pick<UnifiedRenderer, 'compositeWorld' | 'beginUi' | 'endUi' | 'cssWidth' | 'cssHeight'>;
export interface WorldGateHost {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: Renderer;
  readonly act: (action: ConnectionRecoveryAction) => void;
  readonly hero: () => CampHero | undefined;
  readonly version: string;
  /** The card to sign in again with, for a game with accounts. */
  readonly signIn?: () => SignInAgain | undefined;
}
const NIGHT = '#0b0a18', WORLD_FADE_MS = 900;
const NOTES: Readonly<Record<TerrainWaitReason | 'resync', readonly [title: string, text: string]>> = {
  resync: ['One moment', 'Your world is coming back.'],
  terrain: ['Arriving', 'Loading the land around you.'],
  'world-updating': ['The world is updating', 'We try again shortly.'],
};

/** Stands before the world while it cannot be played: on the way in, when the connection is lost, and for the moments in
 * between. It draws the page's camp from the world's own loop. */
export class WorldGate {
  private shown = '';
  /** Somebody has seen the world: from then on cards lie over its last picture, and before that at the camp. */
  private seen = false;
  private stageKey = '';
  private stageSince = 0;
  private furthest = 0;
  private lastTick = 0;
  private sized = '';
  constructor(private readonly host: WorldGateHost) {}

  /** Whether a card or note stands before the world, so that keys and presses belong to it. */
  get open(): boolean { return this.shown !== ''; }

  loading(next: LoadingScreenStage, now = performance.now()): void {
    // the last steps may take turns; the bar never goes back
    if (next.error !== true) this.furthest = Math.max(this.furthest, next.progress);
    const stage = next.error === true ? next : { ...next, progress: this.furthest };
    const key = `${stage.title}:${stage.progress}`;
    if (key !== this.stageKey) { this.stageKey = key; this.stageSince = now; }
    const slow = now - this.stageSince >= SLOW_LOADING_MS;
    this.present(`loading:${key}:${slow}`, camp => back => campLoadingScreen(camp, back, stage, slow), now);
  }
  recovery(state: ConnectionRecoveryState, wait: RecoveryWait | null, now = performance.now(), clock = Date.now()): void {
    const again = state === 'sign-in-required' ? this.host.signIn?.() : undefined;
    if (again) {
      // over the world as it was last seen: signing in goes on where the player stood
      const who = this.host.hero(), place: SignInPlace = this.seen ? { at: 'world' } : { at: 'camp', ...(who && { hero: who }) };
      if (this.seen) this.host.renderer.compositeWorld();
      again.open(place);
      this.asked = again;
      this.present(`sign-in:${again.key}`, () => back => again.screen(back, place), now, this.seen);
      return;
    }
    this.letGo();
    const waiting = waitWords(wait, clock);
    const { act, hero, version } = this.host, who = hero();
    if (this.seen) this.host.renderer.compositeWorld();
    this.present(`recovery:${state}:${waiting === null ? '' : Math.ceil(waiting.left / 250)}`, ({ camp }) => back => camp.cardScreen(back, {
      name: `recovery-${state}`, version: `Version ${version}`, bare: this.seen, ...(who && { hero: who }), ...recoveryCard(state, waiting, act),
    }), now, this.seen);
  }
  /** A healthy connection that catches up: the last picture of the world and a word, without a button, since asking
   * again would drop a working connection. */
  note(reason: TerrainWaitReason | undefined, now = performance.now()): void {
    this.host.renderer.compositeWorld();
    const [title, text] = NOTES[reason ?? 'resync'];
    this.present(`note:${reason ?? ''}`, ({ camp }) => () => camp.noteScreen(title, text), now, true);
  }
  /** The world is there again. */
  close(): void {
    this.seen = true;
    if (this.shown === '') return;
    this.letGo();
    if (this.shown.startsWith('loading') && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches !== true) {
      const { canvas } = this.host, picture = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
      picture.getContext('2d')?.drawImage(canvas, 0, 0);
      this.camp = { picture, since: null };
    }
    this.shown = ''; this.sized = ''; this.furthest = 0;
    openedCamp()?.stage.host.root.input.cancelPointers();
  }

  /** The camp fades over the first pictures of the world, so nobody is thrown from one place into another. */
  fade(context: CanvasRenderingContext2D, now = performance.now()): void {
    if (this.camp === null) return;
    const { picture } = this.camp, since = this.camp.since ??= now, rest = 1 - (now - since) / WORLD_FADE_MS, { width, height } = this.host.canvas;
    if (rest <= 0 || picture.width !== width || picture.height !== height) { this.camp = null; return; }
    context.save(); context.setTransform(1, 0, 0, 1, 0, 0); context.globalAlpha = rest * rest * (3 - 2 * rest); context.drawImage(picture, 0, 0); context.restore();
  }

  key(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>): boolean {
    return this.open && (openedCamp()?.stage.host.key(event) ?? false);
  }
  pointer(type: 'down' | 'move' | 'up' | 'cancel', event: PointerEvent): boolean {
    return this.open && (openedCamp()?.stage.host.pagePointer(type, event, this.host.canvas) ?? false);
  }

  private camp: { readonly picture: HTMLCanvasElement; since: number | null } | null = null;
  private asked: SignInAgain | null = null;
  private letGo(): void { this.asked?.close(); this.asked = null; }

  private present(key: string, make: (camp: LoadedCamp) => MakeCampScreen, now: number, overWorld = false): void {
    const { renderer } = this.host, { cssWidth, cssHeight } = renderer, camp = openedCamp();
    if (camp !== null) {
      const { host } = camp.stage, dpr = Math.max(1, globalThis.devicePixelRatio || 1), size = `${cssWidth}x${cssHeight}@${dpr}:${overWorld ? `world ${readInterfaceSize()}` : readCampSize()}`;
      if (size !== this.sized) { this.sized = size; host.overWorld = overWorld; host.resize(cssWidth, cssHeight, dpr); }
      if (key !== this.shown) camp.stage.show(make(camp));
      if (now - this.lastTick >= camp.camp.CampHost.interval) { this.lastTick = now; host.tick(); }
    }
    this.shown = key;
    const context = renderer.beginUi(1);
    try {
      if (camp !== null) camp.stage.host.draw(context, now);
      else { context.fillStyle = NIGHT; context.fillRect(0, 0, cssWidth, cssHeight); }
    } finally { renderer.endUi(); }
  }
}
