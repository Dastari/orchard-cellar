import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas, GifEncoder } from '@napi-rs/canvas';
import { it, expect } from 'vitest';
import {
  residentStore,
  handVisuals,
  paintResident,
  residentFrame,
  residentPortrait,
  residents,
  type Sheet,
  type Dress,
  type Motion,
} from './resident-kit.js';

const assets = new URL('../../assets/', import.meta.url);
const cache = new Map<string, Sheet>();
function read(id: string) {
  const path = (id.startsWith('icon_') ? 'ui/' : 'characters/') + id + '.sprite.json';
  if (!cache.has(id)) cache.set(id, JSON.parse(readFileSync(new URL(path, assets), 'utf8')));
  return cache.get(id);
}
const plate = {
  outfit: 'travel',
  head: 'item:helm',
  body: 'item:tunic',
  legs: 'item:pants',
  feet: 'item:boots',
} as const;
const work = { outfit: 'work' } as const;
const hat = { ...work, head: 'straw' } as const;
const directions = ['down', 'right', 'up', 'left'] as const;
const counts = { idle: 6, walk: 6, hold_idle: 1, hold_walk: 5, swing_axe: 6, swing_sword: 4, ranged_weapon: 6 };
const motions = Object.keys(counts) as Motion[];
it('covers the complete native timelines, including occluded hands and recovery', () => {
  const items = JSON.parse(readFileSync(new URL('content/items.json', assets), 'utf8'));
  for (const person of residents)
    for (const dress of [work, hat, plate, { outfit: 'travel' }, { outfit: 'sleep' }] as const)
      for (const motion of motions)
        for (const facing of directions) {
          const poses = new Set<string>();
          for (let i = 0; i < counts[motion]; i++) {
            const frame = residentFrame(read, person, dress, motion, facing, i)!;
            expect(frame?.fallback, [person.id, motion, facing, i].join(' ')).toBe(false);
            expect(frame.frameCount).toBe(counts[motion]);
            expect(frame.pixels.size).toBeGreaterThan(100);
            poses.add(JSON.stringify([...frame.pixels].sort()));
            for (const id of frame.items)
              expect(items.find((item: { id: string }) => item.id === id)?.icon.asset).toBeTruthy();
            if (facing === 'left') {
              const right = residentFrame(read, person, dress, motion, 'right', i)!;
              expect([...right.pixels].every(([k, v]) => frame.pixels.get(k ^ 63) === v)).toBe(true);
              expect(frame.origin[0]).toBe(63 - right.origin[0]);
              if (right.tip) expect(frame.tip?.[0]).toBe(63 - right.tip[0]);
            }
          }
          if (motion !== 'hold_idle') expect(poses.size).toBeGreaterThan(1);
        }
});
it('persists choices per individual and rejects mismatched or damaged records', () => {
  const records = new Map<string, string>();
  const store = residentStore({
    getItem: (k) => records.get(k) ?? null,
    setItem: (k, v) => {
      records.set(k, v);
    },
  });
  const [mara, player] = [residents[0]!, residents[1]!];
  store.save({ ...player, beard: 'moustache' });
  expect(store.load(player).beard).toBe('moustache');
  expect(store.load(mara)).toEqual(mara);
  for (const malformed of ['{', JSON.stringify(mara), JSON.stringify({ ...player, wardrobe: {} })]) {
    records.set([...records.keys()][0]!, malformed);
    expect(store.load(player)).toEqual(player);
  }
});
it('keeps individual features through save/load, outfits and helmet coverage', () => {
  for (const person of residents) {
    const saved = JSON.stringify(person);
    const portrait = (dress: Dress) => residentPortrait(read, JSON.parse(saved), dress)!.pixels;
    const face = (dress: Dress) => [...portrait(dress)].filter(([k]) => k < 32 * 64);
    expect(face(work)).toEqual(face({ outfit: 'travel' }));
    expect(face(work)).not.toEqual(face(hat));
    expect(portrait(plate)).toEqual(
      residentPortrait(read, { ...person, hair: 'bald', beard: 'none' }, plate)!.pixels,
    );
    expect(JSON.stringify(person)).toBe(saved);
  }
});
it('binds equipment to inventory and preserves visible weapons between swings', () => {
  const items = JSON.parse(readFileSync(new URL('content/items.json', assets), 'utf8'));
  for (const hand of Object.keys(handVisuals) as (keyof typeof handVisuals)[]) {
    expect(items.find((item: { id: string }) => item.id === hand).icon.asset).toBe(handVisuals[hand].icon);
    for (const facing of directions) {
      const plain = residentFrame(read, residents[0]!, work, 'walk', facing, 0)!;
      const equipped = residentFrame(read, residents[0]!, { ...work, hand }, 'walk', facing, 0)!;
      expect(equipped.items).toContain(hand);
      expect(equipped.pixels).not.toEqual(plain.pixels);
    }
  }
});
it('falls back atomically and reports absent idle', () => {
  const p = residents[0]!;
  const frame = residentFrame(
    (id) => (id === 'action_cf_hands' ? undefined : read(id)),
    p,
    work,
    'swing_axe',
    'left',
    3,
  );
  expect(frame).toMatchObject({ fallback: true, pose: 'idle_right', index: 0, facing: 'left', items: [] });
  expect(residentFrame(read, p, work, 'walk', 'up', 6)?.fallback).toBe(true);
  expect(residentFrame(() => undefined, p, work, 'walk', 'up', 0)).toBeUndefined();
});

// RESIDENT_GIF=/tmp/kit.gif vitest run packages/ui/src/resident-kit.test.ts --maxWorkers=1
if (process.env.RESIDENT_GIF)
  it('writes native review loop and phase strips', () => {
    const canvas = createCanvas(512, 256);
    const strip = createCanvas(512, 256 * 6);
    const ctx = canvas.getContext('2d');
    const encoder = new GifEncoder(512, 256, { repeat: 0 });
    const columns: [Motion, Dress][] = [
      ['idle', work],
      ['walk', { outfit: 'travel', hand: 'item:iron_axe' }],
      ['hold_walk', work],
      ['swing_axe', hat],
      ['swing_sword', plate],
      ['walk', { ...plate, hand: 'item:sword' }],
      ['hold_walk', plate],
      ['swing_sword', { outfit: 'travel' }],
    ];
    for (let tick = 0; tick < 60; tick++) {
      ctx.fillStyle = '#a1b797';
      ctx.fillRect(0, 0, 512, 256);
      columns.forEach(([motion, dress], col) =>
        directions.forEach((dir, row) => {
          const person = residents[tick < 30 ? 0 : 1]!;
          const frame = residentFrame(read, person, dress, motion, dir, (tick % 30) % counts[motion])!;
          paintResident(ctx, frame, col * 64 + 32, row * 64 + 47);
        }),
      );
      if (tick % 30 < 6) strip.getContext('2d').drawImage(canvas, 0, (tick % 30) * 256);
      if (tick === 5 || tick === 35)
        writeFileSync(process.env.RESIDENT_GIF! + tick + '.png', strip.toBuffer('image/png'));
      const rgba = ctx.getImageData(0, 0, 512, 256).data;
      encoder.addFrame(new Uint8Array(rgba.buffer), 512, 256, { delay: 120 });
    }
    writeFileSync(process.env.RESIDENT_GIF!, encoder.finish());
  });
