import { questOwnNpcId } from '../content/quest-shown.js';

/**
 * One small example for each kind of step beyond counting. They are samples: no quest of the game is told here, and
 * none of them is in the live content.
 */
const base = { kind: 'quest', schemaVersion: 1, giver: 'npc:marlow' }, over = [{ id: 'over', outcome: 'success', reward: { bronze: 5, experience: [], items: [] } }];
const thing = (id: string, name: string, tileX: number, item: string) => ({ id, kind: 'thing', name, line: `Look at the ${id}`, spaceId: 0, tileX, tileY: 12, look: { item: `item:${item}` } });

/** Mend a thing in three presses; two of them use something up, and it looks different after each. */
export const mendCart = {
  ...base, id: 'quest:sample_mend', title: 'Sample: Mend It', summary: 'Sample: mend the cart.', start: 'mend', endings: over,
  stages: [{
    id: 'mend', shows: [thing('cart', 'A sample cart', 10, 'stone')],
    goals: [{ id: 'cart', kind: 'work', label: 'Mend the cart', thing: 'own:cart', steps: [
      { does: 'Clear the cart' }, { does: 'Nail on boards', takes: [{ item: 'item:wood', count: 2 }], look: { item: 'item:wood' } }, { does: 'Fit a wheel', takes: [{ item: 'item:wood', count: 1 }, { item: 'item:stone', count: 1 }] },
    ] }],
    lines: [{ id: 'mended', to: 'over', trigger: { kind: 'done' } }],
  }],
};
export const sampleCart = questOwnNpcId('sample_mend', 'cart');

/** A store that everybody fills. Whoever comes when it is full has only to say so. */
export const fillStore = {
  ...base, id: 'quest:sample_store', title: 'Sample: Fill the Store', summary: 'Sample: bring wood to the camp.', start: 'fill', endings: over,
  stages: [{
    id: 'fill', goals: [{ id: 'wood', kind: 'give', label: 'Bring wood to the camp', npcs: ['npc:marlow'], item: 'item:wood', count: 10, store: 'sample_camp' }],
    lines: [{ id: 'filled', to: 'over', trigger: { kind: 'done' } }],
  }],
};

/** Drive animals off a field. They are not hurt. */
export const driveOff = {
  ...base, id: 'quest:sample_drive', title: 'Sample: Drive Them Off', summary: 'Sample: get the horses off the field.', start: 'drive', endings: over,
  stages: [{
    id: 'drive', goals: [{ id: 'horses', kind: 'statistic', label: 'Drive off horses at the field', statisticKind: 'creatures_driven_off', subjectKind: 'horse', count: 2, place: 'place:bob_farm' }],
    lines: [{ id: 'gone', to: 'over', trigger: { kind: 'done' } }],
  }],
};

/** Take a thing out of a guarded place. Whoever is noticed there has to come back later. */
export const takeUnseen = {
  ...base, id: 'quest:sample_unseen', title: 'Sample: Unseen', summary: 'Sample: take the box and be seen by nobody.', start: 'take', endings: over,
  stages: [
    {
      id: 'take', shows: [thing('box', 'A sample box', 10, 'wood')], goals: [{ id: 'box', kind: 'work', label: 'Take the box', thing: 'own:box', steps: [{ does: 'Open the box' }, { does: 'Take what is in it' }] }],
      lines: [{ id: 'seen', to: 'wait', trigger: { kind: 'event', counter: { statisticKind: 'times_noticed', subjectKind: '' }, count: 1, place: 'place:bob_farm' } }, { id: 'taken', to: 'over', trigger: { kind: 'done' } }],
    },
    { id: 'wait', title: 'Sample: let them calm down', goals: [], lines: [{ id: 'again', to: 'take', trigger: { kind: 'when' }, conditions: [{ not: { inPlace: 'place:bob_farm' } }] }] },
  ],
};

/** Hold a place for a time. Whoever leaves begins anew. */
export const holdPlace = {
  ...base, id: 'quest:sample_hold', title: 'Sample: Hold It', summary: 'Sample: stay at the field.', start: 'come', endings: over,
  stages: [
    { id: 'come', title: 'Sample: come', goals: [{ id: 'field', kind: 'location', label: 'Go to the field', place: 'place:bob_farm' }], lines: [{ id: 'came', to: 'hold', trigger: { kind: 'done' } }] },
    {
      id: 'hold', title: 'Sample: hold', goals: [{ id: 'time', kind: 'stay', label: 'Hold the field', place: 'place:bob_farm', seconds: 3 }],
      lines: [{ id: 'held', to: 'over', trigger: { kind: 'done' } }, { id: 'left', to: 'come', trigger: { kind: 'when' }, conditions: [{ not: { inPlace: 'place:bob_farm' } }] }],
    },
  ],
};

const carter = { id: 'carter', kind: 'person', name: 'Sample Carter', facing: 'down', spaceId: 0, tileX: 11, tileY: 12, greeting: 'Sample: good day.', outfit: { looks: { hairKind: 'short', shirtKind: 'farmer_green', pantsKind: 'farmer_blue', shoesKind: 'red', hairColour: 'brown', skin: 'light', eyes: 'brown', beard: 'none' } } };
/** Somebody walks along to a place. When the player falls on the way, they are back where they stood. */
export const leadAlong = {
  ...base, id: 'quest:sample_lead', title: 'Sample: Lead Them', summary: 'Sample: bring the carter to the field.', start: 'ask', endings: over,
  stages: [
    { id: 'ask', title: 'Sample: ask', shows: [carter], goals: [{ id: 'carter', kind: 'talk', label: 'Speak with the carter', npcs: ['own:carter'], count: 1 }], lines: [{ id: 'asked', to: 'lead', trigger: { kind: 'done' } }] },
    {
      id: 'lead', title: 'Sample: lead', shows: [{ ...carter, follows: true }], goals: [{ id: 'field', kind: 'location', label: 'Bring the carter to the field', place: 'place:bob_farm' }],
      lines: [{ id: 'fell', to: 'ask', trigger: { kind: 'event', counter: { statisticKind: 'times_knocked_out', subjectKind: '' }, count: 1 } }, { id: 'brought', to: 'over', trigger: { kind: 'done' } }],
    },
  ],
};
export const sampleCarter = questOwnNpcId('sample_lead', 'carter');

/** Two sides that do not get on: one asks for wood, and the other hears of it. Only friends of the first are asked. */
export const twoSides = {
  ...base, id: 'quest:sample_sides', title: 'Sample: Two Sides', summary: 'Sample: help one side.', start: 'help', endings: [{ ...over[0], effects: [{ kind: 'changeStanding', with: 'side:a', amount: 20 }, { kind: 'changeStanding', with: 'side:b', amount: -20 }] }],
  offerWhen: [{ standing: { with: 'side:a', atLeast: 0 } }, { not: { standing: { with: 'side:b', atLeast: 10 } } }],
  stages: [{ id: 'help', goals: [{ id: 'wood', kind: 'give', label: 'Bring wood', npcs: ['npc:marlow'], item: 'item:wood', count: 1 }], lines: [{ id: 'helped', to: 'over', trigger: { kind: 'done' } }] }],
};
export const STEP_SAMPLES = { mendCart, fillStore, driveOff, takeUnseen, holdPlace, leadAlong, twoSides };
