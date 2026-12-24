/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Canvas, createCanvas, loadImage } from '@napi-rs/canvas';
import type { RogueBoonRegistry } from '@orchard/sim/roguelike';
import { UiRoot } from '../../runtime/root.js';
import { DelvePictures } from '../../delve/pictures.js';
import { DelveStage, type DelveRecordRow, type DelveStageModel, type DelveStageOptions } from '../../delve/stage.js';
import { uiTestArt } from './art.js';

type Upgrade = RogueBoonRegistry['upgrades'] extends ReadonlyMap<string, infer T> ? T : never;
/** The boons as they are in the game's content. */
export const delveTestRegistry: RogueBoonRegistry = { upgrades: new Map((JSON.parse(readFileSync(new URL('../../../../../assets/content/upgrades.json', import.meta.url), 'utf8')) as readonly Upgrade[]).map(definition => [definition.id, definition])) };
export const delveTestRecord: DelveRecordRow = {
  runId: 7n, outcome: 'fell', room: 8, roomsWon: 7, theme: 'volcanic', wave: 1, foes: 23, embers: 120, ticks: 13_300n, felledBy: 'Caldera Guardian',
  boonsJson: '[["keen_edge",160,1],["fleet_foot",125,1],["iron_heart",233,1],["quick_hands",120,1],["heavy_blows",576,1],["lucky_strike",90,1]]', taught: false, bestRoom: 8, previousBestRoom: 5, longestTicks: 13_300n,
};
const owned = [['keen_edge', 160, 1], ['fleet_foot', 125, 1], ['iron_heart', 233, 1], ['quick_hands', 120, 1]] as const;
/** The same run as in the approved drawings: room 6 of seed 9456 is quiet. */
export const delveTestModel: DelveStageModel = {
  sessionKey: 'test', registry: delveTestRegistry, weapons: { sword: true, bow: true }, health: [78, 123], guardian: null, doors: [],
  run: { roomNumber: 5, roomKind: 'combat', theme: 'volcanic', phase: 'reward', wave: 1, maximumWaves: 2, currency: 144 },
  offers: [['quick_hands', 'rare', 186], ['fletchers_eye', 'common', 160], ['heavy_blows', 'legendary', 576]].map(([upgradeId, rarity, magnitudePermille], slot) => ({ slot, upgradeId: String(upgradeId), rarity: String(rarity), magnitudePermille: Number(magnitudePermille), cost: 0 })),
  owned: owned.map(([upgradeId, magnitudePermille, stacks]) => ({ upgradeId, magnitudePermille, stacks })),
  clear: { ribbonRight: 153, ribbonBottom: 33, mapLeft: 510, mapBottom: 116, bars: { x: 172, y: 293, w: 68, h: 25 }, chipsRight: 390, taken: [{ x: 171, y: 325, w: 297, h: 27 }, { x: 8, y: 328, w: 76, h: 24 }, { x: 529, y: 329, w: 102, h: 23 }] }, record: null, wins: 0, recent: true, tentOf: 'Marlow',
  goes: ['gear_hearth_rare_sword', 'gear_hearth_rare_bow', 'arrow'], stays: ['wood', 'stone', 'fiber'],
};
const files = new Map<string, Promise<CanvasImageSource>>();
const load = (path: string): Promise<CanvasImageSource> => { let file = files.get(path); if (file === undefined) files.set(path, file = loadImage(readFileSync(path)) as unknown as Promise<CanvasImageSource>); return file; };
export interface DelveTestWindow { readonly width: number; readonly height: number; readonly dpr?: number; readonly touch?: boolean; readonly still?: boolean; readonly uiScale?: number }
export interface DelveTestStage { readonly stage: DelveStage; readonly canvas: Canvas; readonly roots: DelveStageOptions['roots']; readonly calls: string[]; now: number; fail: string | null;
  tell(model: DelveStageModel | null): void; draw(): void }
/** The Delve's own screens with their real pictures, on a canvas of this size and a clock the test moves. */
export async function delveTestStage({ width, height, dpr = 1, touch = width < 1000, still = false, uiScale = width < 1000 ? 1 : 2 }: DelveTestWindow, before?: { readonly ready?: boolean }): Promise<DelveTestStage> {
  const art = await uiTestArt(), root = (): UiRoot => new UiRoot({ scale: 1, art }), roots = { choice: root(), talk: root(), run: root() }, calls: string[] = [];
  const icons = new Map<string, CanvasImageSource>();
  for (const kind of [...delveTestModel.goes, ...delveTestModel.stays, 'sunflower', 'cobblestone', 'fiber']) {
    const path = [kind, `icon_${kind}`, `icon_cf_${kind}`].map(name => new URL(`../../../../../assets/detail/icons/${name}.hd2.png`, import.meta.url)).find(url => existsSync(url));
    if (path !== undefined) icons.set(kind, await load(fileURLToPath(path)));
  }
  const pictures = new DelvePictures(address => load(fileURLToPath(address)));
  const canvas = createCanvas(Math.round(width * dpr), Math.round(height * dpr)), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  let seen: string | null = null;
  const ask = (name: string) => async (): Promise<void> => { calls.push(name); if (test.fail !== null) throw new Error(test.fail); };
  const stage = new DelveStage({ roots, pictures, clock: () => test.now, touch: () => touch, still: () => still, seen: { get: () => seen, set: run => { seen = run; } },
    choose: slot => ask(`choose ${slot}`)(), leaveTrader: ask('leave trader'), start: ask('start'), climb: ask('climb'), enterDoor: slot => { calls.push(`door ${slot}`); },
    face: (c, x, y, s) => c.fill(x, y, s, s, '#5a2a30'),
    figures: { item: (c, kind, x, y, size) => { const icon = icons.get(kind); if (icon) c.context.drawImage(icon, 0, 0, 32, 32, x, y, size, size); else c.fill(x + 8, y + 8, size - 16, size - 16, '#7a5a4a'); }, player: (c, x, y, zoom) => c.fill(x - 6 * zoom, y - 28 * zoom, 12 * zoom, 28 * zoom, '#4a6a9a') } });
  const window = { cssWidth: width, cssHeight: height, dpr, uiWidth: width / uiScale, uiHeight: height / uiScale };
  const test: DelveTestStage = { stage, canvas, roots, calls, now: 0, fail: null, tell: model => { stage.update(model, window); },
    draw: () => { context.setTransform(uiScale * dpr, 0, 0, uiScale * dpr, 0, 0); stage.drawRun(context); stage.drawOver(context); } };
  if (before?.ready !== false) { stage.update(null, window); await pictures.prepare(['emblems', 'signs', 'planter']); }
  return test;
}
/** Lets answers and pictures arrive. */
export async function delveSettled(): Promise<void> { for (let turn = 0; turn < 6; turn += 1) await new Promise(resolve => setTimeout(resolve, 0)); }
