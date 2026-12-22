import type { UnifiedRenderer } from '@orchard/engine/renderer';
import { campLoadingScreen, openedCamp, SLOW_LOADING_MS, type LoadedCamp, type LoadingScreenStage } from '@orchard/engine/loading-screen';
import type { CampHero, MakeCampScreen } from '@orchard/ui/camp';
import type { RecoveryWait } from './net/connection-recovery.js';
import { recoveryCard, waitWords, type ConnectionRecoveryAction, type ConnectionRecoveryState, type TerrainWaitReason } from './world-gap.js';

type Renderer = Pick<UnifiedRenderer, 'compositeWorld' | 'beginUi' | 'endUi' | 'cssWidth' | 'cssHeight'>;
export interface WorldGateHost {
  readonly canvas: Pick<HTMLCanvasElement, 'getBoundingClientRect'>;
  readonly renderer: Renderer;
  readonly act: (action: ConnectionRecoveryAction) => void;
  readonly hero: () => CampHero | undefined;
  readonly version: string;
}
const NIGHT = '#0b0a18';
const NOTES: Readonly<Record<TerrainWaitReason | 'resync', readonly [title: string, text: string]>> = {
  resync: ['One moment', 'Your world is coming back.'],
  terrain: ['Arriving', 'Loading the land around you.'],
  'world-updating': ['The world is updating', 'We try again shortly.'],
};

/** Stands before the world while it cannot be played: on the way in, when the connection is lost, and for the moments in
 * between. It draws the page's camp from the world's own loop. */
export class WorldGate {
  private shown = '';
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
    const waiting = waitWords(wait, clock);
    const { act, hero, version } = this.host, who = hero();
    this.present(`recovery:${state}:${waiting === null ? '' : Math.ceil(waiting.left / 250)}`, ({ camp }) => back => camp.cardScreen(back, {
      name: `recovery-${state}`, version: `Version ${version}`, ...(who && { hero: who }), ...recoveryCard(state, waiting, act),
    }), now);
  }
  /** A healthy connection that catches up: the last picture of the world and a word, without a button, since asking
   * again would drop a working connection. */
  note(reason: TerrainWaitReason | undefined, now = performance.now()): void {
    this.host.renderer.compositeWorld();
    const [title, text] = NOTES[reason ?? 'resync'];
    this.present(`note:${reason ?? ''}`, ({ camp }) => () => camp.noteScreen(title, text), now);
  }
  /** The world is there again. */
  close(): void {
    if (this.shown === '') return;
    this.shown = ''; this.sized = ''; this.furthest = 0;
    openedCamp()?.stage.host.root.input.cancelPointers();
  }

  key(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>): boolean {
    return this.open && (openedCamp()?.stage.host.key(event) ?? false);
  }
  pointer(type: 'down' | 'move' | 'up' | 'cancel', event: PointerEvent): boolean {
    return this.open && (openedCamp()?.stage.host.pagePointer(type, event, this.host.canvas) ?? false);
  }

  private present(key: string, make: (camp: LoadedCamp) => MakeCampScreen, now: number): void {
    const { renderer } = this.host, { cssWidth, cssHeight } = renderer, camp = openedCamp();
    if (camp !== null) {
      const { host } = camp.stage, dpr = Math.max(1, globalThis.devicePixelRatio || 1), size = `${cssWidth}x${cssHeight}@${dpr}`;
      if (size !== this.sized) { this.sized = size; host.resize(cssWidth, cssHeight, dpr); }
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
