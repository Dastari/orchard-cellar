import type { UiGround } from './grounds.js';

/** One frame for each job, so a glance says what kind of window is open (owner decision UI-D2). */
export const UI_FRAME_STYLES = ['window', 'workshop', 'hearth', 'cellar', 'crate', 'book', 'notice', 'letter', 'glass', 'pane', 'arcane', 'war', 'forge'] as const;
export type UiFrameStyle = typeof UI_FRAME_STYLES[number];
export interface UiFrameStyleSpec {
  readonly job: string; readonly ground: UiGround;
  /** How far the title stands above the frame's own top edge. */ readonly head: number;
  /** From the frame's outer edge to its flat face. */
  readonly inset: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
  /** Room a window keeps around its content, from the window's own edges (spacing tokens). */
  readonly padding: { readonly left: 8 | 16 | 24; readonly top: 24 | 32; readonly right: 8 | 16 | 24; readonly bottom: 8 | 16 | 24 };
  readonly title: { readonly height: number; readonly pad: number; readonly min: number; readonly text: number; readonly ink: string };
  /** The close control's 16 x 18 plaque: its left edge from the window's right, and its top from the window's top. */
  readonly close: { readonly right: number; readonly top: number };
}
/** Measures of the approved drawings in logical pixels (half their art pixels). */
export const UI_FRAME_SPECS: Readonly<Record<UiFrameStyle, UiFrameStyleSpec>> = {
  window: { job: 'bags, settings, shops', ground: 'paper', head: 6, inset: { left: 13, top: 16, right: 13, bottom: 14 }, padding: { left: 24, top: 32, right: 24, bottom: 16 }, title: { height: 21, pad: 27, min: 78, text: 5, ink: '#3f2832' }, close: { right: 16, top: 3 } },
  workshop: { job: 'machines and stations', ground: 'smoked', head: 4, inset: { left: 12, top: 12, right: 11, bottom: 11 }, padding: { left: 16, top: 24, right: 16, bottom: 16 }, title: { height: 18, pad: 11, min: 30, text: 4, ink: '#36121a' }, close: { right: 18, top: 7 } },
  hearth: { job: 'fire and food', ground: 'soot', head: 4, inset: { left: 16, top: 16, right: 16, bottom: 18 }, padding: { left: 24, top: 24, right: 24, bottom: 24 }, title: { height: 20, pad: 12, min: 36, text: 5, ink: '#ffe0ae' }, close: { right: 18, top: 7 } },
  cellar: { job: 'casks, vats, stills', ground: 'oak', head: 5, inset: { left: 12, top: 12, right: 13, bottom: 13 }, padding: { left: 16, top: 24, right: 16, bottom: 16 }, title: { height: 19, pad: 10, min: 32, text: 5, ink: '#5e1226' }, close: { right: 20, top: 9 } },
  crate: { job: 'chests and stores', ground: 'sack', head: 4, inset: { left: 16, top: 16, right: 16, bottom: 17 }, padding: { left: 24, top: 24, right: 24, bottom: 24 }, title: { height: 17, pad: 10, min: 32, text: 4, ink: '#3a1c22' }, close: { right: 20, top: 2 } },
  book: { job: 'recipes, character, quests, help', ground: 'paper', head: 9, inset: { left: 14, top: 9, right: 14, bottom: 18 }, padding: { left: 24, top: 24, right: 24, bottom: 24 }, title: { height: 17, pad: 9, min: 28, text: 5, ink: '#ffe08a' }, close: { right: 25, top: 7 } },
  notice: { job: 'orders, contracts, town', ground: 'board', head: 0, inset: { left: 14, top: 25, right: 13, bottom: 13 }, padding: { left: 16, top: 32, right: 16, bottom: 16 }, title: { height: 23, pad: 11, min: 36, text: 10, ink: '#33171c' }, close: { right: 18, top: 26 } },
  letter: { job: 'talk, mail, story', ground: 'paper', head: 5, inset: { left: 9, top: 9, right: 9, bottom: 9 }, padding: { left: 16, top: 24, right: 16, bottom: 16 }, title: { height: 17, pad: 10, min: 28, text: 4, ink: '#5a1a24' }, close: { right: 17, top: 2 } },
  glass: { job: 'over the world', ground: 'glass', head: 0, inset: { left: 3, top: 3, right: 3, bottom: 4 }, padding: { left: 8, top: 24, right: 8, bottom: 8 }, title: { height: 16, pad: 0, min: 0, text: 5, ink: '#f6c25a' }, close: { right: 17, top: 2 } },
  pane: { job: 'the tools of the editor', ground: 'pane', head: 0, inset: { left: 3, top: 3, right: 3, bottom: 4 }, padding: { left: 8, top: 24, right: 8, bottom: 8 }, title: { height: 16, pad: 0, min: 0, text: 5, ink: '#f6c25a' }, close: { right: 17, top: 2 } },
  arcane: { job: 'runes, magic, portals', ground: 'rune', head: 4, inset: { left: 14, top: 14, right: 15, bottom: 15 }, padding: { left: 24, top: 24, right: 24, bottom: 24 }, title: { height: 18, pad: 16, min: 36, text: 5, ink: '#d8fff8' }, close: { right: 18, top: 7 } },
  war: { job: 'the skills of combat', ground: 'war', head: 4, inset: { left: 12, top: 12, right: 11, bottom: 11 }, padding: { left: 16, top: 24, right: 16, bottom: 16 }, title: { height: 18, pad: 11, min: 30, text: 4, ink: '#36121a' }, close: { right: 18, top: 7 } },
  forge: { job: 'the skills of industry', ground: 'forge', head: 4, inset: { left: 12, top: 12, right: 11, bottom: 11 }, padding: { left: 16, top: 24, right: 16, bottom: 16 }, title: { height: 18, pad: 11, min: 30, text: 4, ink: '#36121a' }, close: { right: 18, top: 7 } },
};
