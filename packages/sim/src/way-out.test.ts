import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { closedGate, openedGate, placedObjectObstacles, type PlacedObjectRow } from './object-bounds.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap } from './state.js';
import { visitorInsideGate, type GateObstacles, type TileArea } from './way-out.js';

const registry = bootstrapContentRegistry();
const SIZE = 24;
const AREA: TileArea = { minX: 1, minY: 1, maxX: SIZE - 2, maxY: SIZE - 2 };
const EXIT = [{ tileX: 2, tileY: 2 }];

type Placed = PlacedObjectRow & { readonly id: bigint };

const piece = (id: number, kind: string, tileX: number, tileY: number, open = false): Placed => ({
  id: BigInt(id),
  kind,
  definitionId: `object:${kind}`,
  tileX,
  tileY,
  open,
  stateJson: JSON.stringify(openedGate(registry, { kind, tileX, tileY, open }) !== null ? { open } : {}),
});

/** Foot-line position standing cleanly inside `(tileX, tileY)` (matches `garden-pieces.test.ts`). */
const at = (tileX: number, tileY: number) => ({
  x: (tileX + 0.5) * TILE_SIZE_FIXED,
  y: (tileY * 16 + 14) * FIXED_UNITS_PER_PIXEL,
});
/** Foot-line position whose hitbox sits squarely inside the closed bar of a fence gate at `(tileX, tileY)`. */
const inGateDoorway = (tileX: number, tileY: number) => ({
  x: (tileX + 0.5) * TILE_SIZE_FIXED,
  y: ((tileY + 1) * 16 + 8) * FIXED_UNITS_PER_PIXEL,
});

function buildScene(
  rows: readonly Placed[],
  exits: readonly { readonly tileX: number; readonly tileY: number }[] = EXIT,
): {
  readonly baseMap: CollisionMap;
  readonly gates: readonly GateObstacles[];
  readonly exits: readonly { readonly tileX: number; readonly tileY: number }[];
} {
  const closedObstacles = placedObjectObstacles(registry, rows.map((row) => closedGate(registry, row) ?? row));
  const openObstacles = placedObjectObstacles(registry, rows.map((row) => openedGate(registry, row) ?? row));
  const baseObstacles = rows.flatMap((row, index) => (openedGate(registry, row) === null ? closedObstacles[index]! : []));
  const gates = rows.flatMap((row, index) => (
    openedGate(registry, row) === null ? [] : [{ id: row.id, closed: closedObstacles[index]!, open: openObstacles[index]! }]
  ));
  const baseMap: CollisionMap = {
    width: SIZE,
    height: SIZE,
    blocked: new Uint8Array(SIZE * SIZE),
    obstacles: baseObstacles,
  };
  return { baseMap, gates, exits };
}

function rectRing(
  startId: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  wallKind: string,
  replace: (tileX: number, tileY: number) => Placed | null | undefined = () => undefined,
): Placed[] {
  const rows: Placed[] = [];
  let nextId = startId;
  for (let y = y1; y <= y2; y += 1) {
    for (let x = x1; x <= x2; x += 1) {
      if (x !== x1 && x !== x2 && y !== y1 && y !== y2) continue;
      const custom = replace(x, y);
      if (custom === null) continue;
      rows.push(custom ?? piece(nextId++, wallKind, x, y));
    }
  }
  return rows;
}

describe('visitorInsideGate', () => {
  it.each([false, true])('allows a visitor inside a closed fence ring (gate open=%s) and refuses outside', (open) => {
    const gate = piece(900, 'fence_gate', 10, 12, open);
    const rows = rectRing(1, 8, 8, 12, 12, 'fence', (x, y) => (x === 10 && y === 12 ? gate : undefined));
    const scene = buildScene(rows);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, at(10, 11), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, at(10, 10), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, at(10, 13), scene.exits, AREA)).toBe(false);
    // Standing right inside the gate's own doorway is not clearly inside.
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, inGateDoorway(10, 12), scene.exits, AREA)).toBe(false);
  });

  it.each([false, true])('handles a 5-tile garden gate in a closed garden wall ring (gate open=%s)', (open) => {
    const gate = piece(901, 'garden_gate', 10, 12, open);
    const rows = rectRing(1, 5, 6, 15, 12, 'garden_wall', (x, y) => {
      if (y === 12 && x === 10) return gate;
      if (y === 12 && Math.abs(x - 10) <= 2) return null;
      return undefined;
    });
    const scene = buildScene(rows);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, at(10, 10), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, at(10, 14), scene.exits, AREA)).toBe(false);
  });

  it('counts both sides as inside for a freestanding gate or a gate in a wall that closes nothing', () => {
    // Freestanding gate (local fast path)
    const soloGate = piece(1, 'fence_gate', 10, 10);
    const solo = buildScene([soloGate]);
    expect(visitorInsideGate(solo.baseMap, solo.gates, soloGate.id, at(10, 9), solo.exits, AREA)).toBe(true);
    expect(visitorInsideGate(solo.baseMap, solo.gates, soloGate.id, at(10, 11), solo.exits, AREA)).toBe(true);

    // Long straight wall extending well past the local 5x5 window (full flood path)
    const wallGate = piece(902, 'fence_gate', 11, 10);
    const longWall = Array.from({ length: 15 }, (_, i) => {
      const x = 4 + i;
      return x === 11 ? wallGate : piece(10 + i, 'fence', x, 10);
    });
    const wallScene = buildScene(longWall);
    expect(visitorInsideGate(wallScene.baseMap, wallScene.gates, wallGate.id, at(11, 9), wallScene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(wallScene.baseMap, wallScene.gates, wallGate.id, at(11, 11), wallScene.exits, AREA)).toBe(true);
  });

  it('counts both sides as inside for an open ring with a gap in the wall', () => {
    const gate = piece(903, 'fence_gate', 10, 14);
    const rows = rectRing(1, 6, 6, 14, 14, 'fence', (x, y) => {
      if (x === 10 && y === 14) return gate;
      if (x === 10 && y === 6) return null; // gap on the opposite side
      return undefined;
    });
    const scene = buildScene(rows);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, at(10, 13), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, at(10, 15), scene.exits, AREA)).toBe(true);
  });

  it('keeps both gates locked from outside on a single ring with two gates, even if the other gate is open', () => {
    const northGate = piece(904, 'fence_gate', 10, 6, true);
    const southGate = piece(905, 'fence_gate', 10, 14, false);
    const rows = rectRing(1, 6, 6, 14, 14, 'fence', (x, y) => {
      if (x === 10 && y === 6) return northGate;
      if (x === 10 && y === 14) return southGate;
      return undefined;
    });
    const scene = buildScene(rows);
    expect(visitorInsideGate(scene.baseMap, scene.gates, southGate.id, at(10, 13), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, southGate.id, at(10, 15), scene.exits, AREA)).toBe(false);
    expect(visitorInsideGate(scene.baseMap, scene.gates, northGate.id, at(10, 7), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, northGate.id, at(10, 5), scene.exits, AREA)).toBe(false);
  });

  it('resolves two disjoint rings independently', () => {
    const gateA = piece(906, 'fence_gate', 6, 10);
    const gateB = piece(907, 'fence_gate', 16, 10);
    const rows = [
      ...rectRing(1, 4, 6, 8, 10, 'fence', (x, y) => (x === 6 && y === 10 ? gateA : undefined)),
      ...rectRing(100, 14, 6, 18, 10, 'fence', (x, y) => (x === 16 && y === 10 ? gateB : undefined)),
    ];
    const scene = buildScene(rows);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gateA.id, at(6, 9), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gateA.id, at(6, 11), scene.exits, AREA)).toBe(false);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gateB.id, at(16, 9), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gateB.id, at(16, 11), scene.exits, AREA)).toBe(false);
  });

  it('resolves two concentric (nested) rings so a visitor in the outer ring can exit outer but not enter inner', () => {
    const outerGate = piece(908, 'fence_gate', 12, 18);
    const innerGate = piece(909, 'fence_gate', 12, 14);
    const rows = [
      ...rectRing(1, 6, 6, 18, 18, 'fence', (x, y) => (x === 12 && y === 18 ? outerGate : undefined)),
      ...rectRing(200, 9, 9, 15, 14, 'fence', (x, y) => (x === 12 && y === 14 ? innerGate : undefined)),
    ];
    const scene = buildScene(rows);
    // Outside both rings -> cannot open outer gate
    expect(visitorInsideGate(scene.baseMap, scene.gates, outerGate.id, at(12, 19), scene.exits, AREA)).toBe(false);
    // In outer courtyard (between outer and inner rings) -> CAN open outer gate, CANNOT open inner gate
    expect(visitorInsideGate(scene.baseMap, scene.gates, outerGate.id, at(12, 17), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, innerGate.id, at(12, 15), scene.exits, AREA)).toBe(false);
    // Inside inner ring -> CAN open inner gate to escape
    expect(visitorInsideGate(scene.baseMap, scene.gates, innerGate.id, at(12, 13), scene.exits, AREA)).toBe(true);
  });

  it('resolves two adjacent rings sharing a wall with a connecting gate', () => {
    const gateA = piece(910, 'fence_gate', 7, 14);
    const gateB = piece(911, 'fence_gate', 15, 14);
    const midGate = piece(912, 'fence_gate', 11, 10);
    // Case 1: both rings have their own outer gate -> neither side may open the shared gate into the sibling enclosure
    const bothOpenToOutside = [
      ...rectRing(1, 5, 6, 17, 14, 'fence', (x, y) => {
        if (x === 7 && y === 14) return gateA;
        if (x === 15 && y === 14) return gateB;
        return undefined;
      }),
      ...Array.from({ length: 7 }, (_, i) => {
        const y = 7 + i;
        return y === 10 ? midGate : piece(300 + i, 'fence', 11, y);
      }),
    ];
    const siblingScene = buildScene(bothOpenToOutside);
    expect(visitorInsideGate(siblingScene.baseMap, siblingScene.gates, midGate.id, at(10, 10), siblingScene.exits, AREA)).toBe(false);
    expect(visitorInsideGate(siblingScene.baseMap, siblingScene.gates, midGate.id, at(12, 10), siblingScene.exits, AREA)).toBe(false);
    expect(visitorInsideGate(siblingScene.baseMap, siblingScene.gates, gateA.id, at(7, 13), siblingScene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(siblingScene.baseMap, siblingScene.gates, gateB.id, at(15, 13), siblingScene.exits, AREA)).toBe(true);

    // Case 2: only Ring A has an outer gate; Ring B only exits through midGate into Ring A
    const backRoomOnly = bothOpenToOutside.map((row) => (row.id === gateB.id ? piece(999, 'fence', 15, 14) : row));
    const backRoomScene = buildScene(backRoomOnly);
    expect(visitorInsideGate(backRoomScene.baseMap, backRoomScene.gates, midGate.id, at(12, 10), backRoomScene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(backRoomScene.baseMap, backRoomScene.gates, midGate.id, at(10, 10), backRoomScene.exits, AREA)).toBe(false);
  });

  it('allows a decorative wall stub with a gate inside an enclosed ring from both sides', () => {
    const outerGate = piece(913, 'fence_gate', 12, 18);
    const stubGate = piece(914, 'fence_gate', 12, 11);
    const rows = [
      ...rectRing(1, 5, 5, 19, 18, 'fence', (x, y) => (x === 12 && y === 18 ? outerGate : undefined)),
      ...[9, 10, 11, 13, 14, 15].map((x, i) => piece(400 + i, 'fence', x, 11)),
      stubGate,
    ];
    const scene = buildScene(rows);
    expect(visitorInsideGate(scene.baseMap, scene.gates, stubGate.id, at(12, 10), scene.exits, AREA)).toBe(true);
    expect(visitorInsideGate(scene.baseMap, scene.gates, stubGate.id, at(12, 12), scene.exits, AREA)).toBe(true);
  });

  it('treats an edge-to-edge wall as enclosing nothing when exits exist on both sides, and enclosing the trapped half otherwise', () => {
    const gate = piece(915, 'fence_gate', 12, 12);
    const wall = Array.from({ length: SIZE }, (_, x) => (x === 12 ? gate : piece(500 + x, 'fence', x, 12)));
    // Single exit on the north half: south half is enclosed (inside), north half is outside
    const oneExit = buildScene(wall, [{ tileX: 12, tileY: 2 }]);
    expect(visitorInsideGate(oneExit.baseMap, oneExit.gates, gate.id, at(12, 14), oneExit.exits, AREA)).toBe(true);
    expect(visitorInsideGate(oneExit.baseMap, oneExit.gates, gate.id, at(12, 10), oneExit.exits, AREA)).toBe(false);

    // Exits on both north and south edges (open farm land): neither half is enclosed
    const bothExits = buildScene(wall, [{ tileX: 12, tileY: 2 }, { tileX: 12, tileY: 21 }]);
    expect(visitorInsideGate(bothExits.baseMap, bothExits.gates, gate.id, at(12, 14), bothExits.exits, AREA)).toBe(true);
    expect(visitorInsideGate(bothExits.baseMap, bothExits.gates, gate.id, at(12, 10), bothExits.exits, AREA)).toBe(true);
  });

  it('refuses a completely bricked-up gate whose doorway opens no walkable passage', () => {
    const gate = piece(916, 'fence_gate', 10, 10);
    const rows = [
      gate,
      piece(1, 'fence', 9, 10),
      piece(2, 'fence', 11, 10),
      piece(3, 'fence', 10, 9),
      piece(4, 'fence', 10, 11),
    ];
    const scene = buildScene(rows);
    expect(visitorInsideGate(scene.baseMap, scene.gates, gate.id, at(10, 8), scene.exits, AREA)).toBe(false);
  });
});
