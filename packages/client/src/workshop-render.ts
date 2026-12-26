import { TORCH_LIGHT, type PointLight } from '@orchard/engine/lighting';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { terrainLyingMapY, type TerrainArray } from '@orchard/engine/terrain-sampling';
import { loadGeneratedAsset, selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import {
  WORK_PER_TICK,
  feet,
  footprint,
  key,
  machineAnchor,
  machineBounds,
  offset,
  rotate,
  visual,
  type LandHeights,
  type Machine,
  type MachineCatalogue,
  type MachineSpec,
  type MachineState,
  type Plan,
  type Tile,
  type Works,
} from '@orchard/sim/automation';
import type { UiMachineWorldPicture } from '@orchard/ui/game';
import mappingJson from '../../assets/props/automation_mapping.json' with { type: 'json' };
import { bridgeGoods, bridgePlace } from './workshop-bridge.js';
import { LEVEL_PIXELS, bucketOf, cliffAssets, cliffGoods, cliffOf, cliffPieces, runOf, seenTile } from './workshop-cliff.js';
import { armPose, partAsset, partOf, pipeJoins, sailsFrame, sorterFrame, sorterSide } from './workshop-parts.js';
import { ROPE_FRAMES, ropePicture } from './workshop-rope.js';
import { incomingSide, machineGrid, machinePorts, outputs, type WorkshopPreview } from './workshop.js';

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
/** What the assets of a trestle end in: one tile of it over water, and the posts between two such tiles. */
const SPAN = '_span', PILE = '_pile';
/** The art of every machine in the content: a new row with a `look` needs nothing here. */
export async function loadWorkshopArt(
  machines: MachineCatalogue,
  load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset,
): Promise<WorkshopArt> {
  const names = new Set([
    ...Object.values(mapping).flatMap((rows) => Object.values(rows).flatMap((row) => [row.asset, row.icon])),
    ...[...machines.machines.values()].flatMap(({ definition: { look } }) => (look ? [look.asset, look.icon] : [])),
    ...[...machines.machines.values()].flatMap((spec) => partAsset(spec) ?? []),
    ...[...machines.machines.values()].flatMap(({ definition: { look }, span }) => (
      look && span?.kind === 'trestle' ? [look.asset + SPAN, look.asset + PILE] : look && span?.kind === 'cliff' ? cliffAssets(look.asset, span.up) : [])),
  ]);
  return Object.fromEntries(await Promise.all([...names].map(async (name) => [name, await load(name)])));
}

/** `heights`: null or left out where all land is flat. On a hill the tile that is seen there, and on rock the edge above it. */
export function workshopTile(camera: WorkshopCamera, x: number, y: number, heights?: LandHeights | null): Tile {
  const { spaceId, cameraX, cameraY, scale } = camera;
  const tile = {
    spaceId,
    tileX: Math.floor((x + Math.round(cameraX * scale)) / (16 * scale)),
    tileY: Math.floor((y + Math.round(cameraY * scale)) / (16 * scale)),
  };
  return seenTile(tile, heights);
}

/** The outer four native pixels of a machine target the adjoining build cell.
 * Use workshopTile instead for inspection, including a wheel's water tile. */
export function workshopBuildTile(camera: WorkshopCamera, x: number, y: number, works: Works, heights?: LandHeights | null): Tile {
  const tile = workshopTile(camera, x, y, heights);
  if (!works.machines.some((m) => key(m) === key(tile))) return tile;
  const dx = (x + Math.round(camera.cameraX * camera.scale)) / camera.scale - tile.tileX * 16 - 8;
  const dy = (y + Math.round(camera.cameraY * camera.scale)) / camera.scale + (heights?.level(tile) ?? 0) * LEVEL_PIXELS - tile.tileY * 16 - 8;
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
  const spec = machines.machines.get(m.kind);
  // An arm holds its goods itself.
  if (!item || !spec || spec.engine.type === 'belt' && spec.engine.grabs) return null;
  const out = spec.engine.type === 'belt' && spec.engine.sorts ? [sorterSide(m, spec, machines, item)] : outputs(m, machines);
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
  held?: number,
) {
  if (!asset) return;
  const fps = asset.metadata.animationMeta?.[animation]?.fps ?? 8;
  const frame = selectAtlasFrame(asset.metadata, animation, held ?? Math.floor((ms * fps) / 1000));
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
  if (m?.state === 'off' && selectAtlasFrame(asset.metadata, `open_${p.direction}`)) return `open_${p.direction}`;
  return [`${pose}_${p.direction}`, pose, `idle_${p.direction}`].find((name) => selectAtlasFrame(asset.metadata, name)) ?? 'idle';
}

/** The pieces of a machine on a cliff, from the edge down. None for any other. */
const cliffPiecesOf = (p: Plan, { definition: { look }, span }: MachineSpec) => (look && span?.kind === 'cliff' ? cliffPieces(p, look.asset, span.up) : []);

/** A machine as it stands in the world, for its window. Belts and shafts are laid in lines, so theirs is one. */
export function machineLook(works: Works, m: Machine, machines: MachineCatalogue, art: WorkshopArt): UiMachineWorldPicture | null {
  const spec = machines.machines.get(m.kind), stands = spec && cliffPiecesOf(m, spec).at(spec.span?.up ? -1 : 0);
  if (stands) return art[stands.asset] ? { asset: art[stands.asset]!, animation: machinePose({ ...m, direction: stands.facing }, art[stands.asset]!, m) } : null;
  const asset = spec?.definition.look && art[spec.definition.look.asset];
  if (asset) return { asset, animation: spec.engine.type === 'pipe' ? `m${pipeJoins(m, machineGrid(works.machines, machines), machines)}` : machinePose(m, asset, m, emptyJar(machines, m)) };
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
/** The mouth of a furnace and of a boiler: as warm as a torch, and smaller, so that a works at night stays a dark place. */
const FIRE_RADIUS = 2.4;
/** What shines by itself, in world pixels: the storm in every full jar, and the fire in a furnace or a boiler at work. */
export function workshopLights(works: Works, spaceId: number, catalogue: MachineCatalogue, heights?: LandHeights | null): PointLight[] {
  return works.machines.flatMap((m): PointLight[] => {
    const type = catalogue.machines.get(m.kind)?.engine.type; if (m.spaceId !== spaceId) return [];
    const storm = type === 'jar' && !emptyJar(catalogue, m), fire = (type === 'process' || type === 'boiler') && m.burning !== null && turns(m);
    if (!storm && !fire) return [];
    const { middle, bottom: line } = machineAnchor(m, catalogue), level = heights?.level(m) ?? 0, bottom = line - level * LEVEL_PIXELS;
    return [{ worldX: middle, worldY: bottom - 14, receiverDirectionWorldY: bottom, radiusTiles: storm ? 3.4 : FIRE_RADIUS, color: storm ? STORM_LIGHT : TORCH_LIGHT, strengthPerMille: 1000, profile: storm ? 'steady' : 'flame', elevationLayer: level }];
  });
}

type LyingOn = { readonly tileX: number; readonly tileY: number };
export interface WorkshopDepthItem {
  readonly footY: number;
  readonly depthOffset?: number;
  readonly tie: string;
  readonly elevationLayer: number;
  readonly depthPhase: 'surface' | 'entity';
  /** The tile it lies on, for whatever lies on a hill. */
  readonly on?: LyingOn;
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
  /** Left out where all land is flat. */
  readonly heights?: LandHeights | null | undefined;
}

/** Something of a machine: the line on the map by which it sorts, its level there, and the level it is drawn at. */
interface Part { readonly line: number; readonly level: number; readonly lift?: number; readonly on?: LyingOn; readonly draw: (ctx: CanvasRenderingContext2D) => void }

function workshopPainter({ camera, works, catalogue, art, items, ms, ghost, selectedId, heights }: WorkshopScene) {
  const { scale, spaceId } = camera;
  const x = (v: number) => Math.round(v * scale) - Math.round(camera.cameraX * scale);
  const y = (v: number) => Math.round(v * scale) - Math.round(camera.cameraY * scale);
  const machines = works.machines.filter((m) => m.spaceId === spaceId).sort((a, b) => a.tileY - b.tileY);
  const grid = machineGrid(machines, catalogue);
  const levelAt = (tile: { readonly tileX: number; readonly tileY: number }) => heights?.level(tile) ?? 0;
  /** Paints higher up, for what stands on a hill. */
  const lifted = (ctx: CanvasRenderingContext2D, level: number, paint: () => void) => {
    ctx.translate(0, -level * LEVEL_PIXELS * scale);
    paint();
    ctx.translate(0, level * LEVEL_PIXELS * scale);
  };
  const paint = (ctx: CanvasRenderingContext2D, part: Part) => lifted(ctx, part.lift ?? part.level, () => part.draw(ctx));
  const draw = (ctx: CanvasRenderingContext2D, p: Plan, m?: Machine, input?: Plan['direction']) => {
    const spec = catalogue.machines.get(p.kind), look = spec?.definition.look && art[spec.definition.look.asset];
    if (look) {
      const { middle, bottom } = machineAnchor(p, catalogue);
      const pose = spec.engine.type === 'pipe' ? `m${pipeJoins(p, grid, catalogue)}` : machinePose(p, look, m, emptyJar(catalogue, m)), part = partOf(p, m, spec, catalogue), over = part && art[part.asset];
      const sails = spec.engine.type === 'windmill' && pose === 'run' ? sailsFrame(ms, works.tick) : undefined;
      stand(ctx, look, pose, middle, bottom, sails ?? (m && sorterFrame(m, spec, catalogue)));
      if (part && over) stand(ctx, over, part.animation, middle, bottom, part.frame);
      if (m && spec.engine.type === 'belt' && spec.engine.grabs) {
        const { holds, x: dx, y: dy } = armPose(m, catalogue);
        if (holds) sprite(ctx, items[holds], 'base', 0, x(middle + dx - 4), y(bottom - 8 + dy - 3), scale / 2);
      }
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
  const isBridge = (p: Plan) => catalogue.machines.get(p.kind)?.span?.kind === 'bridge';
  /** A belt that goes over another one, with what lies on it. */
  const bridge = (ctx: CanvasRenderingContext2D, p: Plan, m?: Machine) => {
    const spec = catalogue.machines.get(p.kind)!, asset = art[spec.definition.look?.asset ?? ''], { middle, bottom } = bridgePlace(p);
    if (asset) stand(ctx, asset, machinePose(p, asset, m), middle, bottom);
    if (!m || spec.engine.type !== 'belt') return;
    for (const [i, place] of (m.places ?? []).entries()) {
      const at = bridgeGoods(m, place / (spec.engine.travelTicks * WORK_PER_TICK)), icon = items[m.input[i]?.kind ?? ''];
      sprite(ctx, icon, 'base', 0, x(at.x - 4), y(at.y - 4), scale / 2);
    }
  };
  const stand = (ctx: CanvasRenderingContext2D, asset: LoadedAsset, pose: string, middle: number, bottom: number, held?: number) =>
    sprite(ctx, asset, pose, ms, x(middle - asset.anchor[0]), y(bottom - 1 - asset.anchor[1]), scale, held);
  const mark = (ctx: CanvasRenderingContext2D, t: Tile, color: string, columns = 1, rows = 1) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = scale;
    ctx.strokeRect(x(t.tileX * 16) + scale / 2, y(t.tileY * 16) + scale / 2, (columns * 16 - 1) * scale, (rows * 16 - 1) * scale);
  };
  /** A machine on a cliff, its goods and its outlines. Null for any other. */
  const cliff = (p: Plan, m?: Machine): Part[] | null => {
    const spec = catalogue.machines.get(p.kind), pieces = spec ? cliffPiecesOf(p, spec) : [];
    if (!spec?.span || pieces.length === 0) return null;
    const { up } = spec.span, { edge, foot, drop } = cliffOf(p, up), low = levelAt(drop > 0 ? foot : p), look = spec.definition.look!.asset, onRock = runOf(look);
    const raised = (part: Part): Part => ({ ...part, level: low + part.level, lift: low + (part.lift ?? part.level) });
    const parts = pieces.flatMap(({ asset: name, facing, middle, bottom, ...place }) => {
      const asset = art[name];
      return asset ? [raised({ ...place, draw: (ctx) => {
        // On the rock it throws a narrow shadow to its right.
        if (name === onRock && facing === 'south') {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
          ctx.fillRect(x(middle + 7), y(bottom - 16), 3 * scale, 16 * scale);
        }
        stand(ctx, asset, machinePose({ ...p, direction: facing }, asset, m), middle, bottom);
      } })] : [];
    });
    if (!m) return parts;
    const { engine } = spec, tile = engine.type === 'belt' ? engine.travelTicks * WORK_PER_TICK : 1, from = incomingSide(m, grid, catalogue), bucket = art[bucketOf(look)];
    for (const [i, place] of (m.places ?? []).entries()) {
      const at = cliffGoods(m, up, place / tile, from), icon = items[m.input[i]?.kind ?? ''];
      if (at) parts.push(raised({ line: at.line, level: at.level, lift: at.lift, draw: (ctx) => {
        sprite(ctx, icon, 'base', 0, x(at.x - 4), y(at.y - (at.bucket ? 6 : 4)), scale / 2);
        if (at.bucket) sprite(ctx, bucket, 'idle', 0, x(at.x - 5), y(at.y - 2.5), scale);
      } }));
    }
    const color = outlineOf(m);
    if (color) for (const [tile, level] of [[edge, drop], [foot, 0]] as const) parts.push(raised({ line: tile.tileY * 16 + 16.3, level, draw: (ctx) => mark(ctx, tile, color) }));
    return parts;
  };
  /** What hangs between the two feet of a machine, each piece with the line it sorts by. Nothing of it blocks anybody. */
  const between = (p: Plan, m?: Machine): Part[] => {
    const spec = catalogue.machines.get(p.kind), { end } = p;
    if (!end || !spec?.span) return [];
    if (spec.span.kind === 'rope') {
      const rope = ropeBetween(p, end, m), lift = levelAt(p), high = levelAt({ tileX: end[0], tileY: end[1] }) - lift;
      const across = (end[0] - p.tileX) * 16, along = (end[1] - p.tileY) * 16, seen = along - high * LEVEL_PIXELS;
      return (rope?.parts ?? []).map((part) => {
        const paint = (ctx: CanvasRenderingContext2D) => piece(ctx, p, rope!.sheet, part);
        if (high === 0) return { line: p.tileY * 16 + part.line, level: lift, draw: paint };
        // From high to low ground: each piece sorts by the ground below it.
        const way = Math.abs(across) > Math.abs(seen) ? ((part.left + part.width / 2) / 2 - 8) / across : (part.line - 16) / seen, t = Math.max(0, Math.min(1, way));
        const line = p.tileY * 16 + 16 + along * t;
        return { line, level: levelAt({ tileX: Math.floor((p.tileX * 16 + 8 + across * t) / 16), tileY: Math.ceil(line / 16) - 1 }), lift, draw: paint };
      });
    }
    const look = spec.definition.look?.asset ?? '', flat = p.tileY === end[1], direction = flat ? 'east' as const : 'south' as const, level = levelAt(p);
    const tiles = footprint(p, catalogue).slice(2).sort((a, b) => a.tileX - b.tileX || a.tileY - b.tileY), span = art[look + SPAN], pile = art[look + PILE];
    return tiles.flatMap(({ tileX, tileY }, i) => {
      const middle = tileX * 16 + 8, bottom = tileY * 16 + 16;
      return [
        // Posts after every second tile, so that a boat finds an opening of two.
        ...(pile && i % 2 === 1 && i < tiles.length - 1 ? [{ level, line: flat ? bottom : bottom - 1,
          draw: (ctx: CanvasRenderingContext2D) => (flat ? stand(ctx, pile, direction, middle + 8, bottom) : stand(ctx, pile, direction, middle, bottom + 8)) }] : []),
        ...(span ? [{ level, line: bottom + 0.1, draw: (ctx: CanvasRenderingContext2D) => stand(ctx, span, machinePose({ ...p, direction }, span, m), middle, bottom) }] : []),
      ];
    });
  };
  /** Null for two wheels that are seen in the same place, one behind the hill of the other. */
  const ropeBetween = (p: Plan, end: readonly [number, number], m?: Machine) => {
    const across = end[0] - p.tileX, seen = end[1] - p.tileY - levelAt({ tileX: end[0], tileY: end[1] }) + levelAt(p);
    return across || seen ? ropePicture(across, seen, m && turns(m) && m.state !== 'overloaded' ? Math.floor(ms * 8 / 1000) % ROPE_FRAMES : null) : null;
  };
  /** A piece of rope, two pixels of its sheet to one of the world. */
  const piece = (ctx: CanvasRenderingContext2D, p: Plan, sheet: HTMLCanvasElement, at: { left: number; top: number; width: number; height: number; sheetX: number }) => {
    if (at.width > 0) ctx.drawImage(sheet, at.sheetX, 0, at.width, at.height, x(p.tileX * 16 + at.left / 2), y(p.tileY * 16 + at.top / 2), at.width * scale / 2, at.height * scale / 2);
  };
  /** The shadow of what stands in two places, and of what hangs between. */
  const shade = (p: Plan): Part[] => {
    const { end } = p, spec = catalogue.machines.get(p.kind);
    if (!end || !spec?.span || spec.span.kind === 'bridge') return [];
    const standing = feet(p).map((foot) => ({ foot, on: foot, level: levelAt(foot), line: foot.tileY * 16 + 16 })), front = standing.reduce((a, b) => (b.line > a.line ? b : a)).foot;
    if (spec.span.kind === 'rope') {
      const rope = ropeBetween(p, end), [first, second] = standing;
      return [...standing.map(({ foot, ...place }) => ({ ...place, draw: (ctx: CanvasRenderingContext2D) => {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.beginPath();
        ctx.ellipse(x(foot.tileX * 16 + 10), y(foot.tileY * 16 + 12), 15 * scale, 7.5 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
      } })),
      // Over a cliff the shadow of the rope would have to climb the rock.
      ...(rope && first!.level === second!.level ? [{ on: front, level: first!.level, line: Math.max(first!.line, second!.line), draw: (ctx: CanvasRenderingContext2D) => piece(ctx, p, rope.sheet, rope.shadow) }] : [])];
    }
    const left = Math.min(p.tileX, end[0]) * 16, top = Math.min(p.tileY, end[1]) * 16, wide = Math.abs(end[0] - p.tileX) * 16, high = Math.abs(end[1] - p.tileY) * 16;
    return [
      ...(spec.span.kind === 'trestle' ? [{ on: front, level: levelAt(p), line: top + high + 16, draw: (ctx: CanvasRenderingContext2D) => {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
        if (wide > 0) ctx.fillRect(x(left + 16), y(top + 10), (wide - 16) * scale, 4 * scale);
        else ctx.fillRect(x(left + 7), y(top + 16), 8 * scale, (high - 16) * scale);
      } }] : []),
      ...standing.map(({ foot, ...place }) => ({ ...place, draw: (ctx: CanvasRenderingContext2D) => {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.fillRect(x(foot.tileX * 16 + 2), y(foot.tileY * 16 + 13), 15.5 * scale, 4 * scale);
      } })),
    ];
  };
  const outlineOf = (m: Machine) => (m.state === 'output_full' ? '#ff8f5e' : m.id === selectedId ? '#ffe98a' : null);
  /** The goods on a machine, and its outline when it is selected or full. */
  const goods = (ctx: CanvasRenderingContext2D, m: Machine) => {
    const parcel = isBridge(m) ? null : cargo(m, grid, catalogue), color = outlineOf(m);
    if (parcel) sprite(ctx, items[parcel.item], 'base', 0, x(parcel.x - 4), y(parcel.y - 4), scale / 2);
    if (color) {
      const { definition, span } = catalogue.machines.get(m.kind) ?? {}, tiles = definition?.look && (!span || span.kind === 'bridge') ? footprint(m, catalogue) : [m];
      const xs = tiles.map(({ tileX }) => tileX), ys = tiles.map(({ tileY }) => tileY), left = Math.min(...xs), top = Math.min(...ys);
      mark(ctx, { spaceId, tileX: left, tileY: top }, color, Math.max(...xs) - left + 1, Math.max(...ys) - top + 1);
    }
  };
  const outline = (ctx: CanvasRenderingContext2D) => {
    if (!ghost || ghost.plan.spaceId !== spaceId) return;
    const { plan } = ghost, spec = catalogue.machines.get(plan.kind);
    ctx.globalAlpha *= 0.65;
    if (ghost.pieces) {
      for (const piece of ghost.pieces) {
        const kind = piece.shape === 'corner' ? catalogue.belts.corner : catalogue.belts.straight;
        if (kind) lifted(ctx, levelAt(piece), () => draw(ctx, { ...piece, kind, direction: piece.output }, undefined, piece.input));
      }
    } else {
      const parts = isBridge(plan) ? [{ line: 0, level: levelAt(plan), draw: (over: CanvasRenderingContext2D) => bridge(over, plan) }] : cliff(plan);
      if (parts) for (const part of parts) paint(ctx, part);
      else {
        for (const foot of feet(plan)) lifted(ctx, levelAt(foot), () => draw(ctx, foot));
        if (ghost.error !== 'too_far' && ghost.error !== 'too_close') for (const part of between(plan)) paint(ctx, part);
      }
    }
    for (const tile of ghost.tiles) lifted(ctx, levelAt(tile), () => mark(ctx, tile, ghost.error ? '#ff8f5e' : '#b4e07c'));
    const dot = (from: Tile, to: Tile, color: string) => lifted(ctx, levelAt(from), () => {
      ctx.fillStyle = color;
      ctx.fillRect(x((to.tileX + from.tileX) * 8 + 6), y((to.tileY + from.tileY) * 8 + 6), 4 * scale, 4 * scale);
    });
    if (spec?.span && spec.engine.type !== 'belt') {
      // Power may come in and go out at every side that takes a shaft.
      for (const foot of feet(plan)) for (const { side } of spec.at[foot.direction].shaftOut) dot(foot, offset(foot, side), '#ffe98a');
      return;
    }
    const ports = outputs(plan, catalogue);
    if (spec?.engine.type !== 'wheel') ports.push(...(spec?.span ? spec.at[plan.direction].goodsIn.map(({ side }) => side) : [incomingSide(plan, grid, catalogue)]));
    const at = machinePorts(plan, catalogue);
    ports.forEach((d, i) => {
      const out = i < outputs(plan, catalogue).length;
      // The belt or shaft may meet another tile than the first one.
      const port = [...(out ? at?.goodsOut ?? [] : at?.goodsIn ?? []), ...(at?.shaftOut ?? []), ...(at?.shaftIn ?? [])].find(({ side }) => side === d);
      const start = { ...plan, tileX: plan.tileX + (port?.x ?? 0), tileY: plan.tileY + (port?.y ?? 0) };
      dot(start, offset(start, d), out ? '#ffe98a' : '#7cc0e8');
    });
  };
  /** Where the outline sorts when it does not lie on free, low ground: over the standing machine it would overlap, whose
   * picture would otherwise hide it, and over the hill. */
  const outlinePlace = () => {
    const tiles = ghost?.plan.spaceId === spaceId ? ghost.tiles : [], level = Math.max(0, ...tiles.map(levelAt));
    const lines = tiles.flatMap((tile) => {
      const under = grid.get(key(tile)), line = under ? machineFootLine(under, catalogue) : null;
      return line === null ? (level > 0 ? [tile.tileY * 16 + 16] : []) : [line];
    });
    return lines.length === 0 ? null : { line: Math.max(...lines), level };
  };
  const within = (draws: (ctx: CanvasRenderingContext2D) => void) => (ctx: CanvasRenderingContext2D) => {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    draws(ctx);
    ctx.restore();
  };
  /** What lies on the ground, from below: shadows, belts and shafts, goods. */
  const lying = (): Part[] => {
    const flat = machines.filter((m) => machineFootLine(m, catalogue) === null), on = (m: Machine, line: number, draws: Part['draw']): Part => ({ on: m, level: levelAt(m), line: m.tileY * 16 + line, draw: draws });
    return [...machines.flatMap(shade), ...flat.filter((m) => !isBridge(m)).map((m) => on(m, 16.1, (ctx) => draw(ctx, m, m))), ...flat.filter((m) => !isBridge(m)).map((m) => on(m, 32.2, (ctx) => goods(ctx, m))),
      // A bridge lies over the belt that crosses it, and over the goods on that belt.
      ...flat.filter(isBridge).map((m) => on(m, 48.3, (ctx) => { bridge(ctx, m, m); goods(ctx, m); }))];
  };
  return { machines, draw, paint, levelAt, cliff, between, lying, goods, outline, outlinePlace, within };
}

/** What people are always drawn over: belts, shafts, their goods, and the outline of a new machine on free ground. */
export function drawWorkshopGround(ctx: CanvasRenderingContext2D, scene: WorkshopScene) {
  const { lying, paint, outline, outlinePlace, within } = workshopPainter(scene);
  within(() => {
    for (const part of lying()) if (part.level === 0) paint(ctx, part);
    if (outlinePlace() === null) outline(ctx);
  })(ctx);
}

/** A little order between things of one line on different levels, as the world's painter has it. */
export const LEVEL_OFFSET = 1 / 1024;
/** The machines that stand up, and everything on a hill, for the world's painter to sort between the people around them. */
export function workshopDepthItems(scene: WorkshopScene): WorkshopDepthItem[] {
  const { machines, draw, paint, levelAt, cliff, between, lying, goods, outline, outlinePlace, within } = workshopPainter(scene), over = outlinePlace();
  const item = (tie: string, part: Part, depthPhase: WorkshopDepthItem['depthPhase'] = 'entity'): WorkshopDepthItem => ({
    elevationLayer: part.level, depthPhase, footY: part.line - part.level * LEVEL_PIXELS, ...(part.level > 0 ? { depthOffset: part.level * LEVEL_OFFSET } : {}),
    ...(part.on ? { on: part.on } : {}), tie, draw: within((ctx) => paint(ctx, part)),
  });
  return [
    // The hill is painted over the ground, so what lies on it comes with it.
    ...lying().filter(({ level }) => level > 0).map((part, i) => item(`machine:lying:${i}`, part, 'surface')),
    ...machines.flatMap((m) => cliff(m, m)?.map((part, i) => item(`machine:${m.id}:cliff:${i}`, part)) ?? feet(m).flatMap((foot, i) => {
      const line = machineFootLine(foot, scene.catalogue);
      return line === null ? [] : [item(`machine:${m.id}${i ? ':end' : ''}`, { line, level: levelAt(foot), draw: (ctx) => { draw(ctx, foot, m); goods(ctx, foot); } })];
    })),
    ...machines.flatMap((m) => between(m, m).map((part, i) => item(`machine:${m.id}:between:${i}`, part))),
    ...(over === null ? [] : [{ ...item('machine:outline', { ...over, draw: () => {} }), depthOffset: 1, draw: within(outline) }]),
  ];
}

/** In the order of the world's painter. What lies on a hill sits on its own row: over the ground below it,
 * under whoever walks on that row, and in front of cliff-edge rocks standing north of it. */
export function workshopWorldItems(items: readonly WorkshopDepthItem[], terrain: TerrainArray, ctx: CanvasRenderingContext2D): WorldDepthItem[] {
  return items.map(({ on, ...item }) => ({
    ...item,
    ...(on ? { mapY: Math.max(terrainLyingMapY(terrain, on.tileX * 16 + 8, on.tileY * 16 + 8), on.tileY * 16) } : {}),
    draw: () => item.draw(ctx),
  }));
}

/** A whole workshop with nobody in it. */
export function drawWorkshop(ctx: CanvasRenderingContext2D, scene: WorkshopScene) {
  drawWorkshopGround(ctx, scene);
  for (const item of workshopDepthItems(scene).sort((a, b) => a.elevationLayer - b.elevationLayer || a.footY - b.footY)) item.draw(ctx);
}
