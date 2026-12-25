import type { UiKitArt } from './kit/components/art.js';
import { uiButton } from './kit/components/button.js';
import { uiFlex } from './kit/components/layout.js';
import { uiText } from './kit/components/text.js';
import { uiWindow } from './kit/components/window.js';
import { uiFixed } from './kit/layout/box.js';
import { UiRoot } from './kit/runtime/root.js';

export type FarmVisitorAnswer = 'visit' | 'friend' | 'no';
export interface FarmVisitorAsk { readonly key: string; readonly name: string }

/** The note a farmer reads when somebody knocks: let them in for now, let them in for good, or not today. It opens only
 * when the farmer answers the knock, and closes by itself when whoever knocked has gone. */
export class FarmVisitorCard {
  readonly root: UiRoot;
  #ask: FarmVisitorAsk | null = null;
  readonly #words = uiText('', { wrap: true, layout: { width: 'grow' } });
  readonly #window;

  constructor(art: UiKitArt, private readonly answer: (ask: FarmVisitorAsk, answer: FarmVisitorAnswer) => void) {
    this.root = new UiRoot({ art, scale: 1, label: 'Somebody knocks' });
    const say = (answer: FarmVisitorAnswer, label: string, tone: 'primary' | 'success' | 'danger') =>
      uiButton({ id: `farm-visitor.${answer}`, label, tone, layout: { width: 'grow' }, onPress: () => { this.#say(answer); } });
    this.#window = uiWindow({ id: 'farm-visitor', title: 'Somebody knocks', frame: 'notice', onClose: () => { this.close(); },
      layout: { direction: 'column', gap: 6, width: uiFixed(196), maxWidth: { mode: 'percent', fraction: 1 } },
      children: [this.#words, uiFlex({ direction: 'column', gap: 4, alignSelf: 'stretch' }, [
        say('visit', 'Come in', 'success'), say('friend', 'Come in, always', 'primary'), say('no', 'Not today', 'danger')])] });
    Object.assign(this.#window.hooks, { onDismiss: () => { this.close(); } });
    this.#window.setProps({ singlePointer: true });
    this.#window.setStyle({ visible: false });
    // In the middle of the screen, like every other question.
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [this.#window]));
  }
  get active(): boolean { return this.#ask !== null; }
  open(ask: FarmVisitorAsk): void {
    this.#ask = ask;
    this.#words.setProps({ text: `${ask.name} stands at your farm and would like to come in. Friends may come whenever friends are welcome.` });
    this.#window.setStyle({ visible: true });
  }
  close(): void { this.#ask = null; this.#window.setStyle({ visible: false }); this.root.focus.set(null); this.root.input.clearHover(); }
  /** `waiting`: the keys of those who still stand there. */
  update(width: number, height: number, waiting: ReadonlySet<string>): void {
    this.root.resize(width, height, 1);
    if (this.#ask !== null && !waiting.has(this.#ask.key)) this.close();
  }
  draw(context: CanvasRenderingContext2D, now = performance.now()): void { if (this.active) this.root.drawInContext(context, now); }
  dispose(): void { this.root.dispose(); }
  #say(answer: FarmVisitorAnswer): void { const ask = this.#ask; if (ask === null) return; this.close(); this.answer(ask, answer); }
}
