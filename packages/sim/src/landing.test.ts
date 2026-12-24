import { describe, expect, it } from 'vitest';
import type { MapBiomeId } from './biomes.js';
import { cellFlags } from './cell-flags.js';
import { runtimeNpcMount } from './content/npc-runtime.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { besideShip, boatLanding, dockTiles, landingKind, launchesFrom, leaveBoat, nearestLanding, walksToLanding, waterWithoutLanding, wayOff, type Boat, type Shore } from './landing.js';
import { positionCollides } from './movement.js';
import { isMountWithinReach } from './npc.js';
import { buildShip, facingHeading, sailingShip, SHIP_DATA, startSailing } from './sailing.js';
import { DIRECTIONS, TILE_SIZE_FIXED as T, type CollisionObstacle } from './state.js';

const LAND: Readonly<Record<string, MapBiomeId>> = { s: 'beach', b: 'black_beach', g: 'meadow', d: 'paving', a: 'volcanic_ash', r: 'ridge', '~': 'water', '=': 'water', G: 'meadow', S: 'beach', A: 'volcanic_ash', x: 'meadow' };
/** Letters as above; capitals lie one step higher, `x` is grass nobody can stand on, `=` a pier over water. */
function chart(rows: readonly string[], obstacles: readonly CollisionObstacle[] = [], docks?: ReadonlySet<string>): Shore {
  const width = rows[0]!.length, height = rows.length, letters = rows.join('');
  return {
    ground: { width, height, blocked: cellFlags([...letters].map(letter => letter === '~' || letter === 'x')), elevations: Uint8Array.from(letters, letter => /[A-Z]/.test(letter) ? 1 : 0), terrainTransitions: [], obstacles },
    water: { width, height, blocked: cellFlags([...letters].map(letter => letter !== '~')), obstacles }, docks,
    biomeAt: (x, y) => x < 0 || y < 0 || x >= width || y >= height ? undefined : LAND[letters[y * width + x]!]!,
  };
}
/** A boat, or somebody, in the middle of a tile. */
const on = (x: number, y: number, kind?: string): Boat => ({ x: (x + 0.5) * T, y: (y + 0.5) * T + 7 * 16, ...(kind === undefined ? {} : { kind }) });
const tile = (at: ReturnType<typeof leaveBoat> | null) => at === null || typeof at === 'string' ? at : [Math.floor(at.x / T), Math.floor(at.y / T)];
const box = (x: number, y: number, width = 1, height = 1): CollisionObstacle => ({ left: x * T, top: y * T, right: (x + width) * T - 1, bottom: (y + height) * T - 1 });

describe('where one gets off a boat', () => {
  it.each([['s', 'beach'], ['b', 'beach'], ['g', 'bank'], ['d', 'dock'], ['=', 'dock'], ['a', null], ['r', null], ['x', null]] as const)('knows %s as %s', (letter, kind) => {
    const shore = chart([`~${letter.repeat(3)}`, `~${letter.repeat(3)}`, `~${letter.repeat(3)}`]); expect(landingKind(shore, 1, 1)).toBe(kind);
    const landing = boatLanding(on(0, 1), 'up', shore); expect(typeof landing === 'string' ? null : landing.kind).toBe(kind);
  });
  it('makes a dock of ash that carries the floor of one, and of nothing beside it', () => {
    const object = (id: string, prefabId: string, tileX: number, enabled = true) => ({ id, prefabId, tileX, tileY: 0, enabled }), prefab = (id: string, assetName: string) => ({ id, placements: [{ assetName }] });
    const multi = { id: 'jetty', pivot: { tileX: 0, tileY: 0 }, placements: [{ assetName: 'prop_cinder_harbour_jetty_across', tileX: 0, tileY: 0 }, { assetName: 'prop_cinder_harbour_jetty_across', tileX: 1, tileY: 0 }] };
    const docks = dockTiles({ prefabs: [prefab('floor', 'prop_cinder_harbour_floor_joined'), prefab('stair', 'prop_cinder_harbour_sea_stair'), prefab('lamp', 'prop_cinder_harbour_lamp'), multi],
      objects: [object('1', 'floor', 1), object('2', 'stair', 2), object('3', 'lamp', 3), object('4', 'floor', 4, false), object('5', 'jetty', 6)] } as unknown as Parameters<typeof dockTiles>[0]);
    expect([...docks]).toEqual(['1,0', '2,0', '6,0', '7,0']);
    const shore = chart(['~~~~~~', 'aaaaaa'], [], new Set(['3,1'])); expect([1, 2, 3, 4, 5].map(x => tile(boatLanding(on(x, 0), 'down', shore)))).toEqual(['rock', [3, 1], [3, 1], [3, 1], 'rock']);
  });
  it('never lands on higher ground, and says so', () => {
    expect(boatLanding(on(1, 0), 'down', chart(['~~~', 'GGG', 'GGG']))).toBe('high'); expect(boatLanding(on(1, 0), 'down', chart(['~~~', 'AAA', 'aaa']))).toBe('rock');
    expect(tile(boatLanding(on(1, 0), 'down', chart(['~~~', 'GGs', 'GGs'])))).toEqual([2, 1]);
    // A lake in the hills has its banks at its own height.
    const lake = chart(['GGG', 'GGG', 'GGG']), raised: Shore = { ...lake, water: { ...lake.water, blocked: cellFlags([1, 1, 1, 1, 0, 1, 1, 1, 1].map(Boolean)) } }; expect(typeof boatLanding(on(1, 1), 'down', raised)).toBe('object');
  });
  it('reaches no further than the next tile from a rowing boat, and never past rock, a wall or a thing', () => {
    expect(boatLanding(on(0, 0), 'right', chart(['~~s', '~~s']))).toBe('far'); expect(boatLanding(on(0, 0), 'right', chart(['~as', '~as']))).toBe('rock');
    const quay = ['~~~', 'ddd', 'ddd']; expect(boatLanding(on(1, 0), 'down', chart(quay, [box(0, 1, 3)]))).toBe('full');
    expect(boatLanding(on(1, 0), 'down', chart(quay, [{ left: 0, right: 3 * T, top: T, bottom: T + 40 }])), 'a railing').toBe('full');
    expect(tile(boatLanding(on(1, 0), 'down', chart(quay, [box(1, 1)])))).not.toEqual([1, 1]);
    // Two rocks that touch at a corner leave no gap.
    expect(boatLanding(on(0, 0), 'downRight', chart(['~a', 'as']))).toBe('full'); expect(tile(boatLanding(on(0, 0), 'downRight', chart(['~~', 'as'])))).toEqual([1, 1]);
    // A reef or sea stack in open water refuses with 'rock', not 'far' (even when authored object collision lives on ground.obstacles only).
    expect(boatLanding(on(1, 1), 'up', chart(['~~~', '~~~', '~~~'], [box(1, 0)]))).toBe('rock');
    const seaOnly = chart(['~~~', '~~~', '~~~']);
    expect(boatLanding(on(1, 1), 'up', { ...seaOnly, ground: { ...seaOnly.ground, obstacles: [box(1, 0)] } })).toBe('rock');
    // A pier walkable over water whose water obstacle keeps boats out from under the planks (like Fin's dock) still lands and launches.
    const pier = chart(['~~~', '==~', '~~~']);
    const withPierHull: Shore = { ...pier, water: { ...pier.water, obstacles: [box(0, 0, 2, 3)] } };
    expect(boatLanding(on(2, 1), 'left', withPierHull)).toMatchObject({ kind: 'dock' });
    expect(launchesFrom(on(0, 1), on(2, 1), withPierHull)).toBe(true);
    // A water obstacle on open water between boat and dock still blocks a ship landing across it.
    const reefWater = chart(['~~~~~~', '~~~~~~', '~~~~~~', '~~~~~~', 'dddddd']);
    expect(boatLanding(on(2, 0, 'orchard_sloop'), 'down', { ...reefWater, water: { ...reefWater.water, obstacles: [box(0, 2, 6, 1)] } })).toBe('full');
  });
  it('leaves no direction out and steps off ahead of the boat', () => {
    const shore = chart(['sss', 's~s', 'sss']); for (const facing of DIRECTIONS) expect(typeof boatLanding(on(1, 1), facing, shore)).toBe('object');
    expect([tile(boatLanding(on(1, 1), 'right', shore)), tile(boatLanding(on(1, 1), 'left', shore)), tile(boatLanding(on(1, 1), 'down', shore))]).toEqual([[2, 1], [0, 1], [1, 2]]);
  });
});

describe('ships', () => {
  const sea = '~'.repeat(12), coast = (letter: string) => chart([...Array.from({ length: 8 }, () => sea), ...Array.from({ length: 4 }, () => letter.repeat(12))]), kind = 'orchard_sloop';
  const mount = runtimeNpcMount(bootstrapContentRegistry(), { id: 100n, kind })!, sloop = sailingShip(kind)!, afloat = (x: number, y: number) => startSailing(sloop, { ...on(x, y), heading: facingHeading('left') });
  it('lands the sloop at docks alone, within reach to board it again', () => {
    const ship = on(6, 4, kind), landing = boatLanding(ship, 'left', coast('d')); expect(tile(landing)).toEqual([6, 8]); expect(isMountWithinReach(landing as Boat, ship, mount)).toBe(true);
    for (const letter of ['s', 'g']) expect(boatLanding(ship, 'left', coast(letter))).toBe('shallow');
    expect(boatLanding(ship, 'left', coast('a'))).toBe('rock'); expect(boatLanding(on(6, 1, kind), 'left', coast('d'))).toBe('far');
  });
  it('lands a ship that carries no boat at beaches too, refuses flat banks as shallow, and never lowers a boat', () => {
    const withoutBoat = { ...SHIP_DATA[kind]! }; delete (withoutBoat as { boat?: string }).boat;
    const noBoat = buildShip(withoutBoat);
    expect([sloop.landsAt, noBoat.landsAt]).toEqual([['dock'], ['dock', 'beach']]);
    const ship = { ...on(6, 4, kind), ship: noBoat }, helm = startSailing(noBoat, { ...on(6, 4), heading: facingHeading('left') });
    expect(wayOff(ship, 'left', { ...helm, anchor: 'down' }, coast('d'), [])).toMatchObject({ by: 'foot' });
    expect(wayOff(ship, 'left', { ...helm, anchor: 'down' }, coast('s'), [])).toMatchObject({ by: 'foot' });
    // Even with a tree on a flat bank or beach, a ship reports shallow rather than full.
    const banked = coast('g');
    const obstructed: Shore = { ...banked, ground: { ...banked.ground, obstacles: [box(6, 8)] } };
    expect(boatLanding(ship, 'left', obstructed)).toBe('shallow');
    expect(wayOff(ship, 'left', { ...helm, anchor: 'down' }, banked, [])).toEqual({ by: 'none', why: 'shallow' });
    expect(wayOff(ship, 'left', helm, coast('a'), [])).toEqual({ by: 'none', why: 'rock' });
    expect(launchesFrom(on(6, 8), { ...on(6, 4, kind), ship: noBoat }, coast('s'))).toBe(true);
    expect(launchesFrom(on(6, 8), { ...on(6, 4, kind), ship: noBoat }, banked)).toBe(false);
  });
  it('puts out its boat at anchor, wherever there is no dock', () => {
    const shore = coast('s'), ship = on(6, 4, kind), helm = afloat(6, 4), way = wayOff(ship, 'left', { ...helm, anchor: 'down' }, shore, []);
    expect(way).toMatchObject({ by: 'boat', kind: 'boat' }); if (way.by !== 'boat') return;
    // Beside the hull, in open water, near enough to climb aboard again. The rowing boat then finds the beach.
    expect(Math.abs(way.at.y - ship.y)).toBeGreaterThan(sloop.beam * 8); expect(isMountWithinReach(way.at, ship, mount)).toBe(true); expect(positionCollides(way.at, shore.water)).toBe(false);
    expect(tile(boatLanding(on(6, 7), 'down', shore))).toEqual([6, 8]);
    expect(wayOff(ship, 'left', { ...helm, anchor: 'down' }, coast('d'), [])).toMatchObject({ by: 'foot' }); expect(wayOff(ship, 'left', helm, shore, [])).toEqual({ by: 'none', why: 'anchor' });
    expect(wayOff(ship, 'left', { ...helm, anchor: 'raising' }, shore, [])).toEqual({ by: 'none', why: 'anchor' });
    // Steered the old way it has no anchor of its own, and still needs a coast.
    expect(wayOff(ship, 'left', null, shore, [])).toMatchObject({ by: 'boat' });
  });
  it('puts out no boat in the open sea nor where the ferry has to pass', () => {
    const sea = chart(Array.from({ length: 60 }, () => '~'.repeat(60))), ferry = [{ why: 'ferry' as const, tileX: 6, tileY: 4, radius: 6 }];
    for (const helm of [afloat(30, 30), null]) expect(wayOff(on(30, 30, kind), 'up', helm, sea, [])).toEqual({ by: 'none', why: 'far' });
    expect(wayOff(on(6, 4, kind), 'left', afloat(6, 4), coast('s'), ferry)).toEqual({ by: 'none', why: 'shallow' });
  });
  it('lets the boat down under the ship itself when there is no other water', () => {
    const ship = on(1, 1, kind), only = chart(['aaa', 'a~a', 'aaa']); expect(besideShip(ship, 'up', only.water)).toEqual({ x: ship.x, y: ship.y });
    // Never behind a reef: the water there does not hang together with the ship's.
    const reef = chart(Array.from({ length: 9 }, () => '~~~a~~~')); for (const facing of DIRECTIONS) expect(besideShip(on(5, 4, kind), facing, reef.water).x).toBeGreaterThan(4 * T);
  });
  it('is launched from a dock, and where one stands when no dock can be walked to', () => {
    const both = chart([...Array.from({ length: 9 }, () => sea), 'sssssssaaddd', 'sssssssssddd']), ship = on(5, 5, kind);
    expect(launchesFrom(on(5, 9), ship, both)).toBe(false); expect(walksToLanding(on(5, 9), ship, both)).toBe(true); expect(launchesFrom(on(5, 9), on(5, 8), both)).toBe(true);
    expect(walksToLanding(on(5, 9), ship, coast('s'))).toBe(false); expect(walksToLanding(on(5, 9), on(5, 8), coast('s'))).toBe(true);
    // A dock in water too small for the hull is none for the ship.
    expect(walksToLanding(on(0, 1), on(0, 0, kind), chart(['~~~~', 'dddd']))).toBe(false);
    // Nor is one on another water: somebody at the sea is not sent to the quay of a lake.
    expect([on(0, 0), on(5, 0)].map(boat => walksToLanding(on(2, 1), boat, chart(['~aaaa~', 'aaaaad'])))).toEqual([false, true]);
  });
  it('does not land it past a reef', () => {
    const shore = coast('d'), reef = { ...shore, water: { ...shore.water, blocked: shore.water.blocked.map((value, i) => Math.floor(i / 12) === 7 ? 1 : value) } }; expect(boatLanding(on(6, 4, kind), 'left', reef)).toBe('full');
  });
});

describe('nobody is caught', () => {
  it('lets people off at any shore of a pond without a landing, first where a rowing boat could', () => {
    const pond = chart(['AAAAA', 'A~~~A', 'AAAAA']); expect(boatLanding(on(2, 1), 'up', pond)).toBe('rock'); expect(waterWithoutLanding(on(2, 1), pond)).toBe(true); expect(typeof leaveBoat(on(2, 1), 'up', pond)).toBe('object');
    const open = chart(['AAAAA', 'A~~~s', 'AAAAA']); expect(waterWithoutLanding(on(1, 1), open)).toBe(false); expect(leaveBoat(on(1, 1), 'up', open)).toBe('rock');
    const lake = chart([...Array.from({ length: 3 }, () => 'a'.repeat(12)), ...Array.from({ length: 6 }, () => `aaa${'~'.repeat(6)}ggg`), ...Array.from({ length: 3 }, () => 'a'.repeat(12))]);
    expect(tile(leaveBoat({ ...on(8, 6), kind: 'orchard_sloop' }, 'down', lake))![0]).toBe(9);
  });
  it('takes the sea for the sea without a look at all of it', () => { const sea = chart(Array.from({ length: 60 }, () => '~'.repeat(60))); expect(waterWithoutLanding(on(30, 30), sea)).toBe(false); expect(leaveBoat(on(30, 30), 'up', sea)).toBe('far'); });
  it('brings people of a sunk boat to the nearest landing with room to walk on, not to a rock in the sea', () => {
    const rows = Array.from({ length: 30 }, (_, y) => Array.from({ length: 50 }, (_, x) => x >= 30 ? 's' : x === 3 && y === 5 ? 's' : x === 12 ? 'a' : '~').join(''));
    rows[25] = rows[25]!.replace('a', '~');
    const at = nearestLanding(on(5, 5), chart(rows)); expect(tile(at)![0]).toBe(30); expect(nearestLanding(on(5, 5), chart(rows.map(row => row.slice(0, 30))))).toBeNull();
  });
  it('launches from a landing with a free way, and anywhere for whoever cannot walk to one', () => {
    const shore = chart(['~~~~~~', 'aaaass', 'aaaass', 'AAAAAA']);
    expect(launchesFrom(on(5, 1), on(5, 0), shore)).toBe(true); expect(launchesFrom(on(5, 2), on(5, 0), shore)).toBe(true); expect(launchesFrom(on(1, 1), on(1, 0), shore)).toBe(false);
    expect(walksToLanding(on(1, 1), on(1, 0), shore)).toBe(true); expect(walksToLanding(on(1, 3), on(1, 0), shore), 'on the cliff').toBe(false);
    // A beach that ends in rock is no way to the water.
    expect(walksToLanding(on(0, 1), on(0, 0), chart(['~a', 'aa', 'ss']))).toBe(false);
  });
  it('asks the feet of the person, not only the ground: whoever walks on ice stands there', () => {
    const shore = chart(['~~~', '~~~']); expect(boatLanding(on(1, 0), 'down', shore, { ...shore.ground, blocked: new Uint8Array(6) })).toBe('far');
  });
});
