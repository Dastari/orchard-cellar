/** The grounds of the redrawn interface: what a frame, card or strip is made of, and the inks that read on it.
 * Every ink clears 4.5:1 on its ground and on a card sunk into it (`grounds.test.ts`). Approved drawings:
 * wiki `Roadmap/Interface and Character Camp`. */
export interface UiGroundInks {
  readonly dark: boolean; readonly face: string; readonly line: string; readonly lineLight: string; readonly edge: string;
  readonly text: string; readonly muted: string; readonly accent: string; readonly good: string; readonly bad: string; readonly warn: string;
}
export const UI_GROUNDS = {
  paper: { dark: false, face: '#f8e3ba', line: '#c08a5c', lineLight: '#fff3d6', edge: '#8a5434', text: '#3f2832', muted: '#7a4632', accent: '#96400f', good: '#22593e', bad: '#9e2835', warn: '#8a4b05' },
  oak: { dark: false, face: '#dda866', line: '#a5683a', lineLight: '#f2c98a', edge: '#74402a', text: '#2e1520', muted: '#602b1f', accent: '#64141c', good: '#0f4430', bad: '#7a0c20', warn: '#5d2c04' },
  sack: { dark: false, face: '#dfc08c', line: '#a97f4c', lineLight: '#f2dcb0', edge: '#7c5632', text: '#33202a', muted: '#693c28', accent: '#7a300c', good: '#1a4e36', bad: '#8a1426', warn: '#6f3a04' },
  smoked: { dark: true, face: '#36211f', line: '#684032', lineLight: '#1c0f13', edge: '#140a12', text: '#ffeccb', muted: '#d3ab83', accent: '#ffcb5c', good: '#9be05c', bad: '#ff907a', warn: '#ffc13a' },
  soot: { dark: true, face: '#26161a', line: '#64301f', lineLight: '#120a10', edge: '#0f0b14', text: '#ffeccb', muted: '#dba988', accent: '#ffb347', good: '#9be05c', bad: '#ff907a', warn: '#ffc13a' },
  board: { dark: true, face: '#6a4433', line: '#4a2c25', lineLight: '#835843', edge: '#3a1f1f', text: '#fff2d8', muted: '#f3cf9c', accent: '#ffd97c', good: '#c9f58c', bad: '#ffc4b0', warn: '#ffe08a' },
  glass: { dark: true, face: '#1d1927', line: '#454d70', lineLight: '#0a0812', edge: '#0a0812', text: '#f4f1e8', muted: '#b5b0c6', accent: '#f6c25a', good: '#7ed957', bad: '#ff8088', warn: '#ffc13a' },
  /** The glass of the slots and bars in their bronze rim: what every tool of the editor stands on. Buttons, fields and
   * lists on it are of glass too. */
  pane: { dark: true, face: '#1b1a2b', line: '#6b3d1c', lineLight: '#0d0c18', edge: '#0d0c18', text: '#f4f1e8', muted: '#b5b0c6', accent: '#f6c25a', good: '#7ed957', bad: '#ff8088', warn: '#ffc13a' },
  rune: { dark: true, face: '#1a1536', line: '#3f3778', lineLight: '#0d0a20', edge: '#0d0a20', text: '#eee8ff', muted: '#b9acec', accent: '#7ff2e6', good: '#8ff0a0', bad: '#ff94b8', warn: '#ffd36a' },
  /** Smoked wood lacquered in oxblood, and the same frame in blue steel. */
  war: { dark: true, face: '#2e1820', line: '#6b3038', lineLight: '#180a10', edge: '#140a12', text: '#ffeccb', muted: '#dcb09a', accent: '#ffcb5c', good: '#9be05c', bad: '#ff907a', warn: '#ffc13a' },
  forge: { dark: true, face: '#20262c', line: '#4a5862', lineLight: '#0e1216', edge: '#140a12', text: '#ffeccb', muted: '#c9bba4', accent: '#ffb458', good: '#9be05c', bad: '#ff907a', warn: '#ffc13a' },
} as const satisfies Readonly<Record<string, UiGroundInks>>;
export type UiGround = keyof typeof UI_GROUNDS;

/** What a machine or a notice says about itself. Always shown with its icon and its words, never by colour alone. */
export const UI_STATUS_STATES = ['working', 'ready', 'off', 'paused', 'needs', 'full', 'trouble', 'locked', 'waiting', 'refused'] as const;
export type UiStatusState = typeof UI_STATUS_STATES[number];
export interface UiStatusTone { readonly icon: string;
  /** Strip face on a dark and a light ground. */ readonly dark: string; readonly light: string;
  /** Title ink on a dark and a light strip. */ readonly bright: string; readonly deep: string;
  /** The badge's face, its shade and its symbol. */ readonly face: string; readonly shade: string; readonly glyph: string }
export const UI_STATUS_TONES: Readonly<Record<UiStatusState, UiStatusTone>> = {
  working: { icon: 'gear', dark: '#16342c', shade: '#1f6a42', face: '#2f9a4a', bright: '#a4ec74', light: '#d5e3a4', deep: '#14503a', glyph: '#ffffff' },
  ready: { icon: 'check', dark: '#152c4e', shade: '#22589a', face: '#2f86d6', bright: '#94d8ff', light: '#c5dbe4', deep: '#173f7c', glyph: '#ffffff' },
  off: { icon: 'lever', dark: '#2c2934', shade: '#504b5c', face: '#726c80', bright: '#cbc5d2', light: '#d8cdbd', deep: '#433c4e', glyph: '#ffffff' },
  paused: { icon: 'pause', dark: '#25284a', shade: '#4b4f8e', face: '#6f76c0', bright: '#c5caff', light: '#d3cfe2', deep: '#37397a', glyph: '#ffffff' },
  needs: { icon: 'warn', dark: '#45290f', shade: '#99600f', face: '#f0a81e', bright: '#ffd766', light: '#fbdc8a', deep: '#74400a', glyph: '#2a1210' },
  full: { icon: 'box', dark: '#4a200f', shade: '#a8481a', face: '#ee7426', bright: '#ffb47a', light: '#f8c795', deep: '#86300c', glyph: '#2a1210' },
  trouble: { icon: 'wrench', dark: '#4a141f', shade: '#94222e', face: '#d63c40', bright: '#ffa092', light: '#f3bda6', deep: '#8c1a2a', glyph: '#ffffff' },
  locked: { icon: 'lock', dark: '#391a48', shade: '#6f3488', face: '#9a50b8', bright: '#e6b0f4', light: '#e2c4da', deep: '#5e2478', glyph: '#ffffff' },
  waiting: { icon: 'hourglass', dark: '#143740', shade: '#22707c', face: '#2f9cac', bright: '#98ecec', light: '#c2dcd2', deep: '#13525e', glyph: '#ffffff' },
  refused: { icon: 'cross', dark: '#360f20', shade: '#6c1834', face: '#a0204a', bright: '#ff9cb4', light: '#ecb4b0', deep: '#7c1238', glyph: '#ffffff' },
};

const channels = (hex: string) => [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16));
export function uiMixInk(from: string, to: string, share: number): string {
  const a = channels(from), b = channels(to);
  return `#${a.map((value, index) => Math.round(value + (b[index]! - value) * share).toString(16).padStart(2, '0')).join('')}`;
}
/** The ground inside a card that is let into another ground. */
export function uiSunkGround(ground: UiGround): UiGroundInks {
  const inks = UI_GROUNDS[ground];
  return { ...inks, face: inks.dark ? uiMixInk(inks.face, '#0a0408', .36) : uiMixInk(inks.face, inks.line, .2) };
}
