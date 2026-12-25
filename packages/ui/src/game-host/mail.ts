import type { ContentRegistry } from '@orchard/sim';
import type { LoadedAsset } from '../assets.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiCurrency } from '../kit/components/currency.js';
import { uiInput, uiTextArea } from '../kit/components/input.js';
import { uiFlex, uiScrollArea } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { CanvasTextEditor } from '../kit/runtime/text-editor.js';
import { mailParcelRows, mailSpeedButtons, type GameMailExpress, type GameMailParcels, type GameParcelChoice, type GameParcelStack } from './mail-parcels.js';
import { WindowFocus } from './window-focus.js';
import { WINDOW_SAID_HEIGHT, WindowSaid } from './window-said.js';

export interface GameLetter {
  readonly id: string; readonly from: string;
  /** What it is about; letters of players have no title. */
  readonly title: string; readonly when: string; readonly read: boolean;
  /** Empty until it was opened. */
  readonly text: string;
  readonly bill: { readonly bronze: bigint; readonly paid: boolean } | null;
  /** Written by a player: one can answer, or take no more from them. */
  readonly player: boolean;
}
export interface GameMailModel {
  readonly title: string;
  readonly letters: readonly GameLetter[];
  /** How many letters are on their way here. */
  readonly coming: number;
  readonly write: { readonly friends: readonly string[]; readonly stampBronze: bigint; readonly minutes: number; readonly express: GameMailExpress; readonly mostCharacters: number };
  readonly purseBronze: bigint;
  readonly friendsOnly: boolean;
  readonly shutOut: readonly { readonly id: string; readonly name: string }[];
  readonly parcels: GameMailParcels;
}
export interface GameLetterDraft { readonly to: string; /** The letter it answers, as long as the name was not changed. */ readonly answers: string | null; readonly text: string; readonly express: boolean }
/** Each settles when the world has answered. */
export interface GameMailOptions {
  readonly artwork: Readonly<Record<string, LoadedAsset>>;
  readonly contentRegistry: () => ContentRegistry | undefined;
  readonly onOpen: (letter: string) => Promise<void>;
  readonly onDrop: (letter: string) => Promise<void>;
  readonly onPay: (letter: string) => Promise<void>;
  readonly onShutOut: (letter: string) => Promise<void>;
  readonly onLetIn: (row: string) => Promise<void>;
  readonly onFriendsOnly: (friendsOnly: boolean) => Promise<void>;
  readonly onSend: (draft: GameLetterDraft) => Promise<void>;
  readonly onSendParcel: (friend: string, stack: GameParcelStack, express: boolean) => Promise<void>;
  readonly onTake: (parcel: string) => Promise<void>;
  readonly onClose: () => void;
}
const WIDE = 312, SIDE = 84, MOST_NAME = 48;
type Page = 'letters' | 'write' | 'parcels';

/** The mail, at a mailbox: the letters that came, one to write, and the parcels. */
export class GameMail {
  readonly root: UiRoot;
  private model: GameMailModel | null = null;
  private shown = '';
  private waiting: string | null = null;
  private page: Page = 'letters';
  /** The letter that lies open, and what was pressed once and asks again. */
  private letter: string | null = null;
  private asked: string | null = null;
  private answers: { readonly id: string; readonly name: string } | null = null;
  private express = false;
  private hint: string | null = null;
  private choice: GameParcelChoice = { friend: null, stack: null, express: false };
  /** The words stay while the window is open, whatever page is looked at, and when it is opened again before they were sent. */
  private readonly to = new CanvasTextEditor({ maxLength: MOST_NAME });
  private text = new CanvasTextEditor({ multiline: true, maxLength: 600 });
  private mostCharacters = 600;
  private readonly pages = uiFlex({ id: 'mail:pages', direction: 'row', gap: 4, width: 'grow', shrink: 0, padding: { bottom: 8 } });
  private readonly list = uiScrollArea({ id: 'mail:list', width: 'grow', height: 'fit', gap: 6, maxHeight: uiFixed(240) });
  private readonly said = new WindowSaid('mail:said');
  private readonly window;
  private readonly keys: WindowFocus;
  constructor(art: UiKitArt, private readonly options: GameMailOptions) {
    this.root = new UiRoot({ art, scale: 1, label: 'Mail' });
    this.window = uiWindow({ id: 'mail-window', title: 'Mailbox', frame: 'letter', onClose: () => options.onClose(), layout: { direction: 'column' },
      children: [uiFlex({ direction: 'column', width: uiFixed(WIDE), maxWidth: { mode: 'percent', fraction: 1 } }, [this.pages, this.list, this.said.element])] });
    this.window.focusable = true;
    this.keys = new WindowFocus(this.root, this.window, 'mail:');
    this.window.setStyle({ visible: false, zLayer: 'modal' });
    this.root.mount(new UiElement({ id: 'mail.stage', style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow' }, children: [this.window],
      onKeyCapture: (event) => {
        if (this.model === null) return false;
        if (event.key === 'Escape') { if (!event.repeat) { if (this.letter !== null && this.page === 'letters') this.look(null); else options.onClose(); } return true; }
        return event.repeat === true && event.key === 'Enter' && this.page !== 'write';
      } }));
  }
  get open(): boolean { return this.model !== null; }
  /** `null` closes the window. `said` is what the game says now: the window lies over the place where it says it. */
  update(model: GameMailModel | null, view: { readonly width: number; readonly height: number }, said: string | null = null): void {
    const opened = this.model === null && model !== null;
    if (model === null && this.model !== null) { this.root.input.cancelPointers(); this.root.focus.set(null); this.keys.forget(); this.shown = ''; this.page = 'letters'; this.letter = null; this.asked = null; this.hint = null; this.choice = { friend: null, stack: null, express: false }; }
    this.model = model;
    this.window.setStyle({ visible: model !== null });
    if (model === null) return;
    if (model.write.mostCharacters !== this.mostCharacters) { this.mostCharacters = model.write.mostCharacters; this.text = new CanvasTextEditor({ multiline: true, maxLength: this.mostCharacters, value: this.text.snapshot().value.slice(0, this.mostCharacters) }); }
    this.root.resize(view.width, view.height);
    this.window.setStyle({ maxWidth: uiFixed(Math.max(0, view.width - 8)), maxHeight: uiFixed(Math.max(0, view.height - 8)) });
    this.list.setStyle({ maxHeight: uiFixed(Math.max(48, Math.min(280, view.height - 80 - WINDOW_SAID_HEIGHT))) });
    const told = this.said.say(said);
    this.show(); if (told) this.root.arrange();
    if (opened) this.root.focus.set(this.window);
  }
  draw(context: CanvasRenderingContext2D): void { if (this.model !== null) this.root.drawInContext(context); }
  dispose(): void { this.model = null; this.root.dispose(); }

  private show(): void {
    const model = this.model!, unread = model.letters.filter(({ read }) => !read).length, ready = model.parcels.incoming.filter((parcel) => parcel.ready).length;
    // A letter that was thrown away lies open no more, and a stack that has gone is chosen no more.
    if (this.letter !== null && !model.letters.some(({ id }) => id === this.letter)) this.letter = null;
    if (!model.parcels.bag.some(({ id }) => id === this.choice.stack)) this.choice = { ...this.choice, stack: null };
    // Only what the page shows: a field in which somebody writes is not made anew because a letter came.
    const seen = this.page === 'write' ? [model.write, model.purseBronze, this.express, this.hint] : this.page === 'parcels' ? [model.parcels, this.choice] : [model.letters, model.coming, model.friendsOnly, model.shutOut, model.purseBronze, this.letter, this.asked];
    const now = JSON.stringify([model.title, this.page, unread, ready, this.waiting, seen], (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value);
    if (now === this.shown) return;
    this.shown = now; this.window.setWindowTitle(model.title);
    const focused = this.root.focus.current?.id, scrolled = this.list.scroll.y;
    for (const child of [...this.pages.children, ...this.list.children]) child.dispose();
    const count = (label: string, number: number) => number === 0 ? label : `${label} ${number}`;
    this.pages.replaceChildren(([['letters', count('Letters', unread)], ['write', 'Write'], ['parcels', count('Parcels', ready)]] as const).map(([page, label]) => (
      uiButton({ id: `mail:page:${page}`, size: 'sm', tone: this.page === page ? 'success' : 'neutral', label, layout: { width: 'grow' }, onPress: () => this.turn(page) }))));
    const letter = model.letters.find(({ id }) => id === this.letter);
    this.list.replaceChildren(this.page === 'write' ? this.writing(model) : this.page === 'letters' ? letter === undefined ? this.letters(model) : this.reading(letter, model)
      : mailParcelRows(model.parcels, this.choice, { artwork: this.options.artwork, contentRegistry: this.options.contentRegistry, waiting: this.waiting,
        choose: (choice) => { this.choice = { ...this.choice, ...choice }; this.show(); }, send: () => this.sendParcel(), take: (id) => this.wait(id, () => this.options.onTake(id)) }));
    this.root.arrange(); this.list.scroll.y = Math.min(scrolled, this.list.scroll.maxY);
    this.keys.keep(focused);
  }
  private turn(page: Page): void { this.page = page; this.letter = null; this.asked = null; this.hint = null; this.list.scroll.y = 0; this.show(); }
  private look(letter: GameLetter | null): void {
    this.letter = letter?.id ?? null; this.asked = null; this.list.scroll.y = 0; this.show();
    if (letter !== null && !letter.read) this.wait('open', () => this.options.onOpen(letter.id));
  }
  /** Shows that one thing is on its way to the world, until it has answered. */
  private wait(what: string, act: () => Promise<void>, then: () => void = () => undefined): void {
    if (this.waiting !== null || this.model === null) return;
    this.waiting = what; this.asked = null; this.show();
    const settled = (well: boolean) => () => { this.waiting = null; if (well) then(); if (this.model !== null) this.show(); };
    void act().then(settled(true), settled(false));
  }
  /** The first press asks, the second does it. */
  private twice(what: string, act: () => void): void { if (this.asked === what) act(); else { this.asked = what; this.show(); } }

  private line(children: readonly UiElement[]): UiElement { return uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 2, right: 2 } }, children); }
  private words(text: string): UiElement { return uiFlex({ direction: 'column', width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, [uiText(text, { wrap: true, layout: { width: 'grow' } })]); }
  private button(id: string, label: string, act: () => void, options: { readonly good?: boolean; readonly ariaLabel?: string; readonly off?: boolean; readonly wide?: boolean } = {}): UiElement {
    return uiButton({ id: `mail:${id}`, size: 'sm', tone: options.good === true ? 'success' : 'neutral', label, ariaLabel: options.ariaLabel ?? label, disabled: options.off === true || this.waiting !== null, loading: this.waiting === id,
      layout: { ...(options.wide === true ? { width: 'grow' as const } : { width: uiFixed(SIDE) }), shrink: 0 }, onPress: act });
  }
  private letters(model: GameMailModel): readonly UiElement[] {
    const fast = model.coming === 0 ? [] : [this.words(model.coming === 1 ? 'A letter is on its way to you.' : `${model.coming} letters are on their way to you.`)];
    return [
      ...(model.letters.length === 0 && model.coming === 0 ? [this.words('No letters. Write one, and perhaps somebody answers.')] : []), ...fast,
      ...model.letters.map((letter) => this.line([
        uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [
          uiText(letter.from, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }),
          uiText([letter.title, letter.bill === null ? '' : letter.bill.paid ? 'paid' : 'a bill', letter.when].filter((part) => part !== '').join(', '), { overflow: 'ellipsis', layout: { width: 'grow' } })]),
        this.button(`letter:${letter.id}`, letter.read ? 'Read again' : 'Open', () => this.look(letter), { good: !letter.read, ariaLabel: `${letter.read ? 'Read again' : 'Open'}: from ${letter.from}` })])),
      this.line([uiText('Who may write to you', { role: 'header' })]),
      uiFlex({ direction: 'row', gap: 4, width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, ([['everybody', 'Everybody', false], ['friends', 'Friends only', true]] as const).map(([id, label, only]) => (
        this.button(`from:${id}`, label, () => { if (only !== model.friendsOnly) this.wait(`from:${id}`, () => this.options.onFriendsOnly(only)); }, { good: only === model.friendsOnly, wide: true })))),
      ...model.shutOut.map(({ id, name }) => this.line([uiText(`Nothing from ${name}`, { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }),
        this.button(`in:${id}`, 'Allow again', () => this.wait(`in:${id}`, () => this.options.onLetIn(id)), { ariaLabel: `Allow letters from ${name} again` })])),
    ];
  }
  private reading(letter: GameLetter, model: GameMailModel): readonly UiElement[] {
    const { bill } = letter, open = bill !== null && !bill.paid;
    return [
      this.line([uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [
        uiText(letter.title === '' ? `From ${letter.from}` : letter.title, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }),
        uiText(letter.title === '' ? letter.when : `${letter.from}, ${letter.when}`, { role: 'caption', overflow: 'ellipsis', layout: { width: 'grow' } })]),
      this.button('back', 'Back', () => this.look(null))]),
      uiFlex({ id: 'mail:words', direction: 'column', width: 'grow', shrink: 0, padding: { left: 2, right: 2, top: 4, bottom: 4 } }, letter.text.split('\n').map((row) => uiText(row === '' ? ' ' : row, { wrap: true, layout: { width: 'grow' } }))),
      ...(bill === null ? [] : [this.line([uiText(bill.paid ? 'Paid' : 'To pay', { role: 'header', layout: { grow: 1 } }), uiCurrency({ bronze: bill.bronze }),
        ...(bill.paid ? [] : [this.button('pay', this.asked === 'pay' ? 'Really?' : 'Pay', () => this.twice('pay', () => this.wait('pay', () => this.options.onPay(letter.id))), { good: true, off: model.purseBronze < bill.bronze })])])]),
      uiFlex({ direction: 'row', wrap: true, gap: 4, width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, [
        ...(letter.player ? [this.button('answer', 'Answer', () => this.answer(letter), { good: true })] : []),
        ...(open ? [] : [this.button('drop', this.asked === 'drop' ? 'Really?' : 'Throw away', () => this.twice('drop', () => this.wait('drop', () => this.options.onDrop(letter.id))))]),
        ...(letter.player ? [this.button('shut', this.asked === 'shut' ? 'Really?' : 'No more', () => this.twice('shut', () => this.wait('shut', () => this.options.onShutOut(letter.id))), { ariaLabel: `Take no more letters from ${letter.from}` })] : []),
      ]),
    ];
  }
  private answer(letter: GameLetter): void { this.to.setValue(letter.from); this.answers = { id: letter.id, name: letter.from }; this.turn('write'); }
  private writing(model: GameMailModel): readonly UiElement[] {
    const { write } = model, price = write.stampBronze + (this.express ? write.express.bronze : 0n);
    return [
      this.line([uiText('To', { role: 'header', layout: { width: uiFixed(24), shrink: 0 } }), uiInput({ id: 'mail:to', label: 'To', placeholder: 'The name of a character', editor: this.to, size: 'sm', layout: { width: 'grow' } })]),
      ...(write.friends.length === 0 ? [] : [uiFlex({ direction: 'row', wrap: true, gap: 4, width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, write.friends.map((name) => (
        uiButton({ id: `mail:friend:${name}`, size: 'sm', tone: 'neutral', label: name, ariaLabel: `To ${name}`, layout: { shrink: 0 }, onPress: () => { this.to.setValue(name); this.answers = null; this.root.arrange(); } }))))]),
      uiFlex({ direction: 'column', width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, [uiTextArea({ id: 'mail:text', label: 'Your letter', placeholder: 'Your letter', editor: this.text, rows: 7 })]),
      mailSpeedButtons('letter', write.minutes, write.express, this.express, (fast) => { this.express = fast; this.show(); }),
      this.line([uiText(this.hint ?? 'The stamp costs', { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }), uiCurrency({ bronze: price }),
        this.button('send-letter', 'Send', () => this.sendLetter(), { good: true, ariaLabel: 'Send the letter', off: model.purseBronze < price })]),
    ];
  }
  private sendLetter(): void {
    const to = this.to.snapshot().value.trim(), text = this.text.snapshot().value;
    this.hint = to === '' ? 'Who is it for?' : text.trim() === '' ? 'There is nothing in it yet' : null;
    if (this.hint !== null) { this.show(); return; }
    this.wait('send-letter', () => this.options.onSend({ to, answers: this.answers?.name === to ? this.answers.id : null, text, express: this.express }), () => { this.to.setValue(''); this.text.setValue(''); this.answers = null; });
  }
  private sendParcel(): void {
    const { friend, stack: chosen, express } = this.choice, stack = this.model?.parcels.bag.find(({ id }) => id === chosen);
    if (friend !== null && stack !== undefined) this.wait('send', () => this.options.onSendParcel(friend, stack, express));
  }
}
