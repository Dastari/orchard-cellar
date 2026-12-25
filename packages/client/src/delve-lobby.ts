import type { TerrainArray } from '@orchard/engine/terrain-array';
import { ROGUE_ROOM_SIZE_TILES as SIZE, type DelveDecor, type DelveDecorKind, type DelveRoomNow, type RuntimeHearthLobbyDefinition } from '@orchard/sim';

const share = (x: number, y: number, salt: number): number => (Math.imul(Math.imul(x, 73_856_093) ^ Math.imul(y, 19_349_663) ^ Math.imul(salt, 83_492_791), 0x9e37_79b1) >>> 0) / 2 ** 32;
/** How many of each, and how far apart. */
const DRESS: readonly (readonly [kind: DelveDecorKind, count: number, apart: number, where: 'face' | 'edge' | 'open'])[] = [
  ['torch', 4, 4, 'face'], ['hanging', 4, 3, 'face'], ['glow', 7, 3, 'edge'], ['cluster', 6, 3, 'edge'], ['rubble', 8, 3, 'open'], ['drip', 3, 5, 'open'], ['dust', 4, 5, 'open'], ['bats', 1, 5, 'face'],
];

let last: { readonly ground: object; readonly lobby: object; readonly room: DelveRoomNow } | null = null;
/** The hall above the Delve, dressed like a room of it: torches on the rock, things that glow, drips, dust and bats.
 * Nothing here blocks or can be used; what does is authored with the space. */
export function delveLobbyRoom(terrain: TerrainArray, lobby: RuntimeHearthLobbyDefinition): DelveRoomNow | null {
  const ground = terrain.delveGround, { width, height } = terrain;
  if (ground === undefined || width > SIZE || height > SIZE) return null;
  if (last?.ground === ground && last.lobby === lobby) return last.room;
  // The room of a run is 32 tiles wide: the hall lies in its corner, with rock around it.
  const elevations = new Int16Array(SIZE * SIZE).fill(1), liquid = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) { elevations[y * SIZE + x] = terrain.elevations[y * width + x]!; liquid[y * SIZE + x] = ground.liquid[y * width + x]!; }
  const floor = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < SIZE && y < SIZE && elevations[y * SIZE + x] === 0;
  const things = [...lobby.furniture, ...lobby.torches, lobby.practiceTarget, ...Object.values(lobby.points)];
  const free = (x: number, y: number): boolean => floor(x, y) && floor(x, y + 1) && floor(x, y + 2) && liquid[y * SIZE + x] === 0
    && !things.some(thing => Math.abs(thing.tileX - x) <= ('kind' in thing && thing.kind === 'delve_shaft' ? 3 : 1) && Math.abs(thing.tileY - y) <= 1);
  const face = (x: number, y: number): boolean => floor(x, y) && !floor(x - 1, y - 1) && !floor(x, y - 1) && !floor(x + 1, y - 1) && !lobby.torches.some(torch => Math.abs(torch.tileX - x) <= 1 && Math.abs(torch.tileY - y) <= 3);
  const edge = (x: number, y: number): boolean => free(x, y) && (!floor(x - 1, y) || !floor(x + 1, y) || !floor(x, y - 1));
  const decor: DelveDecor[] = [];
  // What hangs leaves the bats a place on the rock.
  for (const [salt, [kind, count, apart, where]] of [...DRESS.entries()].sort(([, a], [, b]) => Number(b[0] === 'torch') - Number(a[0] === 'torch') || Number(b[0] === 'bats') - Number(a[0] === 'bats'))) {
    const spots = Array.from({ length: SIZE * SIZE }, (_, index) => ({ tileX: index % SIZE, tileY: Math.floor(index / SIZE) }))
      .filter(({ tileX: x, tileY: y }) => where === 'face' ? face(x, y) : where === 'edge' ? edge(x, y) : free(x, y))
      .sort((a, b) => share(a.tileX, a.tileY, salt + 3) - share(b.tileX, b.tileY, salt + 3));
    const chosen: typeof spots = [];
    for (const spot of spots) {
      if (chosen.length >= count) break;
      const near = (other: { readonly tileX: number; readonly tileY: number }, reach: number): boolean => Math.abs(other.tileX - spot.tileX) + Math.abs(other.tileY - spot.tileY) < reach;
      if (!chosen.some(other => near(other, apart)) && !decor.some(other => near(other, 2) || where === 'face' && Math.abs(other.tileX - spot.tileX) < 2 && Math.abs(other.tileY - spot.tileY) < 2)) chosen.push(spot);
    }
    decor.push(...chosen.map(({ tileX, tileY }) => ({ kind, tileX, tileY: kind === 'torch' || kind === 'hanging' ? tileY - 1 : tileY, variant: Math.floor(share(tileX, tileY, 17) * 4) })));
  }
  const blocked = Uint8Array.from(elevations, value => value === 0 ? 0 : 1);
  const hall = lobby.points.arrival;
  const room: DelveRoomNow = { marks: [], blocked, layout: { id: 'delve-lobby', width: SIZE, height: SIZE, blocked, elevations, terrainTransitions: [], obstacles: [], hazards: [], enemySpawns: [], playerSpawn: hall,
    doorTiles: { north: hall, east: hall, south: hall, west: hall }, theme: ground.theme, kind: 'landing', puzzle: null, fixtures: [], decor, liquid, hidden: new Uint8Array(SIZE * SIZE) } };
  last = { ground, lobby, room };
  return room;
}
