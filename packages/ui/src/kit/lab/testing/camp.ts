/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Canvas, createCanvas, loadImage } from '@napi-rs/canvas';
import type { LoadedAsset } from '../../../assets.js';
import { CampPictures } from '../../camp/pictures.js';
import { CampStage } from '../../camp/stage.js';
import { uiTestArt, uiTestAsset } from './art.js';

const CATEGORIES = ['ui', 'characters', 'props', 'effects', 'crops'] as const;
function campTestAsset(name: string): LoadedAsset {
  const category = CATEGORIES.find(folder => existsSync(new URL(`../../../../../assets/${folder}/${name}.sprite.json`, import.meta.url)));
  if (category === undefined) throw new Error(`No test art: ${name}`);
  return uiTestAsset(name, category);
}
/** Lets everything that was asked for arrive. */
export async function campSettled(): Promise<void> { for (let turn = 0; turn < 6; turn += 1) await new Promise(resolve => setTimeout(resolve, 0)); }

export interface CampTestWindow { readonly width: number; readonly height: number; readonly dpr?: number; readonly touch?: boolean; /** Without them until the test asks for them. */ readonly slots?: boolean }
const files = new Map<string, Promise<CanvasImageSource>>();
/** A camp with its real pictures and art, on a canvas of this size. */
export async function campTestStage({ width, height, dpr = 1, touch = width < 1000, slots = true }: CampTestWindow): Promise<{ readonly stage: CampStage; readonly canvas: Canvas; draw(): Promise<void> }> {
  // slots are a file of their own; here it is there from the start
  const [kit] = await Promise.all([uiTestArt(), import('../../camp/slots.js')]), stages: CampStage[] = [];
  const pictures = new CampPictures(() => { for (const each of stages) each.refresh(); }, address => {
    let file = files.get(address);
    if (file === undefined) files.set(address, file = loadImage(readFileSync(fileURLToPath(address))) as unknown as Promise<CanvasImageSource>);
    return file;
  });
  const stage = new CampStage({ loadAsset: async name => campTestAsset(name), loadKit: async () => kit, pictures, touch: () => touch, reducedMotion: true });
  stages.push(stage);
  stage.host.resize(width, height, dpr); if (slots) void stage.wantSlots();
  const canvas = createCanvas(Math.round(width * dpr), Math.round(height * dpr)), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  return { stage, canvas, async draw() { for (let turn = 0; turn < 3; turn += 1) { stage.host.draw(context); await campSettled(); } stage.host.draw(context); } };
}
