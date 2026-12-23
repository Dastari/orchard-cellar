import type { PointLight } from '@orchard/engine/lighting';
import { loadGeneratedAsset, selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import {
  footprint,
  key,
  machineAnchor,
  machineBounds,
  offset,
  rotate,
  visual,
  type Machine,
  type MachineCatalogue,
  type MachineState,
  type Plan,
  type Tile,
  type Works,
} from '@orchard/sim/automation';
import type { UiMachineWorldPicture } from '@orchard/ui/game';
import mappingJson from '../../assets/props/automation_mapping.json' with { type: 'json' };
import { incomingSide, machineGrid, outputs, type WorkshopPreview } from './workshop.js';

interface MachineArt {
  readonly asset: string;
  readonly icon: string;
  readonly idle: string;
  readonly run: string;
  /** Centre of the machine's first tile in the drawing. */
  readonly rootCenter: readonly number[];
}
/** Machines from before a row could name its own look. By machine and direction; `<direction>_left` is a belt that is fed from its other side. */
const mapping: Readonly<Record<string, Readonly<Record<string, MachineArt>>>> = mappingJson;

export interface WorkshopCamera {
  spaceId: number;
  cameraX: number;
  cameraY: number;
  scale: number;
}
export type WorkshopArt = Readonly<Record<string, LoadedAsset>>;
/** The art of every machine in the content: a new row with a `look` needs nothing here. */
export async function loadWorkshopArt(
  machines: MachineCatalogue,
  load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset,
): Promise<WorkshopArt> {
  const names = new Set([
    ...Object.values(mapping).flatMap((rows) => Object.values(rows).flatMap((row) => [row.asset, row.icon])),
    ...[...machines.machines.values()].flatMap(({ definition: { look } }) => (look ? [look.asset, look.icon] : [])),
  ]);
  return Object.fromEntries(await Promise.all([...names].map(async (name) => [name, await load(name)])));
}

export function workshopTile(camera: WorkshopCamera, x: number, y: number): Tile {
  const { spaceId, cameraX, cameraY, scale } = camera;
  return {
    spaceId,
    tileX: Math.floor((x + Math.round(cameraX * scale)) / (16 * scale)),
    tileY: Math.floor((y + Math.round(cameraY * scale)) / (16 * scale)),
  };
}

/** The outer four native pixels of a machine target the adjoining build cell.
 * Use workshopTile instead for inspection, including a wheel's water tile. */
export function workshopBuildTile(camera: WorkshopCamera, x: number, y: number, works: Works): Tile {
  const tile = workshopTile(camera, x, y);
  if (!works.machines.some((m) => key(m) === key(tile))) return tile;
  const dx = (x + Math.round(camera.cameraX * camera.scale)) / camera.scale - tile.tileX * 16 - 8;
  const dy = (y + Math.round(camera.cameraY * camera.scale)) / camera.scale - tile.tileY * 16 - 8;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return tile;
  return offset(tile, Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'west' : 'east') : dy < 0 ? 'north' : 'south');
}

type Grid = ReadonlyMap<string, Machine>;
export function workshopFrame(p: Plan, grid: Grid, machines: MachineCatalogue, input?: Plan['direction']): MachineArt | undefined {
  const rows = mapping[p.kind], left = rows?.[`${p.direction}_left`];
  return left && (input ?? incomingSide(p, grid, machines)) === rotate(p.direction, -1) ? left : rows?.[p.direction];
}

export function cargo(m: Machine, grid: Grid, machines: MachineCatalogue) {
  const { item, progressFraction } = visual(m, machines);
  if (!item) return null;
  const out = outputs(m, machines);
  const side = progressFraction < 0.5 ? incomingSide(m, grid, machines) : out[m.cursor % out.length]!;
  const end = offset(m, side);
  const distance = Math.abs(progressFraction - 0.5) * 16;
  return {
    item,
    x: m.tileX * 16 + 8 + (end.tileX - m.tileX) * distance,
    y: m.tileY * 16 + 8 + (end.tileY - m.tileY) * distance,
  };
}

function sprite(
  ctx: CanvasRenderingContext2D,
  asset: LoadedAsset | undefined,
  animation: string,
  ms: number,
  x: number,
  y: number,
  scale: number,
) {
  if (!asset) return;
  const fps = asset.metadata.animationMeta?.[animation]?.fps ?? 8;
  const frame = selectAtlasFrame(asset.metadata, animation, Math.floor((ms * fps) / 1000));
  if (frame)
    ctx.drawImage(
      asset.image,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      x,
      y,
      frame.width * scale,
      frame.height * scale,
    );
}

const POSES: Partial<Record<MachineState, string>> = {
  working: 'run', low_power: 'run', output_full: 'blocked', overloaded: 'blocked', no_power: 'unpowered', no_fuel: 'unpowered', no_water: 'unpowered', no_charge: 'unpowered',
};
const turns = ({ state }: Machine): boolean => state === 'working' || state === 'low_power' || state === 'overloaded';
/** A storm jar that holds nothing. One that is turned off says so only by what it holds. */
const emptyJar = (catalogue: MachineCatalogue, m?: Machine): boolean => m !== undefined && catalogue.machines.get(m.kind)?.engine.type === 'jar' && (m.state === 'no_charge' || m.state === 'off' && !m.burning);
/** The animation of a machine with a `look`. One that is drawn for each direction has it at the end of the name. */
export function machinePose(p: Plan, asset: LoadedAsset, m?: Machine, empty = false): string {
  const made = m !== undefined && m.state !== 'off' && m.output.length > 0;
  const pose = empty ? 'unpowered' : (m && POSES[m.state]) ?? (made ? 'done' : 'idle');
  return [`${pose}_${p.direction}`, pose, `idle_${p.direction}`].find((name) => selectAtlasFrame(asset.metadata, name)) ?? 'idle';
}

/** A machine as it stands in the world, for its window. Belts and shafts are laid in lines, so theirs is one. */
export function machineLook(works: Works, m: Machine, machines: MachineCatalogue, art: WorkshopArt): UiMachineWorldPicture | null {
  const spec = machines.machines.get(m.kind), asset = spec?.definition.look && art[spec.definition.look.asset];
  if (asset) return { asset, animation: machinePose(m, asset, m, emptyJar(machines, m)) };
  const frame = workshopFrame(m, machineGrid(works.machines, machines), machines), drawn = frame && art[frame.asset];
  if (!frame || !drawn) return null;
  const lies = m.kind === machines.belts.straight || (spec?.engine.type === 'shaft' && spec.at[m.direction].shaftOut.length === 1);
  return { asset: drawn, animation: turns(m) ? frame.run : frame.idle,
    ...(lies ? { run: m.direction === 'east' || m.direction === 'west' ? 'level' : 'upright' } : {}) };
}

export function drawWorkshopIcon(ctx: CanvasRenderingContext2D, art: WorkshopArt, machines: MachineCatalogue, kind: Plan['kind']) {
  ctx.imageSmoothingEnabled = false;
  const icon = machines.machines.get(kind)?.definition.look?.icon ?? mapping[kind]?.east?.icon;
  if (icon) sprite(ctx, art[icon], 'base', 0, 0, 0, 1);
}

/** The foot line at which people change from behind a machine to in front of it. Null for belts, shafts and
 * everything else that lies on the ground: people are always drawn over those. */
export function machineFootLine(p: Plan, machines: MachineCatalogue): number | null {
  const bounds = machineBounds(p, machines);
  return bounds === null ? null : machineAnchor(p, machines).bottom + bounds.line;
}

const STORM_LIGHT = { r: 158, g: 192, b: 255 };
/** The light of the storm in every full jar, in world pixels. */
export function workshopLights(works: Works, spaceId: number, catalogue: MachineCatalogue): PointLight[] {
  return works.machines.filter((m) => m.spaceId === spaceId && catalogue.machines.get(m.kind)?.engine.type === 'jar' && !emptyJar(catalogue, m)).map((m) => {
    const { middle, bottom } = machineAnchor(m, catalogue);
    return { worldX: middle, worldY: bottom - 14, receiverDirectionWorldY: bottom, radiusTiles: 3.4, color: STORM_LIGHT, strengthPerMille: 1000, profile: 'steady', elevationLayer: 0 };
  });
}

export interface WorkshopDepthItem {
  readonly footY: number;
  readonly depthOffset?: number;
  readonly tie: string;
  readonly elevationLayer: number;
  readonly depthPhase: 'entity';
  readonly draw: (ctx: CanvasRenderingContext2D) => void;
}

/** Camera offsets in world pixels. Pass art.itemIcons from the active overworld art. */
export interface WorkshopScene {
  readonly camera: WorkshopCamera;
  readonly works: Works;
  readonly catalogue: MachineCatalogue;
  readonly art: WorkshopArt;
  readonly items: WorkshopArt;
  readonly ms: number;
  readonly ghost?: WorkshopPreview | null;
  readonly selectedId?: number | undefined;
}

function workshopPainter({ camera, works, catalogue, art, items, ms, ghost, selectedId }: WorkshopScene) {
  const { scale, spaceId } = camera;
  const x = (v: number) => Math.round(v * scale) - Math.round(camera.cameraX * scale);
  const y = (v: number) => Math.round(v * scale) - Math.round(camera.cameraY * scale);
  const machines = works.machines.filter((m) => m.spaceId === spaceId).sort((a, b) => a.tileY - b.tileY);
  const grid = machineGrid(machines, catalogue);
  const draw = (ctx: CanvasRenderingContext2D, p: Plan, m?: Machine, input?: Plan['direction']) => {
    const spec = catalogue.machines.get(p.kind), look = spec?.definition.look && art[spec.definition.look.asset];
    if (look) {
      const { middle, bottom } = machineAnchor(p, catalogue);
      sprite(ctx, look, machinePose(p, look, m, emptyJar(catalogue, m)), ms, x(middle - look.anchor[0]), y(bottom - 1 - look.anchor[1]), scale);
      return;
    }
    const row = workshopFrame(p, grid, catalogue, input);
    if (!row) return;
    sprite(
      ctx,
      art[row.asset],
      m && turns(m) ? row.run : row.idle,
      ms,
      x(p.tileX * 16 + 8 - row.rootCenter[0]!),
      y(p.tileY * 16 + 8 - row.rootCenter[1]!),
      scale,
    );
  };
  const mark = (ctx: CanvasRenderingContext2D, t: Tile, color: string, columns = 1, rows = 1) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = scale;
    ctx.strokeRect(x(t.tileX * 16) + scale / 2, y(t.tileY * 16) + scale / 2, (columns * 16 - 1) * scale, (rows * 16 - 1) * scale);
  };
  /** The goods on a machine, and its outline when it is selected or full. */
  const goods = (ctx: CanvasRenderingContext2D, m: Machine) => {
    const parcel = cargo(m, grid, catalogue);
    if (parcel) sprite(ctx, items[parcel.item], 'base', 0, x(parcel.x - 4), y(parcel.y - 4), scale / 2);
    if (m.state === 'output_full' || m.id === selectedId) {
      const tiles = catalogue.machines.get(m.kind)?.definition.look ? footprint(m, catalogue) : [m];
      const xs = tiles.map(({ tileX }) => tileX), ys = tiles.map(({ tileY }) => tileY), left = Math.min(...xs), top = Math.min(...ys);
      mark(ctx, { spaceId, tileX: left, tileY: top }, m.state === 'output_full' ? '#ff8f5e' : '#ffe98a', Math.max(...xs) - left + 1, Math.max(...ys) - top + 1);
    }
  };
  const outline = (ctx: CanvasRenderingContext2D) => {
    if (!ghost || ghost.plan.spaceId !== spaceId) return;
    ctx.globalAlpha *= 0.65;
    if (ghost.pieces) {
      for (const piece of ghost.pieces) {
        const kind = piece.shape === 'corner' ? catalogue.belts.corner : catalogue.belts.straight;
        if (kind) draw(ctx, { ...piece, kind, direction: piece.output }, undefined, piece.input);
      }
    } else draw(ctx, ghost.plan);
    for (const tile of ghost.tiles) mark(ctx, tile, ghost.error ? '#ff8f5e' : '#b4e07c');
    const ports = outputs(ghost.plan, catalogue);
    if (catalogue.machines.get(ghost.plan.kind)?.engine.type !== 'wheel') ports.push(incomingSide(ghost.plan, grid, catalogue));
    const at = catalogue.machines.get(ghost.plan.kind)?.at[ghost.plan.direction];
    for (const d of ports) {
      const out = outputs(ghost.plan, catalogue).includes(d);
      // The belt or shaft may meet another tile than the first one.
      const port = [...(out ? at?.goodsOut ?? [] : at?.goodsIn ?? []), ...(at?.shaftOut ?? []), ...(at?.shaftIn ?? [])].find(({ side }) => side === d);
      const start = { ...ghost.plan, tileX: ghost.plan.tileX + (port?.x ?? 0), tileY: ghost.plan.tileY + (port?.y ?? 0) };
      const end = offset(start, d);
      ctx.fillStyle = out ? '#ffe98a' : '#7cc0e8';
      ctx.fillRect(
        x((end.tileX + start.tileX) * 8 + 6),
        y((end.tileY + start.tileY) * 8 + 6),
        4 * scale,
        4 * scale,
      );
    }
  };
  /** The line of the standing machine the new one would overlap, whose picture would otherwise hide the outline. */
  const outlineLine = () => {
    const lines = ghost?.plan.spaceId !== spaceId ? [] : ghost.tiles.flatMap((tile) => {
      const under = grid.get(key(tile)), line = under ? machineFootLine(under, catalogue) : null;
      return line === null ? [] : [line];
    });
    return lines.length === 0 ? null : Math.max(...lines);
  };
  const within = (paint: (ctx: CanvasRenderingContext2D) => void) => (ctx: CanvasRenderingContext2D) => {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    paint(ctx);
    ctx.restore();
  };
  return { machines, draw, goods, outline, outlineLine, within };
}

/** What people are always drawn over: belts, shafts, their goods, and the outline of a new machine on free ground. */
export function drawWorkshopGround(ctx: CanvasRenderingContext2D, scene: WorkshopScene) {
  const { machines, draw, goods, outline, outlineLine, within } = workshopPainter(scene);
  const flat = machines.filter((m) => machineFootLine(m, scene.catalogue) === null);
  within(() => {
    for (const m of flat) draw(ctx, m, m);
    for (const m of flat) goods(ctx, m);
    if (outlineLine() === null) outline(ctx);
  })(ctx);
}

/** The machines that stand up, for the world's painter to sort between the people around them. */
export function workshopDepthItems(scene: WorkshopScene): WorkshopDepthItem[] {
  const { machines, draw, goods, outline, outlineLine, within } = workshopPainter(scene);
  const place = { elevationLayer: 0, depthPhase: 'entity' as const }, line = outlineLine();
  return [
    ...machines.flatMap((m) => {
      const footY = machineFootLine(m, scene.catalogue);
      return footY === null ? [] : [{ ...place, footY, tie: `machine:${m.id}`, draw: within((ctx) => { draw(ctx, m, m); goods(ctx, m); }) }];
    }),
    ...(line === null ? [] : [{ ...place, footY: line, depthOffset: 1, tie: 'machine:outline', draw: within(outline) }]),
  ];
}

/** A whole workshop with nobody in it. */
export function drawWorkshop(ctx: CanvasRenderingContext2D, scene: WorkshopScene) {
  drawWorkshopGround(ctx, scene);
  for (const item of workshopDepthItems(scene).sort((a, b) => a.footY - b.footY)) item.draw(ctx);
}
