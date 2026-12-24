import { describe, expect, it } from 'vitest';
import { calmSceneScreen, sceneEase, sceneScreenPoint, type SceneScreen } from './scene-screen.js';

const all: SceneScreen = { cover: { way: 'iris', colour: 'black', level: .4, at: { x: 5, y: 6 }, leaves: true }, tone: { kind: 'cold', level: 1 }, edges: 1, blur: .3, bars: 1, flash: .6, shake: { level: 1, time: .3 }, near: { times: 1.5, at: { x: 100, y: 50 } } };
describe('the picture of a scene', () => {
  it('is calm for whoever wants less movement: nothing trembles, comes nearer, closes or flashes', () => {
    expect(calmSceneScreen(all)).toEqual({ cover: { way: 'fade', colour: 'black', level: .4 }, tone: { kind: 'cold', level: 1 }, edges: 1, blur: .3, bars: 1 }); expect(calmSceneScreen({})).toEqual({}); expect(all.shake).toBeDefined();
  });
  it('keeps what it looks at in its place, and never shows what lies beyond its rim', () => {
    expect(sceneScreenPoint({ near: all.near! }, 200, 100, 2, { x: 100, y: 50 })).toEqual({ x: 100, y: 50 }); expect(sceneScreenPoint({}, 200, 100, 2, { x: 7, y: 8 })).toEqual({ x: 7, y: 8 });
    for (let time = 0; time < 3; time += .05) { const state: SceneScreen = { shake: { level: 1, time } }, first = sceneScreenPoint(state, 200, 100, 2, { x: 0, y: 0 }), last = sceneScreenPoint(state, 200, 100, 2, { x: 200, y: 100 }); expect(first.x).toBeLessThanOrEqual(0); expect(first.y).toBeLessThanOrEqual(0); expect(last.x).toBeGreaterThanOrEqual(200); expect(last.y).toBeGreaterThanOrEqual(100); }
  });
  it('begins and ends slowly', () => { expect([-1, 0, .5, 1, 2].map(sceneEase)).toEqual([0, 0, .5, 1, 1]); });
});
