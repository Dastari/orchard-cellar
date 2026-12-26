import { expect, it } from 'vitest';
import { buildGuidance, buildModePrompt, withWallHint, worldActionPrompt } from './world-action-prompt.js';

it.each(['[F] Eat Apple', '[F] Place Torch', '[F] Till soil', '[F] Repair tool'])('keeps picking available beside %s', hint => {
  expect(worldActionPrompt('[E] Pick apple', hint)).toBe(`[E] Pick apple  ${hint}`);
});
it('uses the selected E target instead of an unrelated farming hint', () => {
  expect(worldActionPrompt('[E] Pick apple', '[E] Harvest Carrot')).toBe('[E] Pick apple');
});
it('leaves out why the tool can do nothing here while E can do something', () => {
  expect(worldActionPrompt('[E] Milk the cow', 'Till soil before watering')).toBe('[E] Milk the cow');
  expect(worldActionPrompt(null, 'Till soil before watering')).toBe('Till soil before watering');
});
it('shows only the winning F action when a nearby object also advertises F', () => {
  expect(worldActionPrompt('[E] Open chest  [F] Pick up', '[F] Eat Apple')).toBe('[E] Open chest  [F] Eat Apple');
});
it('retains tree status and handles absent or identical hints', () => {
  expect(worldActionPrompt('Fruit ripening - 1:01', '[F] Eat Apple')).toBe('Fruit ripening - 1:01  [F] Eat Apple');
  expect(worldActionPrompt(null, '[F] Eat Apple')).toBe('[F] Eat Apple');
  expect(worldActionPrompt('[E] Pick apple', null)).toBe('[E] Pick apple');
  expect(worldActionPrompt('[E] Pick apple', '[E] Pick apple')).toBe('[E] Pick apple');
  expect(worldActionPrompt(null, null)).toBeNull();
});
it('preserves a contextual secondary action without duplicating E', () => {
  expect(worldActionPrompt('[E] Open chest', '[E] Open chest  [F] Break with axe')).toBe('[E] Open chest  [F] Break with axe');
});

it('does not repeat a tree status when the contextual prompt already includes it', () => {
  expect(worldActionPrompt('Fruit ripening - 1:01', 'Fruit ripening - 1:01  [F] Equip torch'))
    .toBe('Fruit ripening - 1:01  [F] Equip torch');
});

it('names the hammer and taps for building and furnishing while retaining nearby actions', () => {
  expect(buildModePrompt(true, false, null)).toBe('Tap hammer to exit  Tap to build  [F] Carry / place');
  expect(buildModePrompt(true, false, '[E] Open chest')).toBe('Tap hammer to exit  [E] Open chest');
  expect(buildModePrompt(true, true, '[E] Sit')).toBe('Tap hammer to exit  Tap to place / pick up / move');
  for (const hint of Object.values(buildGuidance(true))) {
    expect(hint).toMatch(/\btap\b/i);
    expect(hint).not.toMatch(/click|\[B\]/i);
  }
});

it('keeps desktop keyboard and mouse build instructions', () => {
  expect(buildModePrompt(false, false, null)).toBe('[B] Exit build mode  [Click] Build  [F] Carry / place');
  expect(buildModePrompt(false, false, '[E] Open chest')).toBe('[B] Exit build mode  [E] Open chest');
  expect(buildModePrompt(false, true, null)).toBe('[B] Exit furnishing  [Click] Place / pick up / move');
});
it('keeps a second line under all the keys', () => {
  expect(worldActionPrompt('[E] Open the crate\nOnly you see this', '[E] Open the crate\nOnly you see this  [F] Equip Torch')).toBe('[E] Open the crate  [F] Equip Torch\nOnly you see this');
  expect(worldActionPrompt('[E] Open the crate\nOnly you see this', '[E] Open the crate\nOnly you see this')).toBe('[E] Open the crate\nOnly you see this');
});

it('says how far the strength carries beside whatever lies within reach', () => {
  const hint = 'Push on to climb, 2 steps high. You would tire after 1';
  expect(withWallHint('[E] Take the rope back', hint)).toBe(`[E] Take the rope back\n${hint}`);
  expect([withWallHint(null, hint), withWallHint('[E] Pick apple', null), withWallHint(null, null)]).toEqual([hint, '[E] Pick apple', null]);
});
