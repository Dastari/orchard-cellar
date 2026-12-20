import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import * as pixel from '../../pixel-ui.js';
import { uiTestArt } from '../lab/testing/art.js';
import { UiRoot } from '../runtime/root.js';
import { uiSelect } from './select.js';

it('fits the Inspector section name beside its chevron and centers it when space permits', async () => {
  const art = await uiTestArt();
  const draw = vi.spyOn(pixel, 'drawPixelText');
  try {
    for (const width of [80, 62, 148]) {
      const root = new UiRoot({ art, scale: 1 });
      try {
        root.resize(width, 40);
        root.mount(uiSelect({ label: 'Section', value: 'details', options: [{ value: 'details', label: 'Details' }] }));
        root.arrange();
        draw.mockClear();
        root.draw(createCanvas(width, 40).getContext('2d') as unknown as CanvasRenderingContext2D);
        const [, , label, x] = draw.mock.calls[0]!;
        const painted = pixel.measurePixelText(label, 1, art.pixel.font);
        expect(label).toBe(width === 62 ? pixel.fitPixelText('Details', 33, 1, art.pixel.font) : 'Details');
        expect(x).toBeGreaterThanOrEqual(5);
        expect(x + painted).toBeLessThanOrEqual(width - 24);
        if (width === 148) expect(x).toBe(Math.floor((width - painted) / 2));
      } finally { root.dispose(); }
    }
  } finally { draw.mockRestore(); }
});
