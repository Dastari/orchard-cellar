import giant from '../../assets/props/boss_river_giant.boss.json' with { type: 'json' };
import queen from '../../assets/props/boss_parasol_queen.boss.json' with { type: 'json' };
import stag from '../../assets/props/boss_rime_stag.boss.json' with { type: 'json' };
import ruin from '../../assets/props/boss_walking_ruin.boss.json' with { type: 'json' };
import bird from '../../assets/props/boss_storm_bird.boss.json' with { type: 'json' };
import wyrm from '../../assets/props/boss_crystal_wyrm.boss.json' with { type: 'json' };
import sporeling from '../../assets/props/boss_little_sporeling.boss.json' with { type: 'json' };
import effects from '../../assets/props/boss_effects.boss.json' with { type: 'json' };
import faces from '../../assets/props/boss_portraits.boss.json' with { type: 'json' };
import { selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import { foeBlowMoment, type FoeMoment } from './foe-art.js';
import { artSlot } from './lazy-art.js';
import { restoreSpriteTransform, saveSpriteTransform } from './painter-context.js';
import { worldAssetFrameSource } from './world-asset-presentation.js';

/**
 * The great foes (wiki: Systems/Bosses). They are up to six tiles high, so they are not one sprite: every family of moves is a
 * sheet of its own, fetched when it is needed, and the data beside the sheets says where a picture lies and where it goes.
 *
 * Moves with a side are called `<move>_down`, `_right` or `_up`; left is right the other way round. A move without a side is
 * drawn once. A move that looks different later in the fight carries the number of the phase, `breath3_act_down`. The names are
 * otherwise those of `foe-art.ts`: `idle walk run hurt stagger`, and `<clip>_tell`, `_act`, `_end` for a blow.
 */
/** Sheet, then left, top, width and height in it, then left and top from the ground point between the feet. */
export type BossCell = readonly [number, number, number, number, number, number, number];
export interface BossClip { readonly frames: readonly number[]; readonly fps?: number; readonly loop?: boolean }
export interface BossArt {
  readonly kind: string;
  readonly sheets: readonly string[];
  readonly cells: readonly BossCell[];
  readonly clips: Readonly<Record<string, BossClip>>;
}
const bossArt = (data: unknown): BossArt => data as BossArt;
/** By `npcKind` of the row in `enemies.json`. */
export const BOSS_ART: Readonly<Record<string, BossArt>> = { rime_stag: bossArt(stag), parasol_queen: bossArt(queen), river_giant: bossArt(giant), walking_ruin: bossArt(ruin), storm_bird: bossArt(bird), crystal_wyrm: bossArt(wyrm),
  /** What the queen calls out of the stumps: small, but drawn in the same way. */
  sporeling: bossArt(sporeling) };
/** What they throw and raise, what stays on the ground, and the marks of elites. */
export const BOSS_EFFECTS: BossArt = bossArt(effects);
/** Their heads for the plate of their Health, each under its kind. */
export const BOSS_FACES: BossArt = bossArt(faces);
export const bossArtOf = (kind: string): BossArt | undefined => Object.hasOwn(BOSS_ART, kind) ? BOSS_ART[kind] : undefined;

export type BossSide = 'down' | 'right' | 'up';
export interface BossPicture { readonly clip: string; readonly frame: number; readonly flip: boolean }
export interface BossMoment extends FoeMoment {
  /** Lies open after its antlers broke or its club stuck: it takes more and sways. */
  readonly open?: boolean;
  /** The blow it opened with: a club that stuck is pulled at, with pictures called `<clip>_open`. */
  readonly openedBy?: string | undefined;
  /** Milliseconds since it fell, or since it was called. */
  readonly sinceMs?: number;
  /** 1 for the first. */
  readonly phase?: number;
}
const TICKS_PER_SECOND = 20;

/** Which picture of a boss is shown. `clock` is any running time in milliseconds. */
export function bossPicture(art: BossArt, activity: string, facing: string, moving: boolean, clock: number, moment: BossMoment): BossPicture {
  const side: BossSide = facing.includes('up') ? 'up' : facing.includes('down') ? 'down' : 'right';
  /** The move with this side, or without one, or seen from the front. */
  const find = (move: string): { readonly clip: string; readonly flip: boolean } | null => {
    const later = (moment.phase ?? 1) > 1 && !/\d/u.test(move) ? find(move.replace(/^[a-z]+/u, `$&${moment.phase}`)) : null;
    if (later !== null) return later;
    if (art.clips[`${move}_${side}`] !== undefined) return { clip: `${move}_${side}`, flip: side === 'right' && facing.includes('left') };
    const clip = [move, `${move}_down`].find(name => art.clips[name] !== undefined);
    return clip === undefined ? null : { clip, flip: false };
  };
  const shown = (move: string, frame: (clip: BossClip) => number): BossPicture | null => {
    const found = find(move);
    if (found === null) return null;
    const clip = art.clips[found.clip]!, index = Math.floor(frame(clip));
    return { ...found, frame: clip.loop === true ? ((index % clip.frames.length) + clip.frames.length) % clip.frames.length : Math.max(0, Math.min(clip.frames.length - 1, index)) };
  };
  const running = (milliseconds: number) => (clip: BossClip): number => milliseconds * (clip.fps ?? 8) / 1000;
  const standing = (): BossPicture => shown('idle', running(clock))!;
  if (activity === 'defeated') return shown('defeat', running(moment.sinceMs ?? Infinity)) ?? standing();
  if (activity === 'summoned') { const comes = shown('call', running(moment.sinceMs ?? Infinity)); if (comes !== null) return comes; }
  const now = moment.blow === undefined || moment.open === true ? null : foeBlowMoment(moment.blow, moment.tick);
  if (now !== null) {
    // An entrance or the change between two phases is one move over the whole time.
    const whole = art.clips[now.clip];
    if (whole !== undefined) {
      const { tellTicks, activeTicks, recoveryTicks, startedTick } = moment.blow!;
      return { clip: now.clip, flip: false, frame: Math.min(whole.frames.length - 1, Math.floor(Number(moment.tick - startedTick) / (tellTicks + activeTicks + recoveryTicks) * whole.frames.length)) };
    }
    const blow = shown(`${now.clip}_${now.part}`, clip => clip.loop === true ? now.ticks * (clip.fps ?? 8) / TICKS_PER_SECOND : now.progress * clip.frames.length);
    if (blow !== null) return blow;
  }
  if (moment.open === true) { const open = (moment.openedBy === undefined ? null : shown(`${moment.openedBy}_open`, running(clock))) ?? shown('stagger', running(clock)); if (open !== null) return open; }
  if ((moment.hurtMs ?? Infinity) < 140) { const hurt = shown('hurt', () => 0); if (hurt !== null) return hurt; }
  return (moving ? shown('run', activity === 'alert' ? running(clock) : () => 0) ?? shown('walk', running(clock)) : null) ?? standing();
}

const cellOf = (art: BossArt, clip: string, frame: number): BossCell | undefined => {
  const frames = art.clips[clip]?.frames;
  return frames === undefined ? undefined : art.cells[frames[((Math.floor(frame) % frames.length) + frames.length) % frames.length]!];
};
/** Where a picture reaches, from the ground point, for aiming at it and for the plate over its head. */
export function bossBounds(art: BossArt, picture: BossPicture): { readonly left: number; readonly top: number; readonly width: number; readonly height: number } {
  const [, , , width, height, left, top] = cellOf(art, picture.clip, picture.frame)!;
  return { left: picture.flip ? -left - width : left, top, width, height };
}

export type BossSheetSource = (name: string) => LoadedAsset | undefined;
const slotOf: BossSheetSource = name => artSlot(name).loaded;
/** Draws one picture of a move with its ground point at `x, y`. Answers false while its sheet is still on its way. */
export function drawBossCell(context: CanvasRenderingContext2D, art: BossArt, clip: string, frame: number,
  x: number, y: number, cameraX: number, cameraY: number, zoom: number, flip = false, sheets: BossSheetSource = slotOf): boolean {
  const cell = cellOf(art, clip, frame);
  if (cell === undefined) return false;
  const [page, left, top, width, height, fromX, fromY] = cell, sheet = sheets(art.sheets[page]!);
  const whole = sheet === undefined ? null : selectAtlasFrame(sheet.metadata, 'sheet', 0);
  if (sheet === undefined || whole === null) return false;
  const source = worldAssetFrameSource(context, sheet, whole, from => ({ image: from.image, x: from.x + left, y: from.y + top, width, height }));
  if (source === null) return false;
  const screenX = Math.round(x * zoom) - Math.round(cameraX * zoom), screenY = Math.round(y * zoom) - Math.round(cameraY * zoom);
  if (!flip) {
    context.drawImage(source.image, source.x, source.y, width, height, screenX + Math.round(fromX * zoom), screenY + Math.round(fromY * zoom), width * zoom, height * zoom);
    return true;
  }
  const saved = saveSpriteTransform(context, true);
  context.translate(screenX, 0); context.scale(-1, 1);
  context.drawImage(source.image, source.x, source.y, width, height, Math.round(fromX * zoom), screenY + Math.round(fromY * zoom), width * zoom, height * zoom);
  restoreSpriteTransform(context, saved);
  return true;
}
/** Whether the heads are here; asks for them if not. */
export const bossFacesReady = (sheets: BossSheetSource = slotOf): boolean => sheets(BOSS_FACES.sheets[0]!) !== undefined;
/** Its head, filling a window of the interface. */
export function drawBossFace(context: CanvasRenderingContext2D, kind: string, to: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, sheets: BossSheetSource = slotOf): boolean {
  const cell = cellOf(BOSS_FACES, kind, 0), sheet = cell === undefined ? undefined : sheets(BOSS_FACES.sheets[cell[0]]!), whole = sheet === undefined ? null : selectAtlasFrame(sheet.metadata, 'sheet', 0);
  if (cell === undefined || sheet === undefined || whole === null) return false;
  const source = worldAssetFrameSource(context, sheet, whole, from => ({ image: from.image, x: from.x + cell[1], y: from.y + cell[2], width: cell[3], height: cell[4] }), false);
  if (source === null) return false;
  context.drawImage(source.image, source.x, source.y, cell[3], cell[4], to.x, to.y, to.width, to.height);
  return true;
}
/** Asks for every sheet, so that no blow has to wait for its pictures once a boss is in view. */
export function fetchBossArt(art: BossArt, sheets: BossSheetSource = slotOf): boolean {
  return art.sheets.map(name => sheets(name) !== undefined).every(Boolean);
}

const lastDrawn = new Map<string, BossPicture>();
/** Draws a boss. While the sheet of a move is on its way it keeps the picture before, so it never blinks. */
export function drawBoss(context: CanvasRenderingContext2D, art: BossArt, picture: BossPicture, id: string,
  x: number, y: number, cameraX: number, cameraY: number, zoom: number, sheets: BossSheetSource = slotOf): boolean {
  const draw = (shown: BossPicture): boolean => drawBossCell(context, art, shown.clip, shown.frame, x, y, cameraX, cameraY, zoom, shown.flip, sheets);
  if (draw(picture)) { lastDrawn.set(id, picture); return true; }
  const before = lastDrawn.get(id);
  return before !== undefined && draw(before);
}
