import roomsSource from './delve-rooms.ts?raw';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { DELVE_ROOM_KINDS, DELVE_THEMES, delveReach, delveWallNorth, generateDelveRoom, type DelveRoomKind, type DelveRoomLayout } from './delve-rooms.js';
import { delveBeam, delveBlocked, delveFixtureTile, delveSealsLit, delveSolved, readDelveMarks, useDelveFixture, writeDelveMarks, type DelveMarks } from './delve-marks.js';
import { DELVE_TRAP_BEATS, delveTrapState, delveTrapStrikes, isDelveTrap } from './delve-traps.js';
import { DELVE_FLOORS, DELVE_ROOMS, delveDifficulty, delveFindRolls, delveIsDeep, delveLootId, delveRoomIsBoss, DELVE_DEEP_LOOT_ID, delveThemePlan, delveWaveCount, generateDelveExits, generateDelveWave } from './delve-run.js';
import { ROGUE_ROOM_SIZE_TILES as SIZE, type RogueTilePoint } from './roguelike.js';

const at = (point: RogueTilePoint): number => point.tileY * SIZE + point.tileX;
const seeds = Array.from({ length: 60 }, (_, index) => (index * 2_654_435 + 17) >>> 0);
// The game remembers the last 64 rooms; these are more, and every test below looks at all of them.
const drawn = new Map<DelveRoomKind, readonly DelveRoomLayout[]>();
function rooms(kind: DelveRoomKind): readonly DelveRoomLayout[] {
  const known = drawn.get(kind) ?? seeds.map((seed, index) => generateDelveRoom(seed, index % DELVE_ROOMS, kind, DELVE_THEMES[index % DELVE_THEMES.length]!));
  drawn.set(kind, known);
  return known;
}
const DOORS = ['north', 'east', 'west'] as const;
const around = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

/** Plays a riddle like somebody who tries everything, what looks nearest to the answer first. */
function finish(layout: DelveRoomLayout): DelveMarks | null {
  const start = readDelveMarks(layout, ''), seen = new Set([writeDelveMarks(layout, start) + '|0']);
  const plates = layout.fixtures.filter((fixture) => fixture.kind === 'plate'), stones = layout.fixtures.filter((fixture) => fixture.kind === 'block');
  const lacking = (marks: DelveMarks): number => plates.reduce((sum, plate) => sum + Math.min(...stones.map((stone) => {
    const tile = delveFixtureTile(stone, marks); return Math.abs(tile.tileX - plate.tileX) + Math.abs(tile.tileY - plate.tileY);
  })), 0);
  const open: { marks: DelveMarks; from: RogueTilePoint; lacks: number; steps: number }[] = [{ marks: start, from: layout.playerSpawn, lacks: lacking(start), steps: 0 }];
  while (open.length > 0) {
    const best = open.reduce((least, one, index) => one.lacks * 4 + one.steps < open[least]!.lacks * 4 + open[least]!.steps ? index : least, 0);
    const { marks, from, steps } = open.splice(best, 1)[0]!, reached = delveReach(delveBlocked(layout, marks), from);
    if (DOORS.every((side) => reached[at(layout.doorTiles[side])] === 1)) return marks;
    for (const fixture of layout.fixtures) {
      if (fixture.kind === 'gate' || fixture.kind === 'reset' || !fixture.solid) continue;
      const tile = delveFixtureTile(fixture, marks);
      for (const [dx, dy] of around) {
        const stand = { tileX: tile.tileX + dx, tileY: tile.tileY + dy };
        if (reached[at(stand)] !== 1) continue;
        const used = useDelveFixture(layout, marks, fixture.id, stand, [stand]);
        if (used.refusal !== null) continue;
        // Where one stands matters only as the region one is in.
        const region = delveReach(delveBlocked(layout, used.marks), stand).indexOf(1), key = `${writeDelveMarks(layout, used.marks)}|${region}`;
        if (seen.has(key)) continue;
        seen.add(key);
        open.push({ marks: used.marks, from: stand, lacks: lacking(used.marks), steps: steps + 1 });
      }
    }
  }
  return null;
}

const WOODEN_SWORD_CENTI = bootstrapContentRegistry().items.get('item:wooden_sword')!.combat!.baseDamageCenti!;

describe('the rooms of a Delve', () => {
  it('digs exactly these rooms, on the server as in every browser', () => {
    // Floor, liquid, fixtures and doors of twelve rooms. A new hash is fine when the rooms change on purpose.
    let hash = 2_166_136_261;
    for (const [index, kind] of [...DELVE_ROOM_KINDS, 'combat' as const].entries()) {
      const { blocked, liquid, fixtures, doorTiles, enemySpawns } = generateDelveRoom(seeds[index]!, index, kind, DELVE_THEMES[index % DELVE_THEMES.length]!);
      for (const letter of JSON.stringify([[...blocked], [...liquid], fixtures, doorTiles, enemySpawns])) hash = Math.imul(hash ^ letter.charCodeAt(0), 16_777_619) >>> 0;
    }
    expect(hash).toBe(312_615_232);
  });

  it('decides nothing with functions that browsers round differently', () => {
    const source = roomsSource.replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*/gu, '');
    expect(source).toContain('generateDelveRoom');
    expect(source).not.toMatch(/Math\.(?:atan2?|sin|cos|tan|hypot|pow|exp|log\w*|cbrt|random)|\*\*/u);
  });

  it.each(DELVE_ROOM_KINDS)('makes %s rooms whose doors can always be walked to', (kind) => {
    for (const layout of rooms(kind)) {
      const marks = readDelveMarks(layout, '').map((mark, id) => layout.fixtures[id]!.kind === 'gate' ? 1 : mark);
      if (layout.puzzle === 'water') continue;
      const reached = delveReach(delveBlocked(layout, marks), layout.playerSpawn);
      for (const side of DOORS) expect(reached[at(layout.doorTiles[side])], `${layout.id} ${side}`).toBe(1);
      for (const spawn of layout.enemySpawns) expect(reached[at(spawn)], `${layout.id} enemy`).toBe(1);
    }
  });

  it('never leaves rock thinner than its wall, nor hides anything behind it', () => {
    const thin: string[] = [];
    for (const kind of DELVE_ROOM_KINDS) for (const layout of rooms(kind)) {
      for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
        if (layout.elevations[y * SIZE + x] !== 1) continue;
        let whole = false;
        for (let top = -2; top <= 0 && !whole; top += 1) for (let left = -2; left <= 0 && !whole; left += 1) {
          whole = [0, 1, 2].every((dy) => [0, 1, 2].every((dx) => {
            const px = x + left + dx, py = y + top + dy;
            return px < 0 || py < 0 || px >= SIZE || py >= SIZE || layout.elevations[py * SIZE + px] === 1;
          }));
        }
        if (!whole) thin.push(`${kind} ${layout.id} rock at ${x},${y}`);
      }
      for (const fixture of layout.fixtures) if (!isDelveTrap(fixture)) expect(layout.hidden[at(fixture)], `${layout.id} ${fixture.kind}`).toBe(0);
      for (const side of DOORS) expect(layout.hidden[at(layout.doorTiles[side])]).toBe(0);
    }
    expect(thin).toEqual([]);
  });

  it('sets one or two great things into its larger rooms, with room to walk all around them', () => {
    for (const kind of ['combat', 'elite', 'landing', 'recovery', 'shop', 'treasure', 'vault', 'vein'] as const) for (const layout of rooms(kind)) {
      const parts = layout.fixtures.filter((fixture) => fixture.kind === 'monument'), blocked = delveBlocked(layout, readDelveMarks(layout, ''));
      expect(parts.length % 2, layout.id).toBe(0); expect(parts.length, layout.id).toBeGreaterThan(0);
      for (const west of parts.filter((part) => part.beat === 0)) for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 2; dx += 1) {
        const own = dy === 0 && (dx === 0 || dx === 1);
        expect(blocked[(west.tileY + dy) * SIZE + west.tileX + dx], `${layout.id} ${dx},${dy}`).toBe(own ? 1 : 0);
      }
    }
  });

  it('lets bats sleep on two tiles of flat rock, beside a light or a door and never on it', () => {
    let nests = 0;
    for (const kind of DELVE_ROOM_KINDS) for (const { id, elevations, decor, doorTiles } of rooms(kind)) for (const { tileX, tileY } of decor.filter((one) => one.kind === 'bats')) {
      nests += 1;
      const wall = delveWallNorth(elevations, tileX, tileY), at = (from: number, to: number) => (other: RogueTilePoint): boolean => Math.abs(other.tileY - wall) <= 1 && other.tileX >= tileX + from && other.tileX <= tileX + to;
      expect(delveWallNorth(elevations, tileX + 1, tileY), id).toBe(wall);
      expect(decor.filter((one) => one.kind === 'torch').some(at(0, 1)), id).toBe(false);
      expect(Object.values(doorTiles).some(at(-1, 2)), id).toBe(false);
    }
    expect(nests).toBeGreaterThan(150);
  });

  it('hangs things only on flat rock, beside the lights and never where a door opens', () => {
    let hung = 0;
    for (const kind of DELVE_ROOM_KINDS) for (const layout of rooms(kind)) for (const one of layout.decor) {
      if (one.kind !== 'hanging') continue;
      hung += 1;
      for (const dx of [-1, 0, 1]) expect(layout.elevations[one.tileY * SIZE + one.tileX + dx], layout.id).toBe(1);
      expect(layout.elevations[(one.tileY + 1) * SIZE + one.tileX], layout.id).toBe(0);
      const near = (other: RogueTilePoint, reach = 2): boolean => Math.abs(other.tileX - one.tileX) < reach && Math.abs(other.tileY - one.tileY) < reach;
      expect(layout.decor.some((other) => other !== one && (other.kind === 'torch' || other.kind === 'hanging') && near(other)), layout.id).toBe(false);
      expect(DOORS.some((side) => near({ tileX: layout.doorTiles[side].tileX, tileY: layout.doorTiles[side].tileY - 1 }, 3)), layout.id).toBe(false);
    }
    expect(hung).toBeGreaterThan(600);
  });

  it('finishes every riddle by its own means', () => {
    const met = new Set<string>();
    for (const layout of rooms('puzzle')) {
      met.add(layout.puzzle!);
      if (layout.puzzle !== 'water') expect(delveSolved(layout, readDelveMarks(layout, '')), `${layout.id} begins solved`).toBe(false);
      expect(finish(layout), `${layout.id} ${layout.puzzle}`).not.toBeNull();
    }
    expect([...met].sort()).toEqual(['levers', 'mirrors', 'water', 'weights']);
  });

  it('lets anybody through a riddle who forces the gate', () => {
    for (const layout of rooms('puzzle')) {
      const gate = layout.fixtures.find((fixture) => fixture.kind === 'gate');
      if (gate === undefined) continue;
      const stand = { tileX: gate.tileX, tileY: gate.tileY + 1 }, used = useDelveFixture(layout, readDelveMarks(layout, ''), gate.id, stand, [stand]);
      expect(used.refusal === null && used.event).toBe('forced');
      if (used.refusal === null) expect(delveReach(delveBlocked(layout, used.marks), layout.playerSpawn)[at(layout.doorTiles.north)]).toBe(1);
    }
  });

  it('can be crossed without a scratch by somebody who watches the traps', () => {
    const beat = 1_440, step = 5; // All beats fit into this many ticks; a walker needs five for a tile.
    for (const spec of Object.values(DELVE_TRAP_BEATS)) expect(beat % spec.beat).toBe(0);
    for (const layout of [...rooms('trap')].slice(0, 18).concat([...rooms('vein')].slice(0, 6))) {
      // Only the traps that can reach a tile are asked about it.
      const over = new Map<number, typeof layout.fixtures[number][]>();
      for (const fixture of layout.fixtures) if (isDelveTrap(fixture)) for (let along = 0; along <= fixture.reach; along += 1) {
        const cell = at(fixture) + along * SIZE;
        over.set(cell, [...over.get(cell) ?? [], fixture]);
      }
      const blocked = delveBlocked(layout, readDelveMarks(layout, ''));
      const safe = new Map<number, Uint8Array>();
      const calm = (cell: number, from: number): boolean => {
        let row = safe.get(cell);
        if (row === undefined) {
          const near = over.get(cell);
          row = new Uint8Array(beat).fill(1);
          if (near !== undefined) for (let tick = 0; tick < beat; tick += 1) if (delveTrapStrikes({ fixtures: near }, cell % SIZE, Math.floor(cell / SIZE), tick) !== null) row[tick] = 0;
          safe.set(cell, row);
        }
        for (let tick = from; tick < from + step; tick += 1) if (row[tick % beat] === 0) return false;
        return true;
      };
      const start = at(layout.playerSpawn), slots = beat / step, seen = new Set([start * slots]), queue: [number, number][] = [[start, 0]];
      const left = new Set(DOORS.map((side) => at(layout.doorTiles[side])));
      for (const [cell, slot] of queue) {
        left.delete(cell);
        if (left.size === 0) break;
        for (const [dx, dy] of [[0, 0], ...around]) {
          const next = cell + dx + dy * SIZE, then = (slot + 1) % slots;
          if (blocked[next] === 1 || !calm(next, then * step) || !calm(cell, slot * step) || seen.has(next * slots + then)) continue;
          seen.add(next * slots + then); queue.push([next, then]);
        }
      }
      expect(left.size, layout.id).toBe(0);
    }
  });

  it('warns before every trap strikes', () => {
    const met = new Set<string>(), sudden: string[] = [];
    for (const layout of rooms('trap')) for (const fixture of layout.fixtures) {
      if (!isDelveTrap(fixture) || met.has(`${fixture.kind}:${fixture.beat}`)) continue;
      met.add(`${fixture.kind}:${fixture.beat}`);
      const { beat, warn } = DELVE_TRAP_BEATS[fixture.kind];
      for (let tick = 0; tick < beat; tick += 1) if (delveTrapState(fixture, tick).phase !== 'strike' && delveTrapState(fixture, tick + 1).phase === 'strike') {
        for (let before = 0; before < warn; before += 1) if (delveTrapState(fixture, tick - before + beat).phase !== 'warn') sudden.push(`${fixture.kind} ${fixture.beat}`);
      }
    }
    expect(met.size).toBeGreaterThan(5); expect(sudden).toEqual([]);
  });

  it('leaves a safe place within two steps of everywhere in the hall of a guardian, also when both seals glow', () => {
    for (const layout of [...rooms('boss')].slice(0, 24)) {
      const asleep = readDelveMarks(layout, ''), half = delveSealsLit(layout, asleep, 1, 70n), awake = delveSealsLit(layout, half, 2, 130n), traps = layout.fixtures.filter(isDelveTrap);
      expect(traps.length, layout.id).toBeGreaterThan(30); expect(traps.every((trap) => trap.seal !== undefined)).toBe(true);
      expect(readDelveMarks(layout, writeDelveMarks(layout, awake))).toEqual(awake); expect(delveSealsLit(layout, awake, 0, 200n)).toEqual(asleep);
      for (const trap of traps) for (const tick of [0, 33, 71]) expect(delveTrapState(trap, tick, asleep).phase).toBe('rest');
      for (const trap of traps) if (trap.seal === traps[0]!.seal) for (let tick = 70; tick < 78; tick += 1) expect(delveTrapState(trap, tick, half).phase, 'it begins with a rest').toBe('rest');
      const blocked = delveBlocked(layout, awake), walked = delveReach(blocked, layout.playerSpawn);
      for (let tick = 130; tick < 130 + 480; tick += 8) {
        const struck = new Uint8Array(SIZE * SIZE);
        for (const trap of traps) for (let ahead = 0; ahead < 24; ahead += 4) if (delveTrapState(trap, tick + ahead, awake).phase === 'strike') struck[at(trap)] = 1;
        for (const trap of traps) {
          let safe = false;
          for (let dy = -2; dy <= 2 && !safe; dy += 1) for (let dx = -2; dx <= 2 && !safe; dx += 1) { const cell = at(trap) + dx + dy * SIZE; safe = Math.abs(dx) + Math.abs(dy) <= 2 && walked[cell] === 1 && struck[cell] === 0; }
          expect(safe, `${layout.id} ${trap.tileX},${trap.tileY} at ${tick}`).toBe(true);
        }
      }
    }
  });

  it('is put together anew for every run and the same for everybody in it', () => {
    const shapes = new Set(seeds.map((seed) => generateDelveRoom(seed, 1, 'combat', 'cave').elevations.join('')));
    expect(shapes.size).toBeGreaterThan(50);
    const once = generateDelveRoom(5, 2, 'puzzle', 'ice');
    for (let other = 100; other < 200; other += 1) generateDelveRoom(other, 2, 'landing', 'ice');
    expect(generateDelveRoom(5, 2, 'puzzle', 'ice')).toEqual(once);
  });
});

describe('the marks of a room', () => {
  it('reads back what it wrote and shrugs at nonsense', () => {
    for (const layout of rooms('puzzle')) {
      const marks = finish(layout)!;
      expect(readDelveMarks(layout, writeDelveMarks(layout, marks))).toEqual(marks);
      expect(readDelveMarks(layout, 'x=1,999=4,,=')).toEqual(readDelveMarks(layout, ''));
      expect(writeDelveMarks(layout, marks).length).toBeLessThan(200);
    }
  });
  it('fills no channel somebody stands in', () => {
    const layout = [...rooms('puzzle')].find((room) => room.puzzle === 'water')!, valve = layout.fixtures.find((fixture) => fixture.kind === 'valve')!;
    const beside = { tileX: valve.tileX, tileY: valve.tileY + 1 }, wading = { tileX: 16, tileY: 11 };
    const start = readDelveMarks(layout, '');
    expect(useDelveFixture(layout, start, valve.id, beside, [beside, wading]).refusal).toBe('delve_somebody_there');
    expect(useDelveFixture(layout, start, valve.id, beside, [beside]).refusal).toBeNull();
  });
  it('sends the light only through mirrors that stand right', () => {
    const layout = [...rooms('puzzle')].find((room) => room.puzzle === 'mirrors')!;
    expect(delveBeam(layout, readDelveMarks(layout, ''))!.eye).toBe(false);
    expect(delveBeam(layout, finish(layout)!)!.eye).toBe(true);
  });
});

describe('a run', () => {
  it('visits different themes and begins where the chart says', () => {
    for (const seed of seeds) {
      const plan = delveThemePlan(seed);
      expect(new Set(plan).size).toBe(DELVE_FLOORS);
      expect(['cave', 'roots']).toContain(plan[0]);
      expect(delveThemePlan(seed, 'ice')[0]).toBe('ice');
      expect(new Set(delveThemePlan(seed, 'ice')).size).toBe(DELVE_FLOORS);
    }
  });
  it('offers three different ways, one door to a guardian, and the choice to go home at every stair', () => {
    for (const seed of seeds.slice(0, 30)) for (let room = 0; room < DELVE_ROOMS; room += 1) {
      const exits = generateDelveExits(seed, room, delveRoomIsBoss(room) ? 'boss' : 'combat', 'cave').map((exit) => exit.destinationKind);
      if (room === DELVE_ROOMS - 1) expect(exits).toEqual(['home']);
      else if (delveRoomIsBoss(room)) expect(exits).toEqual(['stair', 'home']);
      else if (delveRoomIsBoss(room + 1)) expect(exits).toEqual(['boss']);
      else { expect(new Set(exits).size).toBe(3); expect(exits.some((kind) => kind === 'combat' || kind === 'elite')).toBe(true); }
    }
  });
  it('grows harder with every room and with the size of the group', () => {
    const registry = bootstrapContentRegistry();
    for (let room = 1; room < DELVE_ROOMS; room += 1) expect(delveDifficulty(registry, room, 'combat')).toBeGreaterThan(delveDifficulty(registry, room - 1, 'combat'));
    for (const theme of DELVE_THEMES) for (const kind of ['combat', 'elite', 'boss', 'treasure'] as const) for (let wave = 0; wave < delveWaveCount(3, kind); wave += 1) {
      // Over many runs: who comes is drawn, and one draw says little.
      const total = (members: number): number => Array.from({ length: 60 }, (_, seed) => generateDelveWave(seed, 3, kind, theme, wave, members, registry)).flat().reduce((sum, enemy) => sum + enemy.health, 0);
      expect(total(3)).toBeGreaterThan(total(1));
      expect(total(6)).toBeLessThanOrEqual(total(1) * 9);
      expect(generateDelveWave(9, 3, kind, theme, wave, 6, registry).length).toBeLessThanOrEqual(8);
    }
  });
  it('lets a guardian get up in every wave of its hall, and nobody falls to a single blow of a beginner', () => {
    const registry = bootstrapContentRegistry();
    for (const theme of DELVE_THEMES) for (let wave = 0; wave < delveWaveCount(3, 'boss'); wave += 1) {
      const [leader, ...others] = generateDelveWave(9, 3, 'boss', theme, wave, 1, registry); expect(leader!.displayName).toMatch(/ Guardian$/u); expect(others).toHaveLength(wave);
      expect(others.every((enemy) => enemy.health < leader!.health && !enemy.displayName.endsWith(' Guardian'))).toBe(true); expect(leader!.health * 100).toBeGreaterThan(8 * WOODEN_SWORD_CENTI);
    }
    for (const theme of DELVE_THEMES) for (let seed = 0; seed < 40; seed += 1) for (const enemy of generateDelveWave(seed, 0, 'combat', theme, 0, 1, registry)) expect(enemy.health * 100, enemy.displayName).toBeGreaterThan(WOODEN_SWORD_CENTI);
  });
  it('asks the same of everybody on a floor, whatever ground a chart chose', () => {
    const registry = bootstrapContentRegistry();
    const weight = (theme: (typeof DELVE_THEMES)[number], room: number): number => {
      let sum = 0; for (let seed = 0; seed < 240; seed += 1) for (const enemy of generateDelveWave(seed, room, 'combat', theme, 0, 1, registry)) sum += enemy.health * enemy.damage;
      return sum;
    };
    for (const room of [0, 9, 20]) {
      const all = DELVE_THEMES.map((theme) => weight(theme, room)); expect(Math.max(...all) / Math.min(...all), `room ${room + 1}`).toBeLessThan(1.45);
    }
  });
  it('pays better the deeper one goes, and only the deep vaults hold relics', () => {
    const registry = bootstrapContentRegistry();
    expect([0, 8, 16].map((room) => delveFindRolls(registry, 'guardian', 'boss', room + 3))).toEqual([1, 2, 3]);
    expect(delveFindRolls(registry, 'chest', 'vault', 2)).toBe(delveFindRolls(registry, 'chest', 'treasure', 2) + 1);
    expect([0, 11, 12, 23].map((room) => delveIsDeep(registry, room))).toEqual([false, false, true, true]);
    expect(registry.loots.has(DELVE_DEEP_LOOT_ID)).toBe(true);
    for (const theme of DELVE_THEMES) for (const what of ['vein', 'chest', 'guardian'] as const) expect(registry.loots.has(delveLootId(theme, what)), `${theme} ${what}`).toBe(true);
  });
  it('gives everything one works a number that fits into one byte', () => {
    const last = Math.max(...DELVE_ROOM_KINDS.flatMap((kind) => [...rooms(kind)].map((room) => room.fixtures.length - 1)));
    expect(last).toBeGreaterThan(3); expect(last).toBeLessThanOrEqual(255);
  });
});
