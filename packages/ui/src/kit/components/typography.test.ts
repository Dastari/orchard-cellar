/// <reference types="node" />
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { fontMetrics, measurePixelText } from '../../pixel-ui.js';
import { UiRoot } from '../runtime/root.js';
import { uiFixed } from '../layout/box.js';
import { uiTestArt } from '../lab/testing/art.js';
import { hearthFaceOfImage } from '../../hearth-font.js';
import { UI_TEXT_METRICS, UI_TEXT_ROLES } from '../tokens.js';
import { ui, type UiKitArt } from './index.js';
import { uiTextLines } from './text.js';
let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
afterAll(() => vi.unstubAllGlobals());

const lettersOf = (draw: { readonly mock: { readonly calls: readonly (readonly unknown[])[] } }) => draw.mock.calls.flatMap(call => hearthFaceOfImage(call[0] as object) ?? []);

it('measures and draws every text role in its own face', () => {
  const faces = { body: 'text', header: 'bold', label: 'text', caption: 'text', 'special-heading': 'title' } as const;
  for (const role of UI_TEXT_ROLES) for (const node of [ui.text('Harvest', { role }), ui.richText('Harvest', { role }), ui.richText('[[page:harvest|Harvest]]', { role, onLink() {} })]) {
    const root = new UiRoot({ art, scale: 2 }); root.resize(360, 80); root.mount(node);
    const context = createCanvas(360, 80).getContext('2d'), draw = vi.spyOn(context, 'drawImage');
    root.draw(context as unknown as CanvasRenderingContext2D, 0);
    const metrics = UI_TEXT_METRICS[role];
    expect(node.measured.preferred).toEqual({ width: measurePixelText('Harvest', 1, metrics.font), height: metrics.lineHeight });
    // Letter by letter the first time, then as one kept line.
    const letters = lettersOf(draw);
    expect([1, 'Harvest'.length], role).toContain(letters.length);
    expect(new Set(letters), role).toEqual(new Set([faces[role]]));
    expect(metrics.glyphHeight).toBe(fontMetrics(metrics.font).glyphHeight);
    root.dispose();
  }
});

it('fits long ordinary headings at narrow and wide allocations', () => {
  for (const width of [0, 1, 4, 5, 11, 17, 35, 80, 400]) {
    const lines = uiTextLines('A particularly long preserving barrel title', width, 'header', false);
    for (const line of lines) expect(measurePixelText(line, 1, 'bold')).toBeLessThanOrEqual(width);
  }
});

it('keeps window titles and buttons whole through resize, UI scales and fractional DPR', () => {
  for (const scale of [1, 2, 3] as const) for (const dpr of [1, 1.25, 1.5]) {
    const activate = vi.fn(), root = new UiRoot({ art, scale, dpr });
    const button = ui.button({ label: 'Transfer selected harvest into preserving barrel', onPress: activate, layout: { width: 'grow' } });
    const window = ui.frame({ header: { title: 'Inventory and preserving barrel', closable: true },
      layout: { width: 'grow', height: uiFixed(120) }, children: [button] }); root.mount(window);
    for (const width of [390, 768, 1366, 1920]) {
      root.resize(width, 844, dpr); root.arrange(); root.focus.set(button);
      const context = createCanvas(Math.round(width * dpr), Math.round(844 * dpr)).getContext('2d');
      const draw = vi.spyOn(context, 'drawImage'); root.draw(context as unknown as CanvasRenderingContext2D, 0);
      expect(lettersOf(draw).length).toBeGreaterThan(0);
      expect(root.focus.current).toBe(button);
      expect(button.clip.width).toBe(button.rect.width);
      expect(button.clip.height).toBe(button.rect.height);
      root.key({ key: 'Enter' });
    }
    expect(activate).toHaveBeenCalledTimes(4); root.dispose();
  }
});

it('keeps long-form book headings on their explicitly measured reading font', () => {
  const root = new UiRoot({ art, scale: 2 }); root.resize(1280, 800);
  root.mount(ui.book({ source: '# Orchard Almanac\n\nA long-form reading example.' })); root.arrange();
  const heading = root.entries().find(({ element }) => element.label.trim() === 'Orchard');
  expect(heading?.element.props['role']).toBe('special-heading');
  const context = createCanvas(1280, 800).getContext('2d'), draw = vi.spyOn(context, 'drawImage');
  root.draw(context as unknown as CanvasRenderingContext2D, 0);
  expect(lettersOf(draw)).toContain('title');
  const next = root.entries().find(({ element }) => element.kind === 'button' && element.label === 'Next')!.element;
  draw.mockClear(); next.hooks.paint!(next, { art, context: context as unknown as CanvasRenderingContext2D, now: 0, focused: false, hovered: false, reducedMotion: false });
  expect(lettersOf(draw)).toEqual(['bold', 'bold', 'bold', 'bold']);
  root.dispose();
});
