/**
 * The ground of a farm as it was on the day it was bought. The island may change later, and so may the rules it is grown by; a farm that belongs to somebody
 * keeps its ground. The outcome is stored, not what it came from, so nothing has to be worked out again. Small things that lie about are not kept.
 *
 * version, plot x, y, width, height, names of kinds, names of cliffs, names of trees, the mixtures of kind, level and cliff that occur, runs of them row by
 * row, stairs, trees. All numbers are written with 7 bits to a byte.
 */
import type { FarmLand, FarmTree } from './farm-land.js';
import { TERRAIN_TRANSITION_DIRECTIONS, TERRAIN_TRANSITION_KINDS, type TerrainTransition } from './terrain-elevation.js';

const VERSION = 2, LEGACY_VERSION = 1, LOW = 64, STAGES = ['mature', 'young', 'sapling'] as const, STEP = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] } as const;
const WAY_STYLE: readonly Pick<TerrainTransition, 'look' | 'long'>[] = [
  {},
  { look: 'ramp' },
  { look: 'trail' },
  { look: 'trail', long: 2 },
  { look: 'trail', long: 4 },
  { look: 'trail', long: 6 },
];
function wayStyleCode({ look, long }: TerrainTransition): number {
  if (look === undefined) return 0;
  if (look === 'ramp') return 1;
  const at = WAY_STYLE.findIndex(style => style.look === look && style.long === long);
  return at < 0 ? 2 : at;
}

export function writeFarmLand(land: FarmLand): Uint8Array {
  const out: number[] = [VERSION];
  const number = (value: number): void => { let left = value; while (left > 127) { out.push((left & 127) | 128); left = Math.floor(left / 128); } out.push(left); };
  const names = (list: readonly string[]): void => { number(list.length); for (const name of list) { number(name.length); for (const letter of name) out.push(letter.charCodeAt(0)); } };
  const treeKinds = [...new Set(land.trees.map(({ kind }) => kind))].sort();
  for (const value of [land.x, land.y, land.width, land.height]) number(value);
  names(land.kinds); names(land.cliffs); names(treeKinds);
  const mixtures: string[] = [], runs: [number, number][] = [];
  for (let i = 0; i < land.ground.length; i += 1) {
    const mixture = `${land.ground[i]},${land.levels[i]! + LOW},${land.cliff[i]}`;
    let at = mixtures.indexOf(mixture);
    if (at < 0) at = mixtures.push(mixture) - 1;
    const last = runs.at(-1);
    if (last !== undefined && last[0] === at) last[1] += 1; else runs.push([at, 1]);
  }
  number(mixtures.length);
  for (const mixture of mixtures) for (const part of mixture.split(',')) number(Number(part));
  number(runs.length);
  for (const run of runs) for (const part of run) number(part);
  number(land.stairs.length);
  // A stair may begin one tile outside the farm.
  for (const s of land.stairs) for (const value of [s.contourLevel + LOW, TERRAIN_TRANSITION_KINDS.indexOf(s.kind), TERRAIN_TRANSITION_DIRECTIONS.indexOf(s.direction), s.lowerTileX - land.x + 1, s.lowerTileY - land.y + 1, wayStyleCode(s)]) number(value);
  number(land.trees.length);
  let before = 0;
  for (const { kind, stage, x, y } of land.trees) { const at = (y - land.y) * land.width + x - land.x; number(at - before); number(treeKinds.indexOf(kind) * STAGES.length + STAGES.indexOf(stage)); before = at; }
  return Uint8Array.from(out);
}

/** Null when the bytes are not a farm of a version this code knows. */
export function readFarmLand(bytes: Uint8Array): FarmLand | null {
  let at = 0;
  const version = bytes[at++];
  let broken = version !== VERSION && version !== LEGACY_VERSION;
  const number = (): number => { let value = 0, unit = 1; for (;;) { const byte = bytes[at++]; if (byte === undefined || unit > 2 ** 28) { broken = true; return 0; } value += (byte & 127) * unit; if (byte < 128) return value; unit *= 128; } };
  const count = (most: number): number => { const value = number(); if (value > most) broken = true; return broken ? 0 : value; };
  const list = <T>(length: number, one: () => T): T[] => { const found: T[] = []; for (let i = 0; i < length && !broken; i += 1) found.push(one()); return found; };
  const names = (): string[] => list(count(255), () => String.fromCharCode(...list(count(64), number)));
  const pick = <T>(from: readonly T[], index: number): T => { const value = from[index]; if (value === undefined) broken = true; return value as T; };
  const x = number(), y = number(), width = count(1024), height = count(1024), kinds = names(), cliffs = names(), treeKinds = names(), size = width * height;
  const mixtures = list(count(65535), () => [number(), number() - LOW, number()] as const);
  const ground = new Uint8Array(size), levels = new Int8Array(size), cliff = new Uint8Array(size);
  let filled = 0;
  for (let left = count(size); left > 0 && !broken; left -= 1) {
    const mixture = pick(mixtures, number()), length = count(size - filled);
    if (broken) break;
    pick(kinds, mixture[0]); pick(cliffs, mixture[2]);
    ground.fill(mixture[0], filled, filled + length); levels.fill(mixture[1], filled, filled + length); cliff.fill(mixture[2], filled, filled + length);
    filled += length;
  }
  if (filled !== size) broken = true;
  const stairs = list(count(65535), (): TerrainTransition => {
    const contourLevel = number() - LOW, kind = pick(TERRAIN_TRANSITION_KINDS, number()), direction = pick(TERRAIN_TRANSITION_DIRECTIONS, number()), lowerTileX = number() + x - 1, lowerTileY = number() + y - 1, style = version === VERSION ? pick(WAY_STYLE, number()) : WAY_STYLE[0]!, [dx, dy] = broken ? [0, 0] : STEP[direction];
    return { contourLevel, kind, direction, ...style, lowerTileX, lowerTileY, upperTileX: lowerTileX + dx, upperTileY: lowerTileY + dy };
  });
  let place = 0;
  const trees = list(count(size), (): FarmTree => { place += number(); const code = number(); if (place >= size) broken = true; return { kind: pick(treeKinds, Math.floor(code / STAGES.length)), stage: STAGES[code % STAGES.length]!, x: x + place % width, y: y + Math.floor(place / width) }; });
  return broken || at !== bytes.length ? null : { x, y, width, height, kinds, ground, levels, cliffs, cliff, stairs, trees, things: [] };
}
