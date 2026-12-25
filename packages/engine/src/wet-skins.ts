/** Rain darkens stone and wood by one step (Art Bible). Roofs, bridges and jetties are pictures of their own, so each gets a see-through dark copy of
 * itself that is drawn right after it, in the same place; where a house opens round the player its wet opens with it. */
import type { AtlasFrame, LoadedAsset } from '@orchard/ui';
import { HOUSE_ROOFS } from './house-roofs.js';
import { isLoadingArt } from './lazy-art.js';
import { MARK_MS, RAIN_LEVELS, type RainFall } from './rain-fall.js';
import { ROOF_FOR_LANDING, WET_ROOF_COLOUR, weatherHash as hash } from './weather-paint.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { wetStrength, type WeatherPainter } from './wet-land.js';
import { copyArt, denseSource, worldDetailScale } from './world-detail.js';
import type { RainLook } from '@orchard/sim/rain-look';

/** `house`: a house in one picture; `roof`: a tile of a roof; `floor`: planks and stones that somebody can walk on. */
export type WetKind = 'house' | 'roof' | 'floor';
const ROOF_TILE = /_(?:roof|slates)_/u;
const FLOOR = /^(?:prop_bridge_deck_|prop_bridge_(?:stone|oak)|prop_cinder_harbour_(?:floor|jetty)|prop_cinder_gate_deck|prop_isle_planks|prop_willow_planks|tile_village_quay_|prop_star_tower_(?:road|steps|terrace|yard))/u;
const kinds = new Map<string, WetKind | null>();
/** What of a picture gets wet, by its name. */
export function wetKindOf(assetName: string): WetKind | null {
  let kind = kinds.get(assetName);
  if (kind === undefined) { kind = HOUSE_ROOFS[assetName] !== undefined ? 'house' : ROOF_TILE.test(assetName) ? 'roof' : FLOOR.test(assetName) ? 'floor' : null; kinds.set(assetName, kind); }
  return kind;
}
interface Skin { image: CanvasImageSource | null; close: () => void; landing: readonly number[]; density: number; since: number; seen: number; /** Made while the finer drawing was still on its way. */ readonly coarse: boolean }
const FADE_MS = 500, KEEP_MS = 30_000, AGAIN_MS = 2_000, NEW_IN_FRAME = 3;
/** Drops on a roof show better than on the ground. */
const ON_ROOF = 1.7 / (640 * 360);

const wearing = new WeakMap<CanvasRenderingContext2D, WetSkins | null>();
/** What draws the wet of things on this canvas: the game sets it each frame. Studio and all other pictures have none and stay dry. */
export function setWetSkins(context: CanvasRenderingContext2D, skins: WetSkins | null): void { wearing.set(context, skins); }
export function wetSkinsOf(context: CanvasRenderingContext2D): WetSkins | null { return wearing.get(context) ?? null; }

export class WetSkins {
  private readonly skins = new Map<LoadedAsset, Map<string, Skin>>();
  private strength = 0; private drops = 0; private nowMs = 0; private made = 0; private round = 0;
  constructor(private readonly painter: WeatherPainter, private readonly rain: RainFall, private readonly createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')) {}

  /** Whether anything is wet or rained on in this frame. */
  get active(): boolean { return this.strength > .004 || this.drops > 0; }
  get count(): number { let sum = 0; for (const frames of this.skins.values()) sum += frames.size; return sum; }
  /** Once a frame. Null where no rain falls: everything is given back. */
  begin(look: RainLook | null, day: number, nowMs: number): void {
    this.nowMs = nowMs; this.made = 0;
    this.strength = look === null ? 0 : wetStrength({ wet: look.wet, day });
    const low = Math.min(1, Math.floor(look?.force ?? 0)), part = (look?.force ?? 0) - low;
    this.drops = look === null ? 0 : (RAIN_LEVELS[low]!.land * (1 - part) + RAIN_LEVELS[low + 1]!.land * part) * look.amount * ON_ROOF;
    if (look === null || look.wet <= 0 && look.amount <= 0) { if (this.skins.size > 0) this.drop(() => true); return; }
    if ((this.round += 1) % 256 === 0) this.drop(skin => nowMs - skin.seen > KEEP_MS);
  }
  private drop(which: (skin: Skin) => boolean): void {
    for (const [asset, frames] of this.skins) { for (const [key, skin] of frames) if (which(skin)) { skin.close(); frames.delete(key); } if (frames.size === 0) this.skins.delete(asset); }
  }

  /** Right after the picture itself, with the same place on the canvas. `place`: any number that tells this thing from its neighbours. */
  draw(context: CanvasRenderingContext2D, asset: LoadedAsset, frame: AtlasFrame, x: number, y: number, scale: number, place: number): void {
    if (this.strength <= .004 && this.drops <= 0) return;
    const kind = wetKindOf(asset.name);
    if (kind === null) return;
    const skin = this.skin(context, asset, frame, kind);
    if (skin === null || skin.image === null) return;
    skin.seen = this.nowMs;
    const strength = this.strength * Math.min(1, (this.nowMs - skin.since) / FADE_MS);
    if (strength > .004) {
      const before = context.globalAlpha; context.globalAlpha = before * strength;
      context.drawImage(skin.image, 0, 0, frame.width * skin.density, frame.height * skin.density, x, y, frame.width * scale, frame.height * scale);
      context.globalAlpha = before;
    }
    if (kind === 'floor' || this.drops <= 0) return;
    if (kind === 'house') {
      const count = skin.landing.length / 2 * ROOF_FOR_LANDING * this.drops;
      for (let n = 0; n < count; n += 1) this.land(context, x, y, scale, place, n, cycle => { const at = Math.floor(hash(n + place, cycle, 21) * skin.landing.length / 2) * 2; return [skin.landing[at]!, skin.landing[at + 1]!]; });
    // A tile of a roof shows a row of sixteen by about sixteen pixels; the next row lies over the rest.
    } else if (hash(place, 3, 22) < 256 * this.drops) this.land(context, x, y, scale, place, 0, cycle => [frame.width / 2 + (hash(place, cycle, 23) - .5) * 12, frame.height / 2 + (hash(place, cycle, 24) - .5) * 10]);
  }
  private land(context: CanvasRenderingContext2D, x: number, y: number, scale: number, place: number, n: number, at: (cycle: number) => readonly [number, number]): void {
    const time = this.nowMs / MARK_MS.roof + hash(place, n, 25), cycle = Math.floor(time), [left, top] = at(cycle);
    this.rain.drawOnRoof(context, time - cycle, x + left * scale, y + top * scale, scale);
  }

  private skin(context: CanvasRenderingContext2D, asset: LoadedAsset, frame: AtlasFrame, kind: WetKind): Skin | null {
    let frames = this.skins.get(asset);
    const key = `${frame.x},${frame.y}`, known = frames?.get(key);
    if (known !== undefined && !(known.coarse && this.nowMs - known.since > AGAIN_MS && this.made < NEW_IN_FRAME)) return known;
    known?.close();
    // A few new ones in a frame; the others follow in the next.
    if (this.made >= NEW_IN_FRAME || isLoadingArt(asset)) return null;
    this.made += 1;
    const canvas = this.createCanvas(), art = denseSource(context, asset.image, frame.y, frame.height), density = art?.density ?? 1;
    canvas.width = frame.width * density; canvas.height = frame.height * density;
    const paint = canvas.getContext('2d');
    if (paint === null) return null;
    paint.imageSmoothingEnabled = false;
    copyArt(paint, { image: asset.image, x: frame.x, y: frame.y }, art, frame.width, frame.height, 0, 0, density);
    const skin: Skin = { image: null, close: () => {}, landing: [], density, since: known?.since === undefined ? this.nowMs : this.nowMs - FADE_MS, seen: this.nowMs, coarse: art === null && worldDetailScale(context) > 1 };
    if (frames === undefined) this.skins.set(asset, frames = new Map());
    frames.set(key, skin);
    if (kind === 'house') void this.painter.roof(canvas, { density, ...HOUSE_ROOFS[asset.name]! }).then(made => {
      if (made === null) return;
      if (this.skins.get(asset)?.get(key) !== skin) { made.close(); return; }
      skin.image = made.image; skin.close = made.close; skin.landing = made.landing; skin.since = this.nowMs;
    }, () => {});
    else {
      const [r, g, b, a] = WET_ROOF_COLOUR;
      // First to nothing but the shape, then the colour: a half see-through shadow stays as it is.
      paint.globalCompositeOperation = 'source-in'; paint.fillStyle = `rgba(${r},${g},${b},${a / 255})`; paint.fillRect(0, 0, canvas.width, canvas.height);
      markCanvasRevision(canvas); skin.image = canvas; skin.close = () => { canvas.width = canvas.height = 0; };
    }
    return skin;
  }
}
