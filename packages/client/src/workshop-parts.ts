import { directions, key, offset, rotate, visual, windStrength, type Direction, type Machine, type MachineCatalogue, type MachineSpec, type Plan } from '@orchard/sim/automation';

/** What moves on a machine besides its own picture, each on a sheet of its own: the needle of a gauge, the reach of an
 * arm, what flows in a pipe and how high it stands in a tank. */
type Grid = ReadonlyMap<string, Machine>;
export interface WorkshopPart { readonly asset: string; readonly animation: string; readonly frame?: number }

const OVER = { gauge: '_needle', arm: '_reach', pipe: '_flow', tank: '_level' } as const;
const kindOf = ({ engine, tank }: MachineSpec): keyof typeof OVER | null => (engine.type === 'shaft' && engine.gauge ? 'gauge' : engine.type === 'belt' && engine.grabs ? 'arm' : engine.type === 'pipe' ? 'pipe'
  : engine.type === 'store' && tank.input > 0 ? 'tank' : null);
/** The sheet a machine has besides its own. */
export function partAsset(spec: MachineSpec): string | null {
  const part = kindOf(spec), look = spec.definition.look?.asset;
  return part && look ? look + OVER[part] : null;
}

/** Bits of a pipe's picture, clockwise from north. */
const BITS: Readonly<Record<Direction, number>> = { north: 1, east: 2, south: 4, west: 8 };
/** The sides on which a pipe goes on: into another pipe, or into the port of a machine. */
export function pipeJoins(p: Plan, grid: Grid, catalogue: MachineCatalogue): number {
  return directions.reduce((mask, side) => {
    const tile = offset(p, side), other = grid.get(key(tile)), spec = other && catalogue.machines.get(other.kind);
    if (!other || !spec) return mask;
    const at = spec.at[other.direction], meets = spec.engine.type === 'pipe' || [...at.goodsIn, ...at.goodsOut].some((port) => port.liquid && port.side === rotate(side, 2)
      && other.tileX + port.x === tile.tileX && other.tileY + port.y === tile.tileY);
    return meets ? mask | BITS[side] : mask;
  }, 0);
}

/** The pictures of an arm on its way over. */
export const ARM_POSES = 9;
/** An arm first goes back for the next piece, then brings it over: this part of the way is spent going back. */
const BACK = 1 / 3;
export interface ArmPose { readonly frame: number; readonly holds: string | null; /** The claw, from the middle of the tile. */ readonly x: number; readonly y: number }
export function armPose(m: Machine, catalogue: MachineCatalogue): ArmPose {
  const { item, progressFraction: way } = visual(m, catalogue), over = !item ? 1 : way < BACK ? 1 - way / BACK : (way - BACK) / (1 - BACK);
  const frame = Math.round(over * (ARM_POSES - 1)), k = frame / (ARM_POSES - 1) * Math.PI, along = -15 * Math.cos(k), up = 7 + 11 * Math.sin(k);
  const [dx, dy] = { east: [1, 0], south: [0, 0.96], west: [-1, 0], north: [0, -0.96] }[m.direction] as [number, number];
  return { frame, holds: item && way >= BACK ? item : null, x: along * dx, y: along * dy - up };
}
/** The part that is drawn over a machine now. */
export function partOf(p: Plan, m: Machine | undefined, spec: MachineSpec, catalogue: MachineCatalogue): WorkshopPart | null {
  const asset = partAsset(spec), part = kindOf(spec);
  if (!asset) return null;
  switch (part) {
    case 'gauge': return { asset, animation: `at_${m && m.state !== 'off' ? m.cursor : 0}` };
    case 'arm': return { asset, animation: `arm_${p.direction}`, frame: m ? armPose(m, catalogue).frame : ARM_POSES - 1 };
    case 'pipe': return m?.liquid ? { asset, animation: m.liquid } : null;
    case 'tank': { const held = m?.input[0]; return held ? { asset, animation: held.kind, frame: Math.max(1, Math.round(held.count * 8 / spec.tank.input)) } : null; }
    default: return null;
  }
}
/** The frames of the sails in a second: slow in a breeze, three times as fast in a gale. */
export const SAIL_FRAMES = { least: 5, most: 15 } as const;
/** The picture of a windmill that turns. Its sails go as fast as the wind of the tick blows. */
export function sailsFrame(ms: number, tick: number): number {
  const { least, most } = SAIL_FRAMES;
  return Math.floor(ms / 1000 * (least + (most - least) * windStrength(tick) / 1000));
}
/** The frame that shows where a sorter sends what is on it: straight on, to its right or to its left. */
export function sorterFrame(m: Machine, spec: MachineSpec, catalogue: MachineCatalogue): number | undefined {
  if (spec.engine.type !== 'belt' || !spec.engine.sorts) return undefined;
  const { item, progressFraction } = visual(m, catalogue);
  if (!item || progressFraction < 0.5) return undefined;
  const side = sorterSide(m, spec, catalogue, item);
  return side === m.direction ? 0 : side === rotate(m.direction, 1) ? 1 : 3;
}
export function sorterSide(m: Machine, spec: MachineSpec, catalogue: MachineCatalogue, item: string): Direction {
  const [front, ...sides] = spec.at[m.direction].goodsOut;
  return catalogue.sorted(item, m.pick ?? []) ? front!.side : sides[m.cursor % sides.length]!.side;
}
