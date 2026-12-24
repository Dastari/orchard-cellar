import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it, vi } from 'vitest';
import {
  WORK_PER_TICK, bootstrapMachineCatalogue, createWorks, emptyMachine, offset, rotate, type Direction, type LandHeights, type Machine, type Site, type Tile, type Works,
} from '@orchard/sim/automation';
import type { LoadedAsset } from '@orchard/ui';
import { workshopWire } from './industry.js';
import { cliffAssets, cliffGoods, cliffPieces } from './workshop-cliff.js';
import { WorkshopLabels } from './workshop-labels.js';
import { WORKSHOP_MENU, workshopMenu } from './workshop-panel.js';
import { drawWorkshopGround, loadWorkshopArt, machineLook, workshopBuildTile, workshopDepthItems, workshopLights, workshopTile, type WorkshopScene } from './workshop-render.js';
import { Workshop, incomingSide, machineGrid, onCliff, placement, type WorkshopSnapshot } from './workshop.js';

const machines = bootstrapMachineCatalogue(), SIDES = ['south', 'east', 'west', 'north'] as const;
const tile = (tileX: number, tileY: number): Tile => ({ spaceId: 1, tileX, tileY });
/** A hill three steps high, from 4, 6 to 11, 12. */
const level = ({ tileX, tileY }: { tileX: number; tileY: number }) => (tileX >= 4 && tileX <= 11 && tileY >= 6 && tileY <= 12 ? 3 : 0);
const heights: LandHeights = { top: 3, level };
const EDGE: Record<Direction, Tile> = { south: tile(7, 12), east: tile(11, 9), west: tile(4, 9), north: tile(7, 6) };
const site: Site = {
  machines, actor: 'a', automated: true, loaded: () => true, reachable: () => true, terrain: () => 'floor', claim: () => ({ type: 'plot', id: 'a', owner: 'a' }),
  fall: (from, side) => Math.max(0, level(from) - level(offset(from, side))),
};
function open(part: string, standing: Machine[] = [], available?: WorkshopSnapshot['available']) {
  const state = { works: { ...createWorks('a'), machines: standing } as Works, site, ...(available ? { available } : {}) }, send = vi.fn(), ui = new Workshop(() => state, send);
  ui.choose(part);
  return { ui, send, state };
}
const words = (ui: Workshop) => {
  const line = workshopMenu(ui, { title: 'Workshop', art: undefined, cliffs: true }).head.find((row) => row.kind === 'text');
  return line?.kind === 'text' ? line.text : '';
};
/** A chute or a lift on one side of the hill, with goods so many tiles on their way. */
function built(kind: 'chute' | 'bucket_lift', side: Direction, ...tiles: number[]): Machine {
  const edge = EDGE[side], foot = offset(edge, side), up = kind === 'bucket_lift', [first, end] = up ? [foot, edge] : [edge, foot];
  return {
    ...emptyMachine({ ...first, kind, direction: up ? rotate(side, 2) : side, end: [end.tileX, end.tileY], drop: 3, id: 5 }), state: 'working',
    input: tiles.map(() => ({ kind: 'wood', count: 1 })), places: tiles.map((way) => way * 8 * WORK_PER_TICK),
  };
}
const single = (kind: string, { tileX, tileY }: Tile, direction: Direction, id = 90): Machine => emptyMachine({ ...tile(tileX, tileY), kind, direction, id });

describe('placing a machine on a cliff', () => {
  it('takes one click, on the edge or on the ground below it, on every side', () => {
    for (const side of SIDES) for (const kind of ['chute', 'bucket_lift'] as const) for (const at of [EDGE[side], offset(EDGE[side], side)]) {
      const { ui, send, state } = open(kind), { tileX, tileY, direction, end } = built(kind, side);
      expect(ui.hover(at), `${kind} ${side}`).toMatchObject({ error: null, plan: { tileX, tileY, direction, end, drop: 3 } });
      expect(ui.press(at)).toBe(true);
      expect([ui.halfway, ui.dragging, send.mock.calls.length]).toEqual([false, false, 1]);
      const [command, revision] = send.mock.calls[0]!;
      // The world measures the height itself.
      expect(JSON.parse(workshopWire(command, revision))).toEqual({ revision: state.works.revision, op: 'place', kind, direction, tileX, tileY, endX: end![0], endY: end![1] });
    }
  });
  it('says how high it gets and what that costs, or where to point', () => {
    const { ui } = open('chute', [], (kind) => (kind === 'plank' ? 4 : 9));
    expect(words(ui)).toContain('Choose the edge of a cliff');
    ui.hover(EDGE.south);
    expect(words(ui)).toBe('Chute · 3 of 8 steps high · 2 × Beam, 1 × Iron bar, 6 × Plank · Missing 2 × Plank');
    expect(ui.hover(tile(7, 9))).toMatchObject({ error: 'no_cliff', tiles: [tile(7, 9)] });
    expect(words(ui)).toContain('Point at the edge of a cliff');
    expect(ui.press(tile(7, 9))).toBe(false);
    const tiles = workshopMenu(ui, { title: 'Workshop', art: undefined, cliffs: true }).body.flatMap((row) => (row.kind === 'tiles' ? row.tiles : []));
    expect(tiles.find(({ id }) => id === 'part:bucket_lift')?.words).toContain('1 × Copper plate, 1 × Rope for each step of height');
  });
  it('is not in the list where the land has no cliff, and nothing else is missing there', () => {
    const { ui } = open('chute');
    const ids = (cliffs: boolean) => workshopMenu(ui, { title: 'Workshop', art: undefined, cliffs }).body.flatMap((row) => (row.kind === 'tiles' ? row.tiles.map(({ id }) => id) : []));
    expect(ids(true).filter((id) => !ids(false).includes(id)).sort()).toEqual(['part:bucket_lift', 'part:chute']);
  });
  it('turns to the next side where the ground falls on a corner', () => {
    const corner = tile(11, 12);
    for (const kind of ['chute', 'bucket_lift']) {
      const { ui } = open(kind), way = () => ui.hover(corner)!.plan.direction, first = way(), up = kind === 'bucket_lift';
      expect(first).toBe(up ? 'north' : 'south');
      expect(workshopMenu(ui, { title: 'Workshop', art: undefined, cliffs: true }).head.flatMap((row) => (row.kind === 'buttons' ? row.buttons : [])).find(({ id }) => id === WORKSHOP_MENU.rotate)?.disabled).toBe(false);
      ui.rotate(); expect(way()).toBe(up ? 'west' : 'east');
      ui.rotate(); expect(way()).toBe(first);
      ui.rotate(-1); expect(way()).toBe(up ? 'west' : 'east');
      // Where the wanted side does not fall, it takes one that does.
      expect(ui.hover(EDGE.west)?.error).toBeNull();
    }
    const { ui } = open('chute');
    ui.hover(tile(7, 9)); ui.rotate();
    expect(ui.ghost?.error).toBe('no_cliff');
  });
  it('takes the side where a belt waits', () => {
    const { state } = open('chute', [single('belt_straight', tile(13, 12), 'east')]);
    expect(onCliff(state, 'chute', tile(11, 12)).plan.direction).toBe('east');
  });
  it('joins belts at its second foot, and is fed at its first', () => {
    for (const side of SIDES) for (const kind of ['chute', 'bucket_lift'] as const) {
      const m = built(kind, side), out = offset(tile(...m.end!), m.direction), grid = machineGrid([m], machines);
      const belt = placement({ works: { ...createWorks('a'), machines: [m] }, site }, { ...out, kind: 'belt_straight', direction: rotate(m.direction, 1) });
      expect(belt.plan.direction, `${kind} ${side}`).toBe(m.direction);
      expect(incomingSide({ ...out, kind: 'merger', direction: m.direction }, grid, machines)).toBe(rotate(m.direction, 2));
      const behind = offset(m, rotate(m.direction, 1)), feeder = single('belt_straight', behind, rotate(m.direction, -1));
      expect(incomingSide(m, machineGrid([m, feeder], machines), machines)).toBe(rotate(m.direction, 1));
    }
  });
});

describe('the way of the goods over a cliff', () => {
  it.each(SIDES)('goes on without a jump on the %s', (side) => {
    for (const kind of ['chute', 'bucket_lift'] as const) for (const from of SIDES) {
      const m = built(kind, side), up = kind === 'bucket_lift';
      if (from === m.direction) continue;
      let before: { x: number; y: number } | null = null, seen = 0;
      for (let way = 0; way <= 5; way += 1 / 32) {
        const at = cliffGoods(m, up, way, from), now = at && { x: at.x, y: at.y - at.lift * 16 };
        if (now && before) expect(Math.hypot(now.x - before.x, now.y - before.y), `${kind} ${from} ${way}`).toBeLessThan(2.5);
        if (at) seen++;
        before = now;
      }
      // Behind the hill nothing is seen of the way up or down.
      expect(seen > 120).toBe(side !== 'north');
    }
  });
  it('comes in and leaves at the edges of its tiles', () => {
    for (const side of SIDES) {
      const m = built('chute', side), start = cliffGoods(m, false, 0, rotate(side, 2))!, end = cliffGoods(m, false, 5, rotate(side, 2))!;
      const middle = (at: Tile) => ({ x: at.tileX * 16 + 8, y: at.tileY * 16 + 8 }), first = middle(EDGE[side]), last = middle(offset(EDGE[side], side));
      const [dx, dy] = [last.x - first.x, last.y - first.y].map((way) => way / 2) as [number, number];
      expect([start.x, start.y, start.lift]).toEqual([first.x - dx, first.y - dy, 3]);
      expect([end.x, end.y, end.lift]).toEqual([last.x + dx, last.y + dy, 0]);
    }
  });
  it('takes a bucket only where it goes straight up', () => {
    expect([0.1, 0.99, 2, 4.2].map((way) => cliffGoods(built('bucket_lift', 'east'), true, way, 'east')?.bucket)).toEqual([false, true, true, true]);
    expect(cliffGoods(built('bucket_lift', 'east'), true, 4.95, 'east')?.bucket).toBe(false);
    expect([0.5, 2, 4.5].map((way) => cliffGoods(built('chute', 'south'), false, way, 'north')?.bucket)).toEqual([false, false, false]);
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

describe('drawing on a hill', () => {
  const names = [...cliffAssets('automation_chute', false), ...cliffAssets('automation_bucket_lift', true), 'automation_hopper', 'automation_storm_jar'];
  const art = Object.fromEntries(names.map((name) => [name, detail(name)]));
  const camera = { spaceId: 1, scale: 1, cameraX: 0, cameraY: 0 };
  const scene = (list: Machine[], hill: LandHeights | null = heights): WorkshopScene => ({ camera, works: { ...createWorks('a'), machines: list }, catalogue: machines, art, items: {}, ms: 0, heights: hill });
  const canvas = createCanvas(320, 320), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  const drawn = (x: number, y: number, width = 16, height = 16) => context.getImageData(x, y, width, height).data.some(Boolean);

  it('loads every piece the rows name', async () => {
    const asked: string[] = [];
    await loadWorkshopArt(machines, (name) => { asked.push(name); return Promise.resolve({} as LoadedAsset); });
    expect(asked).toEqual(expect.arrayContaining(names));
  });
  it('has a drawing for every piece, on every side and in every state', () => {
    for (const side of SIDES) for (const kind of ['chute', 'bucket_lift'] as const) for (const state of ['working', 'idle', 'no_power', 'output_full', 'low_power', 'off'] as const) {
      const m = { ...built(kind, side), state };
      expect(machineLook({ ...createWorks('a'), machines: [m] }, m, machines, art), `${kind} ${side}`).not.toBeNull();
      for (const item of workshopDepthItems(scene([m], null))) {
        context.clearRect(0, 0, 320, 320);
        item.draw(context);
        expect(drawn(0, 0, 320, 320), `${kind} ${side} ${state} ${item.tie}`).toBe(true);
      }
    }
  });
  it('joins the pieces without a gap from the edge to the ground', () => {
    for (const kind of ['chute', 'bucket_lift'] as const) {
      const up = kind === 'bucket_lift';
      for (const [side, count] of [['south', 5], ['east', 4], ['west', 4], ['north', 2]] as const) {
        const pieces = cliffPieces(built(kind, side), 'x', up);
        expect(pieces, `${kind} ${side}`).toHaveLength(count);
        const lines = pieces.map(({ bottom, lift }) => bottom - lift * 16);
        if (side !== 'north') for (const row of lines.slice(1, -1).map((line, i) => [line, lines[0]! + 16 * (i + 1)])) expect(lines).toContain(row[1]);
        expect(Math.max(...lines) - lines[0]!).toBe({ south: 64, east: 48, west: 48, north: 32 }[side]);
      }
    }
    context.clearRect(0, 0, 320, 320);
    for (const item of workshopDepthItems(scene([built('chute', 'south')]))) item.draw(context);
    for (let row = 9; row <= 13; row++) expect(drawn(7 * 16 + 6, row * 16 + 6, 4, 4), String(row)).toBe(true);
    expect([drawn(7 * 16, 14 * 16), drawn(7 * 16, 7 * 16)]).toEqual([false, false]);
  });
  it('lies on the rock, before the hill and behind whoever stands before it', () => {
    const items = workshopDepthItems(scene([built('chute', 'south', 0.5, 2.5, 4.5)])), at = (i: number) => [items[i]!.elevationLayer, items[i]!.footY];
    const only = items.filter(({ tie }) => tie.includes('cliff'));
    // Head, three runs, foot, then the goods on the head, on the rock and on the foot.
    expect(only.map(({ elevationLayer }) => elevationLayer)).toEqual([3, 2, 1, 0, 0, 3, 2, 0]);
    expect(only.map(({ depthPhase }) => depthPhase)).toEqual(Array(8).fill('entity'));
    expect(at(items.indexOf(only[0]!))).toEqual([3, 13 * 16 - 48]);
    expect(only[4]!.footY).toBe(14 * 16);
    // Beside an east edge it hangs over low ground.
    expect(workshopDepthItems(scene([built('chute', 'east', 2.5)])).filter(({ tie }) => tie.includes('cliff')).map(({ elevationLayer }) => elevationLayer)).toEqual([3, 0, 0, 0, 0]);
  });
  it('draws goods and buckets on their way, and nothing for goods behind the hill', () => {
    const count = (m: Machine) => workshopDepthItems(scene([m])).filter(({ tie }) => tie.includes('cliff')).length;
    expect(count(built('bucket_lift', 'south', 3, 2)) - count(built('bucket_lift', 'south'))).toBe(2);
    expect(count(built('bucket_lift', 'north', 3, 2)) - count(built('bucket_lift', 'north'))).toBe(0);
  });
  it('lifts everything that stands or lies on the hill, and leaves flat land as it was', () => {
    const list = [single('hopper', tile(7, 9), 'south', 1), single('hopper', tile(1, 9), 'south', 2)];
    expect(workshopDepthItems(scene(list)).map(({ elevationLayer, footY }) => [elevationLayer, footY])).toEqual([[3, 112], [0, 160]]);
    expect(workshopDepthItems(scene(list, null)).map(({ elevationLayer, footY }) => [elevationLayer, footY])).toEqual([[0, 160], [0, 160]]);
    // A belt on the hill would lie below its ground, so it comes with it.
    const belts = [single('belt_straight', tile(7, 9), 'east', 3), single('belt_straight', tile(1, 9), 'east', 4)];
    expect(workshopDepthItems(scene(belts)).map(({ depthPhase, elevationLayer }) => [depthPhase, elevationLayer])).toEqual([['surface', 3], ['surface', 3]]);
    expect(workshopDepthItems(scene(belts, null))).toEqual([]);
    const jar = { ...single('storm_jar', tile(7, 9), 'east'), state: 'working' as const, burning: { kind: 'storm', left: 9 } }, works = { ...createWorks('a'), machines: [jar] };
    expect(workshopLights(works, 1, machines, heights)[0]).toMatchObject({ worldY: 160 - 14 - 48, elevationLayer: 3 });
    const read = (hill?: LandHeights) => new WorkshopLabels().read({ ...createWorks('a'), machines: [single('sawmill', tile(7, 9), 'east')] }, machines, { eye: true, flow: false }, null, tile(7, 10), 0, hill)!.y;
    expect(read() - read(heights)).toBe(48);
  });
  it('shows the outline over the hill, before anything is built', () => {
    const { ui, state } = open('chute');
    ui.hover(EDGE.east);
    const over = { ...scene([]), works: state.works, ghost: ui.ghost };
    const outline = workshopDepthItems(over);
    expect(outline.map(({ elevationLayer }) => elevationLayer)).toEqual([3]);
    context.clearRect(0, 0, 320, 320);
    drawWorkshopGround(context, over);
    expect(drawn(0, 0, 320, 320)).toBe(false);
    outline[0]!.draw(context);
    expect([drawn(11 * 16, 6 * 16), drawn(12 * 16, 8 * 16), drawn(12 * 16, 9 * 16), drawn(12 * 16, 11 * 16)]).toEqual([true, true, true, false]);
  });
  it('carries a rope from the hill to the low ground', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const rope = (from: Tile, to: Tile): Machine => ({ ...emptyMachine({ ...from, kind: 'rope_drive', direction: 'east', end: [to.tileX, to.tileY], id: 7 }), state: 'working' });
    const parts = workshopDepthItems(scene([rope(tile(9, 9), tile(16, 9))])).filter(({ tie }) => tie.includes('between'));
    expect(new Set(parts.map(({ elevationLayer }) => elevationLayer))).toEqual(new Set([0, 3]));
    // One wheel right behind the hill of the other: there is no rope to be seen.
    expect(workshopDepthItems(scene([rope(tile(9, 6), tile(9, 3))])).filter(({ tie }) => tie.includes('between'))).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe('pointing at a hill', () => {
  const camera = { spaceId: 1, scale: 2, cameraX: 0, cameraY: 0 }, at = (tileX: number, row: number) => workshopTile(camera, tileX * 32 + 16, row * 32 + 16, heights);
  it('finds the tile that is seen there', () => {
    // The hill lies three rows higher than on the map, and covers what is behind it.
    expect([at(7, 3), at(7, 9), at(7, 13), at(2, 9)]).toEqual([tile(7, 6), tile(7, 12), tile(7, 13), tile(2, 9)]);
    // Its rock belongs to the edge above.
    expect([10, 11, 12].map((row) => at(7, row))).toEqual([tile(7, 12), tile(7, 12), tile(7, 12)]);
    expect(workshopTile(camera, 7 * 32 + 16, 9 * 32 + 16)).toEqual(tile(7, 9));
  });
  it('also finds the tile beside a machine up there', () => {
    const works = { ...createWorks('a'), machines: [single('hopper', tile(7, 9), 'south')] };
    expect(workshopBuildTile(camera, 7 * 32 + 16, 6 * 32 + 16, works, heights)).toEqual(tile(7, 9));
    expect(workshopBuildTile(camera, 7 * 32 + 30, 6 * 32 + 16, works, heights)).toEqual(tile(8, 9));
  });
});
