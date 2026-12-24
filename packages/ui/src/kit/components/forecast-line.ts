import type { UiRect } from '../../geometry.js';
import { drawOutlinedPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import type { UiPaintContext } from '../runtime/element.js';
import { UI_HUD_INK } from './hud-game.js';

/** Tomorrow's weather as `forecastForTomorrow` of the sim package gives it. */
export interface UiForecast {
  readonly sky: 'dry' | 'clouds' | 'rain';
  readonly rain: readonly [from: number, until: number] | null;
  readonly wind: number;
}
const WINDS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], WIND_WORDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const SKY = { dry: 'Dry', clouds: 'Clouds', rain: 'Rain' } as const;

/** In words, for the tooltip and for screen readers. */
export const forecastLabel = ({ sky, rain, wind }: UiForecast): string =>
  `Tomorrow: ${SKY[sky].toLowerCase()}${rain ? ` from ${rain[0]} to ${rain[1]}` : sky === 'rain' ? ' all day' : ''}, wind to the ${WIND_WORDS[wind]}`;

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

function paintSign(context: CanvasRenderingContext2D, rows: readonly string[], left: number, top: number): void {
  const each = (paint: (x: number, y: number, pixel: string) => void) => rows.forEach((row, y) => { for (let x = 0; x < row.length; x += 1) if (row[x] !== '.') paint(left + x, top + y, row[x]!); });
  context.fillStyle = UI_HUD_INK.outline;
  each((x, y) => context.fillRect(x - 1, y - 1, 3, 3));
  each((x, y, pixel) => { context.fillStyle = COLOURS[pixel]!; context.fillRect(x, y, 1, 1); });
}

/** `Tomorrow`, the sign of the sky, its word with the hours of rain, and an arrow the way the wind blows. In a narrow
 * header the first word goes, and then the hours. */
export function paintForecast(context: CanvasRenderingContext2D, art: NonNullable<UiPaintContext['art']>, r: UiRect, forecast: UiForecast): void {
  const word = SKY[forecast.sky], hours = forecast.rain ? `${word} ${forecast.rain[0]}-${forecast.rain[1]}` : word, wind = WINDS[forecast.wind]!;
  const width = (text: string) => measurePixelText(text, 1, art.pixel.font), signs = 11 + 5 + 10 + width(wind) + 2;
  const lead = width('Tomorrow') + 5, long = lead + width(hours) + signs <= r.width, sky = long || width(hours) + signs <= r.width ? hours : word;
  let x = r.x + 1;
  const write = (text: string, color: string) => {
    drawOutlinedPixelText(context, art.pixel, fitPixelText(text, Math.max(0, r.x + r.width - x), 1, art.pixel.font), x, r.y + 2, { color, outlineColor: UI_HUD_INK.outline });
    x += width(text);
  };
  if (long) { write('Tomorrow', UI_HUD_INK.gold); x += 5; }
  paintSign(context, SIGNS[forecast.sky], x, r.y + 2); x += 10;
  write(sky, UI_HUD_INK.cream); x += 6;
  paintSign(context, ARROWS[forecast.wind]!, x, r.y + 2); x += 10;
  write(wind, UI_HUD_INK.cream);
}
