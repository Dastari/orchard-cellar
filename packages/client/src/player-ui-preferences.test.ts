import { describe, expect, it } from 'vitest';
import { nextOverheadMode } from '@orchard/ui';
import { readPlayerOverhead, writePlayerOverhead } from './player-ui-preferences.js';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe('what a player wants to see over heads', () => {
  it('starts with bars, survives a fresh tab and keeps each player independent', () => {
    const persistent = storage();
    expect(readPlayerOverhead('alice', persistent)).toBe('bars');
    writePlayerOverhead('alice', 'off', persistent);
    expect(readPlayerOverhead('alice', persistent)).toBe('off');
    expect(readPlayerOverhead('bob', persistent)).toBe('bars');
  });

  it('answers an unknown stored word and a blocked storage with bars', () => {
    const persistent = storage();
    persistent.setItem('orchard.ui.player.alice.overhead', 'true');
    expect(readPlayerOverhead('alice', persistent)).toBe('bars');
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(() => writePlayerOverhead('alice', 'names', blocked)).not.toThrow();
    expect(readPlayerOverhead('alice', blocked)).toBe('bars');
  });

  it('goes round with one key', () => {
    expect([nextOverheadMode('bars'), nextOverheadMode('names'), nextOverheadMode('off')]).toEqual(['names', 'off', 'bars']);
  });
});
