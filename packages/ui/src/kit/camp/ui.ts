import type { ItemStack } from '@orchard/sim';
import type { UiSlotPlaceholder } from '../components/inventory.js';
import type { CanvasTextEditor } from '../runtime/text-editor.js';
import { CampBrush } from './brush.js';
import type { CampArt } from './figure.js';

/** Something to press. Sizes are design pixels, and even, because the kit counts in twos. */
export interface CampPress {
  readonly id: string;
  /** What a screen reader says. */
  readonly label: string;
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly run?: () => void;
  readonly disabled?: boolean;
  /** Turns while it is dragged: whole steps to the right or to the left. */
  readonly drag?: (steps: number) => void;
  /** A slider: how far along it is held, from 0 to 1, and whether it was let go there. Null when the hand was taken away. */
  readonly slide?: (part: number | null, done: boolean) => void;
  /** One step of a slider with the arrow keys. */
  readonly nudge?: (way: -1 | 1) => void;
  /** Not on the way of the Tab key: a second way to something that has its own button. */
  readonly pointerOnly?: boolean;
}
export interface CampLook { readonly hovered: boolean; readonly focused: boolean; readonly pressed: boolean; readonly disabled: boolean }
export interface CampWriting {
  readonly id: string; readonly label: string;
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly editor: CanvasTextEditor;
  readonly onChange?: (value: string) => void; readonly onSubmit?: () => void;
}
export interface CampSlot {
  readonly id: string; readonly x: number; readonly y: number;
  readonly stack: ItemStack | null; readonly placeholder?: UiSlotPlaceholder; readonly label?: string;
}
/** What answers for the things a screen names: on the first pass it builds them, on every later one it knows their state. */
export interface CampHands {
  press(press: CampPress): CampLook;
  write(writing: CampWriting): { readonly focused: boolean; readonly caret: boolean };
  slot(slot: CampSlot): void;
}
export interface CampUiView {
  readonly width: number; readonly height: number; readonly density: number;
  /** The density the window would have on Auto. The picture of the camp keeps to it: only what lies over it changes its size. */
  readonly auto?: number;
  /** Fingers: larger things to press. */
  readonly touch: boolean;
  /** Somebody writes in a field, so on a phone the letters may cover the lower half. */
  readonly writing?: boolean;
  /** Counts the camp's pictures, eight a second. */
  readonly frame: number;
}
/** A screen draws itself with this and names what can be pressed in the same breath, so both always lie in one place. */
export class CampUi extends CampBrush {
  readonly width: number; readonly height: number; readonly touch: boolean;
  constructor(context: CanvasRenderingContext2D, readonly view: CampUiView, readonly hands: CampHands, readonly art: CampArt) {
    super(context, !Number.isInteger(view.density)); this.width = view.width; this.height = view.height; this.touch = view.touch;
  }
  press(press: CampPress): CampLook { return this.hands.press(press); }
}
