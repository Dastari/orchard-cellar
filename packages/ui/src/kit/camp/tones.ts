import { mix, type Colour } from './shapes.js';

/** Colours of the camp's screens (wiki: Decisions/UI-D2). */
export const LOOK = {
  glass: '#17131f', see: .87, rim: '#0a0812', line: '#59618a', soft: '#343a58', gold: '#f6c25a', goldDark: '#9a5a1e', text: '#fff6e0', muted: '#c9c3d6',
  night: '#0b0a18', well: '#0d0a15', good: '#8fe06a', bad: '#ffa092', warn: '#ffc13a', veil: '#0a0c22', title: '#ffe9b0', beam: '#ffe0b0', bench: '#e2d2c6', link: '#ffd98a',
} as const;
export interface Metal { readonly o: Colour; readonly d: Colour; readonly s: Colour; readonly f: Colour; readonly l: Colour; readonly h: Colour }
export const DARKWOOD = { o: '#1a0a16', k: '#301420', d: '#472024', s: '#5e2d29', f: '#7a412f', m: '#8f5238', l: '#b1714a', h: '#d79a62' } as const;
export const SMOKED = { o: '#140a12', k: '#22111a', d: '#33191f', s: '#442425', f: '#57312a', m: '#683d31', l: '#8b573c', h: '#bb8052' } as const;
export const BRASS: Metal = { o: '#36121a', d: '#7c3a18', s: '#b4661c', f: '#e09a2e', l: '#ffcf5a', h: '#fff6c0' };

function drained(colour: Colour): Colour {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16)) as [number, number, number];
  const y = Math.round(r * .3 + g * .59 + b * .11), hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return mix(colour, `#${hex(y * 1.04)}${hex(y * .99)}${hex(y * .96)}`, .8);
}
interface Tone extends Metal { readonly off: Metal; readonly ink: Colour }
const tone = (ink: Colour, [o, d, s, f, l, h]: readonly [string, string, string, string, string, string], off: readonly [string, string, string, string, string]): Tone =>
  ({ ink, o, d, s, f, l, h, off: { o: '#241f2b', d: drained(off[0]), s: drained(off[1]), f: '#6a5d58', l: drained(off[3]), h: drained(off[4]) } });
/** peach is an ordinary button, green the one that goes on, red the one that takes away. */
export const TONES = {
  peach: tone('#1c0e1b', ['#26101c', '#7a3a28', '#ad6236', '#e0a35c', '#f6cb86', '#fff0c0'], ['#5c2f2a', '#7c4a38', '#a9714d', '#bd8860', '#cd9c72']),
  green: tone('#fff6e0', ['#0a2028', '#0d3f38', '#145a3f', '#1f7a45', '#4fb552', '#a8e56c'], ['#12322f', '#1b4338', '#2a5a48', '#3c6e56', '#4d8063']),
  red: tone('#fff6e0', ['#2a0a1e', '#64152e', '#8c2132', '#c0323c', '#ee6a56', '#ffb390'], ['#45182a', '#5c2532', '#7d383f', '#92494b', '#a45a58']),
} as const;
export type CampTone = keyof typeof TONES;
/** What a coloured strip says: d deep ground, m and f badge, l bright edge and title. */
export const SAYS = {
  waiting: { d: '#143740', m: '#22707c', f: '#2f9cac', l: '#98ecec', icon: 'hourglass' }, refused: { d: '#360f20', m: '#6c1834', f: '#a0204a', l: '#ff9cb4', icon: 'cross' },
  working: { d: '#16342c', m: '#1f6a42', f: '#2f9a4a', l: '#a4ec74', icon: 'check' }, trouble: { d: '#4a141f', m: '#94222e', f: '#d63c40', l: '#ffa092', icon: 'cross' },
} as const;
export type CampSays = keyof typeof SAYS;
export const VITALS = {
  health: { icon: 'heart', colour: '#ff6f6a', name: 'Health', s: '#aa2432', f: '#e2483c', l: '#ff947a', h: '#ffe0b0' },
  vigour: { icon: 'bolt', colour: '#6cc8ff', name: 'Vigour', s: '#1b72b4', f: '#2a9ade', l: '#7ad4ff', h: '#e4f8ff' },
  hunger: { icon: 'apple', colour: '#a6e05c', name: 'Hunger', s: '#2b7a35', f: '#55b03e', l: '#a4e65c', h: '#f0ffc0' },
} as const;
export type CampVital = keyof typeof VITALS;
