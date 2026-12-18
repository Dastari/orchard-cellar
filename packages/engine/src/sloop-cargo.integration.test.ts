import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { sloopArt, sloopHeading } from '@orchard/sim/boats';
import type { LoadedAsset } from '@orchard/ui';
import { expect, it } from 'vitest';
import { loadingArtAsset } from './lazy-art.js';
import { drawOrchardSloop, type OverworldArt } from './overworld-art.js';

function assetJson(path: string) {
  return JSON.parse(readFileSync(new URL(`../../assets/${path}.json`, import.meta.url), 'utf8'));
}

// Pack frame zero of each layer directly from the source sprites, without a client build.
function dockedAtlas(name: string): LoadedAsset {
  const { colors } = assetJson('palette') as { colors: Record<string, string> };
  const { frames, size: [width, height], anchor } = assetJson(`props/${name}.sprite`) as {
    frames: Record<string, string[][]>; size: [number, number]; anchor: [number, number];
  };
  const image = createCanvas(width, height * Object.keys(frames).length);
  const ctx = image.getContext('2d');
  const animations = Object.fromEntries(Object.entries(frames).map(([key, layers], index) => {
    const y = index * height;
    layers[0]!.forEach((row, dy) => [...row].forEach((pixel, x) => {
      if (pixel === '.') return;
      ctx.fillStyle = colors[pixel]!;
      ctx.fillRect(x, y + dy, 1, 1);
    }));
    return [key, [{ x: 0, y, width, height, durationTicks: 1 }]];
  }));
  return { ...loadingArtAsset(), name, anchor, image: image as unknown as CanvasImageSource,
    metadata: { image: name, animations } };
}

it('shows visible cargo through the docked rig and rails at every heading', () => {
  const sprites = { hull: dockedAtlas(sloopArt.asset), rig: dockedAtlas(sloopArt.rigAsset) };
  for (const facing of Object.keys(sloopHeading) as (keyof typeof sloopHeading)[]) {
    function render(loaded: boolean) {
      const canvas = createCanvas(96, 96);
      drawOrchardSloop(canvas.getContext('2d') as unknown as CanvasRenderingContext2D,
        {} as OverworldArt, 48, 71, facing, false, 0, 0, 0, 1, loaded, undefined, sprites);
      return canvas.data();
    }
    const empty = render(false);
    const loaded = render(true);
    expect(loaded.equals(empty), facing).toBe(false);
    expect(render(false).equals(empty), facing).toBe(true);
  }
});
