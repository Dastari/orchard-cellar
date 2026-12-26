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

it('lifts overlapping plates just enough to clear each other while keeping the own plate nearest to its character (BUG-039)', async () => {
  const root = new UiRoot({ scale: 1, art: await uiTestArt() }); root.resize(300, 120);
  root.mount(uiNameplates({
    labels: [
      { id: 'npc:bob', x: 100, y: 80, text: 'Farmer Bob' },
      { id: 'player:self', x: 104, y: 80, text: 'Auditor', own: true },
      { id: 'npc:mara', x: 102, y: 82, text: 'Mara' },
      { id: 'npc:far', x: 240, y: 80, text: 'Distant' },
    ],
  }));
  root.arrange();
  const rect = (id: string) => root.entries().find(({ element }) => element.id === `nameplate:${id}`)!.element.rect;
  const self = rect('player:self'), bob = rect('npc:bob'), mara = rect('npc:mara'), far = rect('npc:far');
  // Own plate stays right at its anchor (y=80, height=13 -> top=67).
  expect(self.y + self.height).toBe(80);
  // Distant non-overlapping plate stays at its own anchor.
  expect(far.y + far.height).toBe(80);
  // Mara (lower anchor y=82) stacks just above self; Bob stacks just above Mara, with zero overlap.
  expect(mara.y + mara.height).toBeLessThanOrEqual(self.y - 2);
  expect(bob.y + bob.height).toBeLessThanOrEqual(mara.y - 2);
  // Moved up only as far as needed (15px per step: 13px plate + 2px gap).
  expect(self.y - (mara.y + mara.height)).toBe(2);
  expect(mara.y - (bob.y + bob.height)).toBe(2);
  root.dispose();
});

it('keeps walking crowds calm without order-swap jitter or edge chatter (BUG-039)', async () => {
  const root = new UiRoot({ scale: 1, art: await uiTestArt() }); root.resize(300, 120);
  const names = root.mount(uiNameplates());
  const bottom = (id: string) => {
    const r = root.entries().find(({ element }) => element.id === `nameplate:${id}`)!.element.rect;
    return r.y + r.height;
  };
  // Initially A is slightly below B (y=82 vs y=80), so A stays on bottom and B lifts above A.
  names.setProps({ labels: [{ id: 'a', x: 100, y: 82, text: 'Alice' }, { id: 'b', x: 102, y: 80, text: 'Bob' }] });
  root.arrange();
  expect(bottom('a')).toBe(82);
  expect(bottom('b')).toBe(67);
  // Walking side by side: B drifts 3px below A, then back above A — hysteresis keeps A on bottom and B above with no swap.
  for (const [ay, by] of [[80, 83], [81, 84], [82, 81]] as const) {
    names.setProps({ labels: [{ id: 'a', x: 100, y: ay, text: 'Alice' }, { id: 'b', x: 102, y: by, text: 'Bob' }] });
    root.arrange();
    expect(bottom('a')).toBe(ay);
    expect(bottom('b')).toBe(ay - 15);
  }
  // Once B walks clearly away horizontally, it drops back smoothly to its anchor.
  names.setProps({ labels: [{ id: 'a', x: 100, y: 80, text: 'Alice' }, { id: 'b', x: 220, y: 80, text: 'Bob' }] });
  root.arrange();
  expect(bottom('a')).toBe(80);
  expect(bottom('b')).toBe(80);
  root.dispose();
});
