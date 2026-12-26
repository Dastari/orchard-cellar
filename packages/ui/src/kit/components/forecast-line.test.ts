import { expect, it } from 'vitest';
import { forecastLabel, forecastParts } from './forecast-line.js';
import { uiZoneHeader, uiZoneHeaderHeight } from './hud-chrome.js';

const rain = { sky: 'rain', rain: [9, 17], wind: 3 } as const;

it('says tomorrow in words', () => {
  expect(forecastLabel(rain)).toBe('Tomorrow: rain from 9 to 17, wind to the south-east');
  expect(forecastLabel({ sky: 'rain', rain: null, wind: 0 })).toBe('Tomorrow: rain all day, wind to the north');
  expect(forecastLabel({ sky: 'clouds', rain: null, wind: 7 })).toBe('Tomorrow: clouds, wind to the north-west');
});

it('tells of showers, and on a longer day of the wind that blows now and the next two', () => {
  const long = { sky: 'rain', rain: [9, 17], showers: true, wind: 1, winds: [1, 2, 3], windsFromNow: true } as const;
  expect(forecastLabel(long)).toBe('Wind to the north-east, then east, then south-east. Tomorrow: showers from 9 to 17');
  const words = forecastParts(long, 500, text => text.length * 6).parts.flatMap(({ words: said }) => said ?? []);
  expect(words).toEqual(['NE', 'E', 'SE', 'Tomorrow', 'Rain 9-17']);
  expect(forecastParts({ ...long, windsFromNow: false }, 500, text => text.length * 6).parts.flatMap(({ words: said }) => said ?? [])).toEqual(['Tomorrow', 'Rain 9-17', 'NE', 'E', 'SE']);
});

it('adds a line to the zone header only while a weather glass is in the room', () => {
  const model = { title: 'Home', watch: { time: '12:00', date: 'Autumn 5', moon: 'Full Moon' } };
  expect(uiZoneHeaderHeight({ ...model, forecast: rain }) - uiZoneHeaderHeight(model)).toBe(13);
  const header = uiZoneHeader(model), line = header.children.at(-1)!;
  expect(line.style.visible).toBe(false);
  header.updateZoneHeader({ ...model, forecast: rain });
  expect(line.style.visible).toBe(true);
  expect(line.label).toBe(forecastLabel(rain));
  header.updateZoneHeader({ ...model, forecast: rain, collapsed: true });
  expect(line.style.visible).toBe(false);
});
