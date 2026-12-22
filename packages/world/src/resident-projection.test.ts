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
  const content = { maxStackFor: () => 1, hasTag: (kind: string, tag: string) => (tags[kind] ?? []).includes(tag) };
  const tags: Record<string, readonly string[]> = {
    helm: ['gear.head'], pendant: ['gear.neck'], watch: ['gear.ring', 'utility.time'], sword: ['gear.hand', 'item.weapon'], pack: ['gear.back', 'container.backpack'],
    kite_shield: ['gear.off_hand', 'item.shield'], lantern: ['gear.off_hand'], quiver_hunter: ['gear.off_hand', 'item.quiver'], gloves: ['gear.hands'], boots: ['gear.feet'], shirt: ['gear.body'], cape: ['gear.cloak'],
  };
  const all = [item('pendant'), item('helm'), item('watch'), item('sword'), item('pack'), item('kite_shield'), item('gloves', 0), item('boots'), item('boots'), item('shirt'), item('cape')];
  // Gloves: none left. Boots in the leg slot do not belong there. The pendant, the watch, the weapon and the pack are private.
  expect(visibleGear({ slots: all }, content)).toBe('helm,kite_shield,boots,shirt,cape');
  expect(visibleGear({ slots: all.map((slot, index) => index === 5 ? item('lantern') : slot) }, content)).toBe('helm,boots,shirt,cape');
  expect(visibleGear(undefined, content)).toBe('');
  expect(visibleGear({ slots: [] }, content)).toBe('');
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
