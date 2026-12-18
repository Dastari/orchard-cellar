import { describe, expect, it } from 'vitest';
import { pointerInFrame, workshopWire } from './industry.js';
import { workshopTile } from './workshop-render.js';
import { snap } from './railway.js';
import { parts } from '@orchard/sim/automation';

describe('shared industry controls', () => {
  it('keeps belt ports and tracks on the same tile at fractional camera zoom', () => {
    for (const zoom of [1, 1.25, 1.5, 2, 2.75, 4]) {
      const scale = Math.ceil(zoom);
      const camera = { cameraX: 111.25, cameraY: 123.5, scale, spaceId: 10002 };
      const { x, y } = pointerInFrame(
        (16 * 11 + 8 - camera.cameraX) * zoom,
        (16 * 15 + 8 - camera.cameraY) * zoom,
        zoom,
        scale,
      );
      const tile = { spaceId: 10002, tileX: 11, tileY: 15 };
      expect(workshopTile(camera, x, y)).toEqual(tile);
      expect(snap(x / scale, y / scale, { x: camera.cameraX, y: camera.cameraY }, 10002)).toEqual(tile);
    }
  });
  it('sends the exact part and orientation while leaving space and ownership to authority', () => {
    for (const kind of parts) {
      const plan = { kind, direction: 'south' as const, spaceId: 10002, tileX: 512, tileY: 516 };
      expect(JSON.parse(workshopWire({ op: 'place', plan }, 9))).toEqual({
        op: 'place',
        revision: 9,
        kind,
        direction: 'south',
        tileX: 512,
        tileY: 516,
      });
    }
  });
  it('preserves the observed revision and requested stock without sending local inventory', () => {
    for (const op of ['deposit', 'withdraw'] as const) {
      expect(JSON.parse(workshopWire({ op, id: 5, stack: { kind: 'wood', count: 1 } }, 6))).toEqual({
        op,
        id: 5,
        revision: 6,
        kind: 'wood',
        count: 1,
      });
    }
    for (const op of ['crank', 'remove', 'start', 'stop'] as const)
      expect(JSON.parse(workshopWire({ op, id: 5 }, 6))).toEqual({ op, id: 5, revision: 6 });
  });
});
