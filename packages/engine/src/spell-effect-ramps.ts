import type { SpellRamp } from './spell-effects.js';

/** Ramps, dark to light: the emissive steps of the world's own fires, water and spirit lights. */
export const SPELL_RAMPS = {
  fire: ['#5a0814', '#b51f1c', '#e83b1c', '#ed7614', '#ffa214', '#ffc825', '#fff1a0', '#ffffff'],
  ember: ['#1c1119', '#33202a', '#7a1b1a', '#d2461c', '#ff9a2a', '#ffd76a'],
  smoke: ['#201d32', '#2c2940', '#474560', '#6a6a84', '#9294a8', '#bcbfca'],
  water: ['#123a6e', '#1a5a9c', '#2480c4', '#35a6e0', '#6cccf0', '#b8f0fa', '#ffffff'],
  storm: ['#1b2347', '#2c3b6e', '#46619c', '#6f93c4', '#a9cbe4', '#e2f4fb'],
  bolt: ['#2a2f78', '#4a62d8', '#7fa4ff', '#c4dcff', '#ffffff'],
  scar: ['#14141c', '#262838', '#3a4a86', '#5f86e8', '#a8c8ff', '#e6f0ff'],
  ice: ['#1c3a66', '#2f6ba6', '#58a6d8', '#94d6f0', '#d2f4fb', '#ffffff'],
  rime: ['#5f8fb4', '#86b8d4', '#aad6e8', '#cdeef6', '#ecfcff', '#ffffff'],
  mend: ['#2f5a1e', '#5f9a2a', '#a9cf3e', '#f0e06a', '#fff6bc', '#ffffff'],
  leaf: ['#1d4a1c', '#2f7a26', '#5aa832', '#93d24a', '#d2f08a', '#f6ffd0'],
  spirit: ['#0c3a5c', '#12689a', '#1fa4cf', '#52dcea', '#a6fbf4', '#f2fffc'],
} as const satisfies Record<string, SpellRamp>;
