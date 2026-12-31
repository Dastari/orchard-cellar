import { drawPixelText, measurePixelText } from '../../../pixel-ui.js';
import { UiElement } from '../../runtime/element.js';
import { uiFixed, type UiStyle } from '../../layout/box.js';
import { UI_GROUNDS, uiMixInk } from '../../skin/grounds.js';
import { paintLookField } from '../look-buttons.js';
import { paintUiSkin, uiElementGround } from '../art.js';
import { uiButton } from '../button.js';

export interface UiStudioDayHours { readonly from: number; readonly to: number; /** The hour of the break. */ readonly rest?: number }
const DAY = 24, FOOT = 12;
const INKS = { sleep: ['#26315c', '#3a4a80'], free: ['#3f6a3c', '#5a8c4c'], work: ['#a8641f', '#dc9a3a'], rest: ['#c9b083', '#fff0cd'] } as const;
/** What a person does over a day, as a strip from midnight to midnight: in bed, free, at work and on their break. The two ends of the
 * work and the break can be drawn along it; whole hours only. */
export function uiStudioDay(options: { readonly id?: string; readonly label: string; readonly hours: UiStudioDayHours; /** The first and last hour a person is up. */ readonly up: readonly [first: number, last: number]; readonly shortest?: number;
  /** Absent: it is only looked at. */ readonly onChange?: (hours: UiStudioDayHours) => void; readonly layout?: UiStyle }): UiElement {
  const { up: [first, last], shortest = 1, onChange } = options; let hours = options.hours, held: 'from' | 'to' | 'rest' | null = null;
  const hourAt = (element: UiElement, x: number) => Math.round((x - element.rect.x) / element.rect.width * DAY), clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
  const moved = (hour: number): UiStudioDayHours => {
    const { from, to, rest } = hours; if (held === 'rest') return { from, to, rest: clamp(hour, from + 1, to - 1) };
    const next = held === 'from' ? { from: clamp(hour, first, to - shortest), to } : { from, to: clamp(hour, from + shortest, last) };
    return rest === undefined ? next : { ...next, rest: clamp(rest, next.from + 1, next.to - 1) };
  };
  return new UiElement({ id: options.id, kind: 'studio-day', label: options.label, pointerMode: onChange ? 'capture' : 'passthrough', style: { width: 'grow', height: uiFixed(38), shrink: 0, ...options.layout },
    ...(onChange ? { onPointer(event, element) {
      if (event.type === 'down') { const x = (event.point.x - element.rect.x) / element.rect.width * DAY, ends = [['from', hours.from], ['to', hours.to], ...(hours.rest === undefined ? [] : [['rest', hours.rest + .25] as const])] as const;
        const near = ends.map(([name, hour]) => ({ name: name as 'from' | 'to' | 'rest', far: Math.abs(hour - x) })).sort((a, b) => a.far - b.far)[0]!; if (near.far > 1.5) return false; held = near.name; event.capture(); return true; }
      if (held === null) return false;
      if (event.type === 'move') { hours = moved(hourAt(element, event.point.x)); element.invalidate(); return true; }
      event.release(); held = null; if (event.type === 'up') { if (hours.from !== options.hours.from || hours.to !== options.hours.to || hours.rest !== options.hours.rest) onChange(hours); } else hours = options.hours;
      element.invalidate(); return true;
    } } : {}),
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, ground = uiElementGround(element) ?? UI_GROUNDS.paper, x = (hour: number) => Math.round((r.x + 2 + (r.width - 4) * hour / DAY) * 2) / 2, bar = { x: r.x, y: r.y, width: r.width, height: r.height - FOOT };
      if (ground === UI_GROUNDS.pane) paintLookField(context, bar); else paintUiSkin(context, art.skin.kit, 'card.sunk.glass', bar);
      const block = (from: number, to: number, [face, light]: readonly [string, string], raised = 0) => { if (to <= from) return; const left = x(from), width = x(to) - left, y = bar.y + 3 - raised, h = bar.height - 6 + raised; context.fillStyle = face; context.fillRect(left, y, width, h); context.fillStyle = light; context.fillRect(left, y, width, 2); };
      const { from, to, rest } = hours; block(0, first, INKS.sleep); block(last, DAY, INKS.sleep); block(first, from, INKS.free); block(to, last, INKS.free); block(from, to, INKS.work, 1);
      if (rest !== undefined) block(rest, rest + .5, INKS.rest, 1);
      const name = (words: string, a: number, b: number, ink: string) => { if (measurePixelText(words, 1, 'bold') > x(b) - x(a) - 4) return; drawPixelText(context, art.pixel, words, Math.round((x(a) + x(b) - measurePixelText(words, 1, 'bold')) / 2), Math.round(bar.y + bar.height / 2 - 4), { font: 'bold', color: ink }); };
      name('Asleep', 0, first, '#c4d0f4'); if (rest === undefined) name('At work', from, to, '#3a1c10'); else name('At work', ...(rest - from >= to - rest - .5 ? [from, rest] as const : [rest + .5, to] as const), '#3a1c10'); name('Free', to, last, '#e2f4d4');
      if (onChange) for (const hour of [from, to]) { context.fillStyle = '#1b1120'; context.fillRect(x(hour) - 2, bar.y, 4, bar.height); context.fillStyle = '#ffe9a8'; context.fillRect(x(hour) - 1, bar.y + 1, 2, bar.height - 2); }
      for (let hour = 0; hour <= DAY; hour += 3) { const words = String(hour), wide = measurePixelText(words), at = Math.max(r.x, Math.min(r.x + r.width - wide, x(hour) - wide / 2)); context.fillStyle = uiMixInk(ground.muted, ground.face, .4); context.fillRect(x(hour) - .25, r.y + r.height - FOOT, .5, 3); drawPixelText(context, art.pixel, words, Math.round(at), r.y + r.height - 8, { color: ground.muted }); }
    } });
}

/** A colour to press, in the three steps it is drawn with. */
export function uiStudioSwatch(options: { readonly id?: string; readonly label: string; readonly inks: readonly [dark: string, face: string, light: string]; readonly chosen?: boolean; readonly disabled?: boolean; readonly onPress?: () => void; readonly layout?: UiStyle }): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { width: uiFixed(16), height: uiFixed(16), shrink: 0, ...options.layout },
    face(element, { context, hovered, focused, pressed, disabled }) {
      const r = element.rect, [dark, face, light] = options.inks, chosen = element.props['selected'] === true, edge = chosen || focused ? '#ffd35a' : hovered ? '#fff0cd' : '#1b1120';
      context.save(); if (disabled) context.globalAlpha *= .45;
      context.fillStyle = edge; context.fillRect(r.x + 1, r.y + 1, r.width - 2, r.height - 2); context.fillStyle = '#1b1120'; context.fillRect(r.x + 2, r.y + 2, r.width - 4, r.height - 4);
      const inner = { x: r.x + 2.5, y: r.y + 2.5, width: r.width - 5, height: r.height - 5 }; context.fillStyle = face; context.fillRect(inner.x, inner.y, inner.width, inner.height);
      context.fillStyle = pressed ? dark : light; context.fillRect(inner.x, inner.y, inner.width, 2); context.fillStyle = pressed ? light : dark; context.fillRect(inner.x, inner.y + inner.height - 2.5, inner.width, 2.5); context.restore();
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}
