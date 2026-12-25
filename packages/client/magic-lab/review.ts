/**
 * A spell in a real place, without a browser: the stage, the figures and the light of the game itself.
 * Used by the picture scripts beside it. The places come from `art/hd/families/spells/scene.mjs` of the art repository.
 */
import { createCanvas, ImageData, loadImage, type Canvas, type Image } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { BasicObjectLight } from '@orchard/engine/basic-object-light';
import { receiverFrameSource } from '@orchard/engine/receiver-frame-source';
import { TileLightmap, type PointLight, type RgbColor } from '@orchard/engine/lighting';
import { drawOverworldAvatar, type OverworldArt } from '@orchard/engine/overworld-art';
import { celestialLightingAtCalendar } from '@orchard/engine/celestial-lighting';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { WorldLightingRenderer } from '@orchard/engine/world-lighting-renderer';
import type { SpellEffect } from '@orchard/engine/spell-effects';
import type { TerrainArray } from '@orchard/engine/terrain';
import { installCanvasDetail, removeCanvasDetail } from '@orchard/engine/world-detail';
import { FIXED_UNITS_PER_PIXEL as U, type Direction } from '@orchard/sim';
import { appearanceLook } from '@orchard/engine/player-figure';
import { lookSheets, wardrobeArt, type WardrobeLook } from '@orchard/ui/wardrobe';
import { repositoryWardrobe } from '@orchard/ui/wardrobe/testing';
import type { MagicCast } from '@orchard/world-bindings/types';
import { labBook } from './book.js';
import { castStance } from '../src/spell-bar.js';
import { SpellStage, type MagicAnchor } from '../src/spell-stage.js';

Object.assign(wardrobeArt, { source: await repositoryWardrobe() });
/** A browser's ImageData shares the array it is given; the one of the node canvas copies it. */
class SharedImageData {
  readonly data: Uint8ClampedArray; readonly width: number; readonly height: number;
  constructor(first: Uint8ClampedArray | number, second: number, third?: number) {
    this.width = typeof first === 'number' ? first : second; this.height = typeof first === 'number' ? second : third ?? first.length / second / 4;
    this.data = typeof first === 'number' ? new Uint8ClampedArray(first * second * 4) : first;
  }
}
const element = (): Canvas => {
  const canvas = createCanvas(1, 1), context = canvas.getContext('2d'), put = context.putImageData.bind(context);
  context.putImageData = ((image: ImageData | SharedImageData, ...at: [number, number]) => put(image instanceof SharedImageData ? new ImageData(image.data, image.width, image.height) : image, ...at)) as never;
  return canvas;
};
Object.assign(globalThis, { ImageData: SharedImageData, document: { createElement: element } });
await wardrobeArt.load();

export type LightMode = 'classic' | 'basic' | 'dynamic' | 'none';
const TERRAIN = { width: 64, height: 64, baseDatum: 0 } as TerrainArray;
export const NIGHT: RgbColor = { r: 62, g: 64, b: 86 }, CAVE: RgbColor = { r: 26, g: 29, b: 42 }, DAY: RgbColor = { r: 255, g: 255, b: 255 };
type Context = CanvasRenderingContext2D;
export interface Place { readonly name: string; readonly floor: Image; readonly sheet: Image; readonly width: number; readonly height: number; readonly pieces: readonly (readonly [number, number, number, number, number, number, number])[]; readonly lights: readonly PointLight[]; readonly ambient: RgbColor }
export async function loadPlace(folder: string, name: 'farm' | 'cave', ambient = name === 'cave' ? CAVE : NIGHT): Promise<Place> {
  const data = JSON.parse(await readFile(`${folder}/${name}.json`, 'utf8')) as Pick<Place, 'width' | 'height' | 'pieces' | 'lights'>;
  return { ...data, name, ambient, floor: await loadImage(`${folder}/${name}.png`), sheet: await loadImage(`${folder}/${name}-pieces.png`) };
}
/** Someone or something that stands in the scene. `paint` replaces the wardrobe figure. */
/** A state as the server would hold it between two ticks; `blows`: moments at which it counts one less. */
export interface LabState { subject: string; kind: string; from: number; to: number; blows?: readonly number[] }
export interface Actor { id: string; /** Can be found as a creature, by its number. */ target?: boolean; x: number; y: number; facing: Direction; moving?: boolean; held?: string; look?: Partial<WardrobeLook>; alpha?: (tick: number) => number;
  at?: (tick: number) => { x: number; y: number; facing?: Direction; moving?: boolean } ; paint?: (context: Context, actor: Actor, tick: number, camera: { x: number; y: number; scale: number }) => void }
/** A player's anchor lies this far below the shoes. */
export const FEET = 8;
const LOOKS: readonly WardrobeLook[] = [
  { skin: 'light', hair: { style: 'hair_4', colour: 'ginger' }, beard: null, shirt: 'farmer_blue', pants: 'farmer_blue', shoes: 'brown' } as unknown as WardrobeLook,
];
export const defaultLook = (): WardrobeLook => appearanceLook({ hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', shoesKind: 'brown', pantsKind: 'farmer_blue' } as never, 'empty') ?? LOOKS[0]!;
export async function ready(actors: readonly Actor[]): Promise<void> {
  for (const actor of actors) if (!actor.paint) {
    const look = appearanceLook(appearance(actor), actor.held ?? 'empty', true);
    await Promise.all(lookSheets(look, wardrobeArt.wardrobe!).flatMap(sheet => [wardrobeArt.request(sheet), wardrobeArt.request(sheet, 2)]));
  }
}
const appearance = (actor: Actor): never => ({ hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', shoesKind: 'brown', pantsKind: 'farmer_blue', ...actor.look }) as never;

export interface CastPlan { id: number; owner: string; spell: string; start: number; from: { x: number; y: number }; aim: { x: number; y: number }; flight?: number; focus?: string; cancelAt?: number; lasts?: number; cells?: number; power?: number; target?: string; /** How long it gathers. */ charge?: number; subject?: string;
  /** Where the aim of a cast is that goes about. */ follow?: (tick: number, now: { x: number; y: number; cells: number }) => { x: number; y: number; cells: number; target?: string } }
/** The row as the server would hold it at that tick, or undefined. */
export function rowAt(plan: CastPlan, tick: number): MagicCast | undefined {
  const release = plan.start + (plan.charge ?? 6), impact = release + (plan.flight ?? Math.max(1, Math.ceil(Math.hypot(plan.aim.x - plan.from.x, plan.aim.y - plan.from.y) / 12))), expires = impact + (plan.lasts ?? 32);
  if (tick < plan.start || tick >= expires || plan.cancelAt !== undefined && tick >= plan.cancelAt) return undefined;
  const done = tick >= release && plan.cancelAt === undefined, moved = tick >= impact ? plan.follow?.(tick, { ...plan.aim, cells: 0 }) : undefined, aim = moved ?? plan.aim;
  return { id: BigInt(plan.id), owner: { toHexString: () => plan.owner }, spaceId: 1, x: plan.from.x * U, y: plan.from.y * U, aimX: aim.x * U, aimY: aim.y * U, spell: plan.spell, focus: plan.focus ?? 'ash_staff',
    start: BigInt(plan.start), release: done ? BigInt(release) : 0n, impact: done ? BigInt(impact) : 0n, expires: done ? BigInt(expires) : 0n, cells: moved?.cells ?? plan.cells ?? 0, power: plan.power ?? 0, target: BigInt(moved?.target ?? 0), subject: plan.subject ?? '' } as unknown as MagicCast;
}

export class Scene {
  readonly stage: SpellStage;
  private readonly lightmap = new TileLightmap();
  private readonly basic = new BasicObjectLight((w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement);
  private readonly world = new WorldLightingRenderer(TERRAIN);
  private readonly anchors = new Map<string, MagicAnchor>();
  constructor(readonly place: Place, readonly actors: Actor[], readonly casts: readonly CastPlan[], readonly effects?: ReadonlyMap<string, SpellEffect>, readonly mode: LightMode = 'classic', readonly calm = false,
    readonly old?: (context: Context, rows: MagicCast[], tick: number, anchors: ReadonlyMap<string, MagicAnchor>, camera: { x: number; y: number; scale: number }) => PointLight[], readonly points?: readonly { x: number; y: number; at?: number }[]) { this.stage = new SpellStage(effects); }
  /** Whatever else belongs to the scene and has pictures and lights of its own, such as the doors of `TravelStage`. */
  more?: { update(tick: number, view: { x: number; y: number; width: number; height: number }): void } & Pick<SpellStage, 'enqueue' | 'pushLights' | 'compose'>;
  states: readonly LabState[] = [];
  /** Draws the picture of this tick. Ticks must rise. */
  draw(tick: number, view: { x: number; y: number; width: number; height: number }, scale = 2): Canvas {
    const { place, stage, anchors } = this, canvas = createCanvas(view.width * scale, view.height * scale), context = canvas.getContext('2d') as unknown as Context;
    context.imageSmoothingEnabled = scale < 2;
    const camera = { x: view.x, y: view.y, scale }, rows = this.casts.flatMap(plan => rowAt(plan, tick) ?? []);
    context.drawImage(place.floor as never, view.x * 2, view.y * 2, view.width * 2, view.height * 2, 0, 0, canvas.width, canvas.height); context.imageSmoothingEnabled = false;
    installCanvasDetail(context, scale);
    const now = this.actors.map(actor => { const at = actor.at?.(tick); return at ? { ...actor, ...at } : actor; });
    for (const actor of now) { const known = anchors.get(actor.id); if (known) { known.x = actor.x; known.y = actor.y; } else anchors.set(actor.id, { x: actor.x, y: actor.y }); }
    const lights: PointLight[] = [...place.lights], own = this.casts[0]?.owner;
    if (!this.old) {
      stage.update({ rows, book: labBook, space: 1, tick, anchors, project: () => 0, own, centreX: view.x + view.width / 2, centreY: view.y + view.height / 2, calm: this.calm,
        states: this.states.filter(({ from, to }) => tick >= from && tick < to).map(({ subject, kind, from, to, blows = [] }) => ({ id: `${subject}|${kind}`, subject, kind, spaceId: 1, amount: 9 - blows.filter(at => tick >= at).length, since: BigInt(from), until: BigInt(to) }) as never),
        target: id => { const found = now.find(actor => actor.target && actor.id === String(id)); return found && { x: found.x, y: found.y }; }, points: id => id === BigInt(this.casts[0]!.id) ? this.points : undefined });
      stage.pushLights(lights);
    }
    if (this.more) { this.more.update(tick, view); this.more.pushLights(lights); }
    const dynamic = this.mode === 'dynamic', receive = (x: number, y: number, draw: () => void, face: 'flat' | 'south' = 'south'): void => { if (dynamic) this.world.drawReceiver(context, x, y, 0, face, draw); else draw(); };
    if (dynamic) {
      const sky = celestialLightingAtCalendar({ continuousDay: 30, clockHours: place.name === 'cave' ? 0 : 23, lunarProgress: .5, lunarIllumination: 1 });
      this.lightmap.prepare(TERRAIN, view.x, view.y, scale, canvas.width, canvas.height, sky.combined, lights, null, 'unified', true);
      this.world.begin(sky, [], [], this.lightmap, view.x, view.y, canvas.width, canvas.height, scale); this.world.compositeGround(context, scale);
    }
    const items: WorldDepthItem[] = [];
    place.pieces.forEach(([sx, sy, w, h, x, y, foot], index) => items.push({ footY: foot, tie: `piece:${index}`, draw: () => receive(x + w / 2, foot, () => { const smooth = scale < 2; context.imageSmoothingEnabled = smooth; const s = receiverFrameSource(context, { image: place.sheet as never, x: sx, y: sy, width: w * 2, height: h * 2 }); context.drawImage(s.image, s.x, s.y, s.width, s.height, Math.round((x - view.x) * scale), Math.round((y - view.y) * scale), w * scale, h * scale); context.imageSmoothingEnabled = false; }) }));
    now.forEach((actor, index) => items.push({ footY: actor.y, tie: `who:${index}`, draw: () => receive(actor.x, actor.y, () => {
      context.globalAlpha = actor.alpha?.(tick) ?? 1;
      if (actor.paint) actor.paint(context, actor, tick, camera);
      else {
        context.fillStyle = 'rgba(0,0,0,.34)'; const px = (x: number, y: number, w: number, h: number): void => context.fillRect(Math.round((x - view.x) * scale), Math.round((y - view.y) * scale), w * scale, h * scale); px(actor.x - 5, actor.y - FEET - 1, 10, 3); px(actor.x - 7, actor.y - FEET, 14, 1);
        // As the game draws a caster: the staff or wand comes to the hand, and they look where they cast.
        const stance = castStance(rows, actor.id, BigInt(Math.floor(tick)), labBook), held = actor.look?.wardrobe === undefined ? stance?.focus ?? actor.held ?? 'empty' : actor.held ?? 'empty';
        const drawn = drawOverworldAvatar(context, {} as OverworldArt, actor.x, actor.y, stance?.facing ?? actor.facing, actor.moving ?? false, Math.floor(tick / 2) % 6, view.x, view.y, scale, null, null, appearance(actor), held, 0, true, 'normal', stance);
        if (drawn) Object.assign(anchors.get(actor.id)!, drawn);
      }
      context.globalAlpha = 1;
    }) }));
    if (!this.old) stage.enqueue(items, context, view.x, view.y, scale, 9999, receive);
    this.more?.enqueue(items, context, view.x, view.y, scale, 9999, receive);
    items.sort((a, b) => Number(b.depthPhase === 'surface') - Number(a.depthPhase === 'surface') || a.footY - b.footY); for (const item of items) item.draw();
    if (this.old) lights.push(...this.old(context, rows, -1, anchors, camera));
    if (this.mode === 'basic') this.basic.composite(context, canvas.width, canvas.height, scale, view.x, view.y, place.ambient, lights);
    else if (this.mode === 'classic') {
      this.lightmap.prepare(TERRAIN, view.x, view.y, scale, canvas.width, canvas.height, place.ambient, lights, null, 'classic', false);
      this.lightmap.composite(context, view.x, view.y, scale);
    }
    if (this.old) this.old(context, rows, tick, anchors, camera);
    else stage.compose(context, view.x, view.y, scale, place.ambient, this.mode !== 'basic');
    this.more?.compose(context, view.x, view.y, scale, place.ambient, this.mode !== 'basic');
    removeCanvasDetail(context);
    return canvas;
  }
}
export function enlarge(source: Canvas, zoom: number): Canvas { const out = createCanvas(source.width * zoom, source.height * zoom), g = out.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(source, 0, 0, out.width, out.height); return out; }

/** A creature from the redrawn sheets: 32 x 32 native pixels a frame, feet on the anchor. */
export async function creature(art: string, name: string): Promise<(context: Context, x: number, y: number, frame: number, camera: { x: number; y: number; scale: number }, options?: { flip?: boolean; rise?: number }) => void> {
  const sheet = await loadImage(`${art}/out/creatures/${name}.hd2.png`);
  return (context, x, y, frame, camera, { flip = false, rise = 1 } = {}) => {
    const { scale } = camera, left = Math.round(x * scale) - Math.round(camera.x * scale) - 16 * scale, top = Math.round(y * scale) - Math.round(camera.y * scale) - 24 * scale, seen = Math.round(31 * rise * 2) / 2;
    context.save(); context.imageSmoothingEnabled = scale < 2; if (flip) { context.translate(left * 2 + 32 * scale, 0); context.scale(-1, 1); }
    // Below 1 it stands in the ground up to there.
    const s = receiverFrameSource(context, { image: sheet as never, x: frame * 64, y: 0, width: 64, height: Math.ceil(seen * 2) }); context.drawImage(s.image, s.x, s.y, s.width, s.height, left, top + (31 - seen) * scale, 32 * scale, seen * scale); context.restore();
  };
}
