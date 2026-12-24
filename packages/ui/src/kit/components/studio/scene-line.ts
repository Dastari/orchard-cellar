import { drawPixelText, fitPixelText, measurePixelText } from '../../../pixel-ui.js';
import { UiElement } from '../../runtime/element.js';
import { uiFixed, uiOffset, type UiStyle } from '../../layout/box.js';
import { UI_GROUNDS, uiMixInk } from '../../skin/grounds.js';
import { uiButton } from '../button.js';
import { paintStudioPicture, studioPicture, type UiStudioPictureSource } from './picture.js';

/** A scene from left to right: one column for each moment, one row for each person, thing and light. What somebody does in
 * a moment is a block as wide as the moment. Pull the edge of a moment to make it longer, press a free cell to fill it. */
export type UiStudioSceneTone = 'light' | 'thing' | 'door' | 'walk' | 'say' | 'ask' | 'sound' | 'screen' | 'words' | 'camera' | 'held';
export interface UiStudioSceneMoment {
  readonly id: string; readonly seconds: number;
  /** Room for the words of its fullest row, when its length gives less. */ readonly least?: number;
  /** From here a scene goes on after a break. */ readonly mark?: boolean;
  /** A question: the ways part after it. */ readonly ask?: boolean;
  /** Something is wrong here. */ readonly wrong?: boolean;
}
export interface UiStudioSceneRow { readonly id: string; readonly label: string; readonly picture?: UiStudioPictureSource; readonly chosen?: boolean; /** How many blocks can lie over each other in it. */ readonly lanes?: number }
export interface UiStudioSceneBlock { readonly id: string; readonly row: string; readonly moment: string; readonly label: string; readonly tone: UiStudioSceneTone; readonly chosen?: boolean; readonly wrong?: boolean;
  /** It lasts through this moment, and can be stretched. */ readonly to?: string; readonly lane?: number;
  /** It comes while its first moment lasts, and goes while its last one does. */ readonly comes?: boolean; readonly goes?: boolean }
/** Where the line was pulled to. The host keeps it. */
export interface UiStudioSceneView { x: number; y: number; /** The moment and the room it was last moved for. */ seen?: string }
export interface UiStudioSceneLineOptions {
  readonly id: string; readonly label: string; readonly rows: readonly UiStudioSceneRow[]; readonly moments: readonly UiStudioSceneMoment[]; readonly blocks: readonly UiStudioSceneBlock[]; readonly view: UiStudioSceneView;
  /** The moment that is open. */ readonly chosen?: string;
  /** Asked for every picture: the moment that plays and how far it has come, from 0 to 1. */ readonly playhead?: () => { readonly moment: string; readonly part: number } | null;
  /** The width of the names on the left. */ readonly names?: number;
  /** How much of the right end lies under something else. */ readonly covered?: number;
  readonly onRow?: (id: string) => void; readonly onMoment?: (id: string) => void; readonly onBlock?: (id: string) => void;
  /** A free place on the line was pressed. */ readonly onFree?: (row: string, moment: string) => void;
  /** The edge of a moment was pulled. Absent: it is only looked at. */ readonly onLength?: (moment: string, seconds: number) => void;
  /** An end of a block that lasts was pulled to another moment. */ readonly onStretch?: (block: string, end: 'from' | 'to', moment: string) => void;
  readonly layout?: UiStyle;
}

export const UI_STUDIO_SCENE_HEAD = 15, UI_STUDIO_SCENE_ROW = 15;
const SECOND = 17, SHORTEST = 40, LONGEST = 96, EDGE = 5, GROUND = '#271c27', SHADE = '#1d141e', LINE = '#3c2d38', SOFT = '#32252f';
const TONES: Readonly<Record<UiStudioSceneTone, readonly [face: string, light: string, foot: string, ink: string]>> = {
  light: ['#f0b83a', '#ffdf83', '#a8701c', '#38200c'], thing: ['#a879dc', '#cda8f2', '#6b4396', '#22102f'], door: ['#5fc7c0', '#a3ebe2', '#2d7f7f', '#0d2a2c'], walk: ['#69be57', '#a4e28c', '#357a36', '#102c12'],
  say: ['#5c9fe4', '#9dcbf8', '#2d62a0', '#0d2038'], ask: ['#f3e2b8', '#fffaea', '#a98a5a', '#3a2416'], sound: ['#d28a4c', '#efb883', '#8a4f24', '#331a0a'],
  screen: ['#8f93d6', '#c3c6f7', '#4c4f92', '#14153a'], words: ['#e9e4f4', '#ffffff', '#8d86a8', '#2a2440'], camera: ['#e88a94', '#ffc0c4', '#9a4450', '#3a1018'], held: ['#9aa39a', '#c9d1c6', '#566058', '#161c18'],
};

/** The part of a block in which it comes or goes, cut off in steps like the letters. */
function slope(context: CanvasRenderingContext2D, r: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, wide: number, comes: boolean, shade: string, rim: string): void {
  if (wide < 4) return; const steps = Math.max(1, Math.round(r.height)), part = wide / steps;
  for (let step = 0; step < steps; step += 1) { const long = wide - step * part, y = r.y + step * r.height / steps, x = comes ? r.x : r.x + r.width - long; context.fillStyle = GROUND; context.fillRect(x, y, long, r.height / steps); context.globalAlpha = .62; context.fillStyle = shade; context.fillRect(x, y, long, r.height / steps); context.globalAlpha = 1; context.fillStyle = rim; context.fillRect(comes ? r.x + long - part : r.x + r.width - long, y, part, Math.min(1, r.height / steps)); }
}

/** How wide a moment is drawn: by its length, but never too short for a word or too long for the page. */
export const studioSceneWidth = (seconds: number): number => Math.round(Math.max(SHORTEST, Math.min(LONGEST, seconds * SECOND)));
const secondsOf = (width: number): number => Math.max(.5, Math.round(width / SECOND * 2) / 2);
const told = (seconds: number): string => `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;

export function uiStudioSceneLine(options: UiStudioSceneLineOptions): UiElement {
  const { rows, moments, view, names = 84, covered = 0 } = options, head = UI_STUDIO_SCENE_HEAD, tall = UI_STUDIO_SCENE_ROW;
  let pulled: { readonly moment: string; readonly width: number } | null = null;
  const widthOf = ({ id, seconds, least = 0 }: UiStudioSceneMoment) => pulled?.moment === id ? pulled.width : Math.max(least, studioSceneWidth(seconds));
  const places = () => { let x = 0; return new Map(moments.map(moment => { const at = x, width = widthOf(moment); x += width; return [moment.id, { x: at, width }]; })); };
  const long = () => moments.reduce((sum, moment) => sum + widthOf(moment), 0);
  const rowAt = new Map<string, number>(); let lanes = 0; for (const { id, lanes: many = 1 } of rows) { rowAt.set(id, lanes); lanes += many; } const deep = lanes;
  const parts: { readonly element: UiElement; readonly set: (at: ReturnType<typeof places>) => void }[] = [];
  const put = (element: UiElement, set: (at: ReturnType<typeof places>) => { readonly x: number; readonly y: number; readonly width: number; readonly height: number }) => {
    parts.push({ element, set: at => { const r = set(at); element.setStyle({ inset: { left: uiOffset(r.x), top: uiOffset(r.y) }, width: uiFixed(r.width), height: uiFixed(r.height) }); } }); return element;
  };
  const place = () => { const at = places(); for (const { set } of parts) set(at); };
  const absolute = { position: 'absolute', padding: 0 } as const;

  const heads = moments.map((moment, index) => {
    const chosen = moment.id === options.chosen; let from: { readonly x: number; readonly width: number } | null = null;
    const pull = options.onLength ? { onMove(point: { readonly x: number }, active: boolean) {
      const r = button.rect; from ??= { x: point.x, width: point.x > r.x + r.width - EDGE * 2 ? r.width : 0 }; if (!active || from.width === 0) return;
      pulled = { moment: moment.id, width: Math.max(SHORTEST, Math.min(LONGEST, from.width + point.x - from.x)) }; place();
    }, onDrop() { const wide = pulled?.width; if (wide !== undefined && from?.width) options.onLength!(moment.id, secondsOf(wide)); }, onEnd() { from = null; pulled = null; place(); } } : undefined;
    const button: UiElement = uiButton({ id: `${options.id}.moment.${moment.id}`, label: `${index + 1}`, ariaLabel: `Moment ${index + 1}, ${told(moment.seconds)}${moment.mark ? ', it goes on from here after a break' : ''}`, onPress: () => options.onMoment?.(moment.id), ...(pull ? { drag: pull } : {}), layout: absolute,
      face(element, { context, art, hovered, focused }) {
        const r = element.rect, width = pulled?.moment === moment.id ? secondsOf(pulled.width) : moment.seconds;
        context.fillStyle = chosen ? '#7a4a2c' : hovered ? '#4a3540' : SHADE; context.fillRect(r.x, r.y, r.width - 1, r.height - 1); if (focused) { context.fillStyle = '#ffd35a'; context.fillRect(r.x, r.y + r.height - 2, r.width - 1, 1); }
        const time = told(width), ink = chosen ? '#fff0cd' : '#c9a98f'; drawPixelText(context, art.pixel, String(index + 1), r.x + 4, r.y + 3, { font: 'bold', color: chosen ? '#ffd35a' : '#f0d9b5' });
        if (measurePixelText(time) + 18 < r.width) drawPixelText(context, art.pixel, time, r.x + r.width - 5 - measurePixelText(time), r.y + 3, { color: ink });
        if (options.onLength) { context.fillStyle = hovered || chosen ? '#ffd35a' : '#6a4d50'; context.fillRect(r.x + r.width - 2, r.y + 3, 1, r.height - 7); }
        if (moment.wrong) { context.fillStyle = '#ea5560'; context.fillRect(r.x, r.y, r.width - 1, 1.5); }
      } });
    return put(button, at => { const { x, width } = at.get(moment.id)!; return { x: names + x + view.x, y: 0, width, height: head }; });
  });
  const drawn = new Map<string, { readonly end: 'from' | 'to'; readonly moment: string }>();
  const blocks = options.blocks.flatMap(block => {
    const index = rowAt.get(block.row); if (index === undefined || !moments.some(({ id }) => id === block.moment)) return []; const [face, light, foot, ink] = TONES[block.tone];
    const lasts = block.to !== undefined, lane = block.lane ?? 0, same = options.blocks.filter(({ row, moment, to, lane: other = 0 }) => row === block.row && moment === block.moment && other === lane && (to === undefined) === !lasts), share = same.indexOf(block);
    let from: { readonly end: 'from' | 'to' } | null = null, over: string | null = null;
    const stretch = lasts && options.onStretch ? { onMove(point: { readonly x: number }, active: boolean) {
      const r = button.rect; from ??= { end: point.x < r.x + r.width / 2 ? 'from' : 'to' }; if (!active) return;
      const line = button.parent, x = point.x - (line?.rect.x ?? 0) - names - view.x, at = [...places()].find(([, place]) => x >= place.x && x < place.x + place.width)?.[0]; if (at && at !== over) { over = at; drawn.set(block.id, { end: from.end, moment: at }); place(); }
    }, onDrop() { if (from && over) options.onStretch!(block.id, from.end, over); }, onEnd() { from = null; over = null; drawn.delete(block.id); place(); } } : undefined;
    const button: UiElement = uiButton({ id: `${options.id}.block.${block.id}`, label: block.label, onPress: () => options.onBlock?.(block.id), ...(stretch ? { drag: stretch } : {}), layout: absolute, face(element, { context, art, hovered, focused, pressed }) {
      const r = element.rect; if (block.chosen || focused) { context.fillStyle = '#fff3c4'; context.fillRect(r.x - 1, r.y - 1, r.width + 2, r.height + 2); }
      context.fillStyle = foot; context.fillRect(r.x, r.y, r.width, r.height); context.fillStyle = face; context.fillRect(r.x, r.y, r.width, r.height - 1.5); context.fillStyle = light; context.fillRect(r.x, r.y, r.width, hovered ? 2 : 1);
      if (lasts) { const at = places(), wide = (id: string) => Math.min(r.width / 2, (at.get(id)?.width ?? 0) - 2); if (block.comes) slope(context, r, wide(block.moment), true, face, light); if (block.goes) slope(context, r, wide(block.to!), false, face, light); if (hovered && options.onStretch) { context.fillStyle = ink; context.fillRect(r.x + 2, r.y + 3, 1, r.height - 6); context.fillRect(r.x + r.width - 3, r.y + 3, 1, r.height - 6); } }
      if (pressed) { context.fillStyle = 'rgba(20,8,16,.2)'; context.fillRect(r.x, r.y, r.width, r.height); }
      if (block.wrong) { context.fillStyle = '#ea2f40'; context.fillRect(r.x, r.y + r.height - 2, r.width, 2); }
      const font = measurePixelText(block.label, 1, 'bold') <= r.width - 5 ? 'bold' : 'body', words = fitPixelText(block.label, r.width - 5, 1, font); drawPixelText(context, art.pixel, words, Math.round(r.x + (r.width - measurePixelText(words, 1, font)) / 2), r.y + 2, { font, color: ink });
    } }); return [put(button, at => {
      const y = head + (index + lane) * tall + view.y + 1.5, height = tall - 3; if (lasts) { const pull = drawn.get(block.id), first = at.get(pull?.end === 'from' ? pull.moment : block.moment) ?? at.get(block.moment)!, last = at.get(pull?.end === 'to' ? pull.moment : block.to!) ?? first, x = Math.min(first.x, last.x); return { x: names + x + view.x + 1, y, width: Math.max(first.x + first.width, last.x + last.width) - x - 3, height }; }
      const { x, width } = at.get(block.moment)!, wide = (width - 3) / same.length; return { x: Math.round(names + x + view.x + 1 + share * wide), y, width: Math.max(8, Math.round(wide) - (share < same.length - 1 ? 1 : 0)), height };
    })];
  });
  const labels = rows.map(row => put(uiButton({ id: `${options.id}.row.${row.id}`, label: row.label, onPress: () => options.onRow?.(row.id), layout: absolute, face(element, { context, art, hovered, focused }) {
    const r = element.rect, picture = studioPicture(row.picture); context.fillStyle = row.chosen ? '#7a4a2c' : hovered ? '#4a3540' : SHADE; context.fillRect(r.x, r.y, r.width - 1, r.height - 1); if (focused) { context.fillStyle = '#ffd35a'; context.fillRect(r.x, r.y, 1.5, r.height - 1); }
    if (picture) paintStudioPicture(context, art, picture, { x: r.x + 3, y: r.y + 1, width: 13, height: 12 }, '#ffc83d', 'contain');
    drawPixelText(context, art.pixel, fitPixelText(row.label, r.width - 23, 1, row.chosen ? 'bold' : 'body'), r.x + 19, r.y + 3, { font: row.chosen ? 'bold' : 'body', color: row.chosen ? '#fff0cd' : '#ecd2ae' });
  } }), () => ({ x: 0, y: head + rowAt.get(row.id)! * tall + view.y, width: names, height: tall * (row.lanes ?? 1) })));

  const local = (element: UiElement, point: { readonly x: number; readonly y: number }) => ({ x: point.x - element.rect.x - names - view.x, y: point.y - element.rect.y - head - view.y });
  let held: { readonly x: number; readonly y: number; readonly view: { readonly x: number; readonly y: number }; went: boolean } | null = null;
  const move = (element: UiElement, x: number, y: number) => {
    const room = { x: element.rect.width - covered - names - 8 - long(), y: element.rect.height - head - deep * tall }, next = { x: Math.round(Math.max(Math.min(0, room.x), Math.min(0, x))), y: Math.round(Math.max(Math.min(0, room.y), Math.min(0, y))) };
    if (next.x === view.x && next.y === view.y) return; view.x = next.x; view.y = next.y; place(); element.invalidateRoot?.(false);
  };
  const element: UiElement = new UiElement({ id: options.id, kind: 'studio-scene-line', label: options.label, focusable: true, pointerMode: 'capture', props: { focusChrome: true, moments: moments.length },
    style: { width: 'grow', height: 'grow', display: 'stack', overflow: 'clip', ...options.layout }, children: [...blocks, ...heads, ...labels],
    onArrange(line) {
      const chosen = options.chosen ?? '', seen = [line.rect.width, line.rect.height, chosen, moments.length].join(); if (line.rect.width === 0 || view.seen === seen) return; view.seen = seen;
      const at = places().get(chosen), room = line.rect.width - covered - names - 8; let { x } = view; if (at) x = Math.min(-at.x + Math.max(0, room - at.width), Math.max(-at.x, x)); if (at && at.x + x + at.width > room) x = room - at.x - at.width; move(line, x, view.y);
    },
    onPointer(event, line) {
      if (event.type === 'down') { held = { x: event.point.x, y: event.point.y, view: { x: view.x, y: view.y }, went: false }; event.capture(); return true; }
      if (!held) return false;
      if (event.type === 'move') { if (!held.went && Math.hypot(event.point.x - held.x, event.point.y - held.y) < 3) return true; held.went = true; move(line, held.view.x + event.point.x - held.x, held.view.y + event.point.y - held.y); return true; }
      const { went } = held; held = null; event.release(); if (event.type !== 'up' || went) return true;
      const point = local(line, event.point), down = Math.floor(point.y / tall), row = rows.find(({ id, lanes: many = 1 }) => down >= rowAt.get(id)! && down < rowAt.get(id)! + many), moment = [...places()].find(([, { x, width }]) => point.x >= x && point.x < x + width)?.[0]; if (row && moment) options.onFree?.(row.id, moment); return true;
    },
    onWheel(event, line) { const side = event.deltaX !== 0 ? event.deltaX : deep * tall + head > line.rect.height ? 0 : event.deltaY; move(line, view.x - side, view.y - (side === event.deltaY ? 0 : event.deltaY)); return true; },
    onKey(event, line) { const by = { ArrowLeft: [30, 0], ArrowRight: [-30, 0], ArrowUp: [0, tall], ArrowDown: [0, -tall] }[event.key]; if (!by) return false; move(line, view.x + by[0]!, view.y + by[1]!); return true; },
    paint(line, { context }) {
      const r = line.rect, at = places(); context.fillStyle = GROUND; context.fillRect(r.x, r.y, r.width, r.height); context.save(); context.beginPath(); context.rect(r.x + names, r.y, r.width - names, r.height); context.clip();
      rows.forEach((row, index) => { const y = r.y + head + rowAt.get(row.id)! * tall + view.y; if (row.chosen || index % 2) { context.fillStyle = row.chosen ? '#3d2a35' : SOFT; context.fillRect(r.x + names, y, r.width, tall * (row.lanes ?? 1)); } });
      for (const moment of moments) { const { x, width } = at.get(moment.id)!, left = r.x + names + x + view.x; if (moment.id === options.chosen) { context.fillStyle = 'rgba(255,211,90,.1)'; context.fillRect(left, r.y, width - 1, r.height); } context.fillStyle = LINE; context.fillRect(left + width - 1, r.y + head, 1, r.height); }
      context.restore();
    },
    paintOverlay(line, { context, art }) {
      if (!art) return; const r = line.rect, at = places(), foot = Math.min(r.y + r.height, r.y + head + deep * tall + 3); context.save(); context.beginPath(); context.rect(r.x + names, r.y, r.width - names, r.height); context.clip();
      for (const moment of moments) if (moment.mark) { const x = r.x + names + at.get(moment.id)!.x + view.x; context.fillStyle = '#74d860'; for (let y = r.y + head; y < foot; y += 4) context.fillRect(x - 1, y, 1, 2); context.fillRect(x - 1, r.y + 1, 1, head - 2); context.fillRect(x, r.y + 1, 4, 1.5); }
      const now = options.playhead?.(), here = now && at.get(now.moment); if (here) { const x = Math.round((r.x + names + here.x + view.x + (here.width - 1) * now.part) * 2) / 2; context.fillStyle = '#ff6a5c'; context.fillRect(x - .5, r.y + 2, 1.5, foot - r.y - 2); context.fillRect(x - 3, r.y, 6.5, 2); context.fillRect(x - 2, r.y + 2, 4.5, 1.5); }
      context.restore(); context.fillStyle = uiMixInk(UI_GROUNDS.smoked.face, '#000000', .4); context.fillRect(r.x + names - 1, r.y, 1, r.height); context.fillStyle = SHADE; context.fillRect(r.x, r.y, names - 1, head - 1);
    } });
  place(); return element;
}
