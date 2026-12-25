import { describe, expect, it } from 'vitest';
import { JOINED_ROW_LOOKS, ROW_LOOKS, basketLineDownPieces, rowPieceAt, CAUSEWAY_LOOKS, LIFT_LEAST, LIGHT_BRIDGE_WIDTH, basketLinePieces, causewayPieceAt, liftPieces, lightBridgeDownPieces, lightBridgePieces, steppingStonePieces, stalkBridgePieces, wetStepPieces, AQUEDUCT_ARCHES, BALLOON_COLOURS, BROKEN_ARCH, FLAG_LINES, ICE_EDGES, LANDING_LOOKS, NORTH_LOOKS, ZIP_FALLS, ZIP_HIGH, ZIP_LOW, aqueductPieces, balloonPlacePieces, brinkPieceAt, brokenArchPieces, ferryPieces, flagLinePieces, haltStagePieces, iceEdgePieceAt, ladderPieces, landingPieceAt, landingStepsPiece, landingSurfPiece, logBridgePieces, rapidsPieceAt, ropeBridgePieces, ropeShape, screePieceAt, snowWallPieces, trestlePieces, zipFalls, zipLinePieces, type NorthPiece, basketRide, liftRide, zipRide } from './north-set.js';
import { parseMapPrefabDocument } from './map-prefab.js';
import { northObjects, northPrefab, northPrefabId } from './north-prefabs.js';

// This package does without the types of Node, so its file reader is named here.
const node: string = 'node:fs', { readFileSync } = await import(node) as { readFileSync(file: URL, encoding: 'utf8'): string };

const props = new URL('../../assets/props/', import.meta.url);
const drawn = new Map<string, { readonly kind: string; readonly count: number } | null>();
/** How many pictures the drawing really has for a piece: a rule that names one that is not there would leave a hole in the map. */
const pictures = ({ asset, visual }: NorthPiece): number => {
  const key = `${asset}:${visual.name}`;
  if (!drawn.has(key)) { const { frames: groups } = JSON.parse(readFileSync(new URL(`${asset}.sprite.json`, props), 'utf8')) as { frames: Record<string, readonly unknown[]> }; const frames = groups[visual.name]; drawn.set(key, frames === undefined ? null : { kind: visual.kind, count: frames.length }); }
  return drawn.get(key)?.count ?? 0;
};
const complete = (pieces: readonly NorthPiece[]): void => { for (const piece of pieces) expect(pictures(piece), `${piece.asset} ${JSON.stringify(piece.visual)}`).toBeGreaterThan(piece.visual.kind === 'variant' ? piece.visual.frameIndex : 1); };
const at = ({ tileX, tileY }: NorthPiece): string => `${tileX},${tileY}`;

describe('crossings', () => {
  it('has a drawing for every piece of a rope bridge, both ways and at every length', () => {
    for (const along of [false, true]) for (let span = 1; span <= 14; span += 1) {
      const pieces = ropeBridgePieces({ along, tileX: 10, tileY: 20, span }); complete(pieces);
      expect(new Set(pieces.filter(({ layer }) => layer === 'ground').map(at)).size).toBe(span * 2);
    }
    expect(() => ropeBridgePieces({ along: false, tileX: 0, tileY: 0, span: 0 })).toThrow(RangeError);
  });
  it('lets the ropes of a bridge hang without a step from piece to piece', () => {
    for (let span = 1; span <= 14; span += 1) {
      const shapes = Array.from({ length: span }, (_, step) => ropeShape(span, step));
      expect(shapes[0]![1]).toBe('0'); expect(shapes.at(-1)![2]).toBe('0'); for (let step = 1; step < span; step += 1) expect(shapes[step]![1]).toBe(shapes[step - 1]![2]);
    }
  });
  it('never puts anything solid on the way of a crossing', () => {
    for (let span = 1; span <= 9; span += 1) {
      const solid = ropeBridgePieces({ along: false, tileX: 10, tileY: 20, span }).filter(piece => piece.solid);
      expect(solid.map(at).sort()).toEqual([`${10 + span},19`, `${10 + span},21`, '9,19', '9,21']); // The near posts stand on the south edge of the way (object-bounds.json).
      expect(ropeBridgePieces({ along: true, tileX: 10, tileY: 20, span }).filter(piece => piece.solid).every(({ tileX }) => tileX === 9 || tileX === 12)).toBe(true);
      expect(logBridgePieces({ tileX: 10, tileY: 20, span }).some(piece => piece.solid)).toBe(false);
    }
    for (const state of BROKEN_ARCH) expect(brokenArchPieces({ tileX: 3, tileY: 5, state }).filter(piece => piece.solid).map(({ tileY }) => tileY)).toEqual([4, 7]);
    for (const state of BROKEN_ARCH) expect(brokenArchPieces({ tileX: 3, tileY: 5, state, width: 3 }).filter(piece => piece.solid).map(({ tileY }) => tileY)).toEqual([4, 8]);
  });
  it('carries a log of any length, with a rope to hold on to', () => {
    for (let span = 1; span <= 9; span += 1) { const pieces = logBridgePieces({ tileX: 4, tileY: 8, span }); complete(pieces); expect(pieces.filter(({ layer }) => layer === 'ground')).toHaveLength(span + 2); expect(pieces.at(-1)!.visual.name).toMatch(/^end/u); }
  });
  it('stretches the rope of a ferry up to the boat, wherever that lies', () => {
    for (const place of [2, 3, 6]) {
      const pieces = ferryPieces({ tileX: 0, tileY: 5, span: 12, at: place }); complete(pieces);
      const rope = pieces.filter(({ asset }) => asset === 'prop_north_ferry_rope').map(({ tileX }) => tileX);
      expect(rope).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter(x => x < place || x >= place + 4));
    }
    expect(() => ferryPieces({ tileX: 0, tileY: 0, span: 12, at: 7 })).toThrow(RangeError); expect(() => ferryPieces({ tileX: 0, tileY: 0, span: 7, at: 2 })).toThrow(RangeError);
  });
  it('closes walls of snow at both ends, and never shows the same piece twice in a row', () => {
    for (const along of [false, true]) for (const cut of ['east', 'west'] as const) {
      const pieces = snowWallPieces({ along, cut, tileX: 2, tileY: 3, long: 11 }); complete(pieces); expect(new Set(pieces.map(at)).size).toBe(11);
      expect(pieces.filter(({ asset }) => asset.endsWith('_end'))).toHaveLength(2); for (let step = 2; step < 10; step += 1) expect(pieces[step]!.visual).not.toEqual(pieces[step - 1]!.visual);
    }
  });
  it('has every arch, every line of flags and the broken bridge in all states', () => {
    for (const snow of [false, true]) { complete(aqueductPieces({ tileX: 0, tileY: 0, arches: AQUEDUCT_ARCHES, snow })); for (const long of FLAG_LINES) complete(flagLinePieces({ tileX: 0, tileY: 0, long, snow })); }
    for (const state of BROKEN_ARCH) for (const width of [2, 3] as const) complete(brokenArchPieces({ tileX: 0, tileY: 0, state, width }));
  });
});

describe('short ways', () => {
  it('lets the rope of a zip line fall in one piece from post to post', () => {
    for (const [dx, elevation, dy] of [[24, 4, 6], [-24, 4, 6], [12, 6, 0], [40, 2, -1], [9, 3, 1]] as const) {
      const high = { tileX: 50, tileY: 30, elevation }, low = { tileX: 50 + dx, tileY: 30 + dy, elevation: 0 }, line = zipLinePieces(high, low); complete([line.high, ...line.low]);
      const rope = line.low.filter(({ asset }) => asset === 'prop_north_zip_rope'), step = Math.sign(dx); let y = (30 - elevation + 1) * 16 - ZIP_HIGH;
      rope.forEach(({ tileX, tileY, visual }, at) => { const [, way, fall, above] = /^([ew])(\d+)h(\d+)$/u.exec(visual.name)!; expect(way).toBe(dx > 0 ? 'e' : 'w'); expect(tileX).toBe(50 + step * (at + 2)); expect((tileY + 1) * 16 - Number(above)).toBe(y); y += Number(fall); });
      expect(rope.at(-1)!.tileX).toBe(low.tileX - step * 2); expect(y).toBe((low.tileY + 1) * 16 - ZIP_LOW);
    }
  });
  it('hangs the rope steep first, and refuses what is steeper than it is drawn', () => {
    for (let tiles = 1; tiles < 30; tiles += 1) for (let all = 0; all <= tiles * 16; all += 4) { const falls = zipFalls(all, tiles); expect(falls.reduce((sum, fall) => sum + fall, 0)).toBe(all); expect(falls.every((fall, at) => (ZIP_FALLS as readonly number[]).includes(fall) && (at === 0 || fall <= falls[at - 1]!))).toBe(true); }
    expect(() => zipFalls(20, 1)).toThrow(RangeError); expect(() => zipLinePieces({ tileX: 0, tileY: 0, elevation: 4 }, { tileX: 3, tileY: 0, elevation: 0 })).toThrow(RangeError);
  });
  it('has every piece of ladders, trestles, stages and balloons', () => {
    for (const steps of [1, 2, 5]) { const { top, wall } = ladderPieces({ tileX: 3, tileY: 9, steps }); complete([top, ...wall]); expect(wall.map(({ tileY }) => tileY)).toEqual([8, 7, 6, 5, 4].slice(0, steps)); }
    for (const steps of [2, 3, 4] as const) complete(trestlePieces({ tileX: 0, tileY: 0, span: 5, steps }));
    complete(haltStagePieces({ tileX: 0, tileY: 0, long: 6 })); for (const colour of BALLOON_COLOURS) for (const snow of [false, true]) complete(balloonPlacePieces({ tileX: 0, tileY: 0, colour, snow }));
  });
  it('lets a landing fall to the water where water is, and only there', () => {
    const landing = (x: number, y: number) => x >= 0 && x < 3 && y >= 0 && y < 3, water = (_x: number, y: number) => y > 0;
    for (const look of LANDING_LOOKS) { for (let y = 0; y < 3; y += 1) for (let x = 0; x < 3; x += 1) complete([landingPieceAt(look, landing, water, x, y)!]); complete([landingStepsPiece(look, { tileX: 1, tileY: 2 })]); }
    const mask = (x: number, y: number) => { const { visual } = landingPieceAt('rock', landing, water, x, y)!; return visual.kind === 'variant' ? visual.frameIndex >> 1 : -1; };
    expect([mask(0, 0), mask(1, 1), mask(0, 1), mask(2, 2), mask(1, 2)]).toEqual([0, 0, 8, 6, 4]); expect(landingPieceAt('rock', landing, water, 5, 5)).toBeNull(); complete([landingSurfPiece({ tileX: 0, tileY: 0 })]);
  });
});

const area = (rows: readonly string[]) => (x: number, y: number): boolean => rows[y]?.[x] === '#';
describe('what is painted over tiles', () => {
  it('has white water for every shape, and turns with the river', () => {
    const shapes = [area(['....', '.##.', '.##.', '.##.', '....']), area(['.....', '.#...', '.#...', '.#...', '.....']), area(['.....', '.###.', '.###.', '.###.', '.....'])];
    for (const flow of ['south', 'east'] as const) for (const white of shapes) for (let y = 0; y < 5; y += 1) for (let x = 0; x < 5; x += 1) { const piece = rapidsPieceAt(white, flow, x, y); expect(piece !== null).toBe(white(x, y)); if (piece !== null) complete([piece]); }
    const three = shapes[2]!, name = (flow: 'south' | 'east', x: number, y: number) => rapidsPieceAt(three, flow, x, y)!.asset;
    expect([name('south', 1, 1), name('south', 2, 2), name('south', 3, 3)]).toEqual(['prop_north_rapids_s_la', 'prop_north_rapids_s_mm', 'prop_north_rapids_s_rz']);
    // For a river that runs east, its left bank is the south one of these drawings.
    expect([name('east', 1, 3), name('east', 2, 2), name('east', 3, 1)]).toEqual(['prop_north_rapids_e_la', 'prop_north_rapids_e_mm', 'prop_north_rapids_e_rz']);
  });
  it('knows a drawing of ice for every shore there can be', () => {
    expect(ICE_EDGES).toHaveLength(46);
    for (let mask = 0; mask < 256; mask += 1) {
      const land = new Set(([[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]] as const).filter((_, bit) => (mask & 1 << bit) !== 0).map(([x, y]) => `${x},${y}`));
      const piece = iceEdgePieceAt((x, y) => !land.has(`${x},${y}`), 0, 0); if (mask === 0) expect(piece).toBeNull(); else complete([piece!]);
    }
    expect(iceEdgePieceAt(() => false, 0, 0)).toBeNull();
  });
  it('closes a cliff above and below in every look, never twice the same side by side', () => {
    for (const look of NORTH_LOOKS) for (const piece of [brinkPieceAt, screePieceAt]) for (let x = -9; x < 9; x += 1) for (let y = -3; y < 3; y += 1) { const here = piece(look, { tileX: x, tileY: y }); complete([here]); expect(here.solid).toBe(true); expect(here.visual).not.toEqual(piece(look, { tileX: x + 1, tileY: y }).visual); }
  });
});

const frame = ({ visual }: NorthPiece): number => visual.kind === 'variant' ? visual.frameIndex : -1;
describe('further crossings', () => {
  it('puts a stone in every tile of the way, and never the same twice in a row', () => {
    for (const along of [false, true]) for (const [tileX, tileY] of [[3, 7], [-4, -9]] as const) {
      const stones = steppingStonePieces({ along, tileX, tileY, span: 12 }); complete(stones);
      expect(stones.map(at)).toEqual(Array.from({ length: 12 }, (_, step) => along ? `${tileX},${tileY + step}` : `${tileX + step},${tileY}`));
      stones.slice(1).forEach((stone, step) => expect(stone.visual.name).not.toBe(stones[step]!.visual.name));
    }
  });
  it('covers all of a flight of drowned steps, with an edge on both sides', () => {
    for (const wide of [2, 3, 5]) { const steps = wetStepPieces({ tileX: 2, tileY: 2, wide, long: 4 }); complete(steps); expect(new Set(steps.map(at)).size).toBe(wide * 4); for (const { tileX, visual } of steps) expect(visual.name[0]).toBe(tileX === 2 ? 'l' : tileX === 1 + wide ? 'r' : 'm'); }
    expect(() => wetStepPieces({ tileX: 0, tileY: 0, wide: 1, long: 2 })).toThrow(RangeError);
  });
  it('hangs a lift on every wall from two storeys on, with rope from its head to its cage', () => {
    for (const steps of [2, 3, 4, 5, 8]) {
      const { top, wall } = liftPieces({ tileX: 6, tileY: 20, steps }); complete([top, ...wall]); expect(top.solid).toBe(true); expect(wall.some(({ solid }) => solid)).toBe(false);
      // The head stands on the tile over the edge, which one sees `steps` rows higher; the cage covers the three lowest rows.
      expect(wall.filter(({ asset }) => asset === 'prop_north_lift_rope').map(({ tileY }) => tileY)).toEqual(Array.from({ length: Math.max(0, steps - 3) }, (_, row) => 20 - steps + row));
      // Two storeys have room for two rows of rope only.
      for (const { asset } of wall.filter(({ asset }) => asset.includes('cage'))) expect(asset.includes('_low')).toBe(steps === 2);
      for (const { tileY } of wall) { expect(tileY).toBeGreaterThanOrEqual(20 - steps); expect(tileY).toBeLessThan(20); }
    }
    expect(() => liftPieces({ tileX: 0, tileY: 0, steps: LIFT_LEAST - 1 })).toThrow(RangeError);
  });
  it('draws the rope of the baskets level and whole between its posts', () => {
    for (const span of [4, 9, 20]) {
      const pieces = basketLinePieces({ tileX: 10, tileY: 8, span, at: 2 }), rope = pieces.filter(({ asset }) => asset === 'prop_north_zip_rope'); complete(pieces);
      expect(rope.map(({ tileX }) => tileX)).toEqual(Array.from({ length: span - 3 }, (_, step) => 12 + step));
      for (const { tileY, visual } of rope) { const [, fall, above] = /^e(\d+)h(\d+)$/u.exec(visual.name)!; expect(fall).toBe('0'); expect((tileY + 1) * 16 - Number(above)).toBe(9 * 16 - ZIP_HIGH); }
    }
    for (const where of [1, 8, 3.5]) expect(() => basketLinePieces({ tileX: 0, tileY: 0, span: 9, at: where })).toThrow(RangeError);
  });
  it('leads the rope of the baskets from north to south, over every row up to the second post', () => {
    for (const span of [4, 14]) {
      const pieces = basketLineDownPieces({ tileX: 3, tileY: -2, span, at: 2 }); complete(pieces); expect(pieces.filter(({ solid }) => solid).map(at)).toEqual(['3,-2', `3,${span - 2}`]);
      expect(pieces.filter(({ asset }) => asset === 'prop_north_basket_rope').map(({ tileY }) => tileY)).toEqual(Array.from({ length: span }, (_, row) => row - 1));
    }
    for (const where of [1, 8, 2.5]) expect(() => basketLineDownPieces({ tileX: 0, tileY: 0, span: 9, at: where })).toThrow(RangeError);
  });
  it('leaves out what a passage moves, and keeps the posts and the rope', () => {
    const lift = liftPieces({ tileX: 4, tileY: 9, steps: 5, rides: true }); expect(lift.wall).toEqual([]); expect(lift.top.asset).toBe('prop_north_lift_head');
    for (const line of [basketLinePieces, basketLineDownPieces]) { const empty = line({ tileX: 4, tileY: 9, span: 8 }), full = line({ tileX: 4, tileY: 9, span: 8, at: 3 }); complete(empty); expect(full.slice(0, empty.length)).toEqual(empty); expect(full.slice(empty.length).map(({ asset }) => asset)).toEqual(['prop_north_basket', 'prop_north_basket_front']); }
  });
  it('lets a ride run along the rope and the wall that stand on the map', () => {
    for (const east of [true, false]) {
      const high = { tileX: 40, tileY: 9, elevation: 5 }, low = { tileX: east ? 56 : 24, tileY: 14, elevation: 1 }, ride = zipRide(high, low), rope = zipLinePieces(high, low).low.filter(({ asset }) => asset === 'prop_north_zip_rope').map(({ tileX }) => tileX);
      expect([ride.line[0]![0], ride.line[1]![0]]).toEqual([rope[0], rope.at(-1)]); expect(ride).toMatchObject({ high: [5, 1], oneWay: true }); expect(zipLinePieces(high, low).low.find(({ asset }) => asset === 'prop_north_straw')).toMatchObject({ tileX: ride.ends[1][0], tileY: ride.ends[1][1] });
    }
    for (const down of [false, true]) {
      const ride = basketRide({ tileX: 4, tileY: 9, span: 8, elevation: 3, down }), posts = (down ? basketLineDownPieces : basketLinePieces)({ tileX: 4, tileY: 9, span: 8 }).filter(({ solid }) => solid).map(at);
      expect(ride.line).toEqual(down ? [[4, 11], [4, 15]] : [[6, 9], [10, 9]]); for (const [x, y] of [...ride.line, ...ride.ends]) expect(posts).not.toContain(`${x},${y}`);
    }
    expect(liftRide({ tileX: 4, tileY: 9, steps: 5, elevation: 1 })).toMatchObject({ look: 'plain', high: [1, 6], line: [[4, 9], [4, 9]] }); expect(liftRide({ tileX: 4, tileY: 9, steps: 2, elevation: 0 }).look).toBe('low');
    // The head of the lift stands on the tile of its upper end; one gets out behind it.
    const lift = liftRide({ tileX: 4, tileY: 9, steps: 5, elevation: 0 }); expect(liftPieces({ tileX: 4, tileY: 9, steps: 5 }).top).toMatchObject({ tileX: 4, tileY: lift.ends[1][1], solid: true });
  });
  it('closes every tile of a row, whatever its shape, and nothing beside it', () => {
    const shut = (x: number, y: number): boolean => Math.abs(y - Math.round(Math.sin(x / 4) * 3)) <= 1 || (x >= 5 && x <= 7 && y >= 0);
    for (const look of [...ROW_LOOKS, ...JOINED_ROW_LOOKS]) for (let y = -8; y < 12; y += 1) for (let x = -12; x < 16; x += 1) {
      const piece = rowPieceAt(look, shut, x, y); expect(piece !== null, `${look} ${x},${y}`).toBe(shut(x, y)); if (!piece) continue;
      complete([piece]); expect(piece).toMatchObject({ tileX: x, tileY: y, solid: true, layer: look === 'ditch' ? 'ground' : 'objects' });
      const next = rowPieceAt(look, shut, x + 1, y), inside = shut(x - 1, y) && shut(x + 1, y) && shut(x, y - 1) && shut(x, y + 1);
      if (look !== 'wall' && look !== 'ditch') expect(frame(piece) >= 4).toBe(inside); if (next) expect(frame(next), `${look} ${x},${y}`).not.toBe(frame(piece));
    }
    // A wall knows its neighbours: alone, in a line from west to east, and in the middle of a bank.
    expect([(): boolean => false, (_: number, y: number): boolean => y === 0, (): boolean => true].map(more => frame(rowPieceAt('wall', (x, y) => (x === 0 && y === 0) || more(x, y), 0, 0)!) >> 1)).toEqual([0, 10, 15]);
    // Arms of a wall of one tile that meet have no turf between them; the edge of a broad one has.
    const arms = (...list: readonly string[]) => frame(rowPieceAt('wall', (x, y) => list.includes(`${x},${y}`), 0, 0)!) >> 1;
    expect([arms('0,0', '1,0', '-1,0', '0,1'), arms('0,0', '1,0', '-1,0', '0,1', '0,-1'), arms('0,0', '1,0', '-1,0', '0,1', '1,1')]).toEqual([19, 20, 14]);
  });
  it('has a tile of causeway for every shape, whole towards the land and with an edge towards the fire', () => {
    for (const look of CAUSEWAY_LOOKS) for (let mask = 0; mask < 16; mask += 1) {
      const fire = new Set(([[0, -1], [1, 0], [0, 1], [-1, 0]] as const).filter((_, bit) => (mask & 1 << bit) !== 0).map(([x, y]) => `${x},${y}`)), here = (x: number, y: number) => x === 0 && y === 0;
      const piece = causewayPieceAt(look, here, (x, y) => fire.has(`${x},${y}`), 0, 0)!; complete([piece]); expect(piece.visual).toMatchObject({ frameIndex: mask * 4 });
    }
    expect(causewayPieceAt('hot', () => false, () => true, 0, 0)).toBeNull();
    const negative = causewayPieceAt('glass', () => true, () => false, -3, -6)!; complete([negative]); expect(negative.visual).toMatchObject({ frameIndex: 1 });
  });
  it('leaves every tile of a stalk and of a bridge of light open from bank to bank', () => {
    for (const span of [1, 4, 11]) for (const pieces of [stalkBridgePieces({ tileX: 5, tileY: 5, span }), lightBridgePieces({ tileX: 5, tileY: 5, span })]) {
      complete(pieces); const under = new Set(pieces.filter(({ layer }) => layer === 'ground').map(at)), shut = new Set(pieces.filter(({ solid }) => solid).map(at));
      const rows = pieces.some(({ asset }) => asset === 'prop_north_fork') ? LIGHT_BRIDGE_WIDTH : 1;
      for (let row = 0; row < rows; row += 1) for (let step = 0; step < span; step += 1) { expect(under.has(`${5 + step},${5 + row}`)).toBe(true); expect(shut.has(`${5 + step},${5 + row}`)).toBe(false); }
    }
    for (const span of [1, 4, 11]) {
      const pieces = lightBridgeDownPieces({ tileX: 5, tileY: 5, span }), under = new Set(pieces.filter(({ layer }) => layer === 'ground').map(at)), forks = pieces.filter(({ solid }) => solid); complete(pieces);
      for (let step = 0; step < span; step += 1) for (let side = 0; side < LIGHT_BRIDGE_WIDTH; side += 1) expect(under.has(`${5 + side},${5 + step}`)).toBe(true);
      // A fork is wider than a tile: it stands one tile off the way, at both ends.
      expect(forks.map(at)).toEqual(['3,4', `9,${5 + span}`]);
    }
  });
});

describe('what a map stores', () => {
  const picture = (asset: string) => ({ assetId: asset.length, revision: 'r3' });
  it('makes each prefab once and uses what the map knows', () => {
    const pieces = ropeBridgePieces({ along: false, tileX: 0, tileY: 0, span: 6 }), first = northObjects(pieces, 2, new Map(), picture, 'a');
    expect(first.objects).toHaveLength(pieces.length); expect(new Set(first.objects.map(({ id }) => id)).size).toBe(pieces.length); expect(new Set(first.prefabs.map(({ id }) => id)).size).toBe(first.prefabs.length);
    expect(northObjects(pieces, 2, new Map(first.prefabs.map(({ id, revision }) => [id, revision])), picture, 'b').prefabs).toEqual([]);
  });
  it('stops people only at what is solid, and lets moving pieces move', () => {
    const post = ropeBridgePieces({ along: false, tileX: 0, tileY: 0, span: 2 }).find(({ solid }) => solid)!;
    // A map with it can be read again: a moving piece needs a first picture as well.
    for (const piece of ropeBridgePieces({ along: false, tileX: 0, tileY: 0, span: 2 })) expect(() => parseMapPrefabDocument(JSON.stringify(northPrefab(piece, () => ({ assetId: 7, revision: 'r' })))), piece.asset).not.toThrow();
    expect(northPrefab(post, picture)).toMatchObject({ id: 'north-rope-post-far-w', cells: [{ collisionMask: 0xffff }], placements: [{ visual: { kind: 'animation', name: 'w' }, layer: 'object' }] });
    const plank = ropeBridgePieces({ along: false, tileX: 0, tileY: 0, span: 2 })[0]!; expect(northPrefab(plank, picture).cells).toEqual([]); expect(northPrefabId(plank)).toBe('north-rope-deck-3');
  });
});
