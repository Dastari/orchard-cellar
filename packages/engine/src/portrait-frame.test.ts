import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, childrenOf } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { FACE_PIXELS, portraitEdge, portraitFrame } from './portrait-frame.js';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const cell = { x: 64, y: 80, width: 32, height: 40, durationTicks: 1 }, visible = { ...cell, x: 74, y: 98, width: 11, height: 14 };

describe('the face in the target frame and in a talk', () => {
  it('has pixels of the same size for a child as for a grown-up', () => {
    expect(read('../../ui/src/wardrobe/draw.ts')).toContain(`width: ${FACE_PIXELS}, height: ${FACE_PIXELS} }`);
    for (const framing of ['full', 'head'] as const) expect(portraitFrame('child_amye', cell, visible, framing)).toEqual({ ...cell, x: 70, y: 92, width: FACE_PIXELS, height: FACE_PIXELS });
  });
  it('shows all of each child but the shadow at their feet', () => {
    for (const { actorAsset } of childrenOf(bootstrapContentRegistry()).values()) {
      const sheet = JSON.parse(read(`../../assets/characters/${actorAsset}.sprite.json`)) as { size: [number, number]; frames: Record<string, string[][]> }, rows = sheet.frames['idle_down']![0]!;
      const face = portraitFrame(actorAsset!.replace('npc_', ''), { x: 0, y: 0, width: sheet.size[0], height: sheet.size[1], durationTicks: 1 }, visible, 'full');
      rows.slice(0, 30).forEach((row, y) => [...row].forEach((dot, x) => { if (dot !== '.') expect(x >= face.x && x < face.x + face.width && y >= face.y && y < face.y + face.height, `${actorAsset} ${x},${y}`).toBe(true); }));
    }
  });
  it('leaves everybody else as they were', () => {
    expect([portraitEdge('child_amye'), portraitEdge('deer')]).toEqual([0, 2]); expect(portraitFrame('deer', cell, visible, 'full')).toBe(visible); expect(portraitFrame('deer', cell, visible, 'head')).toEqual({ ...visible, height: 9 });
  });
});
