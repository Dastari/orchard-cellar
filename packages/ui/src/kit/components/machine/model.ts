import type { LoadedAsset } from '../../../assets.js';
import type { UiFrameStyle } from '../../skin/frame-styles.js';
import type { UiStatusState } from '../../skin/grounds.js';
import type { UiBarKind, UiKitIconName } from '../parts.js';

/** What a machine window shows, in plain data. One layout draws every machine from it, in one order: what is being made,
 * one status line with the button that helps, input, machine and output, fuel or turning power beside production, and
 * the controls. A part that is missing leaves no gap. The backpack is a window of its own beside it. */
export interface UiMachineAction {
  readonly id: string; readonly label: string; readonly icon?: UiKitIconName;
  /** Only one button of a window is green: the one that helps now. */
  readonly tone?: 'peach' | 'green' | 'red' | 'gold'; readonly disabled?: boolean;
  /** A round button that shows its symbol only. */ readonly round?: boolean;
}
/** The search of a store: its button, and the slot name of its field, which stands where the heading stands. */
export const UI_STORE_SEARCH = 'search';
export type UiMachineLinkState = 'run' | 'empty' | 'stopped';
export interface UiMachineGoods {
  /** Names the item slot the host puts here. Goods without one are drawn on a card, as the powered machines have them. */
  readonly slot?: string;
  readonly itemKind?: string; readonly icon?: UiKitIconName;
  readonly name: string; /** The name on a phone, where two outputs stand above each other. */ readonly short?: string;
  /** The line under the name, for example "6 of 99" or "from Log bin". */
  readonly words?: string; readonly tone?: 'muted' | 'warn' | 'bad' | 'good';
  /** Drawn cold and dark. */ readonly off?: boolean;
  /** A wax seal on the slot: nothing goes in or out. */ readonly sealed?: boolean;
  /** How much there is and how much one piece of work needs. */
  readonly have?: number; readonly need?: number;
  /** What is stored, from 0 to 1, and the words under that bar. */
  readonly fill?: number; readonly fillBar?: UiBarKind; readonly note?: string; readonly noteTone?: 'muted' | 'warn';
  readonly link?: 'arrow' | 'belt' | 'pipe' | 'shaft'; readonly linkState?: UiMachineLinkState;
  /** The rim of a card in trouble. */ readonly rim?: 'needs' | 'trouble' | 'full';
}
export interface UiMachineBagItem { readonly itemKind: string; readonly count: number; readonly action?: string }
/** A machine as it stands in the world, for one without a drawing of its own. */
export interface UiMachineWorldPicture {
  readonly asset: LoadedAsset; readonly animation: string;
  /** Three in a row, for what is laid in lines: a belt or a shaft. */ readonly run?: 'level' | 'upright';
}
export interface UiMachineHero {
  /** 'hands' is work without a station: a cloth on the grass. */ readonly art: UiMachineHeroArt | 'world' | 'hands'; readonly world?: UiMachineWorldPicture; readonly state: string;
  readonly room?: 'shop' | 'fire' | 'vault' | 'moon' | 'field'; readonly lit?: boolean;
  /** One picture of the state in place of its own pace: a blow falls when the smith strikes. */ readonly frame?: number;
  /** What hangs over the fire. */ readonly food?: string;
  /** What lies on it, in the middle. */ readonly load?: string;
  /** What a bench is making: its dark shape fills from below, 0 to 1. */
  readonly over?: { readonly itemKind: string; readonly part: number };
}
export type UiMachineHeroArt = 'furnace' | 'crucible' | 'campfire' | 'cooking_fire' | 'press' | 'cask' | 'barrel' | 'workbench' | 'sawmill' | 'steam_engine' | 'forging';
export type UiMachineCardPart =
  | { readonly kind: 'fuel'; readonly slot?: string; readonly itemKind: string; readonly count: number; readonly head: string; readonly line: string;
      /** Share of the burning piece that is left. */ readonly left: number; readonly state: 'burn' | 'rest' | 'out' | 'new'; readonly enough: boolean }
  | { readonly kind: 'supply'; readonly icon: UiKitIconName; readonly name: string; readonly value: string; readonly share: number; readonly bar: UiBarKind; readonly mark?: number; readonly note?: string; readonly short?: boolean }
  | { readonly kind: 'pair'; readonly name: string; readonly value: string; readonly tone?: 'text' | 'good' | 'warn' | 'bad' }
  | { readonly kind: 'chart'; readonly values: readonly number[]; readonly max?: number; readonly bar?: UiBarKind }
  | { readonly kind: 'need'; readonly itemKind: string; readonly name: string; readonly have: number; readonly need: number };
export interface UiMachineCard {
  readonly title: string; /** The title on a phone. */ readonly short?: string; readonly icon?: UiKitIconName; readonly parts: readonly UiMachineCardPart[];
  readonly rim?: 'needs' | 'trouble' | 'full';
  /** Share of the row, by weight. */ readonly weight?: number;
}
export interface UiMachineModel {
  readonly id: string; readonly title: string; readonly frame: UiFrameStyle;
  /** `full`: worked by hand, 302 wide. `belts`: 390 wide. `small`: a camp fire, 196 wide. */
  readonly size?: 'full' | 'belts' | 'small';
  readonly made?: { readonly itemKind?: string; /** The symbol of what is made when it is no item, such as turning power. */ readonly icon?: UiKitIconName; readonly count?: number; readonly name: string; readonly rate: string; /** The same in fewer words, for a phone. */ readonly shortRate?: string; readonly action?: UiMachineAction; /** A round button before it. */ readonly search?: UiMachineAction };
  /** The search field is open: it stands in the place of `inputTitle` over the grid. */ readonly searching?: boolean;
  readonly status: {
    readonly state: UiStatusState; readonly icon?: UiKitIconName; readonly title: string; readonly text?: string;
    /** Fewer words for a phone. */ readonly short?: { readonly title?: string; readonly text?: string };
    readonly progress?: number; readonly time?: string; readonly action?: UiMachineAction;
  };
  readonly inputs: readonly UiMachineGoods[]; readonly outputs: readonly UiMachineGoods[];
  /** The nine places of a workbench, by slot name, instead of the inputs. A single name stands for one list of three in
   * a row that scrolls: a barrel with more places than fit. */ readonly grid?: readonly string[];
  /** Round buttons for the places of a store: first in the row of controls, and on a phone under the picture beside the grid. */ readonly tools?: readonly UiMachineAction[];
  readonly inputTitle?: string; readonly outputTitle?: string;
  /** What one piece of work needs, under a single input. */
  readonly need?: { readonly label: string; readonly itemKind: string; readonly have: number; readonly need: number };
  readonly bag?: readonly UiMachineBagItem[];
  /** Under the inputs, in warning ink, instead of the need and the bag. */ readonly inputNote?: string;
  /** The button under the outputs. */ readonly collect?: UiMachineAction;
  readonly goesTo?: readonly { readonly words: string; readonly warn?: boolean }[];
  readonly freeIn?: string; readonly freeOut?: string;
  readonly hero: UiMachineHero; readonly caption?: string;
  /** What the player should know before they put anything in, for the arrangements that leave out the caption. */ readonly note?: string;
  readonly cards: readonly UiMachineCard[];
  readonly controls: { readonly left: readonly UiMachineAction[]; readonly right: readonly UiMachineAction[];
    /** The ones a phone shows, when the first and the last are not the ones that matter. */ readonly touch?: readonly UiMachineAction[] };
  /** Whether anything moves: the fire, the press, the arrows. */ readonly running: boolean;
  /** The fire of a hearth frame is out: its stones do not glow. */ readonly cold?: boolean;
}

/** A time in words: "2 min", "1 min 30 s", "45 s", "3 h 20 min", "2 days". */
export function uiMachineSpan(seconds: number): string {
  // A powered saw takes less than a second: say 0.4 s, never 0 s.
  if (seconds > 0 && seconds < 1) return `${Math.max(1, Math.round(seconds * 10)) / 10} s`;
  const s = Math.max(0, Math.round(seconds));
  const two = (a: number, unitA: string, b: number, unitB: string) => b ? `${a} ${unitA} ${b} ${unitB}` : `${a} ${unitA}`;
  if (s < 60) return `${s} s`;
  if (s < 3600) return two(Math.floor(s / 60), 'min', s % 60, 's');
  if (s < 172800) { const m = Math.round(s / 60); return two(Math.floor(m / 60), 'h', m % 60, 'min'); }
  return `${Math.round(s / 86400)} days`;
}
/** A time that counts down in the corner of a strip: no seconds while there are five minutes or more left. */
export function uiMachineCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return s >= 300 && s < 3600 ? `${Math.ceil(s / 60)} min` : uiMachineSpan(s);
}
/** What stands in the place of a time that is left when there is no watch and no clock. */
export const UI_NO_CLOCK = 'no clock';
/** "12 an hour", "30 a min": how much a machine makes when nothing stops it. */
export function uiMachineRate(secondsForOne: number, count = 1): string {
  if (!(secondsForOne > 0)) return 'nothing yet';
  const hour = 3600 / secondsForOne * count;
  if (hour >= 600) return `${Math.round(hour / 60)} a min`;
  return hour >= 1 ? `${Math.round(hour * 10) / 10} an hour` : `${Math.round(hour * 240) / 10} a day`;
}
