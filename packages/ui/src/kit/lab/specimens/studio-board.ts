import type { UiLabSpecimen } from '../registry.js';

/** A drawing of cards joined by lines, such as a quest: pull the ground, press a card, pull a line out of its right edge. */
export const studioBoardSpecimen: UiLabSpecimen = {
  id: 'studio-board', title: 'Studio board', district: 'playground', size: { width: 560, height: 300 }, matrix: { shows: ['quest', 'mend', 'road'] },
  build(ui, props, mock) {
    const shows = String(props['shows'] ?? 'quest'), road = shows === 'road', press = (id: string | null) => { mock.activate(id ?? 'ground'); };
    return ui.studio.board({ id: 'lab.board', label: 'The Missing Page', view: { x: 0, y: 0 }, onCard: press, onLine: press, onJoin: (from, to) => press(`${from}-${to ?? 'new'}`), cards: [
      { id: 'asks', title: 'Tobit asks', tone: 'start', column: 0, lane: 1, rows: [{ icon: 'lock', text: 'After A Clean Hand' }], foot: { text: 'Start', tone: 'good' } },
      { id: 'page', title: 'Tamsin has the page', tone: 'choice', column: 1, lane: 1, chosen: shows === 'quest', rows: [{ icon: 'info', text: 'Talk to Tamsin' }, { icon: 'check', text: 'Remembers your answer for good' }], foot: { text: '2 ways lead on' } },
      { id: 'well', title: 'Meet at the well', tone: 'step', column: 2, lane: 1.5, rows: [{ icon: 'clock', text: 'After dark' }], ...(shows === 'mend' ? { mark: 'Dead end' } : {}) },
      { id: 'seal', title: 'The Seal', tone: 'good', column: 3, lane: .5, last: true, rows: [{ icon: 'collect', text: '12 silver' }], foot: { text: 'Ending', tone: 'good' } },
      { id: 'breaks', title: 'The Circle Breaks', tone: 'bad', column: 3, lane: 1.5, last: true, rows: [{ icon: 'turn', text: 'Again next night' }], foot: { text: 'Bad ending', tone: 'bad' } },
    ], lines: [
      { id: 'start', from: 'asks', to: 'page', ink: road ? 'walked' : 'on' }, { id: 'tell', from: 'page', to: 'seal', ink: road ? 'walked' : 'one', label: 'I have to tell' }, { id: 'silent', from: 'page', to: 'well', ink: 'two', label: 'Say nothing' },
      ...(shows === 'mend' ? [] : [{ id: 'late', from: 'well', to: 'breaks', ink: 'bad' as const, label: 'Too late' }, { id: 'again', from: 'well', to: 'page', ink: 'bad' as const, label: 'Next night' }]),
    ] });
  },
};
