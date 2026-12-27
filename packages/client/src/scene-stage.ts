import type { CelestialLighting } from '@orchard/engine/celestial-lighting';
import type { RgbColor } from '@orchard/engine/lighting';
import { calmSceneScreen, sceneEase, type ScenePoint, type SceneScreen } from '@orchard/engine/scene-screen';
import { TRAVEL } from '@orchard/sim/travel';
import { questOwnNpcId, questSceneLook, questSceneStepScreen, questWalkFacing, type QuestSceneAim, type QuestSceneCalled, type QuestSceneFigure, type QuestSceneLook, type QuestSceneScreen, type QuestSceneShown } from '@orchard/sim/quest-engine';
import type { NpcQuestTalk } from '@orchard/ui';
import type { OwnSceneRecord } from '@orchard/world-bindings/types';
import type { OwnRow } from './gameplay-own-shown.js';
import { SOLES, type TravelDoor, type TravelShift } from './travel-stage.js';

/**
 * A scene that only this player sees. Design: wiki `Roadmap/Private Scenes`, "Behind a curtain".
 *
 * The world sends the step that runs and the tick in which it began. Everything that moves is worked out here from the
 * time that has passed: walks, light and doors. So a scene looks the same after a lost connection.
 */
/** Four real seconds of darkness on the way to the watch house or out of a private place.
 * The move itself has already happened. Resuming the same view never restarts it. */
export function escortScreen(start: bigint, cell: boolean, now: bigint): QuestSceneScreen | null {
  if (start === 0n || now < start || now >= start + 4_000_000n) return null;
  const seconds = Number(now - start) / 1_000_000;
  return { looks: {}, flash: 0, held: true,
    cover: { way: 'fade', colour: 'black', level: Math.min(seconds, 1, 4 - seconds), leaves: seconds >= 3 },
    ...(seconds < 1 || seconds >= 3 ? {} : { words: { body: cell ? 'You are led to the watch house.' : 'You are led outside.', level: 1 } }) };
}

export interface SceneInput {
  readonly escort?: QuestSceneScreen | null;
  readonly tick: number; readonly spaceId: number;
  /** For players who want no flashes or little movement: light only ever changes slowly. */ readonly calm: boolean;
}
export interface SceneHost {
  /** Somebody comes out of a door of light, or goes in. */
  shift(what: Omit<TravelShift, 'draw'>, row: OwnRow): void;
  sound(name: string): void;
  /** Tells the world that this screen shows the game, so a scene that was called can go on. */ look(): void;
  /** Whether the pictures of all these are here. It fetches those that are not. */ ready(looks: readonly QuestSceneLook[]): boolean;
  /** The time to answer has run out before the eyes of the player. */ silence(step: number): void;
  /** Takes the time limit off a question. */ takeTime(step: number): void;
  /** Whether this player wants to answer without a time limit. */ unhurried(): boolean;
}
interface Walk { readonly toX: number; readonly toY: number; readonly begins: number }
interface Figure { readonly row: OwnRow; readonly comesAt: number; readonly walk?: Walk }
interface Step { readonly row: OwnSceneRecord; readonly shown: QuestSceneShown; readonly begins: number; readonly ends: number; readonly figures: readonly Figure[] }
interface Door { readonly opened: number; readonly tileX: number; readonly tileY: number; closes: number | undefined }

const FULL = 100;
/** The most that light changes in a tick, in parts of a hundred. */
const LIGHT_STEP = 25, CALM_LIGHT_STEP = 2;
/** A door that stood before we looked opened long ago. */
const LONG_AGO = 1_000;
/** A door that shuts lets the last one through, and then folds up. */
const SHUTTING_TICKS = TRAVEL.doorTicks + 16;
/** How long a door is said to stand while nobody knows when it shuts. */
const DOOR_LIFE = 2_400, DOOR_WARNING = 400;
/** The game shows for this long before the world hears of it: a loading screen can come back after the first picture. */
const SETTLED_TICKS = 20;
/** An answer that says nothing. Written answers have no colon in their name. */
export const SAY_NOTHING = 'scene:silence';
/** The line of the time left turns red now. */
const HURRY_TICKS = 60;
/** How long the world may take to go on before it is told again that somebody is looking. */
const LOOK_AGAIN_TICKS = 40;
/** Somebody whose pictures never come still gets to see the scene after this. */
const LONGEST_WAIT_TICKS = 100;
/** Doors of the game are counted by their tile, so these begin after the last tile there is. */
const DOOR_IDS = 2 ** 24;

const npcIdOf = (who: string): bigint => questOwnNpcId('scene', who);
const between = (from: number, to: number, part: number): number => from + (to - from) * Math.max(0, Math.min(1, part));

export class SceneStage {
  private step: Step | null = null;
  private escort: QuestSceneScreen | null = null;
  private readonly coming: OwnSceneRecord[] = [];
  private readonly doorsById = new Map<string, Door>();
  private light = FULL; private tick = 0; private shows = 0; private looked = -LOOK_AGAIN_TICKS; private calm = false;
  /** What the world has told last, since when, and the pictures of it that are still missing. */
  private told: string | undefined; private toldAt = 0; private called = false; private missing: readonly QuestSceneLook[] = [];
  /** The question that the player wanted to close, and when the world was told of silence. */ private closed = 0; private timed = -LOOK_AGAIN_TICKS;
  /** Who stands there now, drawn like everybody else that only this player sees. */ rows: readonly OwnRow[] = [];
  constructor(private readonly host: SceneHost) {}

  get playing(): boolean { return this.step !== null; }
  /** While a scene plays only it speaks, and the player. What others say in the shared world would read as a part of it; it stays in the chat. */
  hushes(own: boolean): boolean { return this.playing && !own; }
  /** How bright the world is for this player, from 0 to 1. */
  get brightness(): number { return this.light / FULL; }
  /** Whether the scene currently holds the player still. Derived purely from the active step so nothing lingers when it ends. */
  get held(): boolean { return this.screen().held; }
  /** Map, tool bar and health hide while a scene holds the player, darkens the screen, shows black bars or writes in the middle of the screen, and return by themselves. */
  get hidesHud(): boolean { const s = this.screen(); return s.held || (s.cover?.level ?? 0) > 0 || (s.looks.bars ?? 0) > 0 || (s.words?.level ?? 0) > 0; }
  /** Whether the player has finished this scene before and may skip it now. */
  get canSkip(): boolean { return this.step !== null && this.step.row.canSkip === true; }
  /** Whether the player already pressed Escape once on the current open question. */
  get questionClosed(): boolean { return this.step !== null && this.closed === this.step.row.step; }

  update(told: OwnSceneRecord | null, { tick, spaceId, calm, escort }: SceneInput): void {
    this.escort = escort ?? null;
    const row = told?.spaceId === spaceId ? told : null, passed = Math.max(0, tick - this.tick); this.tick = tick; this.calm = calm;
    // Only pictures of the game come here, none of a loading screen, so a scene never goes on behind one.
    if (passed > SETTLED_TICKS / 2) this.shows = tick;
    if (row?.shown !== this.told) this.hear(row);
    if (this.missing.length > 0 && this.host.ready(this.missing)) this.missing = [];
    const drawn = this.missing.length === 0 || tick - Math.max(this.toldAt, this.shows) >= LONGEST_WAIT_TICKS;
    if (this.called && drawn && tick - this.shows >= SETTLED_TICKS && Math.abs(tick - this.looked) >= LOOK_AGAIN_TICKS) { this.looked = tick; this.host.look(); }
    if (row === null || this.called) { this.step = null; this.coming.length = 0; this.doorsById.clear(); this.rows = []; }
    else {
      const last = this.coming.at(-1) ?? this.step?.row;
      if (last === undefined || last.step !== row.step || last.stepTick !== row.stepTick) this.coming.push(row);
      // Pictures run a little behind the world. Nobody jumps the last bit of a walk because the next step has begun there.
      while (this.coming.length > 0 && (this.step === null || tick >= Number(this.coming[0]!.stepTick))) this.begin(this.coming.shift()!);
      this.rows = this.step!.figures.flatMap((figure) => this.stand(figure));
      // The time can be taken off a question while it stands there.
      if (this.step!.row !== row && this.step!.row.step === row.step && this.step!.row.stepTick === row.stepTick) this.step = { ...this.step!, row };
      this.keepTime();
    }
    const target = this.step === null ? FULL : this.lightOf(this.step), most = passed * (calm ? CALM_LIGHT_STEP : LIGHT_STEP);
    this.light += Math.max(-most, Math.min(most, target - this.light));
  }
  private hear(row: OwnSceneRecord | null): void {
    const what = row === null ? undefined : JSON.parse(row.shown) as QuestSceneShown | QuestSceneCalled;
    this.told = row?.shown; this.toldAt = this.tick; this.missing = what?.soon ?? []; this.called = what !== undefined && !('ticks' in what);
  }
  private lightOf({ shown, begins, ends }: Step): number {
    const to = shown.does.findLast((move) => move.kind === 'light');
    return to === undefined ? shown.light : between(shown.light, to.level, (this.tick - begins) / (ends - begins));
  }

  private begin(row: OwnSceneRecord): void {
    const shown = JSON.parse(row.shown) as QuestSceneShown, begins = Number(row.stepTick), ends = begins + shown.ticks;
    // Going back to a safe point begins anew: doors that stand there are not torn once more.
    if (this.step !== null && row.step <= this.step.row.step) this.doorsById.clear();
    for (const [id, door] of this.doorsById) if (door.closes !== undefined && begins > door.closes) this.doorsById.delete(id);
    for (const { id, tileX, tileY } of shown.doors) if (!this.doorsById.has(id)) this.doorsById.set(id, { tileX, tileY, opened: begins - LONG_AGO, closes: undefined });
    for (const move of shown.does) if (move.kind === 'door') {
      if (move.open) this.doorsById.set(move.id, { tileX: move.tileX, tileY: move.tileY, opened: begins, closes: undefined });
      else { const door = this.doorsById.get(move.id); if (door !== undefined) door.closes = begins + SHUTTING_TICKS; }
    } else if (move.kind === 'sound' && this.tick - begins < 20) this.host.sound(move.sound);
    const gone = new Set(shown.does.flatMap((move) => move.kind === 'hide' ? [move.who] : [])), figures: Figure[] = [];
    for (const figure of shown.figures) if (gone.has(figure.entry.id)) this.pass(rowOf(row.spaceId, figure), figure, begins, false); else figures.push(this.figure(row, shown, figure, begins, begins));
    for (const figure of shown.coming) figures.push(this.figure(row, shown, figure, begins, this.pass(rowOf(row.spaceId, figure), figure, begins, true) ? begins + TRAVEL.doorTicks : begins));
    this.step = { row, shown, begins, ends, figures }; this.closed = 0; this.timed = -LOOK_AGAIN_TICKS;
  }
  /** How somebody stands in this step. What a step changes at once is changed here. */
  private figure(row: OwnSceneRecord, shown: QuestSceneShown, figure: QuestSceneFigure, begins: number, comesAt: number): Figure {
    let now = figure, walk: Walk | undefined;
    for (const move of shown.does) {
      if (!('who' in move) || move.who !== figure.entry.id) continue;
      if (move.kind === 'turn') now = { ...now, facing: move.facing };
      else if (move.kind === 'set') now = { ...now, ...(move.lit === undefined ? {} : { lit: move.lit }), ...(move.open === undefined ? {} : { open: move.open }) };
      else if (move.kind === 'walk') { now = { ...now, facing: questWalkFacing(now, move) }; walk = { toX: move.tileX, toY: move.tileY, begins: Math.max(begins, comesAt) }; }
    }
    return { row: rowOf(row.spaceId, now), comesAt, ...(walk === undefined ? {} : { walk }) };
  }
  /** Whether they come out of a door here, or go into it, and show it. */
  private pass(row: OwnRow, { entry, tileX, tileY }: QuestSceneFigure, start: number, coming: boolean): boolean {
    if (entry.kind !== 'person') return false;
    for (const [id, door] of this.doorsById) {
      if (door.tileX !== tileX || door.tileY !== tileY) continue;
      const { x, y } = footOf(door);
      this.host.shift({ id: `scene:${entry.id}`, kind: 'door', coming, start, ticks: TRAVEL.doorTicks, side: row.facing === 'left' ? -1 : 1, x, y, door: this.doorId(id), doorX: x, doorY: y - SOLES }, row);
      return true;
    }
    return false;
  }
  private stand({ row, comesAt, walk }: Figure): OwnRow[] {
    const { tick } = this, { ends } = this.step!;
    if (tick < comesAt) return [];
    if (walk === undefined) return [row];
    const part = (tick - walk.begins) / Math.max(1, ends - walk.begins);
    return [{ ...row, tileX: between(row.tileX, walk.toX, part), tileY: between(row.tileY, walk.toY, part), moving: part < 1 }];
  }

  private doorId(id: string): number { return DOOR_IDS + [...this.doorsById.keys()].indexOf(id); }
  /** The doors of light that stand in the scene, for the stage that draws every door. */
  doors(picture: TravelDoor['picture']): TravelDoor[] {
    return [...this.doorsById].filter(([, { closes }]) => closes === undefined || this.tick <= closes).map(([id, door]) => {
      const { x, y } = footOf(door), { opened } = door;
      return { id: this.doorId(id), x, y: y - SOLES, begun: opened, opened, closes: door.closes ?? opened + DOOR_LIFE * Math.ceil((this.tick - opened + DOOR_WARNING) / DOOR_LIFE), cast: false, here: 'grass', there: 'grass', picture };
    });
  }
  /** What is said now, and over whose head. */
  said(): { readonly id: string; readonly text: string; readonly x: number; readonly y: number }[] {
    const { step } = this;
    return step === null ? [] : step.shown.does.flatMap((move, index) => {
      const row = move.kind === 'say' ? this.rows.find(({ npcId }) => npcId === npcIdOf(move.who)) : undefined;
      return move.kind !== 'say' || row === undefined ? [] : [{ id: `scene:${step.row.stepTick}:${index}`, text: move.body, ...footOf(row) }];
    });
  }
  /** Screen effects, camera and hold for the current step and tick. Always empty when no step runs. */
  screen(): QuestSceneScreen {
    const { step } = this;
    return step === null ? this.escort ?? { looks: {}, flash: 0, held: false } : questSceneStepScreen(step.shown.screen, step.shown, Math.max(0, this.tick - step.begins));
  }
  /** Where the scene camera looks in world pixels (with elevation subtracted), or null when following the player. */
  camera(playerX: number, playerY: number, elevationAt: (x: number, y: number) => number): ScenePoint | null {
    const { camera } = this.screen();
    if (camera === undefined) return null;
    const placeOf = (aim: QuestSceneAim | undefined): ScenePoint => {
      if (aim === undefined) return { x: playerX, y: playerY };
      if (aim.to !== undefined) {
        const row = this.rows.find(({ npcId }) => npcId === npcIdOf(aim.to!));
        if (row !== undefined) { const { x, y } = footOf(row); return { x, y: y - 16 - elevationAt(x, y) }; }
      }
      if (aim.at !== undefined) { const { x, y } = footOf(aim.at); return { x, y: y - 16 - elevationAt(x, y) }; }
      return { x: playerX, y: playerY };
    };
    const part = sceneEase(camera.level), from = placeOf(camera.from), to = placeOf(camera);
    return { x: between(from.x, to.x, part), y: between(from.y, to.y, part) };
  }
  /** Screen effect state ready for `SceneScreenPainter.draw`, or null when nothing lies over the picture. */
  screenState(width: number, height: number, project: (worldX: number, worldY: number) => ScenePoint): SceneScreen | null {
    const s = this.screen(), { looks } = s;
    const tone = (['cold', 'sepia', 'faded'] as const).find((kind) => (looks[kind] ?? 0) > 0);
    const middle = { x: width / 2, y: height / 2 };
    const roundAt = (who: string | undefined): ScenePoint => {
      if (who === undefined) return middle;
      const row = this.rows.find(({ npcId }) => npcId === npcIdOf(who));
      if (row === undefined) return middle;
      const { x, y } = footOf(row);
      return project(x, y - 10);
    };
    const aims = s.camera, begins = aims?.from?.times ?? 1, times = aims ? begins + (aims.times - begins) * sceneEase(aims.level) : 1;
    const raw: SceneScreen = {
      ...(s.cover ? { cover: { way: s.cover.way, colour: s.cover.colour, level: s.cover.level, leaves: s.cover.leaves, at: roundAt(s.cover.round) } } : {}),
      ...(tone ? { tone: { kind: tone, level: looks[tone]! } } : {}),
      ...(looks.edges ? { edges: looks.edges } : {}),
      ...(looks.blur ? { blur: looks.blur } : {}),
      ...(looks.bars ? { bars: looks.bars } : {}),
      ...(s.flash > 0 ? { flash: s.flash * .6 } : {}),
      ...(looks.shake ? { shake: { level: looks.shake, time: this.tick / 20 } } : {}),
      ...(times > 1 ? { near: { times, at: middle } } : {}),
    };
    const state = this.calm ? calmSceneScreen(raw) : raw;
    const hasAny = state.cover !== undefined || state.tone !== undefined || (state.edges ?? 0) > 0
      || (state.blur ?? 0) > 0 || (state.bars ?? 0) > 0 || (state.flash ?? 0) > 0
      || state.shake !== undefined || state.near !== undefined;
    return hasAny ? state : null;
  }
  /** Words to draw in the middle of the screen, or null when none are shown. */
  words(): { readonly body: string; readonly level: number; readonly on: 'black' | 'white' } | null {
    const s = this.screen();
    return s.words === undefined || s.words.level <= 0 ? null : { ...s.words, on: s.cover?.colour ?? 'black' };
  }
  /** Tells the world, until it has heard, that this question may wait, or that its time ran out before the player's eyes. */
  private keepTime(): void {
    const { row, shown } = this.step!, waits = this.host.unhurried();
    if (shown.ask === undefined || row.dueTick === undefined || !waits && this.timeLeft() !== 0 || Math.abs(this.tick - this.timed) < LOOK_AGAIN_TICKS) return;
    this.timed = this.tick;
    if (waits) this.host.takeTime(row.step); else this.host.silence(row.step);
  }
  /** The ticks there are to answer the question that is open. None for a question that waits. */
  private timeLeft(): number | undefined {
    const { step } = this;
    return step?.shown.ask === undefined || step.row.dueTick === undefined || this.host.unhurried() ? undefined : Math.max(0, step.ends - this.tick);
  }
  /** Closing the window is no answer, it could be a slip. To say nothing is offered then, and has to be chosen. */
  close(): void { this.closed = this.step?.row.step ?? 0; }
  /** The question that is open now, as a talk with the one who asks. */
  question(): { readonly step: number; readonly npcId: bigint; readonly talk: NpcQuestTalk } | null {
    const { step } = this, ask = step?.shown.ask;
    const left = this.timeLeft();
    if (step === null || ask === undefined || left === 0) return null;
    const npcId = npcIdOf(ask.who), speaker = step.figures.find(({ row }) => row.npcId === npcId)?.row.name ?? '';
    return { step: step.row.step, npcId, talk: { nodeId: `scene:${step.row.step}`, menu: [], page: { speaker, body: ask.body, answers: [...ask.answers, ...(left === undefined || this.closed === step.row.step ? [{ id: SAY_NOTHING, label: 'Say nothing' }] : [])].map(({ id, label }) => ({ id, label, final: false })) },
      ...(left === undefined ? {} : { time: { left: left / step.shown.ticks, hurry: left <= HURRY_TICKS } }) } };
  }
}
const footOf = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }) => ({ x: tileX * 16 + 8, y: (tileY + 1) * 16 });
function rowOf(spaceId: number, figure: QuestSceneFigure): OwnRow {
  const { entry, tileX, tileY, facing } = figure;
  return { npcId: npcIdOf(entry.id), kind: entry.kind, spaceId, tileX, tileY, facing, name: entry.name, line: undefined, look: JSON.stringify(questSceneLook(figure).look), answers: false, glint: false };
}

const dim = ({ r, g, b }: RgbColor, part: number): RgbColor => ({ r: r * part, g: g * part, b: b * part });
/** The light of a scene, over the light of the hour. Shadows keep their shape. */
export function dimmedLight<T extends RgbColor>(light: T, part: number): T { return part >= 1 ? light : { ...light, ...dim(light, part) }; }
export function dimmedSky(sky: CelestialLighting, part: number): CelestialLighting {
  if (part >= 1) return sky;
  const source = (from: CelestialLighting['sun']): CelestialLighting['sun'] => ({ ...from, illumination: dim(from.illumination, part) });
  return { ...sky, sun: source(sky.sun), moon: source(sky.moon), diffuse: dim(sky.diffuse, part), combined: dim(sky.combined, part) };
}
