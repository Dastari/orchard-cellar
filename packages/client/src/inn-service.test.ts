import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import {
  drawInnService,
  drawInnServiceScenePreview,
  drawNativeSpriteSheet,
  INN_SERVICE_NATIVE_SPRITES,
  innServiceDepthItems,
  seatActionForViewer,
} from './inn-service.js';
import { sampleProjection } from './inn-service.fixture.js';

describe('client inn-service native visual component', () => {
  it('renders every native sprite sheet and in-world table/pass scene onto a real 2D canvas', () => {
    for (const name of Object.keys(INN_SERVICE_NATIVE_SPRITES)) {
      const canvas = createCanvas(64, 64);
      const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      expect(drawNativeSpriteSheet(ctx, name, 4, 4, 1)).toBe(true);
      const pixels = canvas.getContext('2d').getImageData(0, 0, 64, 64).data;
      let nonTransparent = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! > 0) nonTransparent++;
      expect(nonTransparent, `sprite ${name} should paint visible pixels`).toBeGreaterThan(20);
    }

    const active = sampleProjection('active');
    const late = sampleProjection('late_missed');

    const camera = { spaceId: 65520, cameraX: 60, cameraY: 80, scale: 2 };
    const items = innServiceDepthItems(active, camera, undefined, 500);
    expect(items).toHaveLength(3); // kitchen pass + 2 dining tables
    expect(innServiceDepthItems(active, { ...camera, spaceId: 0 })).toHaveLength(0);

    const previewA = createCanvas(640, 360);
    drawInnServiceScenePreview(
      previewA.getContext('2d') as unknown as CanvasRenderingContext2D,
      active,
      640,
      360,
      2,
      600,
    );
    const previewB = createCanvas(640, 360);
    drawInnServiceScenePreview(
      previewB.getContext('2d') as unknown as CanvasRenderingContext2D,
      late,
      640,
      360,
      2,
      600,
    );

    const bufA = previewA.toBuffer('image/png');
    const bufB = previewB.toBuffer('image/png');
    expect(bufA.byteLength).toBeGreaterThan(1500);
    expect(bufB.byteLength).toBeGreaterThan(1500);
    expect(Buffer.compare(bufA, bufB)).not.toBe(0);
    if (process.env.INN_VISUAL_OUT) {
      writeFileSync(`${process.env.INN_VISUAL_OUT}/willow-lantern-full-service.png`, bufA);
      writeFileSync(`${process.env.INN_VISUAL_OUT}/willow-lantern-late-alternate.png`, bufB);
    }

    // Direct drawInnService check inside active space vs other space
    const overlay = createCanvas(512, 512);
    const octx = overlay.getContext('2d') as unknown as CanvasRenderingContext2D;
    drawInnService(octx, { spaceId: 0, cameraX: 0, cameraY: 0, scale: 1 }, active);
    const emptyAlpha = overlay.getContext('2d').getImageData(0, 0, 512, 512).data.some((v, i) => i % 4 === 3 && v > 0);
    expect(emptyAlpha).toBe(false);

    drawInnService(octx, { spaceId: 65520, cameraX: 0, cameraY: 0, scale: 1 }, active, undefined, 400);
    const drawnAlpha = overlay.getContext('2d').getImageData(0, 0, 512, 512).data.some((v, i) => i % 4 === 3 && v > 0);
    expect(drawnAlpha).toBe(true);
  });

  it('knows what a guest can do at each seat', () => {
    const active = sampleProjection('active');
    expect(seatActionForViewer(active.seats[0]!, active)).toEqual({
      label: 'Pay 20 bronze',
      action: 'service/pay/table-1-seat-1',
    });
    expect(seatActionForViewer(active.seats[3]!, active)).toEqual({
      label: 'Clear, 2 bronze',
      action: 'service/clean/table-2-seat-1',
    });
    expect(seatActionForViewer(active.seats[4]!, active)).toEqual({
      label: 'Serve',
      action: 'service/serve/table-2-seat-2',
    });
    expect(seatActionForViewer(active.seats[5]!, active)).toEqual({
      label: 'Sit down',
      action: 'service/seat/table-2-seat-3',
    });
  });
});
