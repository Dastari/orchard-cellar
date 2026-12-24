import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { buttonDrawing, noticeDrawing, paneDrawing, pieces, piecesLie, signInStyle, type Paper } from './sign-in-style.js';

/** The stylesheet's own words for where a layer lies, worked out for a box of this size. */
function places(style: string, w: number, h: number) {
  const list = (name: string) => new RegExp(`${name}:([^;]*)`, 'u').exec(style)![1]!.split(/,(?![^(]*\))/u).map(pair => pair.match(/calc\([^)]*\)|\S+/gu)!);
  const long = (word: string, all: number) => { const calc = /calc\(100% - (\d+)px\)/u.exec(word); return calc ? all - Number(calc[1]) : parseFloat(word); };
  return list('background-size').map(([a, b], n) => {
    const [x, y] = list('background-position')[n]!, width = long(a!, w), height = long(b!, h);
    return { x: (w - width) * parseFloat(x!) / 100, y: (h - height) * parseFloat(y!) / 100, width, height };
  });
}
const picture = (paper: Paper) => { const canvas = createCanvas(paper.width, paper.height), context = canvas.getContext('2d'), data = context.createImageData(paper.width, paper.height); data.data.set(paper.rgba); context.putImageData(data, 0, 0); return canvas; };
/** Lays the pieces as the browser does, the first layer on top, every edge where the size puts it. */
function laid(parts: readonly Paper[], style: string, w: number, h: number, zoom: number, ground?: string) {
  const canvas = createCanvas(Math.ceil(w * zoom) + 2, Math.ceil(h * zoom) + 2), context = canvas.getContext('2d'), at = places(style, w, h);
  if (ground) { context.fillStyle = ground; context.fillRect(0, 0, canvas.width, canvas.height); }
  context.imageSmoothingEnabled = false; context.scale(zoom, zoom);
  parts.map((paper, n) => ({ paper, place: at[n]! })).reverse().forEach(({ paper, place }) => context.drawImage(picture(paper), place.x, place.y, place.width, place.height));
  return { width: canvas.width, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
}
const pose = { idle: {}, over: { hovered: true }, focus: { focused: true }, down: { pressed: true }, off: { disabled: true } } as const;
const BUTTONS = (['main', 'button'] as const).flatMap(kind => Object.entries(pose).map(([name, look]) => [`${kind} ${name}`, kind, look] as const));

describe('the pieces of a button on the sign-in card (BUG-185)', () => {
  it.each(BUTTONS)('put together at 100% give the kit\'s own drawing: %s', (_, kind, look) => {
    for (const [w, h] of [[340, 52], [156, 44], [201, 46]] as const) {
      const kit = buttonDrawing(kind, look, w, h), { width, data } = laid(pieces(buttonDrawing(kind, look), 18, 18).map(({ paper }) => paper), piecesLie(18, 18), w + 4, h + 4, 1);
      let other = 0;
      for (let y = 0; y < kit.height; y += 1) for (let x = 0; x < kit.width; x += 1) for (let n = 0; n < 4; n += 1) if (kit.rgba[(y * kit.width + x) * 4 + n] !== data[(y * width + x) * 4 + n]) other += 1;
      expect(other).toBe(0);
    }
  });
  it('let nothing of the ground through at any size', () => {
    const parts = [...BUTTONS.map(([name, kind, look]) => [name, buttonDrawing(kind, look), 18, 18, 52] as const), ...(['waiting', 'refused', 'working', 'trouble'] as const).map(one => [one, noticeDrawing(one), 40, 10, 62] as const)];
    for (const [name, drawing, x, y, h] of parts) for (const zoom of [1, 1.1, 1.25, 1.375, 1.5, 1.65, 1.75, 1.875, 2, 2.2, 2.5, 3, 3.3, 3.5]) {
      const w = 233, papers = pieces(drawing, x, y).map(({ paper }) => paper), black = laid(papers, piecesLie(x, y), w, h, zoom, '#000000'), white = laid(papers, piecesLie(x, y), w, h, zoom, '#ffffff');
      // on black and on white it has to look the same, all over but at the cut corners and the outermost edge
      let through = 0;
      for (let j = Math.ceil(8 * zoom); j < Math.floor((h - 5) * zoom); j += 1) for (let i = Math.ceil(12 * zoom); i < Math.floor((w - 12) * zoom); i += 1) if (Math.abs(black.data[(j * black.width + i) * 4]! - white.data[(j * white.width + i) * 4]!) > 1) through += 1;
      expect(through, `${name} at ${zoom * 100}%`).toBe(0);
    }
  });
  it('are cut where the drawing goes on evenly', () => {
    expect(() => pieces(buttonDrawing('main'), 12, 18)).toThrow('The corner is still going on');
    expect(pieces(paneDrawing(), 8, 8)).toHaveLength(9);
  });
  it('are how every button, message and pane is drawn; only a field keeps one drawing, over plain lines of its own', () => {
    const css = signInStyle('camp.png'), drawn = css.split('\n').filter(line => line.includes('border-image'));
    expect(drawn.length).toBeGreaterThan(0); expect(drawn.every(line => line.startsWith('.kit-field'))).toBe(true); expect(drawn.every(line => line.includes('box-shadow:inset'))).toBe(true);
  });
});
