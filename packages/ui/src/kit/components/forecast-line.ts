import type { UiRect } from '../../geometry.js';
import { drawOutlinedPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import type { UiPaintContext } from '../runtime/element.js';
import { UI_HUD_INK } from './hud-game.js';

/** Tomorrow's weather as `forecastForTomorrow` of the sim package gives it. */
export interface UiForecast {
  readonly sky: 'dry' | 'clouds' | 'rain';
  readonly rain: readonly [from: number, until: number] | null;
  readonly wind: number;
  readonly showers?: boolean;
  /** `winds` are the one of now and the next two; else those of tomorrow (06:00, 14:00, 22:00). */
  readonly windsFromNow?: boolean;
  readonly winds?: readonly [morning: number, afternoon: number, night: number];
}
const WINDS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], WIND_WORDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const SKY = { dry: 'Dry', clouds: 'Clouds', rain: 'Rain' } as const;

function forecastWinds(forecast: UiForecast): readonly number[] {
  const list = forecast.winds;
  if (!list) return [forecast.wind];
  return list.every(w => w === list[0]) ? [list[0]] : list;
}

/** In words, for the tooltip and for screen readers. */
export const forecastLabel = (forecast: UiForecast): string => {
  const { sky, rain } = forecast;
  const turns = forecastWinds(forecast);
  const windText = turns.length === 1
    ? `wind to the ${WIND_WORDS[turns[0]!]}`
    : `wind to the ${WIND_WORDS[turns[0]!]}, then ${WIND_WORDS[turns[1]!]}, then ${WIND_WORDS[turns[2]!]}`;
  const tomorrow = `Tomorrow: ${forecast.showers ? 'showers' : SKY[sky].toLowerCase()}${rain ? ` from ${rain[0]} to ${rain[1]}` : sky === 'rain' ? ' all day' : ''}`;
  return forecast.windsFromNow ? `${windText[0]!.toUpperCase()}${windText.slice(1)}. ${tomorrow}` : `${tomorrow}, ${windText}`;
};

/** Seven by seven pixels each, by the sky and by the way the wind blows: s sun, c cloud, d drop. */
const SIGNS = {
  dry: ['...s...', '.s...s.', '..sss..', 's.sss.s', '..sss..', '.s...s.', '...s...'],
  clouds: ['.......', '..cc...', '.cccc..', '.cccccc', 'ccccccc', '.ccccc.', '.......'],
  rain: ['..cc...', '.cccc..', 'ccccccc', '.ccccc.', 'd..d..d', '.......', '.d..d..'],
} as const;
const COLOURS: Readonly<Record<string, string>> = { s: '#ffd36a', c: '#d5dbe6', d: '#7cc4f0', a: UI_HUD_INK.cream };
const NORTH = ['...a...', '..aaa..', '.aaaaa.', 'a..a..a', '...a...', '...a...', '...a...'], NORTH_EAST = ['.aaaaaa', '...aaaa', '....aaa', '...aaaa', '..aa.aa', '.aa...a', 'aa.....'];
const turned = (rows: readonly string[]): string[] => rows.map((_, y) => rows.map((_row, x) => rows[rows.length - 1 - x]![y]!).join(''));
const ARROWS = [NORTH, NORTH_EAST];
while (ARROWS.length < 8) ARROWS.push(turned(ARROWS[ARROWS.length - 2]!));

export function paintForecastSign(context: CanvasRenderingContext2D, rows: readonly string[], left: number, top: number): void {
  const each = (paint: (x: number, y: number, pixel: string) => void) => rows.forEach((row, y) => { for (let x = 0; x < row.length; x += 1) if (row[x] !== '.') paint(left + x, top + y, row[x]!); });
  context.fillStyle = UI_HUD_INK.outline;
  each((x, y) => context.fillRect(x - 1, y - 1, 3, 3));
  each((x, y, pixel) => { context.fillStyle = COLOURS[pixel]!; context.fillRect(x, y, 1, 1); });
}

export interface ForecastPart { readonly words?: string; readonly sign?: readonly string[]; readonly ink?: string; /** From the left end of the line. */ readonly at: number }
/** `Tomorrow`, the sign of the sky, its word with the hours of rain, and an arrow the way the wind blows. Where the room
 * is narrow the first word goes, and then the hours. */
export function forecastParts(forecast: UiForecast, room: number, wide: (words: string) => number): { readonly width: number; readonly parts: readonly ForecastPart[] } {
  const { sky, rain } = forecast;
  const turns = forecastWinds(forecast);
  const line = (lead: boolean, hours: boolean, allWinds: boolean) => {
    const parts: ForecastPart[] = [], cream = UI_HUD_INK.cream; let x = 0;
    const put = (part: Omit<ForecastPart, 'at'>, width: number, gap: number) => { parts.push({ ...part, at: x }); x += width + gap; };
    const wind = (after: number) => { const shown = allWinds ? turns : [turns[0]!];
      shown.forEach((w, index) => { const way = WINDS[w]!; put({ sign: ARROWS[w]! }, 7, 2); put({ words: way, ink: cream }, wide(way), index < shown.length - 1 ? 4 : after); }); };
    // What blows now stands before the word that speaks of tomorrow.
    if (forecast.windsFromNow) wind(6);
    if (lead) put({ words: 'Tomorrow', ink: UI_HUD_INK.gold }, wide('Tomorrow'), 5);
    const word = hours && rain ? `${SKY[sky]} ${rain[0]}-${rain[1]}` : SKY[sky];
    put({ sign: SIGNS[sky] }, 7, 3); put({ words: word, ink: cream }, wide(word), forecast.windsFromNow ? 0 : 6);
    if (!forecast.windsFromNow) wind(0);
    return { width: x, parts };
  };
  return [line(true, true, true), line(false, true, true), line(false, false, true)].find(({ width }) => width <= room) ?? line(false, false, false);
}
export function paintForecast(context: CanvasRenderingContext2D, art: NonNullable<UiPaintContext['art']>, r: UiRect, forecast: UiForecast): void {
  for (const { words, sign, ink, at } of forecastParts(forecast, r.width - 2, text => measurePixelText(text, 1, art.pixel.font)).parts) {
    if (sign) paintForecastSign(context, sign, r.x + 1 + at, r.y + 2);
    if (words) drawOutlinedPixelText(context, art.pixel, fitPixelText(words, Math.max(0, r.width - 1 - at), 1, art.pixel.font), r.x + 1 + at, r.y + 2, { color: ink!, outlineColor: UI_HUD_INK.outline });
  }
}
