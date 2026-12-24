import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LandHeights } from '@orchard/sim/automation';
import { Railway, type RailWorld } from '@orchard/sim/railway';
import { RailwayClient, snap, type RailAction } from './railway.js';

const terrain: RailWorld = {
  land: () => ({ kind: 'route', authorized: true }), loaded: () => true, clear: () => true, travel: () => true, canBoard: () => true, canStand: () => true, waterSource: () => true,
};
const tile = (tileX: number, tileY: number) => ({ spaceId: 1, tileX, tileY });
/** A hill three steps high, from 4, 6 to 11, 12. */
const heights: LandHeights = { top: 3, level: ({ tileX, tileY }) => (tileX >= 4 && tileX <= 11 && tileY >= 6 && tileY <= 12 ? 3 : 0) };
const HIGH = 9, LOW = 15, SIZE = 320;
const camera = { x: 0, y: 0, scale: 1 };
/** The same short railway up on the hill and down on the low ground, each with a train that carries somebody. */
function open(rows = [HIGH, LOW], hill: LandHeights | null = heights) {
  const land = hill ? { ...terrain, level: hill.level } : terrain, rail = new Railway(land), send = vi.fn(), riders: { id: string; y: number }[] = [];
  for (const row of rows) {
    for (let x = 5; x <= 9; x++) expect(rail.place('a', tile(x, row))).toBe(true);
    expect(rail.spawn('a', `t${row}`, tile(8, row), 'east', 'locomotive')).toBe(true);
    expect(rail.couple('a', `t${row}`, tile(7, row), 'passenger_car')).toBe(true);
    expect(rail.board(`rider-${row}`, tile(7, row + 1), `t${row}`, 1)).toBe(true);
  }
  const client = new RailwayClient(({ commandJson }) => { send(JSON.parse(commandJson) as RailAction); });
  client.heights = hill;
  client.update({ state: rail.state, revision: 1, spaceId: 1, actor: 'a', terrain: land }, 0);
  const rider = (_: CanvasRenderingContext2D, id: string, _x: number, y: number) => { riders.push({ id, y }); };
  return { client, rail, send, riders, rider };
}
function paint(scale: number, draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = createCanvas(SIZE * scale, SIZE * scale), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  context.imageSmoothingEnabled = false;
  draw(context);
  return (y: number, height: number) => Buffer.from(context.getImageData(0, y * scale, SIZE * scale, height * scale).data.buffer);
}
const empty = (pixels: Buffer) => pixels.every((value) => value === 0);

describe('a railway on a hill', () => {
  beforeAll(() => { vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it('draws rails, trains and riders at the height of the ground, the same as on low ground', () => {
    const { client, riders, rider } = open();
    for (const scale of [1, 2]) {
      riders.length = 0;
      const low = paint(scale, (context) => { context.scale(scale, scale); client.draw(context, camera, 0, rider); });
      const high = paint(scale, (context) => { for (const item of client.depthItems({ ...camera, scale }, 0, rider)) item.draw(context); });
      // Three rows higher than on the map: the row of the low ground, 6 rows and 3 steps further up.
      const top = (LOW - 2) * 16, up = (LOW - HIGH + 3) * 16;
      expect(empty(low(top, 64))).toBe(false);
      expect(high(top - up, 64).equals(low(top, 64))).toBe(true);
      expect([empty(low(0, top)), empty(high(top - up + 64, SIZE - (top - up + 64)))]).toEqual([true, true]);
      expect(riders.map(({ id }) => id)).toEqual([`rider-${LOW}`, `rider-${HIGH}`]);
      expect(riders[0]!.y - riders[1]!.y).toBe(up);
    }
  });
  it('comes with the ground of the hill: over it, under everybody there, rails under trains', () => {
    const { client, rider } = open(), items = client.depthItems(camera, 0, rider);
    expect(items).toHaveLength(7);
    for (const { depthPhase, elevationLayer, footY } of items) {
      expect([depthPhase, elevationLayer]).toEqual(['surface', 3]);
      // Over the ground of its own row, which ends at the next one.
      expect(footY).toBeGreaterThan((HIGH + 1 - 3) * 16);
    }
    const order = [...items].sort((a, b) => a.footY - b.footY || (a.tie < b.tie ? -1 : 1));
    expect(order.map(({ tie }) => tie)).toEqual(items.map(({ tie }) => tie));
  });
  it('leaves flat land as it was', () => {
    const { client, rider } = open([HIGH, LOW], null);
    expect(client.depthItems(camera, 0, rider)).toEqual([]);
    const flat = paint(1, (context) => client.draw(context, camera, 0, rider)), top = (HIGH - 2) * 16;
    expect(empty(flat(top, 64))).toBe(false);
    expect(flat(top, 64).equals(flat((LOW - 2) * 16, 64))).toBe(true);
  });
  it('says that no track crosses the edge, or that it stays apart from the other one', () => {
    const words = (client: RailwayClient) => client.menu().head.flatMap((part) => (part.kind === 'text' && part.tone === 'warn' ? [part.text] : []));
    // A track along the front edge, and the end of another one on the low ground.
    const { client, rail, send } = open([12]);
    expect(rail.place('a', tile(10, 13))).toBe(true);
    client.update({ state: rail.state, revision: 2, spaceId: 1, actor: 'a', terrain: rail.world }, 0);
    client.openPanel();
    client.act('tool:track');
    client.click(5 * 16 + 5, 13 * 16 + 5, camera);
    expect([words(client), send.mock.calls.length]).toEqual([['A track cannot cross the edge of a hill.'], 0]);
    client.click(9 * 16 + 5, 13 * 16 + 5, camera);
    expect([words(client), send.mock.calls.length]).toEqual([['It does not join the track at the other height.'], 1]);
  });
  it('points at the rail that is seen there', () => {
    expect(snap(8 * 16 + 5, 6 * 16 + 5, camera, 1, heights)).toEqual(tile(8, HIGH));
    expect(snap(8 * 16 + 5, 6 * 16 + 5, camera, 1)).toEqual(tile(8, 6));
    const { client, send, rider } = open([HIGH]);
    client.openPanel();
    client.act('tool:track');
    // Beside the end of the track, three rows higher than on the map.
    client.hover(10 * 16 + 5, 6 * 16 + 5, camera);
    const plans = client.depthItems(camera, 0, rider).length;
    expect(empty(paint(1, (context) => client.draw(context, camera, 0, rider))(0, SIZE))).toBe(true);
    client.click(10 * 16 + 5, 6 * 16 + 5, camera);
    expect(send.mock.calls.map(([action]) => action as unknown)).toEqual([expect.objectContaining({ op: 'place', fixture: 'track', tileX: 10, tileY: HIGH })]);
    client.act('tool:inspect');
    // The new rail, its neighbour that turns to it, and the outline.
    expect(plans - client.depthItems(camera, 0, rider).length).toBe(3);
  });
});
