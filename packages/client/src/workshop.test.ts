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
  drawWorkshopIcon,
  loadWorkshopArt,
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
    selected: { kind: 'wood', count: 1 },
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
    const ui = new Workshop(
      () => state,
      (c, revision) => {
        if (c.op === 'belts') throw new Error('Unexpected belt run');
        const result = command(state.works, revision, site, bag, c);
        if (!result.ok) throw Error(result.error);
        bag = result.inventory;
        state.works = result.works;
      },
    );
    const tile = machine('hand_mill', 2);
    ui.choose('hand_mill');
    ui.activate(tile);
    ui.select(tile);
    ui.act('deposit');
    ui.act('stop');
    expect(ui.machine?.enabled).toBe(false);
    ui.act('start');
    for (let n = 0; n < 4; n++) ui.act('crank');
    ui.act('withdraw', { kind: 'plank', count: 1 });
    expect(ui.machine?.output).toEqual([{ kind: 'plank', count: 3 }]);
    ui.act('remove');
    expect(ui.machine).toBeUndefined();
  });
});

// Pack only the native frames exercised here, preserving their source pixels.
function native(name: string) {
  const source = JSON.parse(
    readFileSync(new URL('../../assets/props/' + name + '.sprite.json', import.meta.url), 'utf8'),
  ) as { size: [number, number]; frames: Record<string, string[][]> };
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
            ctx.fillStyle = palette.colors[pixel as keyof typeof palette.colors];
            ctx.fillRect(x + i, y, 1, 1);
          }),
        );
        return { x, y: 0, width, height, durationTicks: 1 };
      }),
    ]),
  );
  return { image, metadata: { animations } } as unknown as LoadedAsset;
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
    const art = await loadWorkshopArt(async (name) => native(name));
    const items = { wood: native('item_cf_wood') };
    const canvas = createCanvas(288, 128),
      ctx = canvas.getContext('2d');
    const context = ctx as unknown as CanvasRenderingContext2D;
    const camera = { spaceId: 1, scale: 1, cameraX: 0, cameraY: 0 };
    const row = parts.map((kind, i) => machine(kind, i + 2, 3));
    const hopper = machine('hopper', 3, 6),
      belt = machine('belt_straight', 4, 6);
    hopper.input = [{ kind: 'wood', count: 1 }];
    const works = step(step(snapshot(hopper, belt, machine('bin', 5, 6)).works, site), site);
    const render = (ms: number) => {
      ctx.clearRect(0, 0, 288, 128);
      parts.forEach((_, i) => {
        ctx.save();
        ctx.translate((i + 2) * 16, 0);
        drawWorkshopIcon(context, art, parts[i]!);
        ctx.restore();
        expect(ctx.getImageData((i + 2) * 16, 0, 16, 16).data.some(Boolean)).toBe(true);
      });
      drawWorkshop(context, camera, { ...works, machines: [...row, ...works.machines] }, machines, art, items, ms);
      for (const m of row) expect(ctx.getImageData(m.tileX * 16, 48, 16, 16).data.some(Boolean)).toBe(true);
      return canvas.toBuffer('image/png');
    };
    const first = render(0);
    expect(render(125).equals(first)).toBe(false);
    if (process.env.WORKSHOP_PROOF) writeFileSync(process.env.WORKSHOP_PROOF, first);
    works.machines[1]!.input = [];
    expect(render(0).equals(first)).toBe(false);
  });
});
