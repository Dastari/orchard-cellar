import { createCanvas } from '@napi-rs/canvas';
import { beforeAll, describe, expect, it } from 'vitest';
import { UiRoot } from '../runtime/root.js';
import { uiTestArt, useUiTestDetailArt } from '../lab/testing/art.js';
import type { UiKitArt } from './index.js';
import { uiWorldSpeech, uiWorldSpeechTone } from './world-speech.js';

describe('world speech', () => {
  it('uses distinct semantic tones for public, shouted and private speech', () => {
    expect(['say', 'shout', 'tell', 'guild', 'thought', 'reserved', 'other'].map(kind => uiWorldSpeechTone(kind as Parameters<typeof uiWorldSpeechTone>[0])))
      .toEqual(['neutral', 'danger', 'info', 'success', 'muted', 'warning', 'primary']);
  });
  it.each(['up', 'down', 'left', 'right'] as const)('keeps a %s edge bubble and its words inside the viewport', direction => {
    const root = new UiRoot({ scale: 1 }); root.resize(240, 200);
    root.mount(uiWorldSpeech({ messages: [{ id: 'edge', x: direction === 'right' ? 232 : 8, y: direction === 'down' ? 192 : 8,
      direction, kind: 'shout', text: 'There are apples by the old cellar.' }] })); root.arrange();
    const bubble = root.entries().find(entry => entry.element.kind === 'speech-bubble')!.element;
    expect(bubble.rect).toEqual(bubble.clip);
    const text = bubble.children[0]!; expect(text.label).toBe('There are apples by the old cellar.'); expect(text.rect).toEqual(text.clip); root.dispose();
  });
  it('retains moving messages, removes expired messages and changes channel art with content', () => {
    const root = new UiRoot({ scale: 1 }); root.resize(320, 240);
    const message = { id: 'private', x: 160, y: 120, kind: 'tell' as const, text: 'Meet me there.' };
    const node = root.mount(uiWorldSpeech({ messages: [message] })); root.arrange(); const bubble = node.children[0]!;
    node.setProps({ messages: [{ ...message, x: 170 }] }); root.arrange(); expect(node.children[0]).toBe(bubble);
    node.setProps({ messages: [{ ...message, kind: 'thought' }] }); root.arrange(); expect(bubble.disposed).toBe(true);
    expect(node.children[0]!.props['tone']).toBe('muted');
    node.setProps({ messages: [] }); root.arrange(); expect(node.children).toHaveLength(0); root.dispose();
  });
  it('carries the words of a gliding bubble along with its frame', () => {
    const root = new UiRoot({ scale: 1 }); root.resize(320, 240);
    const node = root.mount(uiWorldSpeech({ messages: [{ id: 'a', x: 160.25, y: 120.5, kind: 'say', text: 'Hello.' }] })); root.arrange();
    const bubble = node.children[0]!;
    expect(bubble.rect.x + bubble.glide!.x + bubble.rect.width / 2).toBeCloseTo(160.25, 9);
    expect(bubble.rect.y + bubble.glide!.y + bubble.rect.height).toBeCloseTo(121.5, 9);
    expect(Number.isInteger(bubble.rect.x) && Number.isInteger(bubble.rect.y)).toBe(true);
    expect(bubble.children[0]!.glide).toBeNull(); root.dispose();
  });
});

describe('the drawing of a speech bubble', () => {
  const SCALE = 2, kinds = ['say', 'shout', 'tell', 'guild', 'thought', 'reserved', 'other'] as const;
  let art: UiKitArt;
  beforeAll(async () => { art = await uiTestArt(); await useUiTestDetailArt(); });
  /** Draws until the detail art is there, and gives the colours of a column of the bubble from top to bottom. */
  async function drawn(kind: typeof kinds[number], direction: 'up' | 'down' | 'left' | 'right') {
    const canvas = createCanvas(200 * SCALE, 80 * SCALE), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    const root = new UiRoot({ scale: 1, art }); root.resize(200, 80);
    // A bubble is an odd number of pixels wide and high, so on these half pixels it does not glide.
    const at = { up: [100.5, 10], down: [100.5, 60], left: [10, 40.5], right: [190, 40.5] }[direction];
    const { rect } = root.mount(uiWorldSpeech({ messages: [{ id: 'a', x: at[0]!, y: at[1]!, kind, direction, text: 'The ferry leaves soon.' }] })) && (root.arrange(), root.entries().find(entry => entry.element.kind === 'speech-bubble')!.element);
    for (let pass = 0; pass < 3; pass += 1) {
      context.setTransform(SCALE, 0, 0, SCALE, 0, 0); context.clearRect(0, 0, 200, 80);
      root.invalidate(); root.draw(context, 0, false, { scale: SCALE, x: 0, y: 0 }); await new Promise(resolve => setTimeout(resolve, 20));
    }
    root.dispose();
    return { rect, column: (x: number, from: number, to: number) => {
      const { data } = context.getImageData(x, from, 1, to - from);
      return Array.from({ length: to - from }, (_, y) => [...data.slice(y * 4, y * 4 + 4)].join());
    } };
  }
  it.each(kinds)('runs the lower edge of a %s bubble straight up to its tail on both sides', async kind => {
    const { rect, column } = await drawn(kind, 'down'), left = rect.x * SCALE, right = (rect.x + rect.width) * SCALE, bottom = (rect.y + rect.height) * SCALE;
    const edge = (x: number) => column(x, bottom - 10 * SCALE, bottom), plain = edge(left + 4 * SCALE), middle = (left + right) / 2;
    for (let x = left + 4 * SCALE; x < right - 4 * SCALE; x += 1) if (Math.abs(x + .5 - middle) > 5.5 * SCALE) expect(edge(x), `column ${x - left}`).toEqual(plain);
    for (let step = 0; step < 5 * SCALE; step += 1) expect(edge(middle - 1 - step), `beside the tip, ${step}`).toEqual(edge(middle + step));
  });
  it.each(['up', 'left', 'right'] as const)('keeps the thick edge below and opens the frame where the tail points %s', async direction => {
    const { rect, column } = await drawn('say', direction), below = await drawn('say', 'down');
    const bottom = (rect.y + rect.height) * SCALE, x = (rect.x + (direction === 'left' ? 9 : 4)) * SCALE;
    expect(column(x, bottom - 5 * SCALE, bottom)).toEqual(below.column((below.rect.x + 4) * SCALE, (below.rect.y + below.rect.height - 10) * SCALE, (below.rect.y + below.rect.height - 5) * SCALE));
    if (direction === 'up') expect(new Set(column((rect.x + rect.width / 2) * SCALE, rect.y * SCALE + 4, (rect.y + 10) * SCALE)).size).toBe(1);
  });
});
