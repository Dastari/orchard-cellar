import type { UiElement } from '../kit/runtime/element.js';
import type { UiRoot } from '../kit/runtime/root.js';

/** Keeps the keys in place in a window whose buttons are made anew: on the same button, in the window while that one waits, and on it again after. */
export class WindowFocus {
  private back: string | null = null;
  constructor(private readonly root: UiRoot, private readonly window: UiElement, private readonly buttons: string) {}
  forget(): void { this.back = null; }
  /** `focused` had the keys before the buttons were made anew. */
  keep(focused: string | undefined): void {
    const mine = focused?.startsWith(this.buttons) === true, id = mine ? focused : focused === this.window.id ? this.back : null;
    if (id === null || id === undefined) return;
    const button = this.root.entries().find(({ element }) => element.id === id && !element.disabled)?.element;
    this.back = button === undefined ? id : null;
    if (button !== undefined || mine) this.root.focus.set(button ?? this.window);
  }
}
