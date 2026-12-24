import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, type Direction, type Machine, type Site, type Tile, type Works } from '@orchard/sim/automation';
import type { LoadedAsset } from '@orchard/ui';
import { workshopWire } from './industry.js';
import { labelledMachine } from './workshop-labels.js';
import { WORKSHOP_MENU, workshopMenu } from './workshop-panel.js';
import { drawWorkshopGround, workshopDepthItems, type WorkshopScene } from './workshop-render.js';
import { ropeOf, ropePicture } from './workshop-rope.js';
import { Workshop, placement, type WorkshopSnapshot } from './workshop.js';

const machines = bootstrapMachineCatalogue();
const tile = (tileX: number, tileY: number): Tile => ({ spaceId: 1, tileX, tileY });
/** A river three tiles wide at x 5 to 7, a pond of five tiles below it, and a ford at 6, 9. */
const terrain = ({ tileX, tileY }: Tile) => (tileY === 9 && tileX === 6 ? 'shallows' : tileX >= 5 && tileX <= (tileY > 11 ? 9 : 7) ? 'water' : 'floor') as ReturnType<Site['terrain']>;
const site: Site = { machines, actor: 'a', automated: true, loaded: () => true, reachable: () => true, terrain, claim: () => ({ type: 'plot', id: 'a', owner: 'a' }) };
function open(part: string, available?: WorkshopSnapshot['available'], over: Partial<Site> = {}) {
  const state = { works: createWorks('a') as Works, site: { ...site, ...over }, ...(available ? { available } : {}) }, send = vi.fn();
  const ui = new Workshop(() => state, send);
  ui.choose(part);
  return { ui, send, state };
}
const words = (ui: Workshop) => {
  const line = workshopMenu(ui, { title: 'Workshop', art: undefined, cliffs: true }).head.find((row) => row.kind === 'text');
  return line?.kind === 'text' ? line.text : '';
};
const built = (kind: string, from: readonly [number, number], end: readonly [number, number], direction: Direction = 'east', state: Machine['state'] = 'working'): Machine =>
  ({ ...emptyMachine({ ...tile(...from), kind, direction, end, id: from[0] * 100 + from[1] }), state });

describe('placing something with two feet', () => {
  it('takes two clicks, says what comes next, and tells the world both ends', () => {
    const { ui, send, state } = open('rope_drive');
    expect(words(ui)).toContain('Choose where the first wheel stands');
    expect(ui.press(tile(2, 2))).toBe(true);
    expect(ui.release(tile(2, 2))).toBe(false);
    expect([ui.halfway, send.mock.calls.length]).toEqual([true, 0]);
    expect(words(ui)).toContain('Now choose where the other wheel stands, up to 24 tiles');
    // Over the river at an angle: the length counts, and the ropes are paid by it.
    expect(ui.hover(tile(12, 5))).toMatchObject({ error: null, plan: { direction: 'east', end: [12, 5] }, tiles: [tile(2, 2), tile(12, 5)] });
    expect(ui.ghost?.cost).toContainEqual({ kind: 'rope', count: 3 });
    expect(words(ui)).toContain('11 of 24 tiles');
    expect(ui.press(tile(12, 5))).toBe(true);
    const [command, revision] = send.mock.calls[0]!;
    expect(JSON.parse(workshopWire(command, revision))).toEqual({ revision: state.works.revision, op: 'place', kind: 'rope_drive', direction: 'east', tileX: 2, tileY: 2, endX: 12, endY: 5 });
    expect([ui.halfway, ui.release(tile(12, 5)), send.mock.calls.length]).toEqual([false, false, 1]);
  });
  it('also takes one pull from end to end, and leaves a refused one at its first foot', () => {
    const { ui, send } = open('rope_drive');
    ui.press(tile(2, 2));
    expect(ui.dragging).toBe(true);
    expect(ui.release(tile(3, 3))).toBe(false);
    expect([ui.ghost?.error, ui.halfway, ui.dragging]).toEqual(['too_close', true, false]);
    expect(ui.press(tile(40, 2))).toBe(false);
    expect(words(ui)).toContain('too far apart');
    expect(ui.press(tile(2, 9))).toBe(true);
    ui.press(tile(12, 2));
    expect(ui.release(tile(20, 8))).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['the water', tile(6, 4)], ['the other bank', tile(8, 4)], ['far behind it, a little aside', tile(11, 5)],
  ])('lets a trestle end on the first bank when somebody points at %s', (_, to) => {
    const { ui } = open('shaft_trestle');
    ui.press(tile(4, 4));
    expect(ui.hover(to)).toMatchObject({ error: null, plan: { direction: 'east', end: [8, 4] } });
    expect(ui.ghost?.tiles).toHaveLength(5);
    expect(words(ui)).toContain('3 of 4 tiles');
    expect(ui.ghost?.cost).toContainEqual({ kind: 'wood', count: 3 });
  });
  it('starts a trestle from either bank, turned to the water, and stops at a ford only when asked', () => {
    const { ui } = open('shaft_trestle');
    expect(ui.hover(tile(8, 4))).toMatchObject({ error: null, plan: { direction: 'west' } });
    ui.press(tile(8, 9));
    expect(ui.hover(tile(6, 9))?.plan.end).toEqual([6, 9]);
    expect(ui.hover(tile(5, 9))?.plan.end).toEqual([4, 9]);
  });
  it('says why a trestle does not fit', () => {
    const { ui } = open('shaft_trestle');
    ui.press(tile(4, 13));
    expect(ui.hover(tile(12, 13))?.reason).toMatch(/too far/);
    ui.takeBack();
    ui.press(tile(2, 4));
    expect(ui.hover(tile(2, 6))?.reason).toMatch(/open water/);
    expect(open('shaft_trestle').ui.press(tile(6, 4))).toBe(false);
  });
  it('forgets the first foot when it is taken back, another part is chosen, the pull breaks off or the place changes', () => {
    const { ui } = open('rope_drive');
    const start = () => { ui.choose('rope_drive'); ui.press(tile(2, 2)); };
    start(); expect([ui.takeBack(), ui.halfway, ui.takeBack()]).toEqual([true, false, false]);
    start(); ui.choose('shaft'); expect(ui.halfway).toBe(false);
    start(); ui.cancel(); expect(ui.halfway).toBe(false);
    start(); ui.release(tile(2, 2)); ui.cancel(); expect(ui.halfway).toBe(true);
    ui.hover({ ...tile(4, 4), spaceId: 2 }); expect(ui.halfway).toBe(false);
  });
  it('lets the way be measured without the materials, but builds nothing', () => {
    const { ui, send } = open('rope_drive', (kind) => (kind === 'rope' ? 1 : 9));
    expect(ui.press(tile(2, 2))).toBe(true);
    ui.release(tile(2, 2));
    expect(ui.hover(tile(10, 2))?.error).toBe('materials');
    expect(words(ui)).toContain('Missing 1 × Rope');
    expect(ui.press(tile(10, 2))).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it('may begin out of reach, as long as somebody stands at the other end', () => {
    const { ui, send } = open('rope_drive', undefined, { reachable: ({ tileX }) => tileX > 8 });
    expect(ui.press(tile(2, 2))).toBe(true);
    expect(ui.hover(tile(8, 2))?.error).toBe('access');
    expect(ui.press(tile(12, 2))).toBe(true);
    expect(send).toHaveBeenCalledOnce();
  });
  it('keeps the first wheel while the menu is closed to walk to the other end, and says so by touch', () => {
    const { ui, send } = open('rope_drive');
    const words = (touch: boolean) => workshopMenu(ui, { title: 'Workshop', art: undefined, cliffs: false, touch }).head.flatMap((row) => (row.kind === 'text' ? [row.text] : [])).join();
    ui.press(tile(2, 2)); ui.release(tile(2, 2));
    expect([words(true).includes('Close this menu, walk there'), words(false).includes('Close this menu')]).toEqual([true, false]);
    ui.putAway();
    expect([ui.part, ui.halfway, ui.target]).toEqual(['rope_drive', true, null]);
    ui.press(tile(20, 2));
    expect(send.mock.calls[0]?.[0]).toMatchObject({ op: 'place', plan: { tileX: 2, tileY: 2, end: [20, 2] } });
    ui.putAway();
    expect(ui.part).toBeNull();
  });
  it('is not turned by hand, and shows its price by length in the list', () => {
    const { ui } = open('rope_drive');
    const menu = workshopMenu(ui, { title: 'Workshop', art: undefined, cliffs: true });
    const buttons = menu.head.flatMap((row) => (row.kind === 'buttons' ? row.buttons : []));
    expect(buttons.find(({ id }) => id === WORKSHOP_MENU.rotate)?.disabled).toBe(true);
    const tiles = menu.body.flatMap((row) => (row.kind === 'tiles' ? row.tiles : []));
    expect(tiles.find(({ id }) => id === 'part:rope_drive')?.words).toContain('1 × Rope for every 4 tiles');
    ui.press(tile(2, 2)); ui.rotate();
    expect(ui.hover(tile(9, 2))?.plan.direction).toBe('east');
  });
  it('turns a shaft towards the far foot too', () => {
    const { state } = open('shaft');
    state.works.machines = [built('shaft_trestle', [4, 4], [8, 4])];
    expect(placement(state, { ...tile(9, 4), kind: 'shaft', direction: 'north' }).plan.direction).toBe('east');
  });
  it('is read at the foot that is nearest', () => {
    const works = { ...createWorks('a'), machines: [built('rope_drive', [2, 2], [20, 2])] };
    expect(labelledMachine(works, machines, null, { tileX: 21, tileY: 3 })?.id).toBe(202);
    expect(labelledMachine(works, machines, null, { tileX: 11, tileY: 3 })).toBeUndefined();
  });
});

describe('the rope', () => {
  it('meets the rims of both wheels and hangs through between them', () => {
    const { parts, shadow } = ropeOf(10, 0, 0), xs = parts.flatMap(({ pixels }) => pixels.map(([x]) => x)), ys = parts.flatMap(({ pixels }) => pixels.map(([, y]) => y));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([16 - 28, 336 + 28]);
    // Both strands stay above a person, whose head is two tiles above the ground line at most.
    expect(Math.max(...ys)).toBeLessThan(0);
    expect(shadow.length).toBeGreaterThan(100);
  });
  it('is cut by the ground below it, so that what stands in front covers it', () => {
    const lines = ropeOf(0, 6, null).parts.map(({ line }) => line).filter(Number.isInteger).sort((a, b) => a - b);
    expect(lines).toEqual([16, 32, 48, 64, 80, 96, 112]);
  });
  it('moves in four frames, comes round again, and looks the same from either end at rest', () => {
    const frames = [0, 1, 2, 3].map((i) => JSON.stringify(ropeOf(5, 3, i)));
    expect(new Set(frames).size).toBe(4);
    const outline = (x: number, y: number) => new Set(ropeOf(x, y, null).parts.flatMap(({ pixels }) => pixels.map(([px]) => px))).size;
    expect(outline(5, 3)).toBe(outline(-5, -3));
  });
});

/** The drawing beside the native one, two pixels to one of the world. */
function detail(name: string) {
  const { size: [width, height], anchor, frames } = JSON.parse(readFileSync(new URL(`../../assets/props/${name}.sprite.json`, import.meta.url), 'utf8')) as { size: [number, number]; anchor: [number, number]; frames: Record<string, string[][]> };
  const image = createCanvas(width * Object.values(frames).flat().length, height), ctx = image.getContext('2d');
  let left = 0;
  const animations = Object.fromEntries(Object.entries(frames).map(([group, list]) => [group, list.map((rows) => {
    const x = left;
    left += width;
    ctx.fillStyle = '#804020';
    rows.forEach((row, y) => [...row].forEach((pixel, i) => { if (pixel !== '.') ctx.fillRect(x + i, y, 1, 1); }));
    return { x, y: 0, width, height, durationTicks: 1 };
  })]));
  return { image, anchor, metadata: { animations } } as unknown as LoadedAsset;
}

describe('drawing something with two feet', () => {
  beforeEach(() => { vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const art = Object.fromEntries(['automation_rope_drive', 'automation_shaft_trestle', 'automation_shaft_trestle_span', 'automation_shaft_trestle_pile'].map((name) => [name, detail(name)]));
  const scene = (...list: Machine[]): WorkshopScene => ({ camera: { spaceId: 1, scale: 1, cameraX: 0, cameraY: 0 }, works: { ...createWorks('a'), machines: list }, catalogue: machines, art, items: {}, ms: 0 });
  const canvas = createCanvas(320, 256), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  const drawn = (x: number, y: number, width = 16, height = 16) => context.getImageData(x, y, width, height).data.some(Boolean);

  it('sorts each foot and each piece between them by its own ground', () => {
    const rope = workshopDepthItems(scene(built('rope_drive', [2, 2], [2, 8])));
    const feet = rope.filter(({ tie }) => !tie.includes('between'));
    expect(feet.map(({ footY, tie }) => [footY, tie])).toEqual([[48, 'machine:202'], [144, 'machine:202:end']]);
    expect(rope.filter(({ tie }) => tie.includes('between')).length).toBe(9);
    expect(new Set(rope.map(({ tie }) => tie)).size).toBe(rope.length);
  });
  it('spans the water with one drawing a tile and posts that leave two tiles open for a boat', () => {
    for (const [water, posts] of [[1, 0], [2, 0], [3, 1], [4, 1]] as const) for (const end of [[2 + water + 1, 6], [2, 6 + water + 1]] as const) {
      const items = workshopDepthItems(scene(built('shaft_trestle', [2, 6], end, end[1] === 6 ? 'east' : 'south')));
      expect(items).toHaveLength(2 + water + posts);
      // From the other bank it is the same thing.
      const back = built('shaft_trestle', end, [2, 6], end[1] === 6 ? 'west' : 'north');
      const lines = (list: typeof items) => list.map(({ footY }) => footY).sort((a, b) => a - b);
      expect(lines(workshopDepthItems(scene(back)))).toEqual(lines(items));
    }
  });
  it('draws the way between, its shadow on the ground, and the outline before it is built', () => {
    context.clearRect(0, 0, 320, 256);
    drawWorkshopGround(context, scene(built('rope_drive', [2, 6], [14, 6])));
    expect([drawn(128, 96, 16, 18), drawn(128, 80, 16, 10)]).toEqual([true, false]);
    context.clearRect(0, 0, 320, 256);
    for (const item of workshopDepthItems(scene(built('rope_drive', [2, 6], [14, 6])))) item.draw(context);
    expect([drawn(128, 72, 16, 16), drawn(128, 96, 16, 18)]).toEqual([true, false]);
    context.clearRect(0, 0, 320, 256);
    const { ui, state } = open('shaft_trestle');
    ui.press(tile(4, 4)); ui.hover(tile(8, 4));
    drawWorkshopGround(context, { ...scene(), works: state.works, ghost: ui.ghost });
    for (const x of [4, 5, 6, 7, 8]) expect(drawn(x * 16, 60, 16, 8)).toBe(true);
  });
  it('keeps the picture of a rope, one for each frame', () => {
    expect(ropePicture(7, 1, 2)).toBe(ropePicture(7, 1, 2));
    expect(ropePicture(7, 1, 2)).not.toBe(ropePicture(7, 1, 3));
  });
});
