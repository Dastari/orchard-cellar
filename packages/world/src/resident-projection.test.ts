import { expect, it } from 'vitest';
import { newRoutine, residentCue } from './residents.js';
import { publicPlayerDialogueCue, publicResidentCue, visibleGear } from './resident-projection.js';
import { residentDialogueCue } from './resident-social.js';

it('projects gestures and broad mood only, even during a private activity', () => {
  const state = newRoutine(1n);
  state.person.current = {
    offer: { id: 'private', activity: 'meal', durationTicks: 20 },
    endTick: 20,
  };
  expect(publicResidentCue(residentCue(state))).toEqual({
    residentAction: 'meal',
    residentMood: 'bright',
  });
  state.person.current.offer.activity = 'toilet';
  state.person.mood = 10;
  expect(publicResidentCue(residentCue(state))).toEqual({
    residentAction: '',
    residentMood: 'low',
  });
});

it('only includes worn, slot-matched visible kinds in equipment order', () => {
  const item = (itemKind: string, quantity = 1) => ({
    itemKind,
    quantity,
    durability: 123,
  });
  expect(
    visibleGear({
      slots: [
        item('private'),
        item('hearth_common_head'),
        null,
        item('iron_sword'),
        null,
        null,
        item('hearth_epic_hands', 0),
        item('hearth_common_feet'),
        item('hearth_rare_feet'),
        item('hearth_legendary_body'),
      ],
    }),
  ).toBe('hearth_common_head,hearth_rare_feet,hearth_legendary_body');
  expect(visibleGear()).toBe('');
});

it('projects public social visits while keeping private activities and diagnostics out of public cues', () => {
  const state = newRoutine(7n);
  state.person.current = {
    offer: { id: 'visit', activity: 'visit', durationTicks: 60 },
    endTick: 60,
  };
  expect(publicResidentCue(residentCue(state))).toEqual({
    residentAction: 'visit',
    residentMood: 'bright',
  });

  state.person.current.offer.activity = 'care';
  expect(publicResidentCue(residentCue(state))).toEqual({
    residentAction: '',
    residentMood: 'bright',
  });

  const fullCue = residentDialogueCue(state, { playerId: 'player-1' });
  const projected = publicPlayerDialogueCue(fullCue);
  expect(Object.keys(projected).sort()).toEqual([
    'availability',
    'greeting',
    'memoryCue',
    'remark',
    'tone',
  ]);
  expect(projected.availability).toBe('busy');
  expect(projected.memoryCue).toBeNull();
  expect(projected.greeting + ' ' + projected.remark).not.toMatch(/care|toilet|wash/i);
});
