import type { UiKitArt } from './kit/components/art.js';
import { uiButton } from './kit/components/button.js';
import { uiFlex } from './kit/components/layout.js';
import { uiText } from './kit/components/text.js';
import { uiWindow } from './kit/components/window.js';
import { uiFixed } from './kit/layout/box.js';
import { UiRoot } from './kit/runtime/root.js';

export type FarmVisitorAnswer = 'visit' | 'friend' | 'no';
export interface FarmVisitorAsk { readonly key: string; readonly name: string }

/** A question about something in reach. Close if the subject goes away. */
export class NoticeCard<Ask extends { readonly key: string }, Answer extends string> {
  readonly root: UiRoot;
  #ask: Ask | null = null;
  readonly #words = uiText('', { wrap: true, layout: { width: 'grow' } });
  readonly #window;

  constructor(art: UiKitArt, id: string, title: string, private readonly words: (ask: Ask) => string,
    choices: readonly (readonly [Answer, string, 'primary' | 'success' | 'danger'])[],
    private readonly answer: (ask: Ask, answer: Answer) => void) {
    this.root = new UiRoot({ art, scale: 1, label: title });
    const say = (answer: Answer, label: string, tone: 'primary' | 'success' | 'danger') =>
      uiButton({ id: `${id}.${answer}`, label, tone, layout: { width: 'grow' }, onPress: () => { this.#say(answer); } });
    this.#window = uiWindow({ id, title, frame: 'notice', onClose: () => { this.close(); },
      layout: { direction: 'column', gap: 6, width: uiFixed(196), maxWidth: { mode: 'percent', fraction: 1 } },
      children: [this.#words, uiFlex({ direction: 'column', gap: 4, alignSelf: 'stretch' }, choices.map(choice => say(...choice)))] });
    Object.assign(this.#window.hooks, { onDismiss: () => { this.close(); } });
    this.#window.setProps({ singlePointer: true });
    this.#window.setStyle({ visible: false });
    // In the middle of the screen, like every other question.
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [this.#window]));
  }
  get active(): boolean { return this.#ask !== null; }
  open(ask: Ask): void {
    this.#ask = ask;
    this.#words.setProps({ text: this.words(ask) });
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
  #say(answer: Answer): void { const ask = this.#ask; if (ask === null) return; this.close(); this.answer(ask, answer); }
}

export class FarmVisitorCard extends NoticeCard<FarmVisitorAsk, FarmVisitorAnswer> {
  constructor(art: UiKitArt, answer: (ask: FarmVisitorAsk, answer: FarmVisitorAnswer) => void) {
    super(art, 'farm-visitor', 'Somebody knocks',
      ask => `${ask.name} stands at your farm and would like to come in. Friends may come whenever friends are welcome.`,
      [['visit', 'Come in', 'success'], ['friend', 'Come in, always', 'primary'], ['no', 'Not today', 'danger']], answer);
  }
}
