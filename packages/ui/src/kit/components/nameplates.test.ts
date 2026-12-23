import { expect, it } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { uiNameplates } from './nameplates.js';
import { UiRoot } from '../runtime/root.js';
import { uiTestArt } from '../lab/testing/art.js';

it('restores the classic plate: white text on one semi-transparent black line, offline marked inline', async () => {
  const root = new UiRoot({ scale: 1, art: await uiTestArt() }); root.resize(200, 60);
  root.mount(uiNameplates({ labels: [{ id: 'bob', x: 60, y: 20, text: 'Farmer Bob' }, { id: 'toby', x: 120, y: 50, text: 'Toby', offline: true }] }));
  root.arrange();
  const plate = (id: string) => root.entries().find(({ element }) => element.id === `nameplate:${id}`)!.element;
  expect(plate('toby').label).toBe('Toby [offline]'); expect(plate('toby').rect.height).toBe(13); expect(plate('bob').rect.height).toBe(13);
  const canvas = createCanvas(200, 60), context = canvas.getContext('2d');
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, 200, 60);
  root.drawInContext(context as unknown as CanvasRenderingContext2D, 0);
  const r = plate('bob').rect, pixels = context.getImageData(r.x, r.y, r.width, r.height).data;
  // Over white, 60% black leaves a grey backing; the name itself is pure white.
  expect([pixels[0], pixels[1], pixels[2]]).toEqual([102, 102, 102]);
  let white = 0; for (let i = 0; i < pixels.length; i += 4) if (pixels[i] === 255 && pixels[i + 1] === 255 && pixels[i + 2] === 255) white++;
  expect(white).toBeGreaterThan(10);
  root.dispose();
});

it.each([1, 2, 3])('keeps a plate and its words on the figure\'s exact screen pixel at interface size %s', async scale => {
  const root = new UiRoot({ scale: 1, art: await uiTestArt() }); root.resize(200, 60);
  const names = root.mount(uiNameplates());
  const canvas = createCanvas(200 * scale, 60 * scale), context = canvas.getContext('2d');
  const left = (screenX: number): readonly [number, number] => {
    names.setProps({ labels: [{ id: 'bob', x: screenX / scale, y: 30, text: 'Farmer Bob' }] });
    context.setTransform(1, 0, 0, 1, 0, 0); context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    root.drawInContext(context as unknown as CanvasRenderingContext2D, 0);
    const row = (y: number) => context.getImageData(0, y, canvas.width, 1).data;
    const plate = row(18 * scale), first = Array.from({ length: canvas.width }, (_, x) => x).find(x => plate[x * 4]! < 255)!;
    const all = context.getImageData(first, 17 * scale, canvas.width - first, 13 * scale).data;
    let word = Infinity;
    for (let i = 0; i < all.length; i += 4) if (all[i]! > 250 && (i / 4) % (canvas.width - first) < 60 * scale) word = Math.min(word, (i / 4) % (canvas.width - first));
    return [first, word];
  };
  // The figure walks one screen pixel a frame. A plate on whole interface pixels stood still, then hopped.
  const start = left(80 * scale);
  for (let step = 1; step <= 7; step++) expect(left(80 * scale + step)).toEqual([start[0] + step, start[1]]);
  root.dispose();
});
