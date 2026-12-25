import { describe, expect, it } from 'vitest';
import { UiFieldMapView, uiFieldMapLabels, type UiFieldMapName } from './field-map.js';

const WIDTH = (text: string) => text.length * 9, FAR = { x: 1000, y: 1000 };
const LAND: readonly UiFieldMapName[] = [{ text: 'West', x: 16, y: 32, kind: 'region' }, { text: 'East', x: 48, y: 32, kind: 'region' }, { text: 'Camp', x: 40, y: 20, kind: 'place' }];
const words = (scale: number) => uiFieldMapLabels(LAND, scale, FAR, WIDTH).map(({ text }) => text);

describe('the names on the big map', () => {
  it('do not lie on each other, and places wait until one looks closer', () => {
    expect(words(.5)).toEqual(['West']); expect(words(1.5)).toEqual(['West', 'East']); expect(words(4)).toEqual(['West', 'East', 'Camp']);
  });
  it('step above or below the dot of the player', () => {
    const name = [{ text: 'West', x: 20, y: 20, kind: 'region' as const }], line = (player: { x: number; y: number }) => uiFieldMapLabels(name, 4, player, WIDTH)[0]!.y;
    expect(line(FAR)).toBe(80); expect(line({ x: 20, y: 20 })).toBe(95); expect(line({ x: 21, y: 21 })).toBe(69); expect(line({ x: 21, y: 19 })).toBe(91); expect(line({ x: 60, y: 20 })).toBe(80);
  });
});

describe('looking about on the big map', () => {
  it.each([[320, 568], [568, 320], [1280, 720]])('bounds panning and keeps the zoom focus at %i × %i', (w, h) => {
    const view = new UiFieldMapView(832, 832, 300, 300), before = view.scale(w, h);
    view.magnify(2, 50 / before, 0); expect((300 + 50 / before - view.x) * view.scale(w, h)).toBeCloseTo(50);
    view.move(-5000, 5000); expect([view.x, view.y]).toEqual([0, 832]);
    view.magnify(100); expect(view.zoom).toBe(64); view.magnify(.0001); expect(view.zoom).toBe(1);
  });
});
