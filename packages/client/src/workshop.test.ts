import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { describe, it, expect, vi } from 'vitest';
import {
  bootstrapMachineCatalogue,
  command,
  createWorks,
  emptyMachine,
  step,
  type Direction,
  type Site,
  type Works,
  type Machine,
} from '@orchard/sim/automation';
import type { LoadedAsset } from '@orchard/ui';
import { Workshop, machineGrid, placement } from './workshop.js';
import {
  cargo,
  drawWorkshop,
  drawWorkshopGround,
  drawWorkshopIcon,
  machineFootLine,
  machineLook,
  workshopLights,
  workshopDepthItems,
  loadWorkshopArt,
  machinePose,
  workshopFrame,
  workshopTile,
  workshopBuildTile,
} from './workshop-render.js';
import palette from '../../assets/palette.json' with { type: 'json' };

const machines = bootstrapMachineCatalogue();
const parts = machines.offered.map(({ kind }) => kind);
const site: Site = {
  machines,
  actor: 'a',
  automated: true,
  claim: (t) => ({
    type: t.spaceId === 1 ? 'plot' : 'mine',
    id: 'a',
    owner: 'a',
  }),
  terrain: (t) => (t.tileX === 0 ? 'water' : 'floor'),
  loaded: () => true,
  reachable: () => true,
};
function machine(kind: string, tileX: number, tileY = 2, direction: Direction = 'east', spaceId = 1): Machine {
  return emptyMachine({ kind, tileX, tileY, direction, spaceId, id: tileX * 100 + tileY });
}
function snapshot(...machines: Machine[]) {
  return {
    works: { ...createWorks('a'), machines },
    site,
  };
}

describe('Workshop controls', () => {
  it('snaps machine edges to the input and output run without stealing centre selection', () => {
    const state = snapshot(machine('mill', 2)),
      camera = { spaceId: 1, cameraX: 0, cameraY: 0, scale: 2 };
    const ui = new Workshop(() => state, vi.fn());
    ui.choose('belt_straight');
    for (const [x, tileX] of [
      [33, 1],
      [47, 3],
    ] as const) {
      expect(ui.hover(workshopBuildTile(camera, x * 2, 80, state.works))?.plan).toMatchObject({
        tileX,
        tileY: 2,
        direction: 'east',
      });
    }
    expect(ui.hover(workshopBuildTile(camera, 80, 80, state.works))?.error).toBe('occupied');
  });
  it('does not call the part just built a fault while the finger or the mouse still points at it', () => {
    const state = snapshot(), tile = { spaceId: 1, tileX: 5, tileY: 5 };
    const ui = new Workshop(() => state, () => { state.works.machines.push(machine('mill', 5, 5)); });
    ui.choose('mill');
    ui.hover(tile);
    expect(ui.ghost?.error).toBeNull();
    expect(ui.press(tile)).toBe(true);
    expect(ui.ghost).toBeNull();
    // A second try at the same place, or coming back to it, does say what is wrong.
    expect(ui.press(tile)).toBe(false);
    expect(ui.ghost?.error).toBe('occupied');
    ui.hover({ ...tile, tileX: 12 });
    expect(ui.hover(tile)?.error).toBe('occupied');
  });
  it.each([1, 7])('aligns both ends of a bend in space %i', (space) => {
    const source = machine('mill', 2, 2, 'south', space),
      sink = machine('belt_straight', 1, 3, 'west', space);
    const state = snapshot(source, sink, machine('hopper', 3, 3, 'west', space + 1));
    const ui = new Workshop(() => state, vi.fn());
    ui.choose('belt_corner');
    expect(ui.hover({ spaceId: space, tileX: 2.8, tileY: 3.1 })?.plan).toMatchObject({
      tileX: 2,
      tileY: 3,
      direction: 'west',
    });
    ui.rotate();
    expect(ui.ghost?.plan.direction).toBe('north');
    ui.choose('shaft');
    state.works.machines = [machine('steam_engine', 2, 2, 'south', space)];
    expect(ui.ghost?.plan.direction).toBe('south');
  });
  it('rejects invalid previews and selects the submerged footprint', () => {
    const wheel = machine('waterwheel', 1);
    const state = snapshot(wheel),
      send = vi.fn();
    const ui = new Workshop(() => state, send);
    expect(ui.select({ ...wheel, tileX: 0 })).toBe(wheel);
    ui.choose('bin');
    expect(ui.activate(wheel)).toBe(false);
    expect(ui.ghost?.reason).toMatch(/occupies/);
    expect(send).not.toHaveBeenCalled();
    expect(placement({ ...state, available: () => 0 }, machine('mill', 3)).error).toBe('materials');
    expect(placement(state, machine('waterwheel', 4)).error).toBe('dry');
  });
  it('round trips every operation through authoritative revisions', () => {
    const state = snapshot();
    let bag: Parameters<typeof command>[3] = {
      id: 'bag',
      capacity: 3,
      slots: [{ itemKind: 'wood', quantity: 5 }, null, null],
    };
    const send = (c: Parameters<typeof command>[4], revision = state.works.revision) => {
      const result = command(state.works, revision, site, bag, c);
      if (!result.ok) throw Error(result.error);
      bag = result.inventory;
      state.works = result.works;
    };
    const ui = new Workshop(() => state, (c, revision) => {
      if (c.op === 'belts') throw new Error('Unexpected belt run');
      send(c, revision);
    });
    const tile = machine('hand_mill', 2);
    ui.choose('hand_mill');
    ui.activate(tile);
    ui.select(tile);
    const { id } = ui.machine!;
    send({ op: 'deposit', id, stack: { kind: 'wood', count: 1 } });
    send({ op: 'stop', id });
    expect(ui.machine?.enabled).toBe(false);
    send({ op: 'start', id });
    for (let n = 0; n < 4; n++) send({ op: 'crank', id });
    send({ op: 'withdraw', id, stack: { kind: 'plank', count: 1 } });
    expect(ui.machine?.output).toEqual([{ kind: 'plank', count: 3 }]);
    send({ op: 'remove', id });
    expect(ui.machine).toBeUndefined();
  });
});

// Pack only the native frames exercised here, preserving their source pixels.
function native(name: string) {
  const source = JSON.parse(
    readFileSync(new URL('../../assets/props/' + name + '.sprite.json', import.meta.url), 'utf8'),
  ) as { size: [number, number]; anchor: [number, number]; frames: Record<string, string[][]>; sourcePalette?: Record<string, string> };
  const colors: Record<string, string> = source.sourcePalette ?? palette.colors;
  const [width, height] = source.size;
  const image = createCanvas(width * Object.values(source.frames).flat().length, height);
  const ctx = image.getContext('2d');
  let left = 0;
  const animations = Object.fromEntries(
    Object.entries(source.frames).map(([group, frames]) => [
      group,
      frames.map((rows) => {
        const x = left;
        left += width;
        rows.forEach((row, y) =>
          [...row].forEach((pixel, i) => {
            if (pixel === '.') return;
            ctx.fillStyle = colors[pixel]!;
            ctx.fillRect(x + i, y, 1, 1);
          }),
        );
        return { x, y: 0, width, height, durationTicks: 1 };
      }),
    ]),
  );
  return { image, anchor: source.anchor, metadata: { animations } } as unknown as LoadedAsset;
}
describe('Workshop world pass', () => {
  it.each([1, 2, 3, 6])('round trips the snapped camera at %ix', (scale) => {
    const camera = { cameraX: 5.49, cameraY: -3.75, spaceId: 7, scale };
    expect(
      workshopTile(
        camera,
        32 * scale - Math.round(camera.cameraX * scale),
        48 * scale - Math.round(camera.cameraY * scale),
      ),
    ).toEqual({ spaceId: 7, tileX: 2, tileY: 3 });
  });
  it.each(['north', 'south'] as const)('follows real parcels from the %s side', (side) => {
    const inlet = machine('hopper', 2, side === 'north' ? 1 : 3, side === 'north' ? 'south' : 'north');
    inlet.input = [{ kind: 'wood', count: 1 }];
    let { works } = snapshot(inlet, machine('belt_corner', 2), machine('bin', 3));
    function parcel(w: Works) {
      const grid = machineGrid(w.machines, machines);
      expect(workshopFrame(w.machines[1]!, grid, machines)?.run).toBe(side === 'north' ? 'run_east_left' : 'run_east');
      return cargo(w.machines[1]!, grid, machines);
    }
    expect(parcel(works)).toBeNull();
    for (const [x, y] of [
      [40, side === 'north' ? 32 : 48],
      [40, side === 'north' ? 36 : 44],
      [40, 40],
      [44, 40],
    ]) {
      works = step(works, site);
      expect(parcel(works)).toEqual({ item: 'wood', x, y });
    }
    expect(parcel(step(works, site))).toBeNull();
  });
  it('renders native icons, machines, tread animation and only snapshot cargo', async () => {
    const art = await loadWorkshopArt(machines, async (name) => native(name));
    const items = { wood: native('item_cf_wood') };
    const wide = (parts.length + 2) * 16, canvas = createCanvas(wide, 128),
      ctx = canvas.getContext('2d');
    const context = ctx as unknown as CanvasRenderingContext2D;
    const camera = { spaceId: 1, scale: 1, cameraX: 0, cameraY: 0 };
    const row = parts.map((kind, i) => machine(kind, i + 2, 3));
    const hopper = machine('hopper', 3, 6),
      belt = machine('belt_straight', 4, 6);
    hopper.input = [{ kind: 'wood', count: 1 }];
    const works = step(step(snapshot(hopper, belt, machine('bin', 5, 6)).works, site), site);
    const render = (ms: number) => {
      ctx.clearRect(0, 0, wide, 128);
      parts.forEach((_, i) => {
        ctx.save();
        ctx.translate((i + 2) * 16, 0);
        drawWorkshopIcon(context, art, machines, parts[i]!);
        ctx.restore();
        expect(ctx.getImageData((i + 2) * 16, 0, 16, 16).data.some(Boolean)).toBe(true);
      });
      drawWorkshop(context, { camera, works: { ...works, machines: [...row, ...works.machines] }, catalogue: machines, art, items, ms });
      for (const m of row) expect(ctx.getImageData(m.tileX * 16, 48, 16, 16).data.some(Boolean)).toBe(true);
      return canvas.toBuffer('image/png');
    };
    const first = render(0);
    expect(render(125).equals(first)).toBe(false);
    if (process.env.WORKSHOP_PROOF) writeFileSync(process.env.WORKSHOP_PROOF, first);
    works.machines[1]!.input = [];
    expect(render(0).equals(first)).toBe(false);
  });
  it('draws a machine by the look of its row: above its tiles, moving when it works, with a sign when it cannot', async () => {
    const art = await loadWorkshopArt(machines, async (name) => native(name));
    const canvas = createCanvas(160, 96), ctx = canvas.getContext('2d');
    const poses = { idle: 'idle', working: 'run', low_power: 'run', output_full: 'blocked', no_power: 'unpowered' } as const;
    const pictures = Object.entries(poses).map(([state, pose]) => {
      const saw = { ...machine('sawmill', 2, 4), state: state as Machine['state'] }, crusher = { ...machine('crusher', 6, 4), state: saw.state };
      expect(machinePose(saw, art.automation_sawmill!, saw)).toBe(pose);
      ctx.clearRect(0, 0, 160, 96);
      drawWorkshop(ctx as unknown as CanvasRenderingContext2D, { camera: { spaceId: 1, scale: 1, cameraX: 0, cameraY: 0 },
        works: { ...createWorks('a'), machines: [saw, crusher] }, catalogue: machines, art, items: {}, ms: 0 });
      const drawn = (x: number, y: number, width: number, height: number) => ctx.getImageData(x, y, width, height).data.some(Boolean);
      // The sawmill stands on tiles 2 to 4 and the crusher on 6 and 7; both rise above them and touch nothing beside or below.
      for (const tile of [2, 3, 4, 6, 7]) expect(drawn(tile * 16, 64, 16, 16)).toBe(true);
      expect(drawn(32, 36, 48, 12) && drawn(96, 24, 32, 16)).toBe(true);
      if (state !== 'output_full') expect([drawn(0, 0, 32, 96), drawn(80, 0, 16, 96), drawn(128, 0, 32, 96), drawn(0, 80, 160, 16)]).toEqual([false, false, false, false]);
      return canvas.toBuffer('image/png').toString('base64');
    });
    expect(new Set(pictures).size).toBe(4);
    const hopper = machine('hopper', 1, 1, 'south');
    expect(machinePose(hopper, art.automation_hopper!, { ...hopper, state: 'output_full' })).toBe('blocked_south');
    expect(machinePose(hopper, art.automation_hopper!)).toBe('idle_south');
    // The atlas keeps poses of one picture apart from those that move.
    const { image, metadata: { animations: { idle_south: still, ...moving } } } = art.automation_hopper!;
    expect(machinePose(hopper, { image, metadata: { ...art.automation_hopper!.metadata, animations: moving, states: { idle_south: still![0]! } } } as unknown as LoadedAsset)).toBe('idle_south');
    const done = { ...machine('sawmill', 2, 4), state: 'needs_input' as const, output: [{ kind: 'plank', count: 2 }] };
    expect(machinePose(done, art.automation_sawmill!, done)).toBe('done');
  });
  it('shows the storm in a jar that holds one, and lights the dark with it', async () => {
    const art = await loadWorkshopArt(machines, async (name) => native(name));
    const jar = (state: Machine['state'], left = 0): Machine => ({ ...machine('storm_jar', 2, 4), state, burning: left > 0 ? { kind: 'storm', left } : null });
    const seen = [jar('no_charge'), jar('idle', 9), jar('working', 9), jar('off', 9), jar('off')];
    expect(seen.map((m) => machineLook({ ...createWorks('a'), machines: [m] }, m, machines, art)?.animation)).toEqual(['unpowered', 'idle', 'run', 'idle', 'unpowered']);
    expect(seen.map((m) => workshopLights({ ...createWorks('a'), machines: [m] }, 1, machines).length)).toEqual([0, 1, 1, 1, 0]);
    expect(workshopLights({ ...createWorks('a'), machines: [jar('idle', 9)] }, 2, machines)).toEqual([]);
  });
  it('lights the dark with a fire that works, and only with that', () => {
    const fire = (kind: string, state: Machine['state'], burning: Machine['burning'] = { kind: 'coal', left: 9 }): Machine => ({ ...machine(kind, 2, 4, 'east'), state, burning });
    const seen = [fire('fed_furnace', 'working'), fire('boiler', 'working'), fire('fed_furnace', 'needs_input'), fire('fed_furnace', 'no_fuel', null), fire('horse_walk', 'working', { kind: 'wheat', left: 9 }), fire('sawmill', 'working', null)];
    expect(seen.map((m) => workshopLights({ ...createWorks('a'), machines: [m] }, 1, machines).length)).toEqual([1, 1, 0, 0, 0, 0]);
    expect(workshopLights({ ...createWorks('a'), machines: [seen[0]!] }, 1, machines)[0]).toMatchObject({ profile: 'flame', radiusTiles: 2.4 });
  });
  it('sorts machines that stand up with the people around them and leaves flat ones on the ground', async () => {
    const art = await loadWorkshopArt(machines, async (name) => native(name));
    const saw = machine('sawmill', 2, 4), hopper = machine('hopper', 6, 2, 'south'), belt = machine('belt_straight', 7, 2);
    const wheel = machine('waterwheel', 8, 4, 'north');
    // The bottom edge of the tiles each one stands on; the wheel turns in the water to the south of its axle.
    expect([saw, hopper, belt, wheel].map((m) => machineFootLine(m, machines))).toEqual([80, 48, null, 96]);
    expect(['shaft', 'splitter', 'merger', 'belt_corner'].map((kind) => machineFootLine(machine(kind, 1), machines))).toEqual([null, null, null, null]);
    const camera = { spaceId: 1, scale: 1, cameraX: 0, cameraY: 0 };
    const scene = { camera, works: { ...createWorks('a'), machines: [saw, hopper, belt] }, catalogue: machines, art, items: {}, ms: 0 };
    const items = workshopDepthItems(scene);
    expect(items.map(({ footY }) => footY)).toEqual([48, 80]);
    expect(workshopDepthItems({ ...scene, camera: { ...camera, spaceId: 2 } })).toEqual([]);
    const canvas = createCanvas(160, 96), ctx = canvas.getContext('2d');
    const drawn = (x: number, y: number, width: number, height: number) => ctx.getImageData(x, y, width, height).data.some(Boolean);
    // Each item paints its own machine and no other.
    items[0]!.draw(ctx as unknown as CanvasRenderingContext2D);
    expect([drawn(32, 32, 48, 48), drawn(96, 32, 16, 16), drawn(112, 32, 16, 16)]).toEqual([false, true, false]);
    ctx.clearRect(0, 0, 160, 96);
    drawWorkshopGround(ctx as unknown as CanvasRenderingContext2D, scene);
    expect([drawn(32, 32, 48, 48), drawn(96, 32, 16, 16), drawn(112, 32, 16, 16)]).toEqual([false, false, true]);
    // The outline of a new machine lies on free ground, and shows on top of a standing one it would overlap.
    const outline = (tileX: number, tileY: number) => placement(snapshot(saw, hopper, belt), { kind: 'hopper', spaceId: 1, tileX, tileY, direction: 'south' }, false);
    expect(workshopDepthItems({ ...scene, ghost: outline(5, 2) })).toHaveLength(2);
    expect(workshopDepthItems({ ...scene, ghost: outline(3, 4) }).at(-1)).toMatchObject({ footY: 80, depthOffset: 1 });
  });
});
