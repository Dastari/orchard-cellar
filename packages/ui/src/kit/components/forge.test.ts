import { describe, expect, it } from 'vitest';
import { NO_BLOWS } from '@orchard/sim/smithing';
import { forgeAdvice, swingFrame, type UiForgeModel } from './forge.js';

const model = (changes: Partial<UiForgeModel>): UiForgeModel => ({
  id: 'forge', title: 'Anvil', name: 'Dirk', line: '', output: { itemKind: 'dirk', quantity: 1 }, heat: 'dark', pumps: 0, heats: 0, needed: { ...NO_BLOWS, draw: 2 }, done: NO_BLOWS,
  noFuel: false, hearth: true, trough: true, experience: 10, cleanExperience: 15, ...changes,
});
describe('the forging view', () => {
  it('says what to do now', () => {
    const says = (changes: Partial<UiForgeModel>) => forgeAdvice(model(changes)).text, done = { ...NO_BLOWS, draw: 2 };
    expect(says({})).toBe('Pump until it is bright');
    expect(says({ noFuel: true })).toBe('No coal, wood or planks');
    expect(says({ hearth: false })).toBe('The hearth is too far');
    expect(says({ heat: 'bright' })).toBe('Each blow counts twice');
    expect(says({ heat: 'red' })).toBe('Each blow counts once');
    expect(says({ heat: 'red', done })).toBe('Shaped. Quench it');
    expect(says({ heat: 'red', done, trough: false })).toBe('Shaped. Let it cool');
    expect(says({ done })).toBe('Cooled. Take it off');
  });
  it('lets the hammer land on its fourth picture and rest before the next blow', () => {
    expect([0, 200, 360, 500, 800].map(swingFrame)).toEqual([0, 1, 3, 4, 5]);
    expect(swingFrame(900)).toBeNull(); expect(swingFrame(-1)).toBeNull();
  });
});
