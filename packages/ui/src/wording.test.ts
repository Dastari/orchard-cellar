import { describe, expect, it } from 'vitest';
import { sentenceCase } from './wording.js';

describe('sentenceCase', () => {
  it('turns codes and all-capitals text into a sentence', () => {
    expect(sentenceCase('not_enough_space')).toBe('Not enough space');
    expect(sentenceCase('RAW CROPS (4+ OF ONE KIND)')).toBe('Raw crops (4+ of one kind)');
    expect(sentenceCase('')).toBe('');
  });

  it('keeps short forms in capitals', () => {
    expect(sentenceCase('COMBAT XP')).toBe('Combat XP');
    expect(sentenceCase('experimental_webgl_active')).toBe('Experimental WebGL active');
  });

  it('shows authored mixed case as written', () => {
    expect(sentenceCase("Wren's Farm")).toBe("Wren's Farm");
    expect(sentenceCase('SenderError: tool_broken')).toBe('SenderError: tool broken');
  });

  it('puts proper names back as the content writes them', () => {
    expect(sentenceCase('EAT CELLAR SUPPER', ['Cellar Supper'])).toBe('Eat Cellar Supper');
    expect(sentenceCase('FARMER JANE — BELOVED WIFE', ['Farmer Jane'])).toBe('Farmer Jane — beloved wife');
    expect(sentenceCase('LEARN PLAN', ['Timber Chest Plan'])).toBe('Learn plan');
  });
});
