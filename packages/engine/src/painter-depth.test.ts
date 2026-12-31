import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareWorldDepthItems, sortWorldDepthItems, type WorldDepthItem } from './renderer.js';
import { prepareWorldDepthItem, WorldItemIdentities, WorldItemKind } from './painter-depth.js';
const phase = (item: WorldDepthItem) => item.depthPhase === 'surface' ? 0 : item.depthPhase === 'boundary' ? 1 : 2;
/** From back to front on the map; the lowest ground first, raised ground eight rows ahead. */
const row = (item: WorldDepthItem) => item.mapY ?? (item.depthPhase === 'surface' && !item.elevationLayer ? -(2 ** 30)
  : item.footY + 16 * (item.elevationLayer ?? 0) - (item.depthPhase === 'surface' ? 128 : 0));
function reference(a: WorldDepthItem, b: WorldDepthItem): number {
  return row(a) - row(b) || (a.elevationLayer ?? 0) - (b.elevationLayer ?? 0)
    || Number(a.depthPhase !== 'surface') - Number(b.depthPhase !== 'surface')
    || (a.footY + (a.depthOffset ?? 0)) - (b.footY + (b.depthOffset ?? 0))
    || phase(a) - phase(b) || String(a.tie).localeCompare(String(b.tie));
}
function check(input: WorldDepthItem[], identities = new WorldItemIdentities()) {
  const expected = [...input].sort(reference).map((item) => item.tie);
  const actual = input.map((item) => ({ ...item }));
  for (const item of actual) prepareWorldDepthItem(item, identities);
  identities.prepareOrder();
  expect(actual.sort(compareWorldDepthItems).map((item) => item.debugTie)).toEqual(expected);
  expect(actual.every((item) => typeof item.tie === 'number' && item.sortKey !== undefined && item.kind !== undefined)).toBe(true);
}
describe('prepared painter ordering', () => {
  it('preserves the exact legacy order of a recorded 283-item gameplay frame', () => {
    const data = JSON.parse(readFileSync(new URL('./painter-depth.fixture.json', import.meta.url), 'utf8')) as WorldDepthItem[];
    expect(data).toHaveLength(283);
    check(data.map((item) => ({ ...item, draw: () => {} })));
  });
  it('preserves fractional foot ordering at bin edges, layers, and phase boundaries', () => {
    const items: WorldDepthItem[] = [];
    for (const elevationLayer of [-2,0,1,8]) for (const depthPhase of ['surface','boundary','entity'] as const)
      for (const footY of [-0.001,0,0.000000000001,0.062499999999,0.0625,48,48.000000000001]) {
        items.push({ tie: `item:${items.length}`, footY, elevationLayer, depthPhase, draw: () => {} });
      }
    check(items.reverse());
  });
  it('keeps lexical order on streaming insertion and stable collation-equivalent ties', () => {
    const identities = new WorldItemIdentities();
    for (const name of ['z','é','e\u0301','a']) identities.get(name);
    check(['e\u0301','é','b','z','a'].map((tie) => ({ tie, footY: 0, draw: () => {} })),identities);
  });
  it('batches dense zoomed-out frames even when they exceed the retained budget', () => {
    const identities = new WorldItemIdentities();
    const input = Array.from({ length: 8627 }, (_, i) => ({
      tie: 'stamp:' + (8627 - i), footY: 4, draw: () => {},
    }));
    for (let frame = 0; frame < 2; frame++) {
      identities.beginFrame();
      const first = identities.get(input[0]!.tie);
      for (const item of input) identities.get(item.tie);
      expect(first.order).toBe(-1);
      check(input, identities);
      expect(first.order).toBeGreaterThan(0);
      identities.finishFrame();
      expect(identities.diagnostics.retained).toBe(0);
    }
  });
  it('compares new identities correctly before a frame is finalized', () => {
    const identities = new WorldItemIdentities();
    const items = ['z', 'a'].map(tie => ({ tie, footY: 1, draw: () => {} }));
    for (const item of items) prepareWorldDepthItem(item, identities);
    expect(compareWorldDepthItems(items[0]!, items[1]!)).toBeGreaterThan(0);
  });
  it('classifies moving kinds once per identity and keeps static names static', () => {
    const identities = new WorldItemIdentities();
    expect(identities.get('player:42').kind).toBe(WorldItemKind.Player);
    expect(identities.get('boat:42').kind).toBe(WorldItemKind.Boat);
    expect(identities.get('decoration:42').kind).toBe(WorldItemKind.Static);
    expect(identities.get('player:42')).toBe(identities.get('player:42'));
  });
  it('retires projectile churn and enforces the retained identity budget without changing active order', () => {
    const identities = new WorldItemIdentities(32);
    for (let frame = 0; frame < 600; frame++) {
      identities.beginFrame();
      check(['tree:1', `projectile:${frame}`, `projectile:predicted:${frame}`]
        .map(tie => ({ tie, footY: 1, draw: () => {} })), identities);
      identities.finishFrame();
      expect(identities.diagnostics.retained).toBe(3);
    }
    expect(identities.diagnostics.peak).toBeLessThanOrEqual(5);
    expect(identities.diagnostics.retired).toBe(1198);
    identities.beginFrame();
    check(Array.from({ length: 64 }, (_, i) => ({ tie: `item:${i}`, footY: 0, draw: () => {} })), identities);
    identities.finishFrame();
    expect(identities.diagnostics.retained).toBe(0);
    identities.beginFrame();
    check(['z', 'a'].map(tie => ({ tie, footY: 0, draw: () => {} })), identities);
    identities.finishFrame();
    expect(identities.diagnostics.retained).toBe(2);
  });
  it('precomputed sortWorldDepthItems matches reference order on unprepared 283-item frame and edge cases', () => {
    const data = JSON.parse(readFileSync(new URL('./painter-depth.fixture.json', import.meta.url), 'utf8')) as WorldDepthItem[];
    const unprepared = data.map((item) => ({ ...item, draw: () => {} }));
    const expected = [...unprepared].sort(reference).map((item) => item.tie);
    expect(sortWorldDepthItems(unprepared).map((item) => item.tie)).toEqual(expected);

    const edgeCases: WorldDepthItem[] = [];
    for (const elevationLayer of [-2, 0, 1, 8]) {
      for (const depthPhase of ['surface', 'boundary', 'entity'] as const) {
        for (const footY of [-0.001, 0, 0.0625, 48, 48.000000000001]) {
          edgeCases.push({ tie: `edge:${edgeCases.length}`, footY, elevationLayer, depthPhase, draw: () => {} });
        }
      }
    }
    const reversed = edgeCases.reverse();
    expect(sortWorldDepthItems(reversed).map((item) => item.tie)).toEqual(
      [...reversed].sort(reference).map((item) => item.tie),
    );
  });
});
