import { describe, expect, it } from 'vitest';
import { UI_FRAME_SPECS, UI_FRAME_STYLES, type UiFrameStyle } from './frame-styles.js';
import { UI_GROUNDS, UI_STATUS_STATES, UI_STATUS_TONES, uiSunkGround, type UiGround } from './grounds.js';

const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map(at => { const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * r! + .7152 * g! + .0722 * b!; };
const contrast = (a: string, b: string) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high! + .05) / (low! + .05); };
/** The colour of each frame's title plate behind its words, as drawn. */
const TITLE_FACES: Readonly<Record<UiFrameStyle, string>> = { window: '#f1cf92', workshop: '#eab04c', hearth: '#3f3643', cellar: '#fbeccb', crate: '#dfae70', book: '#74252f', notice: '#d3a26c', letter: '#f7dfb0', glass: UI_GROUNDS.glass.face, pane: UI_GROUNDS.pane.face, arcane: '#2a2362', war: '#f1cf92', forge: '#f1cf92' };

describe('ink on every ground (WCAG AA, 4.5 to 1)', () => {
  it.each(Object.keys(UI_GROUNDS) as UiGround[])('%s: words, quiet words and every signal, on the face and in a sunk card', ground => {
    for (const inks of [UI_GROUNDS[ground], uiSunkGround(ground)]) for (const ink of ['text', 'muted', 'accent', 'good', 'bad', 'warn'] as const) expect(contrast(inks[ink], inks.face), `${ink} on ${inks.face}`).toBeGreaterThanOrEqual(4.5);
  });
  it.each(UI_FRAME_STYLES)('%s: the title on its plate', frame => { expect(contrast(UI_FRAME_SPECS[frame].title.ink, TITLE_FACES[frame])).toBeGreaterThanOrEqual(4.5); });
  it.each(UI_STATUS_STATES)('%s: the status line on a dark and a light ground, and its badge', state => {
    const tone = UI_STATUS_TONES[state];
    expect(contrast(tone.bright, tone.dark)).toBeGreaterThanOrEqual(4.5); expect(contrast(tone.deep, tone.light)).toBeGreaterThanOrEqual(4.5);
    // A symbol is a picture, not a word: 3 to 1.
    expect(contrast(tone.glyph, tone.face)).toBeGreaterThanOrEqual(3);
  });
});
