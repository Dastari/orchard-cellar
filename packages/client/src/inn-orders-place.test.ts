import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { uiRoundMapPlaces, uiRoundMapSize, type UiRoundMapModel } from '../../ui/src/kit/components/round-map.js';
import { belowTheWork, underTheMap } from './inn-orders.js';

// BUG-202: the panel hung at 28 % of the screen and hid the number of players on a screen of 1280 x 720.
it('keeps the work panel below the number of players under the round map', () => {
  const plain: UiRoundMapModel = { zone: 'The Quays', moon: true, online: 4, compass: false, fieldMap: false, tile: 1, zoomIn: false, zoomOut: false };
  const rich: UiRoundMapModel = { ...plain, warning: 'Hostile', watch: { time: '12:48', date: 'Summer 24' } };
  for (const model of [plain, rich]) for (const size of ['full', 'small'] as const) for (const uiScale of [1, 1.5, 2, 3]) {
    const box = uiRoundMapSize(size, model), map = { x: 640 - box.width - 8, y: 4, ...box }, people = uiRoundMapPlaces(size, map, model).people!;
    expect(parseFloat(underTheMap(map, uiScale)), `${size} at ${uiScale}`).toBeGreaterThanOrEqual((people.y + people.height) * uiScale);
  }
  const css = readFileSync(new URL('./inn-orders.css', import.meta.url), 'utf8');
  expect(css.slice(0, css.indexOf('}'))).toContain('top: var(--under-map');
});

it('hangs the quest list below the closed work panel, so that neither hides the other', () => {
  const map = { x: 500, y: 4, width: 126, height: 140 };
  for (const uiScale of [1, 1.5, 2, 3]) {
    const top = (map.y + belowTheWork(map, true, uiScale).height) * uiScale;
    expect(top, `at ${uiScale}`).toBeGreaterThanOrEqual(parseFloat(underTheMap(map, uiScale)) + 40);
    expect(belowTheWork(map, false, uiScale)).toBe(map);
  }
});
