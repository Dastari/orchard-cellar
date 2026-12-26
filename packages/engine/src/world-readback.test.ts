import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** CPU source-image preprocessing is permitted; world, lightmap and present
 * surfaces must remain write-only. Keep the existing source readers explicit
 * so a new readback cannot hide in a broad file exclusion. */
const CPU_SOURCE_READERS: Readonly<Record<string, readonly string[]>> = {
  'engine/overworld-art.ts': [
    'stoneContext.getImageData(0, 0, source.width, source.height)',
    'sourceContext.getImageData(0, 0, source.width, source.height)',
    'context.getImageData(0, 0, frame.width, frame.height)',
  ],
  'engine/cinderwake-terrain.ts': ['ctx.getImageData(0, 0, width, height)'],
  'engine/light-occlusion.ts': ['context.getImageData(0, 0, frame.width, frame.height)'],
  'ui/kit/camp/brush.ts': ['context.getImageData(0, 0, width, height)'],
  // The picture of a far land, once each, from a canvas of its own.
  'client/travel.ts': ['context.getImageData(0, 0, width, height)'],
  'engine/travel-figure.ts': ['context.getImageData(0, 0, W, H)'],
  // One frame of a drawing, once for each style and bend of a wall, from a canvas of its own.
  'engine/dressed-art.ts': ['context.getImageData(0, 0, width, height)'],
  // One drawing of the game, once each, from a canvas of its own: made small for the pictures of farms.
  'client/farm-miniature.ts': ['scratch.getImageData(0, 0, width, height)'],
  // The shore map of one square of sea (how far each pixel is from land), once each, from a canvas of its own.
  'engine/sea-wash.ts': ['reading.getImageData(0, 0, reader.width, reader.height)'],
  // The dark of the line of sight, one pixel for four of the world, from a canvas of its own and only on a Canvas world: where it is
  // plainly dark or clear, no picture is drawn.
  'engine/sight-cover.ts': ['view.context.getImageData(0, 0, wide, high)'],
  // In a worker, from a canvas of its own: a copy of one square of painted ground, or of one drawing of a house, once each, to see where it gets wet in the
  // rain. Never the screen, the light or the world as it is shown.
  'client/weather-paint.worker.ts': ['context.getImageData(0, 0, width, height)'],
  'engine/sprite-variant.ts': ['context.getImageData(0, 0, canvas.width, canvas.height)'],
};
function sources(directory: URL): URL[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, directory);
    if (entry.isDirectory()) return sources(url);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')
      && !entry.name.endsWith('-review.ts') ? [url] : [];
  });
}
describe('world surfaces stay write-only', () => {
  it('greps every runtime Canvas/WebGL source for unreviewed pixel readbacks', () => {
    for (const workspace of ['engine', 'client', 'ui']) {
      for (const url of sources(new URL(`../../${workspace}/src/`, import.meta.url))) {
        let source = readFileSync(url, 'utf8');
        const relative = `${workspace}/${url.pathname.split(`/packages/${workspace}/src/`)[1]}`;
        for (const reader of CPU_SOURCE_READERS[relative] ?? []) {
          expect(source.split(reader).length - 1, `${relative}: ${reader}`).toBe(1);
          source = source.replace(reader, 'CPU_SOURCE_PIXEL_PREPROCESSING');
        }
        expect(source, relative).not.toMatch(/\b(?:readPixels|getImageData)\s*\(/);
        if (CPU_SOURCE_READERS[relative]) {
          expect(source.match(/willReadFrequently:\s*true/g)?.length).toBe(CPU_SOURCE_READERS[relative]!.length);
        }
      }
    }
  });
});
