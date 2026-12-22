import { loadGeneratedAsset, selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import {
  key,
  offset,
  rotate,
  visual,
  type Machine,
  type MachineCatalogue,
  type Plan,
  type Tile,
  type Works,
} from '@orchard/sim/automation';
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
/** By machine and direction; `<direction>_left` is a belt that is fed from its other side. */
const mapping: Readonly<Record<string, Readonly<Record<string, MachineArt>>>> = mappingJson;

export interface WorkshopCamera {
  spaceId: number;
  cameraX: number;
  cameraY: number;
  scale: number;
}
export type WorkshopArt = Readonly<Record<string, LoadedAsset>>;
export async function loadWorkshopArt(
  load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset,
): Promise<WorkshopArt> {
  const names = new Set(
    Object.values(mapping).flatMap((rows) => Object.values(rows).flatMap((row) => [row.asset, row.icon])),
  );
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

export function drawWorkshopIcon(ctx: CanvasRenderingContext2D, art: WorkshopArt, kind: Plan['kind']) {
  ctx.imageSmoothingEnabled = false;
  const icon = mapping[kind]?.east?.icon;
  if (icon) sprite(ctx, art[icon], 'base', 0, 0, 0, 1);
}

/** Camera offsets in world pixels. Pass art.itemIcons from the active overworld art. */
export function drawWorkshop(
  ctx: CanvasRenderingContext2D,
  camera: WorkshopCamera,
  works: Works,
  catalogue: MachineCatalogue,
  art: WorkshopArt,
  items: WorkshopArt,
  ms: number,
  ghost?: WorkshopPreview | null,
  selectedId?: number,
) {
  const { scale, spaceId } = camera;
  const x = (v: number) => Math.round(v * scale) - Math.round(camera.cameraX * scale);
  const y = (v: number) => Math.round(v * scale) - Math.round(camera.cameraY * scale);
  const machines = works.machines.filter((m) => m.spaceId === spaceId).sort((a, b) => a.tileY - b.tileY);
  const grid = machineGrid(machines, catalogue);
  const draw = (p: Plan, running: boolean, input?: Plan['direction']) => {
    const row = workshopFrame(p, grid, catalogue, input);
    if (!row) return;
    sprite(
      ctx,
      art[row.asset],
      running ? row.run : row.idle,
      ms,
      x(p.tileX * 16 + 8 - row.rootCenter[0]!),
      y(p.tileY * 16 + 8 - row.rootCenter[1]!),
      scale,
    );
  };
  const mark = (t: Tile, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = scale;
    ctx.strokeRect(x(t.tileX * 16) + scale / 2, y(t.tileY * 16) + scale / 2, 15 * scale, 15 * scale);
  };
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const m of machines) draw(m, m.state === 'working' || m.state === 'low_power');
  for (const m of machines) {
    const parcel = cargo(m, grid, catalogue);
    if (parcel) sprite(ctx, items[parcel.item], 'base', 0, x(parcel.x - 4), y(parcel.y - 4), scale / 2);
    if (m.state === 'output_full' || m.id === selectedId) mark(m, m.state === 'output_full' ? '#ff8f5e' : '#ffe98a');
  }
  if (ghost && ghost.plan.spaceId === spaceId) {
    ctx.globalAlpha *= 0.65;
    if (ghost.pieces) {
      for (const piece of ghost.pieces) {
        const kind = piece.shape === 'corner' ? catalogue.belts.corner : catalogue.belts.straight;
        if (kind) draw({ ...piece, kind, direction: piece.output }, false, piece.input);
      }
    } else draw(ghost.plan, false);
    for (const tile of ghost.tiles) mark(tile, ghost.error ? '#ff8f5e' : '#b4e07c');
    const ports = outputs(ghost.plan, catalogue);
    if (catalogue.machines.get(ghost.plan.kind)?.engine.type !== 'wheel') ports.push(incomingSide(ghost.plan, grid, catalogue));
    for (const d of ports) {
      const end = offset(ghost.plan, d);
      ctx.fillStyle = outputs(ghost.plan, catalogue).includes(d) ? '#ffe98a' : '#7cc0e8';
      ctx.fillRect(
        x((end.tileX + ghost.plan.tileX) * 8 + 6),
        y((end.tileY + ghost.plan.tileY) * 8 + 6),
        4 * scale,
        4 * scale,
      );
    }
  }
  ctx.restore();
}
