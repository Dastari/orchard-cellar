import { createRng, nextRng, type RngState } from './rng.js';
import type { DelveTheme } from './delve-themes.js';
import { ROGUE_ROOM_SIZE_TILES as SIZE, type RogueDirection, type RogueRoomLayout, type RogueTilePoint } from './roguelike.js';

export { DELVE_THEMES, isDelveTheme, type DelveTheme } from './delve-themes.js';

export const DELVE_ROOM_KINDS = ['landing', 'combat', 'elite', 'trap', 'puzzle', 'shop', 'recovery', 'treasure', 'vein', 'vault', 'boss'] as const;
export type DelveRoomKind = typeof DELVE_ROOM_KINDS[number];

export const DELVE_PUZZLES = ['levers', 'weights', 'mirrors', 'water'] as const;
export type DelvePuzzle = typeof DELVE_PUZZLES[number];

export type DelveFixtureKind =
  | 'spikes' | 'darts' | 'stones'
  | 'gate' | 'lever' | 'plate' | 'block' | 'reset' | 'lamp' | 'mirror' | 'eye' | 'valve'
  | 'chest' | 'vein' | 'fire' | 'spring' | 'stall' | 'seal'
  /** One great thing on two tiles; only the western one is drawn. */
  | 'monument';
export type DelveDecorKind = 'torch' | 'glow' | 'drip' | 'bats' | 'bones' | 'hanging' | 'cluster' | 'rubble' | 'dust';

export interface DelveFixture extends RogueTilePoint {
  /** Its place in the list of the room, and in the marks of the run. */
  readonly id: number;
  readonly kind: DelveFixtureKind;
  /** Darts and light run this way. */
  readonly facing: RogueDirection;
  /** How many tiles darts fly. */
  readonly reach: number;
  /** Where in its beat a trap begins, in ticks. Channels: which of the two a valve or a water tile belongs to. */
  readonly beat: number;
  /** Nobody walks through it. */
  readonly solid: boolean;
  /** What its mark says when the room is new. */
  readonly initial: number;
  /** A trap that sleeps until this seal glows. Without it a trap never rests. */
  readonly seal?: number;
}
export const isDelveRoomKind = (value: unknown): value is DelveRoomKind => (DELVE_ROOM_KINDS as readonly unknown[]).includes(value);
export interface DelveDecor extends RogueTilePoint { readonly kind: DelveDecorKind; readonly variant: number }

export interface DelveRoomLayout extends RogueRoomLayout {
  readonly theme: DelveTheme;
  readonly kind: DelveRoomKind;
  readonly puzzle: DelvePuzzle | null;
  readonly fixtures: readonly DelveFixture[];
  readonly decor: readonly DelveDecor[];
  /** 0 dry, 1 shallow and walked through, 2 deep and closed, 3 and 4 the two channels of a water room. */
  readonly liquid: Uint8Array;
  /** Floor the rock south of it hides, so nothing that matters stands there. */
  readonly hidden: Uint8Array;
}

/** Rock hides this many rows of floor behind itself. */
const HIDDEN_ROWS = 2;
const LAST = SIZE - 1;
const at = (x: number, y: number): number => y * SIZE + x;
const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < SIZE && y < SIZE;
export const DELVE_STEP: Readonly<Record<RogueDirection, readonly [number, number]>> = {
  north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0],
};

class Dice {
  constructor(private state: RngState) {}
  below(limit: number): number {
    const next = nextRng(this.state);
    this.state = next.state;
    return limit <= 1 ? 0 : next.value % limit;
  }
  between(low: number, high: number): number { return low + this.below(high - low + 1); }
  chance(permille: number): boolean { return this.below(1_000) < permille; }
  pick<T>(from: readonly T[]): T { return from[this.below(from.length)]!; }
  shuffled<T>(from: readonly T[]): T[] {
    const list = [...from];
    for (let index = list.length - 1; index > 0; index -= 1) {
      const other = this.below(index + 1);
      [list[index], list[other]] = [list[other]!, list[index]!];
    }
    return list;
  }
}

/**
 * How far around the middle a point lies, 0 to 8, measured along a diamond. The server and every browser dig the
 * same room, and atan2, sin, cos and hypot may differ between them in the last digit: only sums, products,
 * quotients and Math.sqrt may decide what is floor.
 */
function eighthsAround(dx: number, dy: number): number {
  const sum = Math.abs(dx) + Math.abs(dy);
  if (sum === 0) return 0;
  const along = dy / sum;
  const turn = dx >= 0 ? (along >= 0 ? along : 4 + along) : 2 - along;
  return turn >= 4 ? 0 : turn * 2;
}

/** The room while it is being dug: 1 is floor. */
class Dig {
  readonly floor = new Uint8Array(SIZE * SIZE);
  readonly liquid = new Uint8Array(SIZE * SIZE);
  readonly fixtures: DelveFixture[] = [];
  readonly decor: DelveDecor[] = [];
  readonly taken = new Set<number>();
  hidden = new Uint8Array(SIZE * SIZE);
  spawn: RogueTilePoint = { tileX: 16, tileY: 26 };
  /** Doors stand north of this row, so a trap or a gate lies before them. */
  doorsAbove = SIZE;
  puzzle: DelvePuzzle | null = null;

  constructor(readonly dice: Dice) {}

  rect(x0: number, y0: number, x1: number, y1: number, value: 0 | 1 = 1): void {
    for (let y = Math.max(3, y0); y <= Math.min(LAST - 3, y1); y += 1) {
      for (let x = Math.max(3, x0); x <= Math.min(LAST - 3, x1); x += 1) this.floor[at(x, y)] = value;
    }
  }
  /** A round hollow whose edge wanders. */
  hollow(cx: number, cy: number, rx: number, ry: number, value: 0 | 1 = 1): void {
    const wander = Array.from({ length: 8 }, () => this.dice.between(-140, 160) / 1_000);
    for (let y = 3; y <= LAST - 3; y += 1) for (let x = 3; x <= LAST - 3; x += 1) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      const turn = eighthsAround(dx, dy);
      const low = Math.floor(turn) % 8, part = turn - Math.floor(turn);
      const edge = 1 + wander[low]! * (1 - part) + wander[(low + 1) % 8]! * part;
      if (dx * dx + dy * dy <= edge * edge) this.floor[at(x, y)] = value;
    }
  }
  isFloor(x: number, y: number): boolean { return inside(x, y) && this.floor[at(x, y)] === 1; }

  /** Rock stands at least three tiles thick everywhere, or its cap and its two wall courses do not fit. */
  settle(): void {
    const kept = new Uint8Array(SIZE * SIZE);
    for (let y = -2; y <= LAST; y += 1) for (let x = -2; x <= LAST; x += 1) {
      let whole = true;
      for (let dy = 0; dy < 3 && whole; dy += 1) for (let dx = 0; dx < 3 && whole; dx += 1) {
        if (inside(x + dx, y + dy) && this.floor[at(x + dx, y + dy)] === 1) whole = false;
      }
      if (!whole) continue;
      for (let dy = 0; dy < 3; dy += 1) for (let dx = 0; dx < 3; dx += 1) {
        if (inside(x + dx, y + dy)) kept[at(x + dx, y + dy)] = 1;
      }
    }
    for (let index = 0; index < kept.length; index += 1) this.floor[index] = kept[index] === 1 ? 0 : 1;
    this.hidden = new Uint8Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
      if (!this.isFloor(x, y)) continue;
      for (let row = 1; row <= HIDDEN_ROWS; row += 1) if (!this.isFloor(x, y + row)) this.hidden[at(x, y)] = 1;
    }
  }
  /** Floor one sees, with nothing on it. */
  open(x: number, y: number): boolean {
    return this.isFloor(x, y) && this.hidden[at(x, y)] === 0 && !this.taken.has(at(x, y)) && this.liquid[at(x, y)] === 0;
  }
  /** Open, and so is everything around it. */
  roomy(x: number, y: number, reach = 1): boolean {
    for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) if (!this.open(x + dx, y + dy)) return false;
    return true;
  }
  /** Floor right below a wall that is seen in full: where a door or a torch belongs. */
  underWall(x: number, y: number): boolean {
    return this.open(x, y) && this.isFloor(x, y + 1) && !this.isFloor(x, y - 1) && !this.isFloor(x, y - 2);
  }
  put(kind: DelveFixtureKind, x: number, y: number, extra: Partial<Omit<DelveFixture, 'id' | 'kind' | 'tileX' | 'tileY'>> = {}): DelveFixture {
    const fixture: DelveFixture = { id: this.fixtures.length, kind, tileX: x, tileY: y, facing: 'south', reach: 0, beat: 0, solid: false, initial: 0, ...extra };
    this.fixtures.push(fixture);
    this.taken.add(at(x, y));
    return fixture;
  }
  cells(test: (x: number, y: number) => boolean): RogueTilePoint[] {
    const found: RogueTilePoint[] = [];
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (test(x, y)) found.push({ tileX: x, tileY: y });
    return found;
  }
}

const apart = (left: RogueTilePoint, right: RogueTilePoint): number => Math.max(Math.abs(left.tileX - right.tileX), Math.abs(left.tileY - right.tileY));

/** The way in, always at the south edge. */
function entrance(dig: Dig, x = 16): void {
  dig.rect(x - 2, 23, x + 2, 28);
  dig.spawn = { tileX: x, tileY: 25 };
}

// --- Rooms to fight in -------------------------------------------------------------------------

function digFight(dig: Dig, wide: boolean): void {
  const { dice } = dig;
  const shape = dice.below(5);
  entrance(dig, dice.between(12, 20));
  if (shape === 0) { // One hall around a rock.
    dig.hollow(16, 15, 12, 10);
    dig.settle();
    dig.hollow(16 + dice.between(-2, 2), 14 + dice.between(-1, 1), 3, 2.4, 0);
  } else if (shape === 1) { // Two hollows and what joins them.
    const left = dice.between(12, 17), right = dice.between(10, 18);
    dig.hollow(10, left, 6.5, 7);
    dig.hollow(22, right, 6.5, 7);
    dig.rect(9, Math.min(left, right), 23, Math.min(left, right) + 4);
    dig.hollow(16, 21, 6, 4.5);
  } else if (shape === 2) { // A long gallery with side chapels.
    dig.rect(6, 12, 25, 19);
    dig.hollow(9, 10, 4.5, 5);
    dig.hollow(23, 9, 4.5, 5);
    dig.hollow(16, 21, 7, 4);
    dig.rect(14, 12, 17, 14, 0);
  } else if (shape === 3) { // Pillars.
    dig.hollow(16, 15, 12.5, 10.5);
    for (const [x, y] of [[10, 11], [21, 11], [10, 19], [21, 19]] as const) if (dice.chance(780)) dig.rect(x - 1, y - 1, x + 1, y + 1, 0);
  } else { // A bend.
    dig.hollow(10, 18, 6.5, 7);
    dig.hollow(13, 9, 7.5, 5.5);
    dig.hollow(23, 12, 6, 7);
    dig.hollow(18, 21, 6, 4.5);
  }
  if (wide) dig.hollow(16, 14, 10, 8.5);
}

function digHall(dig: Dig): void {
  entrance(dig);
  dig.hollow(16, 14, 12.5, 10.5);
  dig.rect(7, 8, 24, 20);
  for (const [x, y] of [[9, 10], [22, 10], [9, 18], [22, 18]] as const) dig.rect(x - 1, y - 1, x + 1, y + 1, 0);
}

/** A small place, where nobody waits for one. */
function digNook(dig: Dig): void {
  const { dice } = dig;
  entrance(dig);
  dig.hollow(16, 16, dice.between(8, 10), dice.between(7, 8));
  dig.hollow(dice.between(11, 21), 12, 7, 5);
}

// --- Traps -------------------------------------------------------------------------------------

/** A way that winds from the entrance to the doors; every leg has its own trap. */
function digTraps(dig: Dig): void {
  const { dice } = dig;
  const mirrored = dice.chance(500);
  const mx = (x: number): number => mirrored ? LAST - x : x;
  const across = (x0: number, y0: number, x1: number, y1: number): void => dig.rect(Math.min(mx(x0), mx(x1)), y0, Math.max(mx(x0), mx(x1)), y1);
  // Legs of the way, south to north. Each is seen in full: rows of floor below which rock begins are hidden.
  across(4, 22, 11, 28);
  across(4, 22, 27, 26);
  across(22, 13, 27, 26);
  across(4, 13, 27, 17);
  across(4, 4, 9, 17);
  across(4, 4, 27, 8);
  dig.settle();
  dig.spawn = { tileX: mx(7), tileY: 24 };
  dig.doorsAbove = 9;
  const kinds = dice.shuffled(['spikes', 'darts', 'stones'] as const);
  trapLeg(dig, kinds[0]!, 13, 20, 22, 24, mx);
  trapLeg(dig, kinds[1]!, 11, 21, 13, 15, mx);
  trapLeg(dig, kinds[2]!, 11, 18, 4, 6, mx);
  // What lies in the blind end is worth a second look.
  const nook = { x: mx(25), y: 14 };
  if (dig.open(nook.x, nook.y)) dig.put('chest', nook.x, nook.y, { solid: true });
}

function trapLeg(dig: Dig, kind: 'spikes' | 'darts' | 'stones', x0: number, x1: number, y0: number, y1: number, mx: (x: number) => number): void {
  const { dice } = dig;
  if (kind === 'spikes') {
    // Bands of spikes that rise one after the other, with a strip of plain floor between two bands.
    let band = 0;
    for (let x = x0; x + 1 <= x1; x += 4) {
      for (let y = y0; y <= y1 + 2; y += 1) for (const column of [x, x + 1]) {
        const px = mx(column);
        if (dig.isFloor(px, y) && !dig.taken.has(at(px, y))) dig.put('spikes', px, y, { beat: band * 20 });
      }
      band += 1;
    }
  } else if (kind === 'darts') {
    // Slits in the wall above, one shot after the other down across the way.
    let slit = 0;
    for (let x = x0; x <= x1; x += 2) {
      const px = mx(x);
      let reach = 0;
      while (dig.isFloor(px, y0 + reach)) reach += 1;
      if (dig.isFloor(px, y0 - 1) || reach === 0) continue;
      dig.put('darts', px, y0 - 1, { facing: 'south', reach, beat: (slit % 3) * 18 });
      slit += 1;
    }
  } else {
    for (let y = y0; y <= y1 + 2; y += 1) for (let x = x0; x <= x1; x += 1) {
      const px = mx(x);
      if (!dig.isFloor(px, y) || dig.taken.has(at(px, y)) || !dice.chance(560)) continue;
      dig.put('stones', px, y, { beat: dice.below(4) * 24 });
    }
  }
}

// --- Puzzles -----------------------------------------------------------------------------------

/** A hall, a gate in its north wall, and the doors behind it. */
function digGateHall(dig: Dig): void {
  entrance(dig);
  dig.rect(5, 13, 26, 24);
  dig.rect(6, 4, 25, 8);
  dig.rect(15, 8, 17, 14);
  dig.settle();
  dig.doorsAbove = 9;
  for (const x of [15, 16, 17]) dig.put('gate', x, 11, { solid: true });
}

function digPuzzle(dig: Dig, puzzle: DelvePuzzle): void {
  const { dice } = dig;
  dig.puzzle = puzzle;
  if (puzzle === 'water') {
    // Two channels and one body of water: what leaves the one fills the other.
    entrance(dig);
    dig.rect(6, 4, 25, 28);
    dig.settle();
    dig.doorsAbove = 8;
    for (let x = 0; x < SIZE; x += 1) for (const [row, mark] of [[18, 3], [19, 3], [20, 3], [10, 4], [11, 4], [12, 4]] as const) {
      if (dig.isFloor(x, row)) dig.liquid[at(x, row)] = mark;
    }
    dig.put('valve', dice.pick([9, 22]), 23, { solid: true });
    dig.put('valve', dice.pick([9, 22]), 15, { solid: true });
    return;
  }
  digGateHall(dig);
  if (puzzle === 'levers') {
    // Each lever turns its own lamp and the next one. The room starts from the answer and is then turned about.
    const count = dice.between(3, 5);
    const lamps = Array.from({ length: count }, (): number => 1);
    const pulls = dice.shuffled(Array.from({ length: count }, (_, index) => index)).slice(0, dice.between(1, count - 1));
    for (const pull of pulls) for (const lamp of [pull, (pull + 1) % count]) lamps[lamp] = 1 - lamps[lamp]!;
    if (!lamps.includes(0)) { lamps[0] = 0; lamps[1] = 0; }
    const spread = Math.floor(18 / count);
    for (let index = 0; index < count; index += 1) {
      const x = 7 + Math.floor(spread / 2) + index * spread;
      dig.put('lever', x, 20, { solid: true, beat: index });
    }
    for (let index = 0; index < count; index += 1) {
      const x = 7 + Math.floor(spread / 2) + index * spread;
      dig.put('lamp', x, x >= 14 && x <= 18 ? 15 : 13, { solid: true, beat: index, initial: lamps[index]! });
    }
  } else if (puzzle === 'weights') {
    const count = dice.between(2, 3);
    const columns = dice.shuffled([8, 12, 20, 24]);
    for (let index = 0; index < count; index += 1) {
      dig.put('plate', columns[index]!, dice.between(15, 16), {});
    }
    for (let index = 0; index < count; index += 1) {
      const x = Math.max(8, Math.min(23, columns[index]! + dice.pick([-2, -1, 1, 2])));
      dig.put('block', x, 19 + (index % 2), { solid: true, initial: at(x, 19 + (index % 2)) });
    }
    dig.put('reset', 6, 22, { solid: true });
  } else {
    // Light from the west wall over three mirrors to the eye beside the gate.
    const low = dice.between(20, 21), high = dice.between(15, 16), first = dice.between(9, 12), second = dice.between(19, 22);
    dig.put('lamp', 5, low, { facing: 'east', solid: true, initial: 1 });
    const turns = [dice.below(2), dice.below(2), dice.below(2)];
    // 0 is a mirror like a slash, 1 like a backslash. East to north and north to east are both a slash.
    if (turns[0] === 0 && turns[1] === 0) turns[dice.below(2)] = 1;
    dig.put('mirror', first, low, { solid: true, initial: turns[0]! });
    dig.put('mirror', first, high, { solid: true, initial: turns[1]! });
    dig.put('mirror', second, low, { solid: true, initial: turns[2]! });
    dig.put('eye', 26, high, { facing: 'west', solid: true });
  }
}

// --- What every room gets --------------------------------------------------------------------------

/** Where the way leads on: three places below a wall, far from one another. */
function chooseDoors(dig: Dig): Record<RogueDirection, RogueTilePoint> | null {
  const fits = dig.cells((x, y) => y < dig.doorsAbove && y <= 20
    && [-1, 0, 1].every((offset) => dig.underWall(x + offset, y) && !dig.isFloor(x + offset, y - 3))
    && !dig.isFloor(x - 2, y - 1) && !dig.isFloor(x + 2, y - 1));
  if (fits.length === 0) return null;
  const west = fits.reduce((best, cell) => cell.tileX < best.tileX || (cell.tileX === best.tileX && cell.tileY < best.tileY) ? cell : best);
  const east = fits.reduce((best, cell) => cell.tileX > best.tileX || (cell.tileX === best.tileX && cell.tileY < best.tileY) ? cell : best);
  const middle = (west.tileX + east.tileX) / 2;
  const rest = fits.filter((cell) => apart(cell, west) >= 4 && apart(cell, east) >= 4);
  if (apart(west, east) < 8 || rest.length === 0) return null;
  const north = rest.reduce((best, cell) => Math.abs(cell.tileX - middle) + cell.tileY < Math.abs(best.tileX - middle) + best.tileY ? cell : best);
  for (const door of [west, north, east]) for (const offset of [-1, 0, 1]) dig.taken.add(at(door.tileX + offset, door.tileY));
  return { north, east, west, south: dig.spawn };
}

/** Everything one reaches on foot from where one stands. */
export function delveReach(blocked: Uint8Array, from: RogueTilePoint): Uint8Array {
  const seen = new Uint8Array(blocked.length);
  const queue = [at(from.tileX, from.tileY)];
  if (blocked[queue[0]!] === 1) return seen;
  seen[queue[0]!] = 1;
  while (queue.length > 0) {
    const cell = queue.pop()!;
    const x = cell % SIZE, y = Math.floor(cell / SIZE);
    for (const [dx, dy] of Object.values(DELVE_STEP)) {
      if (!inside(x + dx, y + dy)) continue;
      const next = at(x + dx, y + dy);
      if (seen[next] === 1 || blocked[next] === 1) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return seen;
}
export function delveBeside(reached: Uint8Array, x: number, y: number): boolean {
  return Object.values(DELVE_STEP).some(([dx, dy]) => inside(x + dx, y + dy) && reached[at(x + dx, y + dy)] === 1);
}

const POOLS: Readonly<Record<DelveTheme, readonly [permille: number, deep: boolean]>> = {
  cave: [450, false], roots: [500, false], ice: [650, false], drowned: [1_000, true], volcanic: [900, true], dungeon: [200, false], caps: [800, true], sands: [600, true],
};

/** Standing water, ice or lava. Deep liquid never lies where it could cut the room in two. */
function pools(dig: Dig, theme: DelveTheme, limit: number): void {
  const { dice } = dig;
  const [permille, deep] = POOLS[theme];
  for (let pool = 0; pool < limit; pool += 1) {
    if (!dice.chance(permille)) continue;
    const spots = dig.cells((x, y) => dig.roomy(x, y, 2) && apart({ tileX: x, tileY: y }, dig.spawn) > 4);
    if (spots.length === 0) return;
    const spot = dice.pick(spots);
    const mark = deep && (theme === 'volcanic' || dice.chance(450)) ? 2 : 1;
    const wide = dice.between(1, mark === 2 ? 1 : 2), tall = 1;
    for (let dy = -tall; dy <= tall; dy += 1) for (let dx = -wide; dx <= wide; dx += 1) {
      if (dig.open(spot.tileX + dx, spot.tileY + dy)) dig.liquid[at(spot.tileX + dx, spot.tileY + dy)] = mark;
    }
  }
}

/** Something great that belongs to the ground stands free in the middle of a place: one can always walk around it. */
function monuments(dig: Dig, count: number): void {
  for (let one = 0; one < count; one += 1) {
    const spots = dig.cells((x, y) => {
      if (apart({ tileX: x, tileY: y }, dig.spawn) < 5) return false;
      // Its height covers three rows behind it, so nothing one needs may stand there.
      for (let dy = -3; dy <= 2; dy += 1) for (let dx = -2; dx <= 3; dx += 1) if (!dig.open(x + dx, y + dy)) return false;
      return true;
    });
    if (spots.length === 0) return;
    const { tileX, tileY } = dig.dice.pick(spots);
    for (const part of [0, 1]) dig.put('monument', tileX + part, tileY, { solid: true, beat: part });
    for (let dy = -3; dy <= 1; dy += 1) for (let dx = -1; dx <= 2; dx += 1) dig.taken.add(at(tileX + dx, tileY + dy));
  }
}

/** The first row of rock north of a tile. */
export function delveWallNorth(elevations: ArrayLike<number>, tileX: number, tileY: number): number {
  let y = tileY;
  while (y > 0 && elevations[at(tileX, y)] === 0) y -= 1;
  return y;
}

function dress(dig: Dig, theme: DelveTheme, kind: DelveRoomKind, doors: readonly RogueTilePoint[]): void {
  const { dice } = dig;
  const walls = dice.shuffled(dig.cells((x, y) => dig.isFloor(x, y) && dig.hidden[at(x, y)] === 0 && !dig.isFloor(x, y - 1) && !dig.isFloor(x, y - 2)
    && !dig.isFloor(x - 1, y - 1) && !dig.isFloor(x + 1, y - 1)));
  const lights: RogueTilePoint[] = [];
  const slits = new Set(dig.fixtures.filter((fixture) => fixture.kind === 'darts').map((fixture) => at(fixture.tileX, fixture.tileY)));
  for (const wall of walls) {
    if (lights.length >= (kind === 'boss' ? 8 : 6)) break;
    if (slits.has(at(wall.tileX, wall.tileY - 1)) || doors.some((door) => apart(door, wall) < 2) || lights.some((light) => apart(light, wall) < 5)) continue;
    if (dig.taken.has(at(wall.tileX, wall.tileY)) && !dig.fixtures.every((fixture) => fixture.tileX !== wall.tileX || fixture.tileY !== wall.tileY)) continue;
    lights.push(wall);
    dig.decor.push({ kind: 'torch', tileX: wall.tileX, tileY: wall.tileY - 1, variant: dice.below(4) });
  }
  // Between the lights the rock wears what grows or hangs in this ground; never where a door opens.
  const worn: RogueTilePoint[] = [];
  for (const wall of walls) {
    if (worn.length >= 6) break;
    if ([...lights, ...worn].some((other) => apart(other, wall) < 2) || doors.some((door) => apart(door, wall) < 3) || dig.fixtures.some((fixture) => apart(fixture, wall) < 2)) continue;
    worn.push(wall);
    dig.decor.push({ kind: 'hanging', tileX: wall.tileX, tileY: wall.tileY - 1, variant: dice.below(6) });
  }
  const scatter = (what: DelveDecorKind, count: number, test: (x: number, y: number) => boolean): void => {
    for (const spot of dice.shuffled(dig.cells(test)).slice(0, count)) {
      if (dig.taken.has(at(spot.tileX, spot.tileY))) continue;
      dig.taken.add(at(spot.tileX, spot.tileY));
      dig.decor.push({ kind: what, tileX: spot.tileX, tileY: spot.tileY, variant: dice.below(4) });
    }
  };
  const nearWall = (x: number, y: number): boolean => dig.open(x, y) && (!dig.isFloor(x - 1, y) || !dig.isFloor(x + 1, y) || !dig.isFloor(x, y - 1));
  // Something glows where one comes in, and all along the walls: a room is dim, never blind.
  scatter('glow', 2, (x, y) => nearWall(x, y) && apart({ tileX: x, tileY: y }, dig.spawn) <= 4);
  scatter('glow', dice.between(7, 10), nearWall);
  scatter('cluster', dice.between(4, 7), nearWall);
  scatter('rubble', dice.between(6, 10), (x, y) => dig.open(x, y));
  scatter('bones', kind === 'recovery' || kind === 'landing' ? 0 : dice.between(1, 3), (x, y) => dig.open(x, y));
  scatter('drip', dice.between(2, 4), (x, y) => dig.open(x, y));
  scatter('dust', dice.between(2, 4), (x, y) => dig.roomy(x, y));
  // Bats sleep on two tiles of flat rock north of where they start up: beside a light or a door, never on it.
  const wallNorth = (x: number, y: number): number => { let wall = y; while (wall > 0 && dig.isFloor(x, wall)) wall -= 1; return wall; };
  const roost = (x: number, y: number): boolean => { const wall = wallNorth(x, y); return wallNorth(x + 1, y) === wall
    && !lights.some((light) => Math.abs(light.tileY - 1 - wall) <= 1 && light.tileX >= x && light.tileX <= x + 1)
    && !doors.some((door) => Math.abs(door.tileY - wall) <= 1 && door.tileX >= x - 1 && door.tileX <= x + 2); };
  if (dice.chance(theme === 'volcanic' ? 500 : 950)) scatter('bats', dice.between(1, 2), (x, y) => dig.open(x, y) && apart({ tileX: x, tileY: y }, dig.spawn) > 4 && roost(x, y));
}

function furnish(dig: Dig, kind: DelveRoomKind): boolean {
  const { dice } = dig;
  const central = (reach: number): RogueTilePoint | null => {
    const spots = dig.cells((x, y) => dig.roomy(x, y, reach));
    if (spots.length === 0) return null;
    const fromMiddle = (cell: RogueTilePoint): number => (cell.tileX - 16) * (cell.tileX - 16) + (cell.tileY - 14) * (cell.tileY - 14);
    return spots.reduce((best, cell) => fromMiddle(cell) < fromMiddle(best) ? cell : best);
  };
  if (kind === 'landing' || kind === 'recovery' || kind === 'shop') {
    const spot = central(1);
    if (spot === null) return false;
    dig.put(kind === 'landing' ? 'fire' : kind === 'recovery' ? 'spring' : 'stall', spot.tileX, spot.tileY, { solid: true });
  } else if (kind === 'treasure' || kind === 'vault') {
    const spot = central(1);
    if (spot === null) return false;
    if (kind === 'treasure') dig.put('chest', spot.tileX, spot.tileY, { solid: true });
    else for (const offset of [-2, 2]) {
      if (!dig.open(spot.tileX + offset, spot.tileY)) return false;
      dig.put('chest', spot.tileX + offset, spot.tileY, { solid: true });
    }
  } else if (kind === 'vein') {
    const spots = dice.shuffled(dig.cells((x, y) => dig.underWall(x, y) && dig.open(x, y + 1)));
    const chosen: RogueTilePoint[] = [];
    for (const spot of spots) if (chosen.length < 5 && chosen.every((other) => apart(other, spot) >= 3)) chosen.push(spot);
    if (chosen.length < 3) return false;
    for (const spot of chosen) dig.put('vein', spot.tileX, spot.tileY, { solid: true, initial: 3 });
    // The roof is loose where the ore is.
    for (const spot of chosen) for (const [dx, dy] of [[-1, 1], [0, 1], [1, 1]] as const) {
      if (dig.open(spot.tileX + dx, spot.tileY + dy)) dig.put('stones', spot.tileX + dx, spot.tileY + dy, { beat: dice.below(4) * 24 });
    }
  }
  return true;
}

/** What wakes in the hall of a guardian when it gets up the first and the second time. */
const HALL_TRAPS: Readonly<Record<DelveTheme, readonly ['spikes' | 'stones', 'spikes' | 'stones']>> = {
  cave: ['stones', 'stones'], volcanic: ['spikes', 'stones'], dungeon: ['spikes', 'spikes'], roots: ['spikes', 'spikes'], ice: ['stones', 'spikes'], drowned: ['spikes', 'stones'], caps: ['spikes', 'spikes'], sands: ['spikes', 'stones'],
};
/** Every hall has two seals in its middle, and each of them a figure of traps on the floor: a ring that runs round, bands
 * from wall to wall, or a board of squares. Offsets stay short, so that everything rests when a seal begins to glow. */
function layHallTraps(dig: Dig, theme: DelveTheme): void {
  const figures = dig.dice.shuffled(['ring', 'bands', 'board'] as const);
  const seals = [1, 2].map(() => dig.put('seal', 16, 14));
  const doors = dig.cells((x, y) => dig.underWall(x, y));
  for (const [index, seal] of seals.entries()) {
    const kind = HALL_TRAPS[theme][index]!, figure = figures[index]!;
    const beatAt = (x: number, y: number): number | null => {
      const dx = (x - 16) / 7.5, dy = (y - 14) / 5.5, away = Math.sqrt(dx * dx + dy * dy);
      if (figure === 'ring') return Math.abs(away - 1) < 0.11 ? Math.floor(eighthsAround(dx, dy) * 2 % 8 * 5) : null;
      if (figure === 'bands') return (y - 9) % 3 === 0 && y >= 9 && y <= 21 ? (y - 9) / 3 % 2 * 24 : null;
      return Math.abs(x - 16) > 2 || Math.abs(y - 14) > 2 ? (x >> 1) % 2 === 0 && (y >> 1) % 2 === 0 ? ((x >> 2) + (y >> 2)) % 2 * 24 : null : null;
    };
    for (const cell of dig.cells((x, y) => dig.open(x, y) && y <= 21)) {
      const beat = beatAt(cell.tileX, cell.tileY);
      if (beat !== null && !doors.some((door) => door.tileX === cell.tileX && door.tileY === cell.tileY)) dig.put(kind, cell.tileX, cell.tileY, { beat, seal: seal.id });
    }
  }
}

const PUZZLE_SALT = 0x2c1b3c6d;
export function delvePuzzleFor(seed: number, roomNumber: number): DelvePuzzle {
  return new Dice(createRng((seed ^ Math.imul(roomNumber + 1, 0x9e3779b1) ^ PUZZLE_SALT) >>> 0)).pick(DELVE_PUZZLES);
}

function attempt(seed: number, roomNumber: number, kind: DelveRoomKind, theme: DelveTheme, salt: number): DelveRoomLayout | null {
  const dig = new Dig(new Dice(createRng((seed ^ Math.imul(roomNumber + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x5bd1e995)) >>> 0)));
  if (kind === 'trap') digTraps(dig);
  else if (kind === 'puzzle') digPuzzle(dig, delvePuzzleFor(seed, roomNumber));
  else {
    if (kind === 'combat' || kind === 'elite') digFight(dig, kind === 'elite');
    else if (kind === 'boss') digHall(dig);
    else digNook(dig);
    dig.settle();
  }
  if (!dig.open(dig.spawn.tileX, dig.spawn.tileY)) return null;
  for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) dig.taken.add(at(dig.spawn.tileX + dx, dig.spawn.tileY + dy));
  const doorTiles = chooseDoors(dig);
  if (doorTiles === null || !furnish(dig, kind)) return null;
  if (kind === 'combat' || kind === 'elite') monuments(dig, dig.dice.between(1, 2));
  else if (kind !== 'boss' && kind !== 'trap' && kind !== 'puzzle') monuments(dig, 1);
  if (kind === 'combat' || kind === 'elite' || kind === 'recovery') pools(dig, theme, kind === 'recovery' ? 1 : 3);
  dress(dig, theme, kind, Object.values(doorTiles));
  const elevations = Int16Array.from(dig.floor, (floor) => floor === 1 ? 0 : 1);
  const blocked = Uint8Array.from(dig.floor, (floor, index) => floor === 1 && dig.liquid[index] !== 2 ? 0 : 1);
  const walked = delveReach(delveBlockedWith(blocked, dig.fixtures, () => false), dig.spawn);
  const enemySpawns: RogueTilePoint[] = [];
  if (kind === 'combat' || kind === 'elite' || kind === 'boss' || kind === 'treasure') {
    for (const cell of dig.dice.shuffled(dig.cells((x, y) => dig.roomy(x, y) && walked[at(x, y)] === 1))) {
      if (enemySpawns.length >= 8) break;
      if (apart(cell, dig.spawn) >= 8 && enemySpawns.every((other) => apart(other, cell) >= 3)) enemySpawns.push(cell);
    }
    if (enemySpawns.length < (kind === 'treasure' ? 1 : 5)) return null;
  }
  if (kind === 'boss') layHallTraps(dig, theme);
  const layout: DelveRoomLayout = {
    id: `${theme}_${kind}_${salt}`, width: SIZE, height: SIZE, blocked, elevations, terrainTransitions: [],
    hazards: theme === 'volcanic' ? dig.cells((x, y) => dig.liquid[at(x, y)] === 2) : [],
    obstacles: [], playerSpawn: dig.spawn, enemySpawns, doorTiles,
    theme, kind, puzzle: dig.puzzle, fixtures: dig.fixtures, decor: dig.decor, liquid: dig.liquid, hidden: dig.hidden,
  };
  return delveRoomHolds(layout) ? layout : null;
}

function delveBlockedWith(base: Uint8Array, fixtures: readonly DelveFixture[], gone: (fixture: DelveFixture) => boolean): Uint8Array {
  const blocked = base.slice();
  for (const fixture of fixtures) if (fixture.solid && fixture.kind !== 'block' && !gone(fixture)) blocked[at(fixture.tileX, fixture.tileY)] = 1;
  return blocked;
}

/** Everything the room asks for can be walked to: what opens the gate before it opens, the doors after. */
export function delveRoomHolds(layout: DelveRoomLayout): boolean {
  const before = delveReach(delveBlockedWith(layout.blocked, layout.fixtures, () => false), layout.playerSpawn);
  const after = delveReach(delveBlockedWith(layout.blocked, layout.fixtures, (fixture) => fixture.kind === 'gate'), layout.playerSpawn);
  const gated = layout.fixtures.some((fixture) => fixture.kind === 'gate');
  for (const direction of ['north', 'east', 'west'] as const) {
    const door = layout.doorTiles[direction];
    if (after[at(door.tileX, door.tileY)] !== 1 || (gated && before[at(door.tileX, door.tileY)] === 1)) return false;
  }
  for (const fixture of layout.fixtures) {
    if (fixture.kind === 'darts' || fixture.kind === 'eye' || (fixture.kind === 'lamp')) continue;
    if (fixture.solid ? !delveBeside(before, fixture.tileX, fixture.tileY) && fixture.kind !== 'gate' : before[at(fixture.tileX, fixture.tileY)] !== 1) return false;
  }
  return true;
}

const LAYOUTS = new Map<string, DelveRoomLayout>();
const KEPT_LAYOUTS = 64;

/** One room of a run. The same seed, room, kind and theme always give the same room, on the server and on the screen. */
export function generateDelveRoom(seed: number, roomNumber: number, kind: DelveRoomKind, theme: DelveTheme): DelveRoomLayout {
  const key = `${seed}:${roomNumber}:${kind}:${theme}`;
  const known = LAYOUTS.get(key);
  if (known !== undefined) return known;
  let layout: DelveRoomLayout | null = null;
  for (let salt = 0; salt < 60 && layout === null; salt += 1) layout = attempt(seed, roomNumber, kind, theme, salt);
  // A seed that never fits takes the room of a seed that does.
  for (let other = 1; layout === null && other < 1_000; other += 1) layout = attempt((seed + other * 7_919) >>> 0, roomNumber, kind, theme, 0);
  if (layout === null) throw new Error(`delve_room_unmade:${key}`);
  if (LAYOUTS.size >= KEPT_LAYOUTS) LAYOUTS.delete(LAYOUTS.keys().next().value!);
  LAYOUTS.set(key, layout);
  return layout;
}
