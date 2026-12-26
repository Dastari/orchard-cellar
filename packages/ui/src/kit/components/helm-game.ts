import { drawOutlinedPixelText, measurePixelText } from '../../pixel-ui.js';
import type { UiRect } from '../../geometry.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed } from '../layout/box.js';
import { paintUiSkin } from './art.js';
import { paintUiHudPlaque, UI_HUD_INK } from './hud-game.js';
import { paintUiTouchDisc, paintUiTouchKnob, uiTouchDiscCentre, type UiTouchTone } from './touch-game.js';

/** What the helm of a ship shows. Headings are turns: 0 is north, a quarter is east. */
export interface UiHelmModel {
  readonly heading: number; readonly sail: 0 | 1 | 2; readonly windFrom: number; readonly steer: -1 | 0 | 1;
  readonly anchor: 'up' | 'dropping' | 'down' | 'raising'; readonly anchorRefused?: boolean; readonly words: string;
  /** Carries a compass (UI-D6). Without one the helm shows only what one sees from the deck. */ readonly compass: boolean;
}
type Art = Parameters<typeof paintUiTouchDisc>[1];
type Dot = readonly [number, number];

const WOOD = ['#1c0d18', '#38191f', '#58291f', '#7a3f2c', '#a05e3e', '#c98a5a', '#ecbc88'] as const;
const CLOTH = ['#34222c', '#957663', '#c4a582', '#e2cba4', '#f5e7c8', '#fffaea'] as const;
const IRON = ['#10111e', '#363a48', '#535968', '#7a8290', '#a9b0b6', '#dfe2de'] as const;
const INK = UI_HUD_INK.outline;
/** Fair, middling and foul wind. */
const WIND = [['#3e8948', '#8fdc6a'], ['#b86f50', '#feae34'], ['#a22633', '#f6757a']] as const;

/** A small drawing on the pack's fine grid, two dots to a pixel of the interface. */
class Sketch {
  private readonly dots = new Map<number, string>();
  /** The finished drawing as strips of one colour: x, y, length. */ private strips: (readonly [number, number, number, string])[] | null = null;
  /** `scale` enlarges what is drawn on it, not the dots. */
  constructor(readonly size: number, private readonly scale = 1) {}
  dot(x: number, y: number, colour: string): void { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.size && y < this.size) this.dots.set(y * this.size + x, colour); }
  has(x: number, y: number): boolean { return x >= 0 && x < this.size && this.dots.has(y * this.size + x); }
  shape(corners: readonly Dot[], colour: string): void {
    const points = corners.map(([x, y]) => [x * this.scale, y * this.scale] as const);
    for (let y = 0; y < this.size; y += 1) for (let x = 0; x < this.size; x += 1) {
      let inside = false;
      for (let at = 0, before = points.length - 1; at < points.length; before = at, at += 1) {
        const [ax, ay] = points[at]!, [bx, by] = points[before]!;
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
      }
      if (inside) this.dot(x, y, colour);
    }
  }
  line(from: Dot, to: Dot, colour: string, width = 1): void {
    const [ax, ay, bx, by] = [...from, ...to].map(value => value * this.scale) as [number, number, number, number], thick = Math.max(1, Math.round(width * this.scale));
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2)), half = (thick - 1) / 2;
    for (let step = 0; step <= steps; step += 1) for (let dy = -half; dy <= half; dy += 1) for (let dx = -half; dx <= half; dx += 1)
      this.dot(ax + (bx - ax) * step / steps + dx, ay + (by - ay) * step / steps + dy, colour);
  }
  outline(colour: string): this {
    const edge: number[] = [];
    for (let y = 0; y < this.size; y += 1) for (let x = 0; x < this.size; x += 1)
      if (!this.has(x, y) && (this.has(x - 1, y) || this.has(x + 1, y) || this.has(x, y - 1) || this.has(x, y + 1))) edge.push(y * this.size + x);
    for (const at of edge) this.dots.set(at, colour);
    return this;
  }
  put(other: Sketch): void { for (const [at, colour] of other.dots) this.dot(at % other.size, Math.floor(at / other.size), colour); }
  /** Draws it with its middle on (cx, cy). */
  paint(context: CanvasRenderingContext2D, cx: number, cy: number): void {
    const left = Math.round(cx * 2 - this.size / 2) / 2, top = Math.round(cy * 2 - this.size / 2) / 2;
    if (this.strips === null) {
      const strips: [number, number, number, string][] = [];
      for (let y = 0; y < this.size; y += 1) for (let x = 0; x < this.size; x += 1) {
        const colour = this.dots.get(y * this.size + x), last = strips.at(-1);
        if (colour === undefined) continue;
        if (last?.[1] === y && last[0] + last[2] === x && last[3] === colour) last[2] += 1; else strips.push([x, y, 1, colour]);
      }
      this.strips = strips;
    }
    for (const [x, y, length, colour] of this.strips) { context.fillStyle = colour; context.fillRect(left + x / 2, top + y / 2, length / 2, .5); }
  }
}
/** The helm is painted with every picture of the game, so what does not change between two of them is kept. */
const drawings = new Map<string, Sketch>();
function kept(name: string, draw: () => Sketch): Sketch {
  let drawing = drawings.get(name);
  if (drawing === undefined) { if (drawings.size >= 256) drawings.clear(); drawings.set(name, drawing = draw()); }
  return drawing;
}
/** Directions are drawn in steps of a 128th of a turn. */
const step = (turn: number): number => Math.round((turn - Math.floor(turn)) * 128) % 128 / 128;
const turned = (heading: number, middle: number) => (along: number, across: number): Dot => {
  const angle = heading * Math.PI * 2, sin = Math.sin(angle), cos = Math.cos(angle);
  return [middle + along * sin + across * cos, middle - along * cos + across * sin];
};

/** The ship from above, bow along its heading, with the sail it carries set to the side away from the wind. */
const shipFromAbove = (heading: number, sail: 0 | 1 | 2, windFrom: number, rudder: number): Sketch => {
  const bow = step(heading), wind = step(windFrom);
  return kept(`ship ${bow} ${sail} ${wind} ${rudder}`, () => drawShip(bow, sail, wind, rudder));
};
function drawShip(heading: number, sail: 0 | 1 | 2, windFrom: number, rudder: number): Sketch {
  const sketch = new Sketch(96, 1.5), at = turned(heading, 31.5);
  const hull = (grow: number) => [[24 + grow, 0], [17 + grow, 5 + grow], [6, 8 + grow], [-12, 7.5 + grow], [-19 - grow, 5 + grow], [-19 - grow, -5 - grow], [-12, -7.5 - grow], [6, -8 - grow], [17 + grow, -5 - grow]].map(([a, b]) => at(a!, b!));
  sketch.line(at(-19, 0), at(-25, rudder * 5), WOOD[3], 2);
  sketch.shape(hull(0), WOOD[4]); sketch.shape(hull(-2), WOOD[5]);
  sketch.line(at(-15, -4), at(-15, 4), WOOD[3]); sketch.line(at(14, -4), at(14, 4), WOOD[3]);
  sketch.outline(INK);
  // The boom swings away from the wind: nearly across the ship before it, close to the middle against it.
  const from = (windFrom - heading) * Math.PI * 2, side = Math.sin(from) >= 0 ? -1 : 1, open = .35 + .95 * (1 - Math.cos(from)) / 2;
  const reach = [0, 9, 15][sail]!, mast: Dot = [3, 0];
  const along = (t: number, belly: number): Dot => at(mast[0] - Math.cos(open) * t * reach + Math.sin(open) * belly * .6, side * (Math.sin(open) * t * reach) + side * Math.cos(open) * belly * .6);
  if (sail === 0) { sketch.line(at(4, 0), at(-12, 0), CLOTH[1], 3); sketch.line(at(3, 0), at(-11, 0), CLOTH[4]); }
  else {
    const curve = [-1, -.6, -.2, .2, .6, 1].map(t => along(t, 6 * (1 - t * t)));
    for (const [thick, colour] of [[5, INK], [3, CLOTH[4]]] as const) for (let index = 1; index < curve.length; index += 1) sketch.line(curve[index - 1]!, curve[index]!, colour, thick);
    for (let index = 1; index < curve.length; index += 1) sketch.line(curve[index - 1]!, curve[index]!, CLOTH[5]);
  }
  sketch.line(at(3, 0), at(3, 0), WOOD[1]);
  return sketch;
}
/** A mast with its sail: rolled up, half or full; or, for a thumb button, with an arrow for more or less of it. */
const sailSketch = (sail: 0 | 1 | 2, arrow: -1 | 0 | 1 = 0): Sketch => kept(`sail ${sail} ${arrow}`, () => drawSail(sail, arrow));
function drawSail(sail: 0 | 1 | 2, arrow: -1 | 0 | 1): Sketch {
  const sketch = new Sketch(44, 1.25);
  sketch.line([16, 3], [16, 32], WOOD[4], 2); sketch.line([5, 8], [28, 8], WOOD[5], 2);
  const foot = [12, 19, 28][sail]!;
  if (sail === 0) { sketch.line([6, 11], [27, 11], CLOTH[4], 3); for (const x of [10, 16, 22]) sketch.line([x, 10], [x, 13], CLOTH[1]); }
  else {
    sketch.shape([[6, 10], [28, 10], [30, (10 + foot) / 2], [28, foot + 1], [17, foot - 1], [6, foot + 1], [4, (10 + foot) / 2]], CLOTH[4]);
    sketch.shape([[14, 10], [20, 10], [21, foot - 1], [13, foot - 1]], '#4c946a');
    sketch.line([26, 11], [27, foot - 1], CLOTH[2], 2);
  }
  sketch.outline(INK);
  if (arrow) {
    const tip = arrow > 0 ? 17 : 31, base = arrow > 0 ? 24 : 24, mark = new Sketch(44, 1.25);
    mark.shape([[27, tip], [34.5, base], [19.5, base]], '#fff6e0'); mark.line([27, base], [27, arrow > 0 ? 30 : 18], '#fff6e0', 4); mark.outline(INK);
    sketch.put(mark);
  }
  return sketch;
}

const anchorSketch = (chain: number): Sketch => kept(`anchor ${chain}`, () => drawAnchor(chain));
function drawAnchor(chain: number): Sketch {
  const sketch = new Sketch(44, 1.2), top = 5 + chain;
  for (let y = 0; y < top; y += 3) sketch.line([17, y], [17, y + 1], IRON[3], 2);
  sketch.line([17, top + 5], [17, top + 22], IRON[4], 3);
  sketch.line([11, top + 7], [24, top + 7], IRON[4], 2);
  for (const [x, y] of [[15, 1], [16, 0], [17, 0], [18, 0], [19, 1], [19, 2], [19, 3], [18, 4], [17, 4], [16, 4], [15, 3], [15, 2]] as const) sketch.line([x, top + y], [x, top + y], IRON[4], 2);
  const arms: Dot[] = [[6, 14], [7, 18], [11, 21], [17, 23], [23, 21], [27, 18], [28, 14]].map(([x, y]) => [x!, top + y!]);
  for (let index = 1; index < arms.length; index += 1) sketch.line(arms[index - 1]!, arms[index]!, IRON[4], 3);
  sketch.shape([[3, top + 17], [6, top + 10], [11, top + 16]], IRON[5]); sketch.shape([[24, top + 16], [29, top + 10], [32, top + 17]], IRON[5]);
  sketch.line([17, top + 6], [17, top + 21], IRON[5]);
  return sketch.outline(INK);
}

function ring(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number, colour: string): void {
  context.fillStyle = colour;
  for (let y = -radius; y <= radius; y += .5) { const half = Math.floor(Math.sqrt(Math.max(0, (radius + .25) ** 2 - y * y)) * 2) / 2; context.fillRect(cx - half, cy + y, half * 2 + .5, .5); }
}
/** The compass: the ship in the middle, north up, and the wind as a pennant on the rim that blows inwards. */
export function paintUiHelmCompass(context: CanvasRenderingContext2D, art: Art, r: UiRect, model: UiHelmModel): void {
  const cx = Math.round(r.x + r.width / 2), cy = Math.round(r.y + r.height / 2), radius = Math.floor(Math.min(r.width, r.height) / 2) - 2;
  ring(context, cx, cy + 2, radius, 'rgba(24, 20, 37, 0.35)');
  for (const [inset, colour] of [[0, INK], [.5, WOOD[3]], [1, WOOD[6]], [2, WOOD[5]], [4, WOOD[3]], [4.5, INK], [5, '#e2cba4'], [6, CLOTH[4]]] as const) ring(context, cx, cy, radius - inset, colour);
  for (let mark = 0; mark < 16; mark += 1) {
    if (mark % 4 === 0) continue;
    const angle = mark * Math.PI / 8, long = mark % 2 === 0 ? 3 : 1.5;
    context.fillStyle = CLOTH[1];
    for (let step = 0; step < long; step += .5) context.fillRect(Math.round((cx + Math.sin(angle) * (radius - 7 - step)) * 2) / 2, Math.round((cy - Math.cos(angle) * (radius - 7 - step)) * 2) / 2, 1, 1);
  }
  const font = art.pixel.font;
  for (const [index, letter] of ['N', 'E', 'S', 'W'].entries()) {
    const angle = index * Math.PI / 2, x = cx + Math.sin(angle) * (radius - 11), y = cy - Math.cos(angle) * (radius - 11);
    drawOutlinedPixelText(context, art.pixel, letter, Math.round(x - measurePixelText(letter, 1, font) / 2), Math.round(y - 4), { color: index === 0 ? '#a63d3c' : '#634a48', outlineColor: CLOTH[4] });
  }
  shipFromAbove(model.heading, model.sail, model.windFrom, model.steer).paint(context, cx, cy);
  paintWind(context, cx, cy, radius * 2, model.windFrom, model.heading);
}
/** The wind as an arrowhead that blows inwards, `rim` dots from the middle. */
function paintWind(context: CanvasRenderingContext2D, cx: number, cy: number, rim: number, windFrom: number, heading: number): void {
  // Wind from the stern or the side is fair, from ahead it is foul.
  const against = Math.cos((windFrom - heading) * Math.PI * 2), quality = against > .85 ? 2 : against > .3 ? 1 : 0, from = step(windFrom);
  kept(`wind ${from} ${rim} ${quality}`, () => {
    const [shade, face] = WIND[quality]!, pennant = new Sketch(160), at = turned(from, 79.5);
    pennant.shape([at(rim - 20, 0), at(rim + 3, 12), at(rim - 2, 0), at(rim + 3, -12)], face);
    pennant.shape([at(rim - 20, 0), at(rim - 2, 0), at(rim + 3, -12)], shade);
    return pennant.outline(INK);
  }).paint(context, cx, cy);
}
/** Without a compass: the own deck from above, bow always ahead, and where the wind meets it. No north and no course. */
export function paintUiHelmDeck(context: CanvasRenderingContext2D, art: Art, r: UiRect, model: UiHelmModel): void {
  const size = 66, x = Math.round(r.x + (r.width - size) / 2), y = Math.round(r.y + (r.height - size) / 2), cx = x + size / 2, cy = y + size / 2, wind = model.windFrom - model.heading;
  paintUiSkin(context, art.skin.frame, 'thin', { x, y, width: size, height: size });
  context.fillStyle = WOOD[0]; context.fillRect(x + 3, y + 3, size - 6, size - 8);
  context.fillStyle = '#33232e'; context.fillRect(x + 4, y + 5, size - 8, size - 11);
  shipFromAbove(0, model.sail, wind, model.steer).paint(context, cx, cy - 1);
  paintWind(context, cx, cy - 1, 52, wind, 0);
}
const ANCHOR_CHAIN = { up: 0, raising: 2, dropping: 4, down: 5 } as const;

/** Letters are wider at some screen sizes. Sail and anchor have pictures of their own, so without room for the whole line the wind alone will do. */
export const uiHelmWords = (words: string, room: number, measure: (text: string) => number): string => measure(words) <= room ? words : words.replace(/^.*, w/u, 'W');
/** The helm on a screen with keys: sail, compass or deck, anchor, and one line of words above. */
export const uiHelmSize = (touch: boolean): { readonly width: number; readonly height: number } => ({ width: touch ? 120 : 140, height: 83 });
export function uiHelm(options: { readonly model: () => UiHelmModel | null; readonly touch?: boolean }): UiElement {
  const compass = 70, plaque = 32, gap = 3, { width, height } = uiHelmSize(options.touch === true);
  return new UiElement({ id: options.touch ? 'hud.helm.touch' : 'hud.helm', kind: 'hud-helm', label: 'Helm', style: { width: uiFixed(width), height: uiFixed(height), shrink: 0 },
    paint(element, { context, art }) {
      const model = options.model();
      if (!art || model === null) return;
      const r = element.rect, left = r.x + Math.floor((r.width - compass) / 2), top = r.y + 13;
      const measure = (text: string) => measurePixelText(text, 1, art.pixel.font), words = uiHelmWords(model.words, r.width, measure), wide = measure(words);
      drawOutlinedPixelText(context, art.pixel, words, r.x + Math.round((r.width - wide) / 2), r.y + 1, { color: UI_HUD_INK.cream, outlineColor: UI_HUD_INK.outline });
      if (!options.touch) {
        const y = top + Math.round((compass - 36) / 2), sail = { x: left - gap - plaque, y, width: plaque, height: 36 }, anchor = { x: left + compass + gap, y, width: plaque, height: 36 };
        paintUiHudPlaque(context, art, sail, {});
        sailSketch(model.sail).paint(context, sail.x + 18, sail.y + 17);
        paintUiHudPlaque(context, art, anchor, { lit: model.anchor === 'down', disabled: model.anchorRefused });
        context.save(); if (model.anchorRefused) context.globalAlpha *= .4;
        anchorSketch(ANCHOR_CHAIN[model.anchor]).paint(context, anchor.x + 17, anchor.y + 18); context.restore();
        const key = { color: UI_HUD_INK.cream, outlineColor: UI_HUD_INK.outline };
        drawOutlinedPixelText(context, art.pixel, 'W', sail.x + 3, sail.y + 3, key); drawOutlinedPixelText(context, art.pixel, 'S', sail.x + 3, sail.y + 23, key);
        drawOutlinedPixelText(context, art.pixel, 'R', anchor.x + 3, anchor.y + 3, key);
      }
      (model.compass ? paintUiHelmCompass : paintUiHelmDeck)(context, art, { x: left, y: top, width: compass, height: compass }, model);
    } });
}

/** The tiller under the left thumb: pulled to a side it turns the ship to that side, let go it springs back. `pull` paints one from outside. */
export function uiTouchTiller(options: { readonly pull?: () => number; readonly width?: number }): UiElement & { readonly pull: number; release(): void } {
  const wide = options.width ?? 104, height = 48, radius = 18;
  let pointer: number | undefined, pull = 0;
  const travel = (r: UiRect) => ({ a: r.x + radius + 1, b: r.x + r.width - radius - 2, cy: r.y + 24 });
  const element = new UiElement({ kind: 'touch-tiller', label: 'Tiller', style: { width: uiFixed(wide), height: uiFixed(height), shrink: 0 },
    onPointer(event, tiller) {
      if (event.type === 'down' && event.button === 0 && pointer === undefined) { pointer = event.pointerId; event.capture(); }
      if (pointer !== event.pointerId) return false;
      if (event.type === 'up' || event.type === 'cancel') { pointer = undefined; pull = 0; event.release(); }
      else { const { a, b } = travel(tiller.rect); pull = Math.max(-1, Math.min(1, (event.point.x - (a + b) / 2) / Math.max(1, (b - a) / 2))); }
      return true;
    },
    paint(tiller, { context }) {
      const r = tiller.rect, { a, b, cy } = travel(r);
      const pill = (inset: number, colour: string, drop = 0) => {
        context.fillStyle = colour;
        for (let y = -(radius - inset); y <= radius - inset; y += 1) { const half = Math.floor(Math.sqrt(Math.max(0, (radius - inset + .5) ** 2 - y * y))); context.fillRect(a - half, cy + y + drop, b - a + half * 2 + 1, 1); }
      };
      context.save(); context.globalAlpha *= .85;
      pill(0, 'rgba(24, 20, 37, 0.35)', 2); pill(0, INK); pill(1, '#ecbc88'); pill(2, '#a26a24'); pill(3, '#6b3d1c'); pill(4, '#1c0d18'); pill(5, '#1b1a2b'); pill(7, '#2e2d42', 1);
      context.restore();
      context.fillStyle = 'rgba(246, 202, 159, 0.9)';
      for (const [x, way] of [[r.x + 10, -1], [r.x + r.width - 11, 1]] as const) for (let at = 0; at < 5; at += 1) context.fillRect(x + way * (2 - at), cy - at, 1, at * 2 + 1);
      context.fillStyle = 'rgba(246, 202, 159, 0.35)'; context.fillRect(Math.round((a + b) / 2), cy - 10, 1, 21);
      paintUiTouchKnob(context, (a + b) / 2 + (options.pull?.() ?? pull) * ((b - a) / 2 - 1), cy + 1, 16);
    } });
  return Object.defineProperty(Object.assign(element, { release: () => { pointer = undefined; pull = 0; } }), 'pull', { get: () => pull }) as UiElement & { readonly pull: number; release(): void };
}
export type UiHelmThumb = 'more' | 'less' | 'anchor' | 'leave';
/** A thumb button of the helm: more sail, less sail, the anchor, or tying up. It acts when the finger comes down, and knows how long it stays. */
export function uiTouchHelmAction(options: { readonly label: string; readonly what: UiHelmThumb; readonly model: () => UiHelmModel | null; readonly size?: number; readonly onDown?: () => void }): UiElement & { readonly held: boolean; release(): void } {
  const size = options.size ?? 40, { what } = options, fingers = new Set<number>();
  const element = new UiElement({ kind: 'button', label: options.label, focusable: options.onDown === undefined, style: { width: uiFixed(size), height: uiFixed(size), shrink: 0 },
    onPointer(event) {
      if (event.type === 'down' && event.button === 0) { fingers.add(event.pointerId); event.capture(); options.onDown?.(); return true; }
      if (!fingers.has(event.pointerId)) return false;
      if (event.type === 'up' || event.type === 'cancel') { fingers.delete(event.pointerId); event.release(); }
      return true;
    },
    paint(button, { context, art }) {
      const model = options.model();
      if (!art || model === null) return;
      if (what === 'leave') { paintUiTouchDisc(context, art, button.rect, { tone: 'success', icon: 'touch.hand', key: options.label, pressed: fingers.size > 0 }); return; }
      const idle = what === 'more' ? model.sail === 2 : what === 'less' ? model.sail === 0 : Boolean(model.anchorRefused);
      const tone: UiTouchTone = what === 'anchor' ? 'info' : 'primary';
      context.save(); if (idle) context.globalAlpha *= .55;
      const sunk = fingers.size > 0 || (what === 'anchor' && model.anchor === 'down');
      paintUiTouchDisc(context, art, button.rect, { tone, pressed: sunk });
      const { x, y } = uiTouchDiscCentre(button.rect, sunk);
      (what === 'anchor' ? anchorSketch(0) : sailSketch(what === 'more' ? 2 : 1, what === 'more' ? 1 : -1)).paint(context, x + .5, y);
      context.restore();
    } });
  return Object.defineProperty(Object.assign(element, { release: () => fingers.clear() }), 'held', { get: () => fingers.size > 0 }) as UiElement & { readonly held: boolean; release(): void };
}
