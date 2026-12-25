import { uiFlex } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiFixed } from '../kit/layout/box.js';

/** The height the line at the foot of a window always takes, so that nothing moves under a finger when words come. */
export const WINDOW_SAID_HEIGHT = 16;

/** What the game says while a window lies over the place where it says it: one line at the foot of that window. */
export class WindowSaid {
  readonly element;
  private text: string | null = null;
  constructor(private readonly id: string) {
    this.element = uiFlex({ id, direction: 'row', width: 'grow', height: uiFixed(WINDOW_SAID_HEIGHT), shrink: 0, align: 'end', padding: { left: 2, right: 2 } }, []);
  }
  /** Says whether the words changed, so that the window knows to arrange itself. */
  say(text: string | null): boolean {
    if (text === this.text) return false;
    this.text = text;
    for (const child of [...this.element.children]) child.dispose();
    this.element.replaceChildren(text === null ? [] : [uiText(text, { id: `${this.id}:text`, overflow: 'ellipsis', align: 'center', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } })]);
    return true;
  }
}
