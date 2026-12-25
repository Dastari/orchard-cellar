import { chosenLooksWord, isLooksColour, LOOKS_PART_WORDS, type LooksChoice, type LooksChoices, type LooksColourPart, type LooksPart } from './choices.js';

/** The choices of one part of somebody's looks, laid out once for the camp and for the book. Who shows them brings a board, which draws
 * one tile, one colour and one heading in its own style and makes them press. Everything counts in design pixels, two to a logical one. */
export interface LooksRoom { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export type LooksFigurePart = Exclude<LooksPart, LooksColourPart>;
export interface LooksBoard {
  heading(x: number, y: number, w: number, title: string, chosen: string): void;
  tile(place: LooksRoom, part: LooksFigurePart, choice: LooksChoice, chosen: boolean, pick: () => void): void;
  colour(place: LooksRoom, part: LooksColourPart, choice: LooksChoice, chosen: boolean, pick: () => void): void;
}
export interface LooksRules {
  readonly gap: number;
  /** The largest tile. */ readonly most: number;
  /** A tile is at most this much taller than it is wide. */ readonly tall: number;
  /** A few large tiles stay together: at most this much room between two of them. */ readonly loose: number;
  readonly from: 'middle' | 'left';
  /** Room for at least this many tiles, so parts below each other share their columns. */ readonly columns?: number;
  /** A figure of so many pixels of its own that has to stand whole in the tile: the rows are chosen so that it is as large as can be. */ readonly holds?: { readonly w: number; readonly h: number };
  /** Colours share one row as long as each has this much width. */ readonly colour: number;
}
export interface LooksPicked { readonly looks: { readonly [Part in LooksPart]?: string | undefined }; readonly choices: LooksChoices }
const even = (value: number): number => Math.round(value / 2) * 2;
const down = (value: number): number => Math.floor(value / 2) * 2;

/** As large as the room allows: the fewest rows that keep every tile a finger wide. */
export function tileGrid(count: number, w: number, h: number, { gap, most, tall, holds }: Pick<LooksRules, 'gap' | 'most' | 'tall' | 'holds'>): { readonly per: number; readonly w: number; readonly h: number } {
  let best = { per: count, w: 0, h: 0 }, largest = 0;
  for (let rows = 1; rows <= Math.max(1, count); rows += 1) {
    const per = Math.ceil(count / rows), tw = Math.min(most, down((w - (per - 1) * gap) / per)), th = Math.min(most, down((h - (rows - 1) * gap) / rows));
    const size = Math.min(tw, th * 1.15) + (holds ? 1000 * Math.floor(Math.min((tw - 4) / (2 * holds.w), (Math.min(th, even(tw * tall)) - 4) / (2 * holds.h))) : 0);
    if (size > largest) { largest = size; best = { per, w: tw, h: Math.min(th, even(tw * tall)) }; }
  }
  return best;
}
/** Every choice of a part in this room: small figures, or only colours. Returns how much height they take. */
export function showLooksPart(board: LooksBoard, { x, y, w, h }: LooksRoom, part: LooksPart, { looks, choices }: LooksPicked, rules: LooksRules, pick: (part: LooksPart, kind: string) => void): number {
  const list = choices[part], { gap } = rules;
  if (isLooksColour(part)) {
    const rows = h < 44 || w / list.length >= rules.colour ? 1 : 2, per = Math.ceil(list.length / rows), step = w / per, W = Math.min(64, down(step - 8)), H = Math.min(52, down((h - (rows - 1) * gap) / rows));
    list.forEach((choice, n) => board.colour({ x: even(x + n % per * step + (step - W) / 2), y: even(y + Math.floor(n / per) * (H + gap)), w: W, h: H }, part, choice, looks[part] === choice.kind, () => pick(part, choice.kind)));
    return rows * H + (rows - 1) * gap;
  }
  const grid = tileGrid(Math.max(list.length, rules.columns ?? 0), w, h, rules), step = grid.per === 1 ? 0 : Math.min((w - grid.w) / (grid.per - 1), grid.w + rules.loose);
  const left = rules.from === 'left' ? x : x + Math.round((w - step * (grid.per - 1) - grid.w) / 2);
  list.forEach((choice, n) => board.tile({ x: even(left + n % grid.per * step), y: even(y + Math.floor(n / grid.per) * (grid.h + gap)), w: grid.w, h: grid.h }, part, choice, looks[part] === choice.kind, () => pick(part, choice.kind)));
  return Math.ceil(list.length / grid.per) * (grid.h + gap) - gap;
}
/** The name of a part, and at its end the word for what is chosen. */
export const looksHeading = (board: LooksBoard, x: number, y: number, w: number, part: LooksPart, { looks, choices }: LooksPicked, title = LOOKS_PART_WORDS[part]): void => board.heading(x, y, w, title, chosenLooksWord(choices, looks, part));
