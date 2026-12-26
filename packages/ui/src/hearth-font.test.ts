import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEARTH_FACE_DATA } from './hearth-font-data.js';
import { drawHearthLine, hearthKnows, hearthPens, hearthWidth, type HearthFace } from './hearth-font.js';
import { HudSectionCache } from './hud-section-cache.js';
import { UiRoot } from './kit/runtime/root.js';
import { wrapPixelText } from './pixel-ui.js';
import { changeSmoothLetters, DEFAULT_SMOOTH_LETTERS, SMOOTH_LETTERS_MODES, type SmoothLetters } from './smooth-letters-setting.js';

const FACES = Object.keys(HEARTH_FACE_DATA) as HearthFace[];
const packages = fileURLToPath(new URL('../../', import.meta.url));

/** A seal in a quest stands for words nobody has read yet. It is never drawn, and `scripts/quest-check.ts` looks at the words. */
const SEAL = /^✉[0-9a-f]{16}\.\d+$/u;
/** Every character inside the texts of a content file. */
function charactersIn(value: unknown, found: Set<string>): Set<string> {
  if (typeof value === 'string' && SEAL.test(value)) return found;
  if (typeof value === 'string') for (const character of value) found.add(character);
  else if (Array.isArray(value)) for (const entry of value) charactersIn(entry, found);
  else if (value !== null && typeof value === 'object') for (const entry of Object.values(value)) charactersIn(entry, found);
  return found;
}

function stubCanvasDocument(): void {
  vi.stubGlobal('document', {
    createElement(tag: string) {
      if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`);
      return createCanvas(1, 1);
    },
  });
}

function paintSample(text: string, face: HearthFace, screen: number, mode: SmoothLetters, rim = false): Uint8ClampedArray {
  const width = Math.ceil((hearthWidth(text, face) + 8) * screen), height = 24 * screen;
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  drawHearthLine(context, text, 4 * screen, 4 * screen, screen, face, '#ffffff', screen, rim, mode);
  return canvas.getContext('2d').getImageData(0, 0, width, height).data;
}

afterEach(() => { changeSmoothLetters(DEFAULT_SMOOTH_LETTERS); vi.unstubAllGlobals(); });

describe('Hearth letters', () => {
  it.each(FACES)('draws every character the game content uses in %s', (face) => {
    const folder = join(packages, 'assets/content'), found = new Set<string>();
    for (const file of readdirSync(folder)) {
      if (file.endsWith('.json')) charactersIn(JSON.parse(readFileSync(join(folder, file), 'utf8')), found);
    }
    expect([...found].filter(character => character >= ' ' && !hearthKnows(character, face))).toEqual([]);
  });

  it.each(FACES)('draws the marks the interface writes itself in %s', (face) => {
    expect([..."·•—–…×÷→←↑↓✓°‘’“”%+=#&@"].filter(character => !hearthKnows(character, face))).toEqual([]);
  });

  it.each(FACES)('writes a foreign accent as the plain letter in %s', (face) => {
    expect(hearthWidth('Zoë Kőrösi', face)).toBeGreaterThan(0);
    expect(hearthWidth('ő', face)).toBe(hearthWidth('o', face));
    expect(hearthKnows('ő', face)).toBe(true);
    expect(hearthKnows('漢', face)).toBe(false);
  });

  it('keeps widths, pen positions and line breaks identical across Off, Light and Full', () => {
    const line = 'Waves over Willowharbour: 0123456789 AVWXY OSCeos.';
    const paragraph = 'The orchard is ready. Bring your fruit to the press before evening falls over Willowharbour.';
    for (const face of FACES) {
      changeSmoothLetters('off');
      const baseWidth = hearthWidth(line, face), basePens = hearthPens(line, face), baseWrap = wrapPixelText(paragraph, 120);
      for (const mode of SMOOTH_LETTERS_MODES) {
        changeSmoothLetters(mode);
        expect(hearthWidth(line, face)).toBe(baseWidth);
        expect(hearthPens(line, face)).toEqual(basePens);
        expect(wrapPixelText(paragraph, 120)).toEqual(baseWrap);
      }
    }
  });

  it.each([1, 2] as const)('keeps upright and level strokes sharp while softening slants and curves at %ix', (screen) => {
    stubCanvasDocument();
    const upright = 'HILT EF[]';
    const offUpright = paintSample(upright, 'text', screen, 'off');
    for (const mode of ['light', 'full'] as const) {
      expect(Buffer.from(paintSample(upright, 'text', screen, mode)).equals(Buffer.from(offUpright)), `${mode}@${screen}x`).toBe(true);
    }
    const curves = 'AVWXY OSCeos 28/';
    const off = Buffer.from(paintSample(curves, 'text', screen, 'off'));
    const light = Buffer.from(paintSample(curves, 'text', screen, 'light'));
    const full = Buffer.from(paintSample(curves, 'text', screen, 'full'));
    expect(light.equals(off)).toBe(false);
    expect(full.equals(off)).toBe(false);
    expect(full.equals(light)).toBe(false);
  });

  it.each([1, 2] as const)('never thickens the rim of outlined letters at %ix', (screen) => {
    stubCanvasDocument();
    const sample = 'Waves Willowharbour 0128';
    const offRim = paintSample(sample, 'text', screen, 'off', true);
    for (const mode of ['light', 'full'] as const) {
      const smoothedRim = paintSample(sample, 'text', screen, mode, true);
      for (let i = 3; i < offRim.length; i += 4) {
        if (offRim[i] === 0) expect(smoothedRim[i], `${mode}@${screen}x pixel ${i / 4}`).toBe(0);
      }
    }
  });

  it('repaints UiRoot and HudSectionCache immediately when smoothing changes', () => {
    stubCanvasDocument();
    const onInvalidate = vi.fn();
    const root = new UiRoot({ onInvalidate });
    changeSmoothLetters('light');
    expect(onInvalidate).toHaveBeenCalledOnce();
    root.dispose();
    changeSmoothLetters('off');
    expect(onInvalidate).toHaveBeenCalledOnce();

    const target = createCanvas(80, 32).getContext('2d') as unknown as CanvasRenderingContext2D;
    const cache = new HudSectionCache();
    const paint = vi.fn();
    const drawOnce = () => { cache.key.begin(); cache.draw(target, { x: 0, y: 0, width: 80, height: 32 }, paint); };
    drawOnce(); drawOnce();
    expect(cache.builds).toBe(1); expect(cache.reuses).toBe(1);
    changeSmoothLetters('full');
    drawOnce();
    expect(cache.builds).toBe(2);
    cache.dispose();
  });
});
