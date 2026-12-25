import { delveRecordBoons } from '@orchard/sim/delve-record';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import type { RogueBoonRegistry } from '@orchard/sim/roguelike';
import type { UiRoot } from '../runtime/root.js';
import { boonScreen, CALM_MS, GIVE_MS, REVEAL_MS, traderScreen, type DelveChoiceDeeds, type DelveChoiceState } from './choice.js';
import { DelveHost, type DelveWindow } from './host.js';
import { delveBestRoom, delveOfferViews, delveOwnedViews, delveSize, type DelveChoiceModel, type DelveOfferRow, type DelveOwnedRow, type DelveWeapons } from './model.js';
import { actOfTheme, doorKindOf, placeOfTheme, type DelveHealth } from './pieces.js';
import { DelvePictures, type DelveSheet } from './pictures.js';
import { runHud, type DelveFindView, type DelveRoom, type DelveRunModel } from './run.js';
import { placeSheet, type DelvePlace } from './scene.js';
import { endScreen, entranceScreen, leaveScreen, type DelveEndModel } from './shaft.js';
import type { DelveFigures, DelveScreen, DelveUi } from './ui.js';

export interface DelveRunRow { readonly roomNumber: number; readonly roomKind: string; readonly theme: string; readonly phase: string; readonly wave: number; readonly maximumWaves: number; readonly currency: number }
export interface DelveRecordRow {
  readonly runId: bigint; readonly outcome: string; readonly room: number; readonly roomsWon: number; readonly theme: string; readonly wave: number;
  readonly foes: number; readonly embers: number; readonly ticks: bigint; readonly felledBy: string; readonly boonsJson: string;
  readonly taught: boolean; readonly bestRoom: number; readonly previousBestRoom: number; readonly longestTicks: bigint;
}
export interface DelveDoorRow { readonly slot: number; readonly kind: string; readonly side: 'north' | 'east' | 'west'; readonly x: number; readonly y: number; readonly near: boolean }
/** What the game knows, told again every frame. Lengths are the game's interface units. */
export interface DelveStageModel {
  /** Another session is another player or another connection: nothing carries over. */
  readonly sessionKey: string;
  readonly registry: RogueBoonRegistry;
  readonly run: DelveRunRow | null; readonly offers: readonly DelveOfferRow[]; readonly owned: readonly DelveOwnedRow[];
  /** What this player found below, and the keys everybody shares. Nothing of it in a run of the older kind. */
  readonly finds?: readonly DelveFindView[]; readonly keys?: number;
  readonly weapons: DelveWeapons; readonly health: DelveHealth;
  /** The guardian in the room, while one stands. */
  readonly guardian: { readonly name: string; readonly now: number; readonly full: number } | null;
  readonly doors: readonly DelveDoorRow[]; readonly clear: DelveRoom;
  readonly record: DelveRecordRow | null; readonly wins: number;
  /** The last run ended a moment ago, and not days. */
  readonly recent: boolean;
  /** Whose tent stands over the way down. */
  readonly tentOf: string;
  readonly goes: readonly string[]; readonly stays: readonly string[];
}
export interface DelveStageWindow { readonly cssWidth: number; readonly cssHeight: number; readonly dpr: number; readonly uiWidth: number; readonly uiHeight: number }
export interface DelveStageOptions {
  /** `choice` lies over everything during a choice; `talk` holds the entrance, leaving and the endings; `run` is the plate over the game. */
  readonly roots: { readonly choice: UiRoot; readonly talk: UiRoot; readonly run: UiRoot };
  readonly figures: DelveFigures;
  /** Paints the head of the guardian in the room. */
  readonly face: (c: DelveUi, x: number, y: number, s: number) => void;
  readonly choose: (slot: number) => Promise<unknown>; readonly leaveTrader: () => Promise<unknown>;
  readonly start: () => Promise<unknown>; readonly climb: () => Promise<unknown>; readonly enterDoor: (slot: number) => void;
  /** Which ending the player has already put away. */
  readonly seen: { readonly get: () => string | null; readonly set: (run: string) => void };
  readonly touch: () => boolean; readonly still: () => boolean;
  readonly pictures?: DelvePictures; readonly clock?: () => number;
}
const TICKS_A_MINUTE = 60 * AUTHORITY_HZ;
/** Whole minutes, as a player would say it. */
export function delveTime(ticks: bigint): string {
  const minutes = Math.floor(Number(ticks) / TICKS_A_MINUTE);
  return minutes < 1 ? 'under a minute' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
/** What felled the player, in one sentence. */
export function delveFall(felledBy: string, wave: number): string {
  if (felledBy === '') return 'Your Health ran out.';
  if (felledBy === 'lava') return 'The burning ground took the last of your Health.';
  if (felledBy === 'Floor spikes' || felledBy === 'A dart' || felledBy === 'Falling stone') return `${felledBy} took the last of your Health.`;
  const guardian = /\bGuardian$/u.test(felledBy), name = guardian ? `The ${felledBy}` : `${/^[aeiou]/iu.test(felledBy) ? 'An' : 'A'} ${felledBy}`;
  return guardian && wave > 0 ? `${name} got up once more.` : `${name} was too much for you.`;
}
export function delveEndModel(registry: RogueBoonRegistry, record: DelveRecordRow, wins: number): DelveEndModel {
  return { outcome: record.outcome === 'won' ? 'won' : 'fell', room: record.room, roomsWon: record.roomsWon, foes: record.foes, time: delveTime(record.ticks), embers: record.embers,
    by: delveFall(record.felledBy, record.wave), boons: delveOwnedViews(registry, delveRecordBoons(record.boonsJson)), best: record.bestRoom, previousBest: record.previousBestRoom, taught: record.taught, wins };
}
const PHASES: Readonly<Record<string, string>> = { doors: 'Choose a door', complete: 'The guardian lies still' };
export function delveRunModel(model: DelveStageModel, k: number): DelveRunModel | null {
  const { run, guardian } = model;
  if (run === null) return null;
  const act = actOfTheme(run.theme), fight = run.phase === 'combat', boss = fight && run.roomKind === 'boss';
  return { room: run.roomNumber + 1, place: placeOfTheme(run.theme), finds: model.finds ?? [], keys: model.keys ?? 0, embers: run.currency, boons: delveOwnedViews(model.registry, model.owned), wave: fight && !boss && run.maximumWaves > 1 ? [run.wave + 1, run.maximumWaves] : null, words: boss ? `Guardian of the ${placeOfTheme(run.theme)}` : PHASES[run.phase] ?? null,
    boss: boss && guardian !== null ? { name: `${placeOfTheme(run.theme)} Guardian`, now: guardian.now, full: guardian.full, rises: Math.max(0, run.maximumWaves - 1 - run.wave), act } : null,
    doors: run.phase === 'doors' ? model.doors.map(door => ({ ...door, kind: doorKindOf(door.kind), x: door.x * k, y: door.y * k })) : [] };
}
const larger = <T extends { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>(box: T, k: number) => ({ x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k });
type Talk = 'entrance' | 'leave' | 'end' | null;
const FRESH: DelveChoiceState = { lifted: null, asking: null, notice: '', opened: null, given: null };
const WAIT_MS = 1_800;
const said = (error: unknown): string => error instanceof Error && error.message !== '' ? error.message : 'That did not work. Try again.';

/** Everything a player sees of the Cellar Delve, over the game's own world. */
export class DelveStage {
  readonly pictures: DelvePictures;
  private readonly choice: DelveHost; private readonly talk: DelveHost; private readonly run: DelveHost;
  private model: DelveStageModel | null = null;
  private window: DelveStageWindow = { cssWidth: 1, cssHeight: 1, dpr: 1, uiWidth: 1, uiHeight: 1 };
  private view: DelveWindow = { uiWidth: 1, uiHeight: 1, width: 1, height: 1, form: 'desk' };
  private state: DelveChoiceState = FRESH;
  /** The room a choice belongs to, and what was shown last, so that a taken card can still fly. */
  private room = ''; private shown: DelveChoiceModel | null = null; private calledAt = 0; private revealed = false;
  private talking: Talk = null; private notice = ''; private busy = false; private request = 0; private wasRunning = false;
  private readonly clock: () => number;
  constructor(private readonly options: DelveStageOptions) {
    this.pictures = options.pictures ?? new DelvePictures(); this.clock = options.clock ?? (() => performance.now());
    const shared = { pictures: this.pictures, figures: options.figures, touch: options.touch, still: options.still };
    this.choice = new DelveHost(options.roots.choice, shared); this.talk = new DelveHost(options.roots.talk, shared); this.run = new DelveHost(options.roots.run, { ...shared, passive: true });
  }
  get choosing(): boolean { return this.choice.active; }
  get talkingNow(): boolean { return this.talk.active; }
  /** Whether what is open hides the game. */
  get covering(): boolean { return this.choice.active || this.talk.active && this.talking !== 'leave'; }
  get running(): boolean { return this.run.active; }

  open(talk: 'entrance' | 'leave'): void { if ((talk === 'leave') === (this.model?.run != null)) { this.talking = talk; this.notice = ''; this.busy = false; this.request += 1; this.arrange(); } }
  close(): void {
    if (this.talking === 'end' && this.model?.record) this.options.seen.set(String(this.model.record.runId));
    this.talking = null; this.busy = false; this.notice = ''; this.request += 1; this.arrange();
  }
  /** Fetches what the next screens need, long before they open. */
  prepare(near: 'entrance' | 'run'): Promise<void> { return this.pictures.prepare(this.wanted(near)); }

  update(model: DelveStageModel | null, window: DelveStageWindow): void {
    const now = this.clock(), before = this.model;
    if (window.cssWidth !== this.window.cssWidth || window.cssHeight !== this.window.cssHeight || window.dpr !== this.window.dpr || window.uiWidth !== this.window.uiWidth || window.uiHeight !== this.window.uiHeight) {
      this.window = window;
      const size = delveSize(window.cssWidth, window.cssHeight, window.dpr);
      this.view = { uiWidth: window.uiWidth, uiHeight: window.uiHeight, width: size.width, height: size.height, form: size.form };
      this.choice.resize(this.view); this.talk.resize(this.view); this.run.resize({ ...this.view, width: Math.round(window.uiWidth * this.unit), height: Math.round(window.uiHeight * this.unit) });
    }
    if (model === null || before !== null && before.sessionKey !== model.sessionKey) {
      this.request += 1; this.state = FRESH; this.room = ''; this.shown = null; this.talking = null; this.busy = false; this.notice = ''; this.wasRunning = false;
    }
    this.model = model;
    if (model !== null) {
      const running = model.run !== null;
      if (running) { if (this.talking === 'entrance' || this.talking === 'end') this.close(); } else if (this.talking === 'leave') this.close();
      const { record } = model;
      if (!running && this.talking === null && record !== null && model.recent && record.outcome !== 'left' && this.options.seen.get() !== String(record.runId)) { this.talking = 'end'; this.notice = ''; this.busy = false; }
      if (running && !this.wasRunning) void this.prepare('run');
      this.wasRunning = running;
    }
    this.choose(now); this.arrange();
  }
  drawRun(context: CanvasRenderingContext2D): void { this.run.draw(context, this.clock()); }
  drawOver(context: CanvasRenderingContext2D): void { const now = this.clock(); this.choice.draw(context, now); this.talk.draw(context, now); }
  /** For tests and the workshop: every control that can be pressed now. */
  controls(): readonly { readonly id: string; readonly label: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number }[] { return [this.choice, this.talk, this.run].flatMap(host => [...host.controls()]); }
  press(id: string): boolean { return [this.choice, this.talk, this.run].some(host => host.press(id)); }
  get design(): DelveWindow { return this.view; }
  dispose(): void { this.request += 1; this.model = null; this.choice.dispose(); this.talk.dispose(); this.run.dispose(); }

  /** Design pixels to a unit of the game's interface: letters over the game are as small as they can be read. */
  private get unit(): number { return this.window.cssWidth / Math.max(1, this.window.uiWidth) >= 1.75 ? 2 : 1; }
  private wanted(near: 'entrance' | 'run'): DelveSheet[] {
    const { view } = this;
    if (near === 'entrance') return ['planter', placeSheet('shaft-night', view)];
    const act = this.model?.run ? actOfTheme(this.model.run.theme) : 'cavern', place = (name: DelvePlace): DelveSheet => placeSheet(name, view);
    return ['emblems', 'signs', 'signs-deep', view.form === 'desk' ? 'boons-tall' : view.form === 'flat' ? 'boons-flat' : 'boons-row', place(`hall-${act}`), place(`stall-${act}`)];
  }

  private choose(now: number): void {
    const { model } = this, run = model?.run ?? null, open = run?.phase === 'reward', { state } = this;
    if (state.given !== null && now - state.given.at >= (this.options.still() ? CALM_MS : GIVE_MS)) this.state = FRESH;
    if (state.asking !== null && this.shown !== null && model !== null) {
      // the server answered: the card is ours when it is gone from the shelf or the room moved on
      const asked = this.shown.offers.find(offer => offer.slot === state.asking);
      if (asked !== undefined && (!open || !model.offers.some(offer => offer.slot === asked.slot && offer.upgradeId === asked.upgradeId))) {
        if (model.owned.some(boon => boon.upgradeId === asked.upgradeId)) {
          this.request += 1; this.state = { ...FRESH, given: { offer: asked, at: now, from: this.shown.owned.find(boon => boon.upgradeId === asked.upgradeId)?.permille ?? 0 } };
          this.shown = { ...this.shown, owned: delveOwnedViews(model.registry, model.owned), embers: run?.currency ?? this.shown.embers };
        } else this.state = FRESH;
      }
    }
    if (this.state.given !== null) return;
    if (!open || model === null || run === null) { this.shown = null; this.room = ''; this.state = FRESH; return; }
    const room = `${model.sessionKey}:${run.roomNumber}`;
    if (room !== this.room) {
      this.room = room; this.state = FRESH; this.calledAt = now; this.revealed = false; this.request += 1;
      void this.prepare('run');
    }
    this.shown = { room: run.roomNumber + 1, act: actOfTheme(run.theme), embers: run.currency, health: model.health, shop: run.roomKind === 'shop',
      offers: delveOfferViews(model.registry, model.offers, model.owned, model.weapons), owned: delveOwnedViews(model.registry, model.owned) };
    if (!this.revealed) {
      // the cards wait for their pictures, but not for ever
      if (now - this.calledAt < WAIT_MS && !this.wanted('run').slice(0, 5).every(sheet => this.pictures.has(sheet))) this.state = { ...this.state, opened: now };
      else { this.revealed = true; this.state = { ...this.state, opened: now }; }
    } else if (this.state.opened !== null && now - this.state.opened >= (this.options.still() ? CALM_MS : REVEAL_MS)) this.state = { ...this.state, opened: null };
  }
  private readonly deeds: DelveChoiceDeeds = {
    hurry: () => { if (this.revealed) this.state = { ...this.state, opened: null }; },
    touchCard: slot => {
      const { state, shown } = this, offer = shown?.offers.find(value => value.slot === slot);
      if (shown === null || offer === undefined || state.asking !== null || state.given !== null) return;
      const short = offer.cost - shown.embers;
      if (this.options.touch() && state.lifted !== slot) { this.state = { ...state, lifted: slot, notice: '' }; return; }
      if (short > 0) { this.state = { ...state, notice: `${short} ${short === 1 ? 'ember' : 'embers'} short` }; return; }
      this.state = { ...state, asking: slot, notice: '' };
      this.ask(() => this.options.choose(slot), error => { this.state = { ...this.state, asking: null, notice: said(error) }; });
    },
    leave: () => {
      if (this.state.asking !== null || this.state.given !== null || this.busy) return;
      this.busy = true; this.state = { ...this.state, notice: '' };
      this.ask(this.options.leaveTrader, error => { this.busy = false; this.state = { ...this.state, notice: said(error) }; }, () => { this.busy = false; });
    },
  };
  private ask(run: () => Promise<unknown>, failed: (error: unknown) => void, done?: () => void): void {
    const request = this.request += 1, mine = (deed: () => void) => (): void => { if (request === this.request) deed(); };
    try { void run().then(mine(() => done?.()), (error: unknown) => mine(() => failed(error))()); } catch (error) { failed(error); }
  }
  private readonly go = (): void => {
    if (this.busy) return;
    this.busy = true; this.notice = '';
    if (this.talking === 'end' && this.model?.record) this.options.seen.set(String(this.model.record.runId));
    this.ask(this.options.start, error => { this.busy = false; this.notice = said(error); if (this.talking === 'end') this.talking = 'entrance'; this.arrange(); });
  };
  private readonly stay = (): void => this.close();
  private readonly climb = (): void => {
    if (this.busy) return;
    this.busy = true; this.notice = '';
    this.ask(this.options.climb, error => { this.busy = false; this.notice = said(error); this.arrange(); });
  };

  private arrange(): void {
    const { model, shown, state } = this;
    this.choice.show(shown === null ? null : shown.shop ? traderScreen(shown, state, this.deeds) : boonScreen(shown, state, this.deeds));
    this.talk.show(model === null || shown !== null ? null : this.talkScreen(model));
    const run = model === null || shown !== null ? null : delveRunModel(model, this.unit);
    this.run.show(run === null || model === null ? null : { name: 'run', draw: c => {
      const k = this.unit, { clear } = model;
      runHud(c, run, { ribbonRight: clear.ribbonRight * k, ribbonBottom: clear.ribbonBottom * k, mapLeft: clear.mapLeft * k, mapBottom: clear.mapBottom * k, bars: larger(clear.bars, k), chipsRight: clear.chipsRight * k, taken: clear.taken.map(box => larger(box, k)) }, { enter: this.options.enterDoor, face: this.options.face });
    } });
  }
  private talkScreen(model: DelveStageModel): DelveScreen | null {
    const { record } = model, notice = this.notice === '' ? {} : { notice: this.notice };
    switch (this.talking) {
      case 'entrance': return entranceScreen({ best: delveBestRoom(model.wins, record?.bestRoom), longest: record === null || record.longestTicks <= 0n ? null : delveTime(record.longestTicks), wins: model.wins, tentOf: model.tentOf, goes: model.goes, stays: model.stays, ...notice }, { go: this.go, stay: this.stay });
      case 'leave': return leaveScreen({ boons: model.owned.reduce((sum, boon) => sum + boon.stacks, 0), embers: model.run?.currency ?? 0, ...notice }, { leave: this.climb, stay: this.stay });
      case 'end': return record === null ? null : endScreen(delveEndModel(model.registry, record, model.wins), { go: this.go, stay: this.stay });
      default: return null;
    }
  }
}
