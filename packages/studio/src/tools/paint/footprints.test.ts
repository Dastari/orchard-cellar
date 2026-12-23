import { OBJECT_BOUNDS, objectBounds, objectBoundsFaults, type FootBox, type ObjectBounds } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { drawnFootprint, drawnHeight, heightTops, thingWalkers, type ThingPicture } from '../map/thing-walk.js';
import { Footprints, faultWords, gripAt, openWay, pullBox } from './footprints.js';

const table = (kept: Record<string, string> = {}) => { const changed = vi.fn(), store = { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => { kept[key] = value; } }; return { kept, changed, marks: new Footprints(store, changed) }; };
const WELL = 'prop_cf_archery_target', whole = { left: false, top: false, right: false, bottom: false };

describe('footprints changed by hand', () => {
  it('starts with what the game has and keeps a change for the next visit', () => {
    const { marks, kept } = table(), before = marks.of(WELL); expect(before).toEqual(objectBounds(WELL)); marks.change(WELL, 'the foot line', { ...before, line: 3 });
    expect(marks.of(WELL).line).toBe(3); expect(marks.assets).toEqual([WELL]); expect(table(kept).marks.of(WELL).line).toBe(3); expect(objectBounds(WELL)).toEqual(before);
  });
  it('takes one pull as one step, names it, and brings back exactly what was there', () => {
    const { marks } = table(), before = marks.of(WELL); for (const line of [1, 2, 3]) marks.change(WELL, 'the foot line', { ...before, line }, 7); marks.change(WELL, 'the height', { ...marks.of(WELL), height: 9 });
    expect(marks.undoName).toBe('the height'); marks.undo(); expect(marks.of(WELL)).toEqual({ ...before, line: 3 }); marks.undo(); expect(marks.of(WELL)).toEqual(before); expect(marks.assets).toEqual([]); expect(marks.undoName).toBeNull();
    expect(marks.redoName).toBe('the foot line'); marks.redo(); marks.redo(); expect(marks.of(WELL).height).toBe(9);
  });
  it('forgets a change that ends where the game is', () => { const { marks } = table(), before = marks.of(WELL); marks.change(WELL, 'a', { ...before, line: 4 }); marks.change(WELL, 'b', { ...before }); expect(marks.assets).toEqual([]); });
  it('hands over lines the file of the game reads as they are', () => {
    const { marks } = table(), next: ObjectBounds = { line: 1, height: [30, 12], feet: [[-6, -12, 6, -1], [6, -9, 12, -1]], under: [[-6, -40, 6, -20]] }; marks.change(WELL, 'a', next);
    expect(marks.lines()).toBe(`    "${WELL}": { "line": 1, "height": [30, 12], "feet": [[-6, -12, 6, -1], [6, -9, 12, -1]], "under": [[-6, -40, 6, -20]] },`); expect(JSON.parse(`{${marks.lines().slice(0, -1)}}`)).toEqual({ [WELL]: next });
  });
  it('does not stumble over a draft nobody can read', () => { expect(table({ 'orchard:studio:footprints': '{oh' }).marks.assets).toEqual([]); expect(table({ 'orchard:studio:footprints': '{"a":{"line":1}}' }).marks.assets).toEqual([]); });
});

describe('pulling at a box', () => {
  const box: FootBox = [-10, -12, 10, -2];
  it('moves the side that is held, or all of it, and never turns a box inside out', () => {
    expect(pullBox(box, whole, 3, -2)).toEqual([-7, -14, 13, -4]); expect(pullBox(box, { ...whole, left: true }, 90, 5)).toEqual([9, -12, 10, -2]); expect(pullBox(box, { ...whole, bottom: true, right: true }, -90, -90)).toEqual([-10, -12, -9, -11]);
  });
  it('knows a corner from the middle, also in a small box', () => {
    expect(gripAt([box], -10, -12, 3)).toEqual({ index: 0, grip: { left: true, top: true, right: false, bottom: false } }); expect(gripAt([box], 0, -7, 3)).toEqual({ index: 0, grip: whole }); expect(gripAt([box], 30, 0, 3)).toBeNull();
    expect(gripAt([[-2, -4, 2, 0]], 0, -2, 9)).toEqual({ index: 0, grip: whole }); expect(gripAt([box, box], 0, -7, 3, 1)!.index).toBe(1);
  });
});

describe('what is wrong with a footprint', () => {
  it('says it in words and mends it', () => {
    const wrong: ObjectBounds[] = [{ line: 0, feet: [[-8, -3, 8, 0]] }, { line: 0, feet: [[-8, -30, 8, -20]] }, { line: 0, feet: [[-8, -12, -8, 0], [-8, -12, 8, 0]] }, { line: Number.NaN, feet: [[-8, -12, 8, 0]] }];
    for (const bounds of wrong) { const [fault] = objectBoundsFaults(bounds); expect(fault, JSON.stringify(bounds)).toBeDefined(); const { title, words, mend } = faultWords(fault!); expect(`${title} ${words}`).not.toMatch(/_|undefined|NaN/u); expect(objectBoundsFaults(mend!(bounds)).filter(({ kind }) => kind === fault!.kind), JSON.stringify(bounds)).toEqual([]); }
  });
  it('finds none in what the game has', () => { for (const [asset, bounds] of Object.entries(OBJECT_BOUNDS)) if (!bounds.flat) expect(objectBoundsFaults(bounds), asset).toEqual([]); });
});

describe('one thing on open ground', () => {
  it('lets people walk up to its footprint from every side, and no further because of its picture', () => {
    const [north, west, east, south] = thingWalkers({ feet: [[-20, -30, 20, 0]] }); // Their feet cover 12 to 6 above their own foot line, and 4 to each side.
    expect([north![1], south![1], west![0], east![0]]).toEqual([-24, 12, -24, 24]); expect(thingWalkers({ feet: [] })).toEqual([]);
  });
  it('measures the drawing: its height from the back edge of the footprint, and a first footprint for a thing without one', () => {
    const picture = { image: null as never, frame: { x: 0, y: 0, width: 10, height: 40 }, anchor: [5, 40] } as ThingPicture, alpha = new Uint8ClampedArray(1600); for (let y = 4; y < 38; y++) for (let x = 2; x < 8; x++) alpha[(y * 10 + x) * 4 + 3] = 255;
    expect(drawnHeight(picture, { line: 0, feet: [[-3, -10, 3, 0]] }, alpha)).toBe(26); expect(drawnFootprint(picture, alpha)).toEqual([-3, -10, 3, -2]); expect(drawnFootprint(picture, new Uint8ClampedArray(1600))).toBeNull();
    expect(heightTops({ line: 0, feet: [[-3, -10, 3, 0]] }, 26)).toEqual([-36]); expect(heightTops({ line: 0, feet: [[-3, -10, 0, 0], [0, -6, 3, 0]], height: [26, 8] }, 0)).toEqual([-36, -14]);
  });
  it('puts a part above people over the open way, and mends one that lies wrong', () => {
    const feet: ObjectBounds['feet'] = [[-22, -12, -18, -1], [2, -12, 6, -1]]; expect(openWay(feet)).toEqual([-18, 2]); expect(openWay([[-8, -10, 8, 0]])).toBeNull(); expect(openWay([[-8, -10, 0, 0], [6, -10, 8, 0]])).toBeNull();
    for (const [under, title] of [[[-16, -47, 16, -24], 'The way below is blocked'], [[-18, -47, 2, -5], 'It hangs too low'], [[-18, -20, -18, -30], 'A part above has no size']] as const) {
      const bounds: ObjectBounds = { line: 0, feet, under: [under] }, [fault] = objectBoundsFaults(bounds).map(faultWords); expect(fault?.title).toBe(title); expect(objectBoundsFaults(fault!.mend!(bounds))).toEqual([]);
    }
  });
});
