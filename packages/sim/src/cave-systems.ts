import { FIXED_UNITS_PER_PIXEL, type CollisionObstacle } from './state.js';
import { CELLAR_SIZE_TILES, starterCellarRock } from './spaces.js';
import { CELLAR_EXCAVATION_SIZE_TILES } from './cellar-excavation.js';

/** Natural caves. A cave is a pure function of its seed and size, so the
 * server, the client and Studio all rebuild the same one and nothing about
 * its shape has to be stored. Players cannot change it.
 *
 * Shapes are built on the same aligned 2x2 cells as dug cellars, because that
 * is the smallest step the rounded cave wall tiles can draw. */

export const CAVE_SYSTEM_SIZES = ['small', 'medium', 'large'] as const;
export type CaveSystemSize = (typeof CAVE_SYSTEM_SIZES)[number];

export interface CaveTile {
  readonly tileX: number;
  readonly tileY: number;
}

export type CaveCell = 0 | 1 | 2 | 3 | 4;
export const CAVE_ROCK = 0;
export const CAVE_FLOOR = 1;
/** Shallow streams and pools. Players wade through them. */
export const CAVE_WATER = 2;
/** Stepping stones or a bridge over a deep river. */
export const CAVE_CROSSING = 3;
/** A deep river on a lower level, with banks that drop to it. It blocks the
 * way except at a crossing. */
export const CAVE_RIVER = 4;

export interface CaveChamber extends CaveTile {
  readonly radiusX: number;
  readonly radiusY: number;
  /** Walking distance in cells from the entrance; ore and danger grow with it. */
  readonly depth: number;
}

export interface CaveSystem {
  readonly size: CaveSystemSize;
  readonly width: number;
  readonly height: number;
  /** Row-major CaveCell for each tile. */
  readonly tiles: Uint8Array;
  readonly entrance: CaveTile;
  /** The entrance chamber is first. */
  readonly chambers: readonly CaveChamber[];
  /** Where the main water leaves the rock, or null for a dry cave. */
  readonly spring: CaveTile | null;
}

const CELL = CELLAR_EXCAVATION_SIZE_TILES;

interface Shape {
  /** Size of the cave in 2x2 cells. */
  readonly columns: number;
  readonly rows: number;
  /** Chambers are spread over a loose grid of this many squares. */
  readonly across: number;
  readonly down: number;
  /** Extra tunnels, so that a cave has loops as well as dead ends. */
  readonly loops: number;
  /** One cave in this many is dry. Zero means there is always water. */
  readonly dryOneIn: number;
  /** How many wet caves in twelve have a deep river as their main water. */
  readonly riversInTwelve: number;
}

const SHAPES: Readonly<Record<CaveSystemSize, Shape>> = {
  small: { columns: 26, rows: 22, across: 2, down: 2, loops: 0, dryOneIn: 2, riversInTwelve: 0 },
  medium: { columns: 42, rows: 36, across: 3, down: 3, loops: 2, dryOneIn: 5, riversInTwelve: 3 },
  large: { columns: 72, rows: 60, across: 5, down: 4, loops: 5, dryOneIn: 0, riversInTwelve: 7 },
};

/** Solid rock kept around the whole cave, in cells. */
const MARGIN = 2;

function mix(value: number): number {
  let mixed = value | 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x7feb352d);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x846ca68b);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

/** Whole-number random draws, so every machine gets the same cave. */
class Draw {
  private state: number;
  constructor(seed: number) { this.state = mix(seed ^ 0x6d2b79f5); }
  next(): number {
    this.state = (this.state + 0x9e3779b9) | 0;
    return mix(this.state);
  }
  /** A whole number from minimum to maximum, both included. */
  between(minimum: number, maximum: number): number {
    return minimum + this.next() % (maximum - minimum + 1);
  }
}

function cellWalkable(cell: number): boolean {
  return cell === CAVE_FLOOR || cell === CAVE_WATER || cell === CAVE_CROSSING;
}

interface Room { x: number; y: number; radiusX: number; radiusY: number }

const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

class Field {
  readonly cells: Uint8Array;
  constructor(readonly columns: number, readonly rows: number) {
    this.cells = new Uint8Array(columns * rows);
  }
  inside(x: number, y: number): boolean {
    return x >= MARGIN && y >= MARGIN && x < this.columns - MARGIN && y < this.rows - MARGIN;
  }
  at(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.columns || y >= this.rows ? CAVE_ROCK : this.cells[y * this.columns + x]!;
  }
  set(x: number, y: number, cell: CaveCell): void {
    if (this.inside(x, y)) this.cells[y * this.columns + x] = cell;
  }
  walkable(x: number, y: number): boolean {
    return cellWalkable(this.at(x, y));
  }
}

function placeRooms(shape: Shape, draw: Draw): Room[] {
  const spanX = (shape.columns - MARGIN * 2) / shape.across;
  const spanY = (shape.rows - MARGIN * 2) / shape.down;
  const rooms: Room[] = [];
  const maximumEmpty = shape.across > 2 ? Math.floor(shape.across * shape.down / 4) : 0;
  let empty = 0;
  for (let row = 0; row < shape.down; row += 1) {
    for (let column = 0; column < shape.across; column += 1) {
      // Larger caves leave a few squares empty, so that no two look alike.
      if (empty < maximumEmpty && rooms.length > 1 && draw.between(0, 7) === 0) { empty += 1; continue; }
      const radiusX = draw.between(3, Math.floor(spanX / 2) - 1);
      const radiusY = draw.between(2, Math.floor(spanY / 2) - 2);
      const left = MARGIN + Math.floor(column * spanX) + radiusX;
      const top = MARGIN + Math.floor(row * spanY) + radiusY;
      rooms.push({
        x: draw.between(left, MARGIN + Math.floor((column + 1) * spanX) - radiusX - 1),
        y: draw.between(top, MARGIN + Math.floor((row + 1) * spanY) - radiusY - 1),
        radiusX, radiusY,
      });
    }
  }
  return rooms;
}

/** An ellipse whose edge wanders by up to a cell. */
function carveRoom(field: Field, room: Room, salt: number): void {
  for (let y = room.y - room.radiusY; y <= room.y + room.radiusY; y += 1) {
    for (let x = room.x - room.radiusX; x <= room.x + room.radiusX; x += 1) {
      const acrossPart = (x - room.x) * (x - room.x) * 100 / (room.radiusX * room.radiusX);
      const downPart = (y - room.y) * (y - room.y) * 100 / (room.radiusY * room.radiusY);
      const rough = mix(salt ^ Math.imul(x, 0x85ebca6b) ^ Math.imul(y, 0xc2b2ae35)) % 45;
      if (acrossPart + downPart <= 85 + rough) field.set(x, y, CAVE_FLOOR);
    }
  }
}

/** Walk from one point to the other, wandering off the straight line. Sideways
 * stretches are two cells high: rock is drawn two tiles up the screen, so a
 * lower tunnel would hide behind the wall in front of it. */
function carveTunnel(field: Field, from: CaveTile, to: CaveTile, draw: Draw): void {
  let x = from.tileX, y = from.tileY;
  let guard = (field.columns + field.rows) * 6;
  while ((x !== to.tileX || y !== to.tileY) && guard > 0) {
    guard -= 1;
    const dx = to.tileX - x, dy = to.tileY - y;
    const wander = draw.between(0, 5);
    let stepX = 0, stepY = 0;
    if (wander === 0) stepY = draw.between(0, 1) * 2 - 1;
    else if (wander === 1) stepX = draw.between(0, 1) * 2 - 1;
    else if (dy === 0 || (dx !== 0 && draw.next() % (Math.abs(dx) + Math.abs(dy)) < Math.abs(dx))) stepX = Math.sign(dx);
    else stepY = Math.sign(dy);
    if (!field.inside(x + stepX, y + stepY)) continue;
    x += stepX; y += stepY;
    field.set(x, y, CAVE_FLOOR);
    if (stepX !== 0) field.set(x, y + (field.inside(x, y + 1) ? 1 : -1), CAVE_FLOOR);
  }
}

/** Join every room by the shortest set of tunnels, then add a few loops. */
function joinRooms(field: Field, rooms: readonly Room[], loops: number, draw: Draw): void {
  const distance = (a: Room, b: Room): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const centre = (room: Room): CaveTile => ({ tileX: room.x, tileY: room.y });
  const joined = [0];
  const links = new Set<string>();
  while (joined.length < rooms.length) {
    let best: readonly [number, number, number] | null = null;
    for (const a of joined) for (let b = 0; b < rooms.length; b += 1) {
      if (joined.includes(b)) continue;
      const length = distance(rooms[a]!, rooms[b]!);
      if (best === null || length < best[2]) best = [a, b, length];
    }
    const [a, b] = best!;
    joined.push(b);
    links.add(`${Math.min(a, b)}:${Math.max(a, b)}`);
    carveTunnel(field, centre(rooms[a]!), centre(rooms[b]!), draw);
  }
  const spare: { a: number; b: number; length: number }[] = [];
  for (let a = 0; a < rooms.length; a += 1) for (let b = a + 1; b < rooms.length; b += 1) {
    if (!links.has(`${a}:${b}`)) spare.push({ a, b, length: distance(rooms[a]!, rooms[b]!) });
  }
  spare.sort((left, right) => left.length - right.length || left.a - right.a || left.b - right.b);
  for (const { a, b } of spare.slice(0, loops)) carveTunnel(field, centre(rooms[a]!), centre(rooms[b]!), draw);
}

/** Remove lone pillars of a single cell and give every opening the height it
 * needs to be seen over the wall in front of it. */
function tidy(field: Field): void {
  for (let y = MARGIN; y < field.rows - MARGIN; y += 1) for (let x = MARGIN; x < field.columns - MARGIN; x += 1) {
    if (field.at(x, y) !== CAVE_ROCK) continue;
    if (STEPS.some(([dx, dy]) => field.at(x + dx, y + dy) === CAVE_ROCK)) continue;
    field.set(x, y, STEPS.some(([dx, dy]) => field.walkable(x + dx, y + dy)) ? CAVE_FLOOR : CAVE_RIVER);
  }
  for (let y = field.rows - MARGIN - 1; y >= MARGIN; y -= 1) for (let x = MARGIN; x < field.columns - MARGIN; x += 1) {
    if (field.at(x, y) === CAVE_ROCK || field.at(x, y - 1) !== CAVE_ROCK || field.at(x, y + 1) !== CAVE_ROCK) continue;
    const cell = field.at(x, y);
    field.set(x, field.inside(x, y - 1) ? y - 1 : y + 1, cell === CAVE_WATER || cell === CAVE_RIVER ? cell : CAVE_FLOOR);
  }
}

/** Water springs from the wall of one room and runs down the screen to
 * another, opening its own bed through rock. A river is two cells wide and
 * ends in a lake; a stream ends in a pool, or where it meets the river. */
function carveWater(field: Field, source: Room, goal: Room, cell: typeof CAVE_WATER | typeof CAVE_RIVER, draw: Draw): CaveTile | null {
  if (goal.y - source.y < 6) return null;
  // Beside the middle of the room, so that the water does not run over the
  // tunnels that all meet in the centre.
  let x = source.x + (draw.between(0, 1) === 0 ? -1 : 1) * Math.max(1, source.radiusX - 2);
  let y = source.y;
  while (field.at(x, y) !== CAVE_ROCK && field.inside(x, y - 1)) y -= 1;
  if (field.at(x, y) === CAVE_ROCK) y += 1;
  if (field.at(x, y) !== CAVE_FLOOR) return null;
  const spring = { tileX: x, tileY: y };
  const bed: CaveTile[] = [];
  const goalX = goal.x + (x > goal.x ? 1 : -1) * Math.max(1, goal.radiusX - 2);
  while (y <= goal.y && field.at(x, y) !== CAVE_RIVER) {
    bed.push({ tileX: x, tileY: y });
    const dx = goalX - x;
    const left = goal.y - y;
    const sideways = dx !== 0 && (left <= Math.abs(dx) ? draw.between(0, 3) !== 0 : draw.between(0, 3) === 0);
    if (sideways && field.inside(x + Math.sign(dx), y)) x += Math.sign(dx);
    else if (field.inside(x, y + 1)) y += 1;
    else break;
  }
  const width = cell === CAVE_RIVER ? 2 : 1;
  for (const { tileX, tileY } of bed) {
    // A bank on one side makes the water a way through the rock as well.
    for (const side of [width, -1]) if (field.at(tileX + side, tileY) === CAVE_ROCK && (side === width || tileY % 5 === 0)) {
      field.set(tileX + side, tileY, CAVE_FLOOR);
    }
  }
  for (const { tileX, tileY } of bed) for (let py = 0; py < width; py += 1) for (let px = 0; px < width; px += 1) {
    if (field.at(tileX + px, tileY + py) !== CAVE_RIVER) field.set(tileX + px, tileY + py, cell);
  }
  const last = bed[bed.length - 1]!;
  for (let py = -width; py <= width; py += 1) for (let px = -width - 1; px <= width + 1; px += 1) {
    if (Math.abs(px) + Math.abs(py) < width + 2 && field.at(last.tileX + px, last.tileY + py) === CAVE_FLOOR) {
      field.set(last.tileX + px, last.tileY + py, cell);
    }
  }
  return spring;
}

/** One stream, or a deep river with a shallow stream that runs beside or into
 * it. Returns the spring of the main water. */
function carveWaters(field: Field, rooms: readonly Room[], shape: Shape, draw: Draw): CaveTile | null {
  if (shape.dryOneIn > 0 && draw.between(1, shape.dryOneIn) === 1) return null;
  const down = [...rooms].sort((a, b) => a.y - b.y || a.x - b.x);
  const lowest = [...rooms].sort((a, b) => b.y - a.y || a.x - b.x)[0]!;
  if (draw.between(1, 12) > shape.riversInTwelve) return carveWater(field, down[0]!, lowest, CAVE_WATER, draw);
  const spring = carveWater(field, down[0]!, lowest, CAVE_RIVER, draw);
  const side = down.slice(1).sort((a, b) => Math.abs(b.x - down[0]!.x) - b.y - (Math.abs(a.x - down[0]!.x) - a.y))[0];
  if (side !== undefined) carveWater(field, side, lowest, CAVE_WATER, draw);
  return spring;
}

/** Walking distance from a cell to every other cell, or -1. */
function distances(field: Field, start: CaveTile): Int32Array {
  const found = new Int32Array(field.columns * field.rows).fill(-1);
  const queue = [start.tileY * field.columns + start.tileX];
  found[queue[0]!] = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head]!;
    const x = index % field.columns, y = Math.floor(index / field.columns);
    for (const [dx, dy] of STEPS) {
      if (!field.walkable(x + dx, y + dy)) continue;
      const next = (y + dy) * field.columns + x + dx;
      if (found[next] !== -1) continue;
      found[next] = found[index]! + 1;
      queue.push(next);
    }
  }
  return found;
}

/** Open the shortest way from a cut-off part to the rest of the cave: through
 * rock where it can, over the river where it must. */
function carveDryWay(field: Field, reach: Int32Array, from: CaveTile): void {
  const start = from.tileY * field.columns + from.tileX;
  const previous = new Int32Array(field.cells.length).fill(-1);
  const queue = [start];
  previous[start] = start;
  for (const index of queue) {
    if (reach[index] !== -1) {
      for (let cell = index; cell !== start; cell = previous[cell]!) {
        if (field.cells[cell] === CAVE_RIVER) field.cells[cell] = CAVE_CROSSING;
        else if (field.cells[cell] === CAVE_ROCK) field.cells[cell] = CAVE_FLOOR;
      }
      return;
    }
    const x = index % field.columns, y = Math.floor(index / field.columns);
    for (const [dx, dy] of STEPS) {
      const next = (y + dy) * field.columns + x + dx;
      if (!field.inside(x + dx, y + dy) || previous[next] !== -1) continue;
      previous[next] = index;
      queue.push(next);
    }
  }
}

/** Lay crossings over the river until every other part can be walked to. The
 * crossing nearest the entrance is laid first. A part that no straight
 * crossing reaches gets a tunnel, which is bridged like any other. */
function bridgeRiver(field: Field, start: CaveTile): void {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const reach = distances(field, start);
    let best: { cells: CaveTile[]; cost: number } | null = null;
    for (let y = MARGIN; y < field.rows - MARGIN; y += 1) for (let x = MARGIN; x < field.columns - MARGIN; x += 1) {
      const from = reach[y * field.columns + x]!;
      if (from < 0) continue;
      for (const [dx, dy] of STEPS) {
        const cells: CaveTile[] = [];
        let cx = x + dx, cy = y + dy;
        while (field.at(cx, cy) === CAVE_RIVER && cells.length < 5) {
          cells.push({ tileX: cx, tileY: cy });
          cx += dx; cy += dy;
        }
        if (cells.length === 0 || !field.walkable(cx, cy) || reach[cy * field.columns + cx] !== -1) continue;
        const cost = from + cells.length * 12;
        if (best === null || cost < best.cost) best = { cells, cost };
      }
    }
    if (best === null) {
      const lost = field.cells.findIndex((cell, index) => cellWalkable(cell) && reach[index] === -1);
      if (lost < 0) return;
      carveDryWay(field, reach, { tileX: lost % field.columns, tileY: Math.floor(lost / field.columns) });
      continue;
    }
    for (const cell of best.cells) field.set(cell.tileX, cell.tileY, CAVE_CROSSING);
  }
}

/** Grow shallow bays from longer edges, one whole excavation cell at a
 * time. Widen the odd tunnel without moving room centres or closing a way. */
function carveBays(field: Field, seed: number): void {
  const bays: CaveTile[] = [];
  for (let y = MARGIN; y < field.rows - MARGIN; y++) for (let x = MARGIN; x < field.columns - MARGIN; x++) {
    if (field.at(x, y) !== CAVE_ROCK || mix(seed ^ (y * field.columns + x)) % 5 !== 0) continue;
    if (STEPS.some(([dx, dy]) => field.walkable(x + dx, y + dy) && !field.walkable(x - dx, y - dy)
      && (field.walkable(x + dx + dy, y + dy + dx) || field.walkable(x + dx - dy, y + dy - dx)))) {
      bays.push({ tileX: x, tileY: y });
    }
  }
  for (const { tileX, tileY } of bays) field.set(tileX, tileY, CAVE_FLOOR);
}

function assemble(size: CaveSystemSize, seed: number, shape = SHAPES[size], bays = false): CaveSystem {
  const draw = new Draw(seed);
  const field = new Field(shape.columns, shape.rows);
  const rooms = placeRooms(shape, draw);
  rooms.forEach((room, index) => carveRoom(field, room, mix(seed ^ (index + 1))));
  joinRooms(field, rooms, shape.loops, draw);
  if (bays) carveBays(field, seed);
  tidy(field);
  const spring = carveWaters(field, rooms, shape, draw);
  tidy(field);
  // Players arrive at the lowest room, against its southern wall.
  const order = [...rooms].sort((a, b) => b.y - a.y || a.x - b.x);
  const first = order.find((room) => field.at(room.x, room.y) === CAVE_FLOOR) ?? order[0]!;
  let entranceY = first.y;
  field.set(first.x, first.y, CAVE_FLOOR);
  while (field.at(first.x, entranceY + 1) === CAVE_FLOOR) entranceY += 1;
  const start = { tileX: first.x, tileY: entranceY };
  bridgeRiver(field, start);
  tidy(field);
  const reach = distances(field, start);
  const nearest = (room: Room): number => {
    let best = -1;
    for (let y = room.y - room.radiusY; y <= room.y + room.radiusY; y += 1) for (let x = room.x - room.radiusX; x <= room.x + room.radiusX; x += 1) {
      const distance = field.at(x, y) === CAVE_ROCK ? -1 : reach[y * field.columns + x]!;
      if (distance >= 0 && (best < 0 || distance < best)) best = distance;
    }
    return best;
  };
  const chambers = [first, ...rooms.filter((room) => room !== first)].flatMap((room) => {
    const depth = nearest(room);
    return depth < 0 ? [] : [{ tileX: room.x * CELL, tileY: room.y * CELL, radiusX: room.radiusX * CELL, radiusY: room.radiusY * CELL, depth }];
  });
  const width = shape.columns * CELL, height = shape.rows * CELL;
  const tiles = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    tiles[y * width + x] = field.at(Math.floor(x / CELL), Math.floor(y / CELL));
  }
  return {
    size, width, height, tiles, chambers,
    entrance: { tileX: start.tileX * CELL, tileY: start.tileY * CELL },
    spring: spring === null ? null : { tileX: spring.tileX * CELL, tileY: spring.tileY * CELL },
  };
}

function systemSeed(size: CaveSystemSize, seed: number): number {
  return mix(seed ^ Math.imul(CAVE_SYSTEM_SIZES.indexOf(size) + 1, 0x51a7e5d3));
}

export function generateCaveSystem(size: CaveSystemSize, seed: number): CaveSystem {
  return assemble(size, systemSeed(size, seed));
}

export function caveTileWalkable(cave: CaveSystem, tileX: number, tileY: number): boolean {
  if (tileX < 0 || tileY < 0 || tileX >= cave.width || tileY >= cave.height) return false;
  return cellWalkable(cave.tiles[tileY * cave.width + tileX]!);
}

/** A natural cave joined to the starter cellar of a farm. Everything lies on
 * the same 2x2 cells as player digging, so mined and natural openings merge
 * and the walls redraw around both. */
export interface FarmCave {
  readonly cave: CaveSystem;
  /** Where the cave's top left tile lies in the cellar. */
  readonly originX: number;
  readonly originY: number;
  /** The passage down from the starter cellar: columns and rows included. */
  readonly passage: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number };
}

/** `cellar` is the middle of the starter cellar's southern wall: the first
 * solid row below its floor. New farms get a small or medium cave. */
export function generateFarmCave(seed: number, cellar: CaveTile): FarmCave {
  const size = mix(seed ^ 0x3c6ef372) % 2 === 0 ? 'small' : 'medium';
  // The water under a farm is all shallow, including in the longer tunnels.
  const cave = assemble(size, systemSeed(size, seed), { ...SHAPES[size], riversInTwelve: 0 }, size === 'medium');
  // Join at the highest dry floor, which the passage reaches through rock only.
  let joinX = -1, joinY = cave.height;
  for (let x = 0; x < cave.width; x += CELL) {
    let y = 0;
    while (y < cave.height && cave.tiles[y * cave.width + x] === CAVE_ROCK) y += CELL;
    if (y < joinY && cave.tiles[y * cave.width + x] === CAVE_FLOOR) { joinX = x; joinY = y; }
  }
  const minX = Math.floor(cellar.tileX / CELL) * CELL;
  const minY = Math.floor(cellar.tileY / CELL) * CELL;
  const originY = minY;
  return {
    cave, originX: minX - joinX, originY,
    passage: { minX, minY, maxX: minX + CELL - 1, maxY: originY + joinY - 1 },
  };
}

export function farmCaveCellAt(farm: FarmCave, tileX: number, tileY: number): CaveCell {
  const { passage, cave } = farm;
  if (tileX >= passage.minX && tileX <= passage.maxX && tileY >= passage.minY && tileY <= passage.maxY) return CAVE_FLOOR;
  const x = tileX - farm.originX, y = tileY - farm.originY;
  return x < 0 || y < 0 || x >= cave.width || y >= cave.height ? CAVE_ROCK : cave.tiles[y * cave.width + x] as CaveCell;
}

// Keep this layout stable for saved farms. Only the small cave rectangle is
// cached, never an extra 1024-square field. Zero is the pre-cave cellar.
const farmCaves = new Map<number, FarmCave>();
export function cellarCave(seed: number | undefined): FarmCave | undefined {
  if (!seed) return undefined;
  const cached = farmCaves.get(seed);
  if (cached) return cached;
  const farm = generateFarmCave(seed, { tileX: CELLAR_SIZE_TILES / 2, tileY: (CELLAR_SIZE_TILES - 32) / 2 + 28 });
  if (farmCaves.size >= 32) farmCaves.delete(farmCaves.keys().next().value!);
  farmCaves.set(seed, farm);
  return farm;
}

/** Apply the same natural floor to client terrain and authority collision.
 * Player excavations go on top and are never mixed into the saved layout. */
export function cellarRock(farm?: FarmCave, liquid?: Uint8Array): Uint8Array {
  const blocked = starterCellarRock();
  if (!farm) return blocked;
  for (let y = farm.originY; y < farm.originY + farm.cave.height; y++) {
    for (let x = farm.originX; x < farm.originX + farm.cave.width; x++) {
      const cell = farmCaveCellAt(farm, x, y);
      if (cell === CAVE_ROCK) continue;
      const index = y * CELLAR_SIZE_TILES + x;
      blocked[index] = 0;
      if (liquid && cell === CAVE_WATER) liquid[index] = 1;
    }
  }
  return blocked;
}

type Piece = CaveTile & {
  readonly kind: 'crystal' | 'glowcap' | 'stalagmite' | 'rubble' | 'puddle' | 'moss' | 'wall_moss' | 'stalactite';
  readonly group: string;
  readonly frame: number;
};
interface Scenery { readonly pieces: readonly Piece[]; readonly obstacles: readonly CollisionObstacle[] }
const sceneryCache = new WeakMap<FarmCave, Scenery>();

/** Decorations belong to the original rock. Digging never re-rolls them.
 * No drops. Only the feet of standing objects stop a player. */
export function farmCaveScenery(farm: FarmCave): Scenery {
  const cached = sceneryCache.get(farm);
  if (cached) return cached;
  const pieces: Piece[] = [], obstacles: CollisionObstacle[] = [];
  const { cave, originX, originY, passage } = farm;
  const cell = (x: number, y: number) => farmCaveCellAt(farm, x, y);
  const spots: (CaveTile & { roll: number; wet: boolean })[] = [];
  for (let y = originY; y < originY + cave.height; y++) for (let x = originX; x < originX + cave.width; x++) {
    if (cell(x, y) !== CAVE_FLOOR || (y <= passage.maxY + 3 && x >= passage.minX - 1 && x <= passage.maxX + 1)) continue;
    const hash = Math.imul(x ^ Math.imul(y, 2153) ^ (cave.width << 13), 0x9e3779b1);
    const roll = Math.imul(hash ^ hash >>> 16, 0x85ebca6b) >>> 0;
    const wet = cell(x + 1, y) === CAVE_WATER || cell(x - 1, y) === CAVE_WATER || cell(x, y + 1) === CAVE_WATER;
    const wall = cell(x, y - 1) === CAVE_ROCK;
    if (wall && roll % 5 === 0) {
      const moss = wet || roll % 2 === 0;
      pieces.push({ tileX: x, tileY: y - 1, kind: moss ? 'wall_moss' : 'stalactite', group: 'base', frame: (roll >>> 8) % (moss ? 3 : 4) });
    }
    // A solid base must be bypassable on three sides, even with a wall
    // behind it. Keep the route from one chamber to another completely clear.
    const wide = (row: number) => cell(x - 1, row) !== CAVE_ROCK && cell(x, row) !== CAVE_ROCK && cell(x + 1, row) !== CAVE_ROCK;
    if (wide(y) && wide(y + 1) && wide(y + 2) && (wall || wide(y - 1))
      && (wet || wall || cell(x - 2, y) === CAVE_ROCK || cell(x + 2, y) === CAVE_ROCK || roll % 17 === 0)) {
      spots.push({ tileX: x, tileY: y, roll, wet });
    } else if (roll % (wet ? 5 : 43) === 0) {
      const kind = wet || (roll & 1) === 0 ? 'moss' : 'puddle';
      pieces.push({ tileX: x, tileY: y, kind, group: 'base', frame: (roll >>> 8) % (kind === 'moss' ? 4 : 2) });
    }
  }
  const groups: CaveTile[] = [];
  for (const spot of spots.sort((a, b) => a.roll - b.roll)) {
    const { tileX: x, tileY: y, roll, wet } = spot;
    if (groups.some(p => (p.tileX - x) ** 2 + (p.tileY - y) ** 2 < 36)) continue;
    groups.push(spot);
    const kind = wet ? 'glowcap' : (['stalagmite', 'stalagmite', 'crystal', 'crystal', 'glowcap'] as const)[roll % 5]!;
    const hues = kind === 'crystal' ? ['blue', 'violet', 'green'] : ['teal', 'violet', 'amber'];
    const group = kind === 'stalagmite' ? 'base' : hues[(roll >>> 11) % 3]!;
    pieces.push({ tileX: x, tileY: y, kind, group, frame: kind === 'crystal' ? 1 + (roll & 1) : (roll >>> 5) % (kind === 'stalagmite' ? 4 : 3) });
    const half = kind === 'glowcap' ? 4 : 5, px = FIXED_UNITS_PER_PIXEL;
    obstacles.push({ left: (x * 16 + 8 - half) * px, right: (x * 16 + 8 + half) * px,
      top: (y * 16 + 8) * px, bottom: (y * 16 + 14) * px });
    const side = x + ((roll & 2) ? 1 : -1);
    if (cell(side, y) === CAVE_FLOOR) pieces.push({ tileX: side, tileY: y, kind: wet ? 'moss' : 'rubble', group: 'base', frame: (roll >>> 7) % 3 });
  }
  const result = { pieces, obstacles };
  sceneryCache.set(farm, result);
  return result;
}
