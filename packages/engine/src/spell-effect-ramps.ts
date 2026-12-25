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
  ward: ['#5a3a14', '#a8701c', '#e8b03a', '#ffdf86', '#fff6d2', '#ffffff'],
  dawn: ['#a8661c', '#eaa63a', '#ffd672', '#fff0b4', '#fffce6', '#ffffff'],
  /** Bark and leaf. */
  root: ['#24160f', '#432a1a', '#684427', '#94683a', '#5aa832', '#b4dc62'],
  soil: ['#17110f', '#33241d', '#523a2a', '#765640', '#9a7a58'],
  /** A thundercloud, and the same lit from within. */
  thunder: ['#10131f', '#1b2033', '#2a3148', '#3d4762', '#586482', '#7d8aa6'],
  thunderLit: ['#39426e', '#5a6aa6', '#8ea4e0', '#bcd0ff', '#e4efff', '#ffffff'],
  moon: ['#2c3a66', '#54679c', '#8ea2cc', '#c2cfe8', '#eaf0fb', '#ffffff'],
  spirit: ['#0c3a5c', '#12689a', '#1fa4cf', '#52dcea', '#a6fbf4', '#f2fffc'],
  /** Air that carries dust and spray, and the same on a warm day. */
  wind: ['#4a6a7e', '#7da0b2', '#b2d0d8', '#def0f0', '#ffffff'],
  breeze: ['#8a4a1c', '#c87a2c', '#efb04e', '#ffdc8c', '#fff6d2'],
  bloom: ['#6e3a66', '#b0648e', '#e39ab8', '#f8cbd8', '#fff2f2', '#ffffff'],
  stone: ['#1f1f2a', '#37384a', '#565a70', '#7c8296', '#a7adbc', '#d4d8de'],
  glass: ['#2c4468', '#5b82ac', '#93bcd8', '#c8e4f0', '#f2fcff', '#ffffff'],
  mist: ['#5a6c86', '#7f93ab', '#a5b7c8', '#c9d6e0', '#e6eef2'],
  star: ['#3a3a8a', '#6a74d8', '#a8b8ff', '#ffe9a8', '#fff8dc', '#ffffff'],
} as const satisfies Record<string, SpellRamp>;
