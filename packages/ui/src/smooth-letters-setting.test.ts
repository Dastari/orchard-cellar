import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  changeSmoothLetters, DEFAULT_SMOOTH_LETTERS, onSmoothLetters, readSmoothLetters, SMOOTH_LETTERS_KEY, SMOOTH_LETTERS_MODES,
} from './smooth-letters-setting.js';

afterEach(() => { changeSmoothLetters(DEFAULT_SMOOTH_LETTERS); });

describe('Smooth letters setting', () => {
  it('starts on Full, persists Off / Light / Full on the device, and ignores broken or invalid storage', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
    expect(readSmoothLetters(storage)).toBe('full');
    for (const mode of SMOOTH_LETTERS_MODES) {
      changeSmoothLetters(mode, storage);
      expect(kept.get(SMOOTH_LETTERS_KEY)).toBe(mode);
      expect(readSmoothLetters(storage)).toBe(mode);
      expect(readSmoothLetters()).toBe(mode);
    }
    for (const bad of ['', ' ', 'none', 'medium', 'true', '123', '{}']) {
      kept.set(SMOOTH_LETTERS_KEY, bad);
      expect(readSmoothLetters(storage), bad).toBe('full');
    }
    const denied = { getItem: (): string => { throw new Error('denied'); }, setItem: (): void => { throw new Error('denied'); } };
    expect(readSmoothLetters(denied)).toBe('full');
    changeSmoothLetters('light', denied);
    expect(readSmoothLetters()).toBe('light');
  });

  it('notifies subscribers once per change and stops after unsubscribe', () => {
    const told = vi.fn();
    const stop = onSmoothLetters(told);
    changeSmoothLetters('light');
    changeSmoothLetters('light');
    expect(told).toHaveBeenCalledOnce();
    changeSmoothLetters('off');
    expect(told).toHaveBeenCalledTimes(2);
    stop();
    changeSmoothLetters('full');
    expect(told).toHaveBeenCalledTimes(2);
  });
});
