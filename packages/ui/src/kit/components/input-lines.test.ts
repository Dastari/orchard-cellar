import { describe, expect, it } from 'vitest';
import { pixelTextAdvance } from '../../pixel-ui.js';
import { uiEditLines } from './input.js';

const BOB = 'Morning! Or afternoon. Jane says I lose track when the watering starts. What can I do for you?';
const wide = (text: string) => pixelTextAdvance(text);
describe('the lines of a text area', () => {
  it('breaks between words (BUG-157)', () => {
    const words = new Set(BOB.split(' '));
    for (let width = wide('afternoon.') + 2; width < 400; width += 7) for (const { text } of uiEditLines(BOB, width, true)) {
      expect(wide(text.trimEnd())).toBeLessThanOrEqual(width); for (const word of text.trim().split(' ')) expect(words.has(word), `${word} at ${width}`).toBe(true);
    }
  });
  it('cuts only a word that is longer than the line', () => {
    const width = wide('watermelon'), lines = uiEditLines(`a ${'watermelon'.repeat(3)} b`, width, true).map(({ text }) => text); expect(lines[0]).toBe('a '); expect(lines.length).toBeGreaterThan(3); expect(lines.join('')).toBe(`a ${'watermelon'.repeat(3)} b`);
  });
  it('knows where every line starts, over empty lines, spaces and letters of two units', () => {
    const value = `Two 😀😀 apples   and\n\n${BOB}\n  end `; for (const width of [1, 30, 60, 140, 1000]) { const lines = uiEditLines(value, width, true);
      expect(lines[0]!.start).toBe(0); for (const { text, start } of lines) expect(value.slice(start, start + text.length)).toBe(text);
      // Nothing is lost between two lines but the end of a paragraph.
      lines.slice(1).forEach(({ start }, index) => { const before = lines[index]!, end = before.start + before.text.length; expect(['', '\n']).toContain(value.slice(end, start)); }); }
  });
  it('leaves a field of one line alone', () => { expect(uiEditLines(BOB, 10, false)).toEqual([{ text: BOB, start: 0 }]); expect(uiEditLines('', 10, true)).toEqual([{ text: '', start: 0 }]); });
});
