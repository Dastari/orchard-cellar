import { markCanvasRevision } from '@orchard/engine/webgl/hooks';
import { withNativeArt, worldDetailScale } from '@orchard/engine/world-detail';
import { deriveArtDetail, loadGeneratedAsset, selectAtlasFrame } from '@orchard/ui';
import { opposite, type Direction, type Rail, type Railway } from '@orchard/sim/railway';
import { LEVEL_PIXELS } from './workshop-cliff.js';
import { LEVEL_OFFSET, type WorkshopDepthItem } from './workshop-render.js';
import mapping from '../../assets/props/rail_mapping.json';
import rail_straight from '../../assets/props/rail_straight.sprite.json';
import rail_corner from '../../assets/props/rail_corner.sprite.json';
import rail_switch from '../../assets/props/rail_switch.sprite.json';
import rail_buffer_stop from '../../assets/props/rail_buffer_stop.sprite.json';
import rail_station from '../../assets/props/rail_station.sprite.json';
import rail_signal from '../../assets/props/rail_signal.sprite.json';
import rail_locomotive from '../../assets/props/rail_locomotive.sprite.json';
import rail_minecart from '../../assets/props/rail_minecart.sprite.json';
import rail_passenger_car from '../../assets/props/rail_passenger_car.sprite.json';
import rail_freight_car from '../../assets/props/rail_freight_car.sprite.json';
const sheets: Record<string, Sheet> = {
  rail_straight,
  rail_corner,
  rail_switch,
  rail_buffer_stop,
  rail_station,
  rail_signal,
  rail_locomotive,
  rail_minecart,
  rail_passenger_car,
  rail_freight_car,
};
interface Sheet {
  size: number[];
  sourcePalette: Record<string, string>;
  frames: Record<string, string[][]>;
}
type Art = keyof typeof mapping;
type Car = ReturnType<Railway['visuals']>['cars'][number];
type Point = { x: number; y: number };
type Context = CanvasRenderingContext2D;
export type DrawRider = (ctx: Context, id: string, x: number, y: number, facing: Direction) => void;
const cache = new Map<string, HTMLCanvasElement>();
const detailed = new Set<string>();
/** These sprites are painted from their sheets, not from the atlas. The first one drawn in detail finds its frame there. */
function findDetail(id: string, asset: string, group: string, frame: number, image: HTMLCanvasElement) {
  detailed.add(id);
  loadGeneratedAsset(asset).then((loaded) => {
    const source = loaded.assetId === 0 ? null : selectAtlasFrame(loaded.metadata, group, frame);
    if (source === null) return;
    deriveArtDetail(image, loaded.image, source, (page, rect) => {
      const copy = document.createElement('canvas');
      copy.width = rect.width;
      copy.height = rect.height;
      copy.getContext('2d')!.drawImage(page, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
      markCanvasRevision(copy);
      return copy;
    });
  }).catch(() => {
    /* The native sprite stays. */
  });
}
function sprite(ctx: Context, art: Art, group: string, x: number, y: number, phase = 0) {
  const { asset, contact } = mapping[art];
  const sheet = sheets[asset]!;
  const frames = sheet.frames[group]!;
  const frame = phase % frames.length;
  const id = asset + ':' + group + ':' + frame;
  let img = cache.get(id);
  if (!img) {
    img = document.createElement('canvas');
    img.width = sheet.size[0]!;
    img.height = sheet.size[1]!;
    const brush = img.getContext('2d')!;
    frames[frame]!.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = row[i]!;
        if (c !== '.') {
          brush.fillStyle = sheet.sourcePalette[c]!;
          brush.fillRect(i, j, 1, 1);
        }
      }
    });
    markCanvasRevision(img); cache.set(id, img);
  }
  if (worldDetailScale(ctx) > 1 && !detailed.has(id)) findDetail(id, asset, group, frame, img);
  ctx.drawImage(img, x - contact[0]!, y - contact[1]!);
}
export function trackGroup({ links, branch }: Rail): [Art, string] {
  const through = links.filter((d) => links.includes(opposite(d)));
  if (links.length === 3) {
    const leg = links.find((d) => !through.includes(d))!;
    return ['rail_switch', through.map((d) => d[0]).join('') + leg[0] + (branch ? '_branch' : '_through')];
  }
  if (links.length === 2 && !through.length) {
    return [
      'rail_corner',
      Object.keys(mapping.rail_corner.groups).find((g) => links.every((d) => g.includes(d[0]!)))!,
    ];
  }
  return ['rail_straight', links.some((d) => d === 'north' || d === 'south') ? 'ns' : 'we'];
}
export function drawRail(ctx: Context, r: Rail, camera: Point) {
  const x = r.tileX * 16 + 8 - Math.round(camera.x),
    y = r.tileY * 16 + 8 - Math.round(camera.y);
  if (x < -8 || y < -8 || x > ctx.canvas.width + 8 || y > ctx.canvas.height + 32) return;
  sprite(ctx, ...trackGroup(r), x, y);
  const d = r.links[0] ?? 'east';
  const vertical = d === 'north' || d === 'south';
  switch (r.fixture) {
    case 'station':
      sprite(ctx, 'station', vertical ? 'e' : 's', x - (vertical ? 16 : 0), y - (vertical ? 0 : 16));
      break;
    case 'signal':
      sprite(
        ctx,
        'signal',
        d[0] + (r.red ? '_stop' : '_go'),
        x - (vertical ? 16 : 0),
        y - (vertical ? 0 : 16),
      );
      break;
    case 'buffer_stop':
      sprite(ctx, 'buffer_stop', opposite(d)[0]!, x, y);
  }
}
// Keep a skipped corner on the two rail segments. Snap across larger snapshot gaps.
export function interpolate(from: Point, to: Car, t: number): Point {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const length = Math.abs(dx) + Math.abs(dy);
  if (length > 1.5 || !length || t >= 1) return to;
  const horizontal = to.facing === 'east' || to.facing === 'west';
  const distance = Math.max(0, t) * length;
  const advance = (delta: number, skip: number) =>
    Math.sign(delta) * Math.min(Math.abs(delta), Math.max(0, distance - skip));
  return {
    x: from.x + advance(dx, horizontal ? Math.abs(dy) : 0),
    y: from.y + advance(dy, horizontal ? 0 : Math.abs(dx)),
  };
}
export function drawCar(ctx: Context, c: Car, p: Point, camera: Point, phase: number, loaded: boolean, rider: DrawRider) {
  const draw = () => paintCar(ctx, c, p, camera, phase, loaded, rider);
  // A rider is drawn from native clothes, and the car around them then is too.
  if (c.seats.some((seat) => seat.rider !== null)) withNativeArt(ctx, draw);
  else draw();
}
function paintCar(
  ctx: Context,
  c: Car,
  p: Point,
  camera: Point,
  phase: number,
  loaded: boolean,
  rider: DrawRider,
) {
  const x = Math.round(p.x * 16 - camera.x),
    y = Math.round(p.y * 16 - camera.y);
  const d = c.facing[0] as 'e' | 's' | 'n' | 'w';
  const art = mapping[c.visual];
  sprite(ctx, c.visual, loaded && c.visual === 'freight_car' ? 'loaded_' + d : d, x, y, phase);
  if (!('seat' in art)) return;
  const offsets = 'pairedSeats' in art ? art.pairedSeats[d] : [art.seat[d]];
  c.seats.forEach(({ rider: id }, i) => {
    if (id === null) return;
    const seat = offsets[i]!;
    const foot = y + seat[1]! + art.riderAnchorOffset[1]!;
    ctx.save();
    // Native player anchor is row 39. Cut the on-foot shadow and legs below row 29.
    ctx.beginPath();
    ctx.rect(x - 24, foot - 40, 48, 31);
    ctx.clip();
    rider(ctx, id, x + seat[0]! + art.riderAnchorOffset[0]!, foot, c.facing);
    ctx.restore();
  });
  sprite(ctx, c.visual, art.foreground.replace('{direction}', d), x, y, phase);
}

/** A piece of the railway: the line on the map by which it sorts, and the level of its ground. */
export interface RailPart {
  readonly line: number;
  readonly level: number;
  readonly on: { readonly tileX: number; readonly tileY: number };
  /** With the camera of flat land. */
  readonly draw: (ctx: Context, camera: Point) => void;
}
/** What lies on level ground, under everybody. The context is scaled already. */
export function drawRailGround(ctx: Context, parts: readonly RailPart[], camera: Point) {
  for (const part of parts) if (part.level === 0) part.draw(ctx, camera);
}
/** What lies on a hill. The hill is painted over the ground, so its rails and trains come with it, still under everybody there. */
export function railDepthItems(parts: readonly RailPart[], { x, y, scale }: Point & { readonly scale: number }): WorkshopDepthItem[] {
  return parts.filter(({ level }) => level > 0).map(({ line, level, on, draw }, i) => ({
    on,
    tie: `rail:${String(i).padStart(5, '0')}`,
    depthPhase: 'surface',
    elevationLayer: level,
    footY: line - level * LEVEL_PIXELS,
    depthOffset: level * LEVEL_OFFSET,
    draw: (ctx) => {
      ctx.save();
      ctx.scale(scale, scale);
      draw(ctx, { x, y: y + level * LEVEL_PIXELS });
      ctx.restore();
    },
  }));
}
