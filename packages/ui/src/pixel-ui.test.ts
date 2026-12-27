import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  drawPixelPanel,
  fitPixelText,
  fontMetrics,
  layoutPixelTextInRect,
  measurePixelText,
  panelSlice,
  pixelTextAdvance,
  pixelTextPens,
  pixelTextRevision,
  setPixelTextDensity,
  wrapPixelText,
  type PixelUi,
} from './pixel-ui.js';

describe('pixel UI authored metadata', () => {
  it('gives text the line box of its font and the width of its own letters', () => {
    expect(fontMetrics()).toEqual({ glyphHeight: 7, cellHeight: 8 });
    expect(fontMetrics({ font: { charset: ' AB', glyphSize: [8, 12], cellSize: [9, 13], columns: 16 } })).toEqual({ glyphHeight: 12, cellHeight: 13 });
    expect(measurePixelText('iiii')).toBeLessThan(measurePixelText('WWWW') / 2);
    expect(pixelTextPens('Wine', 2).at(-1)).toBe(pixelTextAdvance('Wine', 2));
  });

  it('gives digits one width, so numbers do not move while they count', () => {
    for (const font of ['body', 'bold', 'title'] as const) {
      expect(new Set(Array.from('0123456789', digit => pixelTextAdvance(digit, 1, font))).size, font).toBe(1);
    }
  });

  it('draws smaller screens with larger letters and asks layouts to measure again', () => {
    const widthAt = (scale: number, dpr: number) => { setPixelTextDensity(scale, dpr); return pixelTextAdvance('Harvest'); };
    try {
      const desktop = widthAt(2, 1), revision = pixelTextRevision();
      expect(widthAt(2, 2)).toBe(desktop); expect(pixelTextRevision()).toBe(revision);
      expect(widthAt(1, 3)).toBeCloseTo(desktop * 4 / 3); expect(pixelTextRevision()).toBe(revision + 1);
      expect(widthAt(3, 1)).toBeCloseTo(desktop * 4 / 3);
    } finally { setPixelTextDensity(2, 1); }
  });

  it('breaks lines at spaces, never loses a letter and splits only a word too long for a line', () => {
    const text = 'Press three apples, then age the must in a cask until it is wine';
    for (const width of [60, 90, 140, 400]) {
      const lines = wrapPixelText(text, width);
      expect(lines.join(' ')).toBe(text);
      for (const line of lines) expect(measurePixelText(line)).toBeLessThanOrEqual(width);
    }
    const split = wrapPixelText('Uncharacteristically', 40);
    expect(split.length).toBeGreaterThan(1); expect(split.join('')).toBe('Uncharacteristically');
    expect(wrapPixelText('One\n\nTwo', 100)).toEqual(['One', '', 'Two']);
  });

  it('uses the authored asymmetric 9-slice inset', () => {
    expect(panelSlice({ slice: [2, 3, 4, 5] })).toEqual([2, 3, 4, 5]);
    expect(panelSlice()).toEqual([4, 4, 4, 4]);
  });

  it('ellipsizes to the exact width, including extremely narrow faces', () => {
    const fitted = fitPixelText('A very long label', 41);
    expect(fitted).toMatch(/^A .*\.\.\.$/u); expect(measurePixelText(fitted)).toBeLessThanOrEqual(41);
    expect(fitPixelText('Long', measurePixelText('.'))).toBe('.');
    expect(fitPixelText('Long', 0)).toBe('');
  });

  it('aligns fitted text inside a padded face rather than its outer chrome', () => {
    const layout = layoutPixelTextInRect({} as PixelUi, 'Much too long for here', {
      x: 10, y: 20, width: 80, height: 22,
    }, { align: 'center', verticalAlign: 'center', paddingX: 6, paddingY: 2 });
    expect(layout.content).toEqual({ x: 16, y: 22, width: 68, height: 18 });
    expect(layout.x).toBe(50);
    expect(layout.y).toBe(27);
    expect(layout.overflowed).toBe(true);
    expect(layout.renderedWidth).toBe(measurePixelText(layout.text));
    expect(measurePixelText(layout.text)).toBeLessThanOrEqual(layout.content.width);
  });
});

describe('a panel with its background', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('is laid from its tiles once for each size, then drawn as one picture (BUG-285)', () => {
    const made: { width: number; height: number; draws: number }[] = [];
    const painter = (count: () => void) => ({ imageSmoothingEnabled: true, scale: () => undefined, save: () => undefined, restore: () => undefined, fillRect: count, drawImage: count, translate: () => undefined,
      createPattern: () => null, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) }) as unknown as CanvasRenderingContext2D;
    vi.stubGlobal('document', { createElement: () => { const canvas = { width: 0, height: 0, draws: 0, getContext: () => painter(() => { canvas.draws += 1; }) }; made.push(canvas); return canvas; } });
    let shown = 0; const context = painter(() => { shown += 1; });
    const image = { width: 16, height: 16 } as unknown as HTMLImageElement;
    const ui = { panel: { image, slice: [4, 4, 4, 4], metadata: { image: 'panel.png', animations: { base: [{ x: 0, y: 0, width: 16, height: 16, durationTicks: 1 }] } } } } as unknown as PixelUi;
    drawPixelPanel(context, ui, 4, 4, 200, 120); const after = made.length;
    expect(shown).toBe(1);
    for (let frame = 0; frame < 20; frame += 1) drawPixelPanel(context, ui, 4, 4, 200, 120);
    expect(shown).toBe(21); expect(made.length).toBe(after);
    drawPixelPanel(context, ui, 4, 4, 210, 120); expect(made.some(({ width }) => width === 210)).toBe(true);
  });
});
