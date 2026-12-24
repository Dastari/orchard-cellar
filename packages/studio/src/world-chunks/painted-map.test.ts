import { describe, expect, it, vi } from 'vitest';
import { SURVIVAL_BIOMES, type CellPart, type SurvivalBiome } from '@orchard/sim';
import { groundSquareReader } from '@orchard/engine/map-painting/ground-pictures';
import { PaintedMap, type PainterOrder, type PainterReply, type PainterThread } from './painted-map.js';
import { SquarePainter, type SquareSpot } from './square-painter.js';
import type { WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

const SIZE = 96, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome);
function island(): WallTerrain & { readonly cellParts: Map<number, readonly CellPart[]> } {
  const cells = SIZE * SIZE, biomes = new Uint8Array(cells).fill(code('water'));
  for (let y = 20; y < 76; y += 1) for (let x = 20; x < 76; x += 1) biomes[y * SIZE + x] = code('meadow');
  return { width: SIZE, height: SIZE, biomes, elevations: new Int16Array(cells), dirtTerraces: new Uint8Array(cells), cellParts: new Map(), terrainTransitions: [], defaultCliffFamily: 'stone_1' };
}
/** A thread that waits until the test lets it answer. Names are real, pictures are only noted. */
class Hand implements PainterThread {
  readonly orders: PainterOrder[] = []; readonly painted: SquareSpot[] = []; readonly #painter = new SquarePainter(); #answer: (reply: PainterReply) => void = () => undefined; broken = '';
  send(order: PainterOrder): void { this.orders.push(order); }
  listen(answer: (reply: PainterReply) => void): void { this.#answer = answer; }
  stop(): void { this.orders.length = 0; }
  lose(): void { this.orders.length = 0; this.#answer({ kind: 'lost', message: 'gone' }); }
  step(): boolean {
    const order = this.orders.shift(); if (order === undefined) return false;
    if (order.kind === 'map') this.#painter.take(order.map); if (order.kind === 'tiles') this.#painter.change(order.change);
    if (order.kind === 'names') this.#answer({ kind: 'names', round: order.round, names: order.spots.map(spot => this.#painter.name(spot)) });
    else if (order.kind === 'paint') {
      const { spot, round } = order, key = this.#painter.name(spot)!; this.painted.push(spot);
      if (this.broken === `${spot.layer} ${spot.squareX},${spot.squareY}`) this.#answer({ kind: 'failed', order: 'paint', message: 'broken' });
      else this.#answer({ kind: 'paint', round, spot, painting: { key, images: [], picture: { squareX: spot.squareX, squareY: spot.squareY, painter: spot.layer, version: 1, key, density: 32, images: [], pieces: [] } } });
    } else this.#answer({ kind: 'ready' });
    return true;
  }
}
const setup = (count = 2) => {
  const hands = Array.from({ length: count }, () => new Hand()), changed: string[] = [], brought: unknown[] = [];
  const map = new PaintedMap(hands, { bring: picture => { brought.push(picture); }, changed: ({ layer, squareX, squareY }) => { changed.push(`${layer} ${squareX},${squareY}`); } });
  return { hands, map, changed, brought, all: () => { while (hands.map(hand => hand.step()).some(Boolean)); }, painted: () => hands.flatMap(hand => hand.painted) };
};
const VIEW = { left: 32, top: 32, right: 63, bottom: 47 };

describe('the painted look of a map that is being worked on', () => {
  it('paints what is in view, the middle first and each square once', () => {
    const { map, all, painted, changed, brought } = setup(1), terrain = island(); map.look(VIEW); map.start(terrain); all();
    const ground = painted().filter(({ layer }) => layer === 'ground'); expect(ground.slice(0, 2).map(({ squareX, squareY }) => `${squareX},${squareY}`).sort()).toEqual(['2,2', '3,2']);
    const names = painted().map(({ layer, squareX, squareY }) => `${layer} ${squareX},${squareY}`); expect(new Set(names).size).toBe(names.length);
    expect(map.missing).toBe(0); expect(changed).toContain('ground 2,2'); const read = groundSquareReader(terrain, true);
    for (const [place, picture] of map.lists.groundPictures) { const [x, y] = place.split(',').map(Number) as [number, number]; expect(picture.key).toBe(read(x, y)!.key); }
    // Whatever is drawn has its images, squares of open sea that share one picture included.
    for (const list of Object.values(map.lists)) for (const picture of list.values()) expect(brought).toContain(picture);
    const before = names.length; map.look({ ...VIEW, left: 33 }); map.change(terrain, []); all(); expect(painted()).toHaveLength(before);
  });

  it('paints only the squares it is told to, and puts the others away', () => {
    const { map, all, painted } = setup(1), sizes = () => Object.values(map.lists).map(({ size }) => size > 0); const none = () => false; map.show(none); map.look(VIEW); map.start(island()); all();
    expect(painted()).toEqual([]); expect(map.missing).toBe(0);
    map.show(({ layer, squareX }) => layer === 'ground' && squareX === 2); all(); expect(sizes()).toEqual([true, false, false]); expect([...map.lists.groundPictures.keys()].every(place => place.startsWith('2,'))).toBe(true); expect(painted().every(({ layer, squareX }) => layer === 'ground' && squareX === 2)).toBe(true);
    map.show(none); expect(sizes()).toEqual([false, false, false]);
  });

  it('knows a map that was here before without asking again', () => {
    const { map, all, hands } = setup(), terrain = island(), tile = { tileX: 40, tileY: 40 }, i = 40 * SIZE + 40, before = {}, after = {}; map.look(VIEW); map.start(terrain, before); all();
    const old = map.lists.groundPictures.get('2,2')!; terrain.biomes[i] = code('freshwater'); map.uncover([tile], () => 0); map.change(terrain, [tile], after); all(); const fresh = map.lists.groundPictures.get('2,2')!;
    for (const [state, biome, picture] of [[before, 'meadow', old], [after, 'freshwater', fresh], [before, 'meadow', old]] as const) {
      terrain.biomes[i] = code(biome); map.uncover([tile], () => 0); map.change(terrain, [tile], state);
      expect(map.lists.groundPictures.get('2,2')).toBe(picture); expect(map.missing).toBe(0); expect(hands.flatMap(hand => hand.orders).every(({ kind }) => kind === 'tiles')).toBe(true);
    }
  });

  it('goes on with the other threads when one is lost, and with tiles when all are', () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const gone of [0, 1]) {
      const { map, all, hands } = setup(), terrain = island(); map.look(VIEW); map.start(terrain); hands[gone]!.step(); hands[gone]!.lose(); all();
      expect(map.missing).toBe(0); for (const list of [map.lists.groundPictures, map.lists.seaPictures]) expect(list.size).toBeGreaterThan(0);
      hands[1 - gone]!.lose(); map.uncover([{ tileX: 40, tileY: 40 }], () => 0); map.change(terrain, [{ tileX: 40, tileY: 40 }]); all(); expect(map.missing).toBe(0); expect(map.lists.groundPictures.has('2,2')).toBe(false);
    }
    quiet.mockRestore();
  });

  it('shows tiles where one paints, keeps the rest, and brings the old picture back with undo', () => {
    const { map, all, painted } = setup(), terrain = island(), tile = { tileX: 40, tileY: 40 }, i = 40 * SIZE + 40; map.look(VIEW); map.start(terrain); all();
    const old = map.lists.groundPictures.get('2,2')!, other = map.lists.groundPictures.get('3,2')!, count = painted().length;
    map.uncover([tile], () => 0); expect(map.lists.groundPictures.has('2,2')).toBe(false); expect(map.lists.groundPictures.get('3,2')).toBe(other);
    terrain.biomes[i] = code('freshwater'); map.change(terrain, [tile]); all();
    expect(map.lists.groundPictures.get('2,2')!.key).not.toBe(old.key); expect(map.lists.groundPictures.get('3,2')).toBe(other); expect(painted()).toHaveLength(count + 2);
    map.uncover([tile], () => 0); terrain.biomes[i] = code('meadow'); map.change(terrain, [tile]); all();
    expect(map.lists.groundPictures.get('2,2')).toBe(old); expect(painted()).toHaveLength(count + 2);
    // Put away by mistake: it comes back as soon as the map says that nothing has changed.
    map.uncover([tile], () => 0); map.change(terrain, [tile]); all(); expect(map.lists.groundPictures.get('2,2')).toBe(old);
  });

  it('drops the answers about an older map', () => {
    const { map, all, hands } = setup(1), terrain = island(); map.look(VIEW); map.start(terrain); hands[0]!.step(); hands[0]!.step(); hands[0]!.step();
    // A picture is on its way while the next stroke ends.
    for (const x of [36, 50]) { terrain.biomes[40 * SIZE + x] = code('freshwater'); map.change(terrain, [{ tileX: x, tileY: 40 }]); } all();
    const read = groundSquareReader(terrain, true); for (const place of ['2,2', '3,2']) { const [x, y] = place.split(',').map(Number) as [number, number]; expect(map.lists.groundPictures.get(place)!.key).toBe(read(x, y)!.key); }
    expect(map.missing).toBe(0);
  });

  it('forgets nothing of the view and lets go of what is far away', () => {
    const { map, all, painted } = setup(), terrain = island(); map.look(VIEW); map.start(terrain); all(); const first = map.lists.groundPictures.get('2,2')!, count = painted().length;
    map.look({ left: 0, top: 0, right: 7, bottom: 7 }); all(); expect(map.lists.groundPictures.has('3,2')).toBe(false);
    map.look(VIEW); all(); expect(map.lists.groundPictures.get('2,2')).toBe(first); expect(painted().filter(({ squareX, squareY, layer }) => layer === 'ground' && squareX === 2 && squareY === 2)).toHaveLength(1); expect(painted().length).toBeGreaterThanOrEqual(count);
  });

  it('leaves a square that cannot be painted to its tiles, and paints the others', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined), { map, all, hands, painted } = setup(1); hands[0]!.broken = 'ground 2,2'; map.look(VIEW); map.start(island()); all(); warn.mockRestore();
    expect(map.lists.groundPictures.has('2,2')).toBe(false); expect(map.lists.groundPictures.has('3,2')).toBe(true); expect(map.missing).toBe(0);
    expect(painted().filter(({ layer, squareX, squareY }) => layer === 'ground' && squareX === 2 && squareY === 2)).toHaveLength(1); map.stop();
  });
});
