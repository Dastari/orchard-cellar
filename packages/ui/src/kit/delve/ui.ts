import type { UiElementKey } from '../runtime/element.js';
import { DelveBrush } from './brush.js';
import { delveSheetLayers, type DelvePictures, type DelveSheet } from './pictures.js';

/** Something to press, in design pixels. */
export interface DelvePress {
  readonly id: string;
  /** What a screen reader says. */
  readonly label: string;
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly run: () => void; readonly disabled?: boolean;
}
export interface DelveLook { readonly hovered: boolean; readonly focused: boolean; readonly pressed: boolean }
/** `desk` is a wide window, `upright` a phone held up, `flat` a phone on its side. */
export type DelveForm = 'desk' | 'upright' | 'flat';
/** Pictures only the game can draw: things with their real icons, and the player as they look. */
export interface DelveFigures {
  /** The icon of an item, `size` design pixels wide. */
  item(c: DelveBrush, itemKind: string, x: number, y: number, size: number): void;
  /** The player from the front; `x` is the middle and `y` the ground. */
  player(c: DelveBrush, x: number, y: number, zoom: number): void;
}
export interface DelveView {
  readonly width: number; readonly height: number; readonly form: DelveForm;
  /** Fingers: a first tap lifts a card and the second takes it. */
  readonly touch: boolean; readonly still: boolean;
  /** Milliseconds, for what moves. */
  readonly now: number;
}
export class DelveUi extends DelveBrush {
  readonly width: number; readonly height: number; readonly form: DelveForm; readonly touch: boolean;
  constructor(context: CanvasRenderingContext2D, readonly view: DelveView, readonly pictures: DelvePictures, readonly figures: DelveFigures,
    readonly press: (press: DelvePress) => DelveLook) {
    super(context); this.width = view.width; this.height = view.height; this.form = view.form; this.touch = view.touch;
  }
  /** One of the paintings, laid whole. Answers false while it is still on its way. */
  painting(sheet: DelveSheet, layer: string, x: number, y: number, zoom = 1): boolean {
    const image = this.pictures.get(sheet), rect = delveSheetLayers(sheet)[layer];
    if (image === undefined || rect === undefined) return false;
    this.picture(image, rect[0], rect[1], rect[2], rect[3], x, y, zoom);
    return true;
  }
}
/** A screen draws itself and names what can be pressed in the same breath, so both always lie in one place. */
export interface DelveScreen {
  /** Another name is another screen: the keyboard starts anew on it. */
  readonly name: string;
  readonly draw: (c: DelveUi) => void;
  readonly key?: (event: UiElementKey) => boolean;
  readonly escape?: () => void;
  /** The control Enter presses before anything was chosen. */
  readonly first?: string;
}
