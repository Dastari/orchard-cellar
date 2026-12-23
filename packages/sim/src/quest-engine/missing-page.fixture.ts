import type { QuestGraph } from './model.js';

/** The fifth quest of the mages as the wiki has it on paper: a choice, a clock, a second try and two endings. */
const silent = (value: string) => ({ kind: 'remember', key: 'mages.missing_page', value }) as const;
const reward = { bronze: 1200n, experience: [], items: [{ itemKind: 'attuned_crystal', count: 2 }] } as const;
const talk = (id: string, npcId: bigint) => ({ id, kind: 'talk', label: `Ask ${id}`, npcIds: [npcId], count: 1 }) as const;
const did = (id: string, actionKind: string, count = 1) => ({ id, kind: 'action', label: id, actionKind, count }) as const;
export const missingPage: QuestGraph = {
  id: 'mages_missing_page', title: 'The Missing Page', summary: 'A page is gone from the locked shelf.', giverNpcId: 70n, start: 'ask',
  stages: [
    { id: 'ask', title: 'Ask around', goals: [talk('hob', 71n), talk('maelis', 72n), talk('iona', 73n)], lines: [{ id: 'asked', to: 'wait', trigger: { kind: 'done' } }] },
    { id: 'wait', title: 'Wait in the library', goals: [{ id: 'reading_room', kind: 'location', label: 'Be in the reading room', spaceId: 9, x: 0, y: 0, radiusFixed: 512 }, { id: 'night', kind: 'condition', label: 'Between 22:00 and 4:00', when: { timeOfDay: { fromMinute: 1320, toMinute: 240 } } }], lines: [{ id: 'tamsin_comes', to: 'tamsin', trigger: { kind: 'done' } }] },
    { id: 'tamsin', title: 'Tamsin has the page', goals: [], lines: [{ id: 'told', to: 'marks', trigger: { kind: 'choice', choiceId: 'tell' }, effects: [silent('told')] }, { id: 'silent', to: 'hold', trigger: { kind: 'choice', choiceId: 'keep_silent' }, effects: [silent('silent')] }] },
    { id: 'marks', title: 'Tamsin has fled', goals: [did('marks', 'mages_mark_found', 3)], lines: [{ id: 'marks_found', to: 'close', trigger: { kind: 'done' } }] },
    { id: 'close', title: 'Close the circle', clockTicks: 3600, goals: [did('circle', 'mages_circle_closed')], lines: [{ id: 'closed', to: 'seal', trigger: { kind: 'done' } }, { id: 'too_late', to: 'breaks', trigger: { kind: 'timeout' } }] },
    { id: 'hold', title: 'Hold the circle', clockTicks: 6000, goals: [did('hold', 'mages_circle_held'), { ...did('unseen', 'mages_unseen'), optional: true }], lines: [{ id: 'held', to: 'open_page', trigger: { kind: 'handIn' } }, { id: 'dawn', to: 'breaks', trigger: { kind: 'timeout' } }] },
    { id: 'breaks', title: 'The Circle Breaks', goals: [], lines: [{ id: 'next_night', to: 'wait', trigger: { kind: 'when' } }] },
  ],
  endings: [
    { id: 'seal', title: 'The Seal', outcome: 'success', reward, effects: [{ kind: 'changeStanding', with: 'guild:mages', amount: 30 }] },
    { id: 'open_page', title: 'The Open Page', outcome: 'success', reward, chooseOne: [{ id: 'staff', label: 'Claw Staff', reward: { bronze: 0n, experience: [], items: [{ itemKind: 'claw_staff', count: 1 }] } }, { id: 'scrolls', label: '3 Wisp scrolls', reward: { bronze: 0n, experience: [], items: [{ itemKind: 'wisp_scroll', count: 3 }] } }], effects: [{ kind: 'changeStanding', with: 'guild:mages', amount: 30 }, { kind: 'changeStanding', with: 'npc:tamsin', amount: 40 }] },
  ],
};
