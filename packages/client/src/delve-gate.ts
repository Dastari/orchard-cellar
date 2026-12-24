import type { DelveAct, DelveStage, DelveStageModel, DelveStageOptions, DelveStageWindow, DoorKind, DoorwaySide } from '@orchard/ui/delve';
import { UiRoot, type GameUiHost, type UiKitArt } from '@orchard/ui/game';

type DelveKit = typeof import('@orchard/ui/delve');
type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
/** Where the game's own HUD lies, as `GameHud.places` says. */
export interface DelveHudPlaces { readonly map: Rect; readonly effects: Rect | null; readonly bars: Rect; readonly target: Rect | null; readonly rest: readonly Rect[] }
export interface DelveGateOptions extends Omit<DelveStageOptions, 'roots' | 'seen'> {
  readonly art: UiKitArt;
  /** Nothing of the Delve shows while this is false, and nothing of it can be pressed. */
  readonly open: () => boolean;
  /** Whether the talk screens may come up: not over another window. */
  readonly free: () => boolean;
  /** The screens could not be fetched although the player asked for them. */
  readonly missing: () => void;
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'>;
  readonly load?: () => Promise<DelveKit>;
}
/** `near`: the player stands by a way down, so what comes next is fetched now. */
export type DelveGateModel = DelveStageModel & { readonly near: boolean };

const AGAIN_MS = 4_000, SEEN = 'orchard.delve-ending:';
const box = ({ x, y, width, height }: Rect): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } => ({ x, y, w: width, h: height });
/** What the plate, the signs and the boons keep clear of, in units of the interface. */
export function delveClearRoom(places: DelveHudPlaces | null, width: number, height: number, controls: readonly Rect[]): DelveStageModel['clear'] {
  if (places === null) return { ribbonRight: 0, ribbonBottom: 0, mapLeft: width, mapBottom: 0, bars: { x: 4, y: height - 60, w: 72, h: 29 }, chipsRight: width, taken: controls.map(box) };
  const { map, effects, bars, target, rest } = places, side = width - map.x;
  // Nothing stands in the top left corner but the effects of a phone. As much room is kept there as the map takes, so the plate lies in the middle.
  return { ribbonRight: Math.max(side, effects === null ? 0 : effects.x + Math.min(effects.width, 60)), ribbonBottom: effects === null ? 0 : effects.y + effects.height,
    mapLeft: map.x, mapBottom: map.y + map.height, bars: box(bars), chipsRight: target === null ? width - 8 : target.x - 6, taken: [...rest, ...(target === null ? [] : [target]), ...controls].map(box) };
}

/** Holds the place of the Delve's screens in the game and fetches them when they are wanted. The start of the game
 * only carries this file; the kit and its paintings come when a player walks up to a delve. */
export class DelveGate {
  readonly roots: DelveStageOptions['roots'];
  private kit: DelveKit | null = null;
  private stage: DelveStage | null = null;
  private loading = false; private retryAt = 0; private identity = ''; private asked: 'entrance' | 'leave' | null = null; private wasNear = false; private running = false;
  constructor(private readonly options: DelveGateOptions) {
    const root = (label: string): UiRoot => new UiRoot({ art: options.art, scale: 1, label });
    this.roots = { choice: root('Delve boons'), talk: root('The Cellar Delve'), run: root('Delve run') };
  }
  /** Boons are being chosen: everything else waits. */
  get choosing(): boolean { return this.options.open() && this.stage?.choosing === true; }
  /** The way in, an ending, or leaving is open. */
  get talking(): boolean { return this.options.open() && this.options.free() && this.stage?.talkingNow === true; }
  get blocking(): boolean { return this.choosing || this.talking; }
  hosts(): readonly GameUiHost[] {
    return [
      { id: 'delve-rewards', priority: 1100, root: this.roots.choice, active: () => this.choosing, blocking: () => true },
      { id: 'delve-confirmation', priority: 700, root: this.roots.talk, active: () => this.talking && !this.choosing, blocking: () => true },
      { id: 'delve-run', priority: 120, root: this.roots.run, active: () => this.options.open() && this.options.free() && !this.blocking && this.stage?.running === true, blocking: () => false },
    ];
  }
  open(talk: 'entrance' | 'leave'): void { if (this.stage === null) { this.asked = talk; this.want(); } else this.stage.open(talk); }
  close(): void { this.asked = null; this.stage?.close(); }
  update(model: DelveGateModel | null, window: DelveStageWindow, identity: string | null): void {
    this.identity = identity ?? ''; this.running = model !== null && model.run !== null;
    if (model !== null && (model.near || model.run !== null || model.record !== null && model.recent)) this.want();
    const { stage } = this;
    if (stage === null) return;
    stage.update(model, window);
    if (model !== null && model.near && !this.wasNear) void stage.prepare('entrance');
    this.wasNear = model?.near ?? false;
    if (this.asked !== null && model !== null) { const talk = this.asked; this.asked = null; stage.open(talk); }
  }
  /** The plate, the signs and the boons over the game. */
  drawRun(context: CanvasRenderingContext2D): void { if (this.options.open() && this.options.free() && !this.choosing) this.stage?.drawRun(context); }
  /** The screens that cover the window. `spare`: how far the canvas reaches past the safe area on each side. */
  drawOver(context: CanvasRenderingContext2D, spare: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }): void {
    if (!this.blocking || this.stage === null) return;
    const { width, height } = this.roots.talk.viewport, dark = this.stage.covering;
    if (dark) { context.fillStyle = '#0a0610'; context.fillRect(-spare.left, -spare.top, Math.max(width, spare.width), Math.max(height, spare.height)); }
    this.stage.drawOver(context);
  }
  /** The gap in the wall behind which a room waits, once the kit is here. */
  doorway(act: DelveAct, kind: DoorKind, side: DoorwaySide): ReturnType<DelveKit['doorwayPicture']> | null { return this.kit?.doorwayPicture(act, kind, side) ?? null; }
  guardianGround(act: DelveAct): ReturnType<DelveKit['guardianGround']> | null { return this.kit?.guardianGround(act) ?? null; }
  actOf(theme: string): DelveAct { return this.kit?.actOfTheme(theme) ?? 'cavern'; }
  kindOf(kind: string): DoorKind { return this.kit?.doorKindOf(kind) ?? 'combat'; }
  /** For tests of the running game. */
  get inside(): DelveStage | null { return this.stage; }
  dispose(): void { this.stage?.dispose(); this.stage = null; for (const root of Object.values(this.roots)) root.dispose(); }

  private want(): void {
    if (this.stage !== null || this.loading || performance.now() < this.retryAt) return;
    this.loading = true;
    const { storage = localStorage } = this.options, load = this.options.load ?? (() => import('@orchard/ui/delve'));
    void load().then(kit => {
      this.kit = kit;
      this.stage = new kit.DelveStage({ ...this.options, roots: this.roots, seen: {
        get: () => { try { return storage.getItem(SEEN + this.identity); } catch { return null; } },
        set: run => { try { storage.setItem(SEEN + this.identity, run); } catch { /* a closed store only means the ending shows again */ } },
      } });
    }, () => { this.retryAt = performance.now() + AGAIN_MS; if (this.asked !== null || this.running) { this.asked = null; this.options.missing(); } }).finally(() => { this.loading = false; });
  }
}
