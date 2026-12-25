import type { ItemStack } from '@orchard/sim';
import type { UiRect } from '../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText, pixelTextKey, withPixelTextZoom } from '../../pixel-ui.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { UI_GROUNDS, UI_STATUS_TONES, type UiStatusState } from '../skin/grounds.js';
import { uiButton } from './button.js';
import { uiTabFace, uiTabStrip } from './collections.js';
import { uiCurrency, uiCurrencyLabel, uiCurrencyWidth } from './currency.js';
import { uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { paintUiBar, paintUiStrip, uiCard, uiFact, uiHeading, uiTabWidth, UI_TAB_HEIGHT, type UiKitIconName } from './parts.js';
import type { UiSlotArt } from './slot-art.js';
import { uiText } from './text.js';
import { uiWindow, type UiWindowElement } from './window.js';

/** Something that can be done from the board. The host knows what stands behind its id. */
export interface UiWorkAction { readonly id: string; readonly label: string; /** For a button without room for the label. */ readonly short?: string; /** What the player is paid for it; stands beside the button as coins. */ readonly bronze?: number; readonly tone?: 'success' | 'danger' | 'neutral'; readonly disabled?: boolean }
export interface UiWorkJob {
  readonly id: string; readonly itemKind: string; readonly title: string;
  /** Where from and where to, by the names of the places. */ readonly way: string;
  /** Who asks. */ readonly asks: string;
  readonly bronze: number;
  /** For example "10 minutes left". */ readonly time?: string;
  /** What to do now, for a job one has taken. */ readonly next?: string;
  /** `returning`: the goods go back, for no pay. */ readonly status: 'open' | 'yours' | 'taken' | 'returning';
  /** What else it brings, for example a recipe. */ readonly extra?: string;
  readonly actions: readonly UiWorkAction[];
  /** The player said no: the job stays, folded up. */ readonly aside?: boolean;
}
export interface UiWorkSeat { readonly id: string; readonly name: string; readonly guest: string; readonly state: string; readonly eaten?: number; readonly note?: string; readonly action?: UiWorkAction }
export interface UiWorkSupper {
  readonly headline: string; readonly lines: readonly string[]; readonly good: UiStatusState; readonly served: string; readonly mood: string;
  readonly dishes: readonly { readonly name: string; readonly note: string; readonly bronze: number; readonly sprite: string; readonly out: boolean }[];
  readonly seats: readonly UiWorkSeat[]; readonly voices: readonly { readonly name: string; readonly line: string }[];
}
/** A place with work that nobody asks for by name: what can be done there, and whether the player stands there. */
export interface UiWorkPlace { readonly id: string; readonly name: string; readonly here: boolean; readonly actions: readonly UiWorkAction[] }
export interface UiWorkCart { readonly text: string; readonly actions: readonly UiWorkAction[] }
export type UiWorkTab = 'jobs' | 'supper' | 'cart' | 'places';
export interface UiWorkBoardModel {
  readonly title: string;
  /** "Jobs done for the town" and the like, at the end of the first heading. */ readonly standing: string;
  readonly jobs: readonly UiWorkJob[];
  readonly supper?: UiWorkSupper | null; readonly cart?: UiWorkCart | null; readonly places: readonly UiWorkPlace[];
  /** What the town has in store: a name and a number. */ readonly stores: readonly { readonly name: string; readonly value: string }[];
  /** What else is to be known about the places, a sentence each. */ readonly news?: readonly string[];
  /** Waits for an answer of the world. */ readonly busy?: boolean;
  /** The last answer. */ readonly said?: { readonly text: string; readonly good: boolean } | null;
}
export interface UiWorkBoardOptions {
  readonly model: UiWorkBoardModel; readonly tab?: UiWorkTab; readonly slotArt?: UiSlotArt;
  /** The id of the element with the focus, so that new content gives it back. */ readonly focused?: () => string | undefined;
  readonly onAction: (id: string) => void; readonly onClose?: () => void;
  /** Paints the picture of a dish. */ readonly dish?: (context: CanvasRenderingContext2D, bounds: UiRect, sprite: string) => void;
}
export interface UiWorkBoardElement extends UiWindowElement {
  updateBoard(model: UiWorkBoardModel): void; openTab(tab: UiWorkTab): void;
  /** `zoom`: how large the window is shown; the letters, and so the room they need, follow it. */ arrangeBoard(width: number, height: number, touch: boolean, zoom?: number): void;
  readonly boardTab: UiWorkTab;
}
const WIDE = 340, NARROW = 250, FRAME_WIDTH = 34, FRAME_HEIGHT = 52, SIDE = 92;
const NAMES: Readonly<Record<UiWorkTab, string>> = { jobs: 'Jobs', supper: 'Supper', cart: 'Cart and ferry', places: 'Lend a hand' };
const SHORT: Readonly<Record<UiWorkTab, string>> = { ...NAMES, cart: 'Cart', places: 'Help' };
const STATES: Readonly<Record<UiWorkJob['status'], { readonly state: UiStatusState; readonly icon: UiKitIconName }>> = {
  open: { state: 'ready', icon: 'info' }, yours: { state: 'working', icon: 'right' }, taken: { state: 'locked', icon: 'lock' }, returning: { state: 'needs', icon: 'left' } };

/** The board where a town hangs out its work: jobs with their pay, the supper of the inn, goods for the cart and the ferry, and
 * what can be done at the places of the town. One frame for all of it; only the page scrolls. */
export function uiWorkBoard(options: UiWorkBoardOptions): UiWorkBoardElement {
  let model = options.model, tab: UiWorkTab = options.tab ?? 'jobs', shown = '', room = { width: WIDE + FRAME_WIDTH, height: 270, touch: false, zoom: 1 };
  const tabs = (): readonly UiWorkTab[] => ['jobs', ...(model.supper ? ['supper'] as const : []), ...(model.cart ? ['cart'] as const : []), ...(model.places.length > 0 ? ['places'] as const : [])];
  const inner = () => Math.min(WIDE, Math.max(120, room.width - FRAME_WIDTH)) - 8, narrow = () => inner() < NARROW;
  const quiet = (value: string, tone: 'muted' | 'good' | 'bad' | 'warn' | 'accent' = 'muted', ground: keyof typeof UI_GROUNDS = 'paper', layout?: UiStyle): UiElement => {
    const text = uiText(value, { wrap: true, layout: { alignSelf: 'stretch', ...layout } }); text.setProps({ ink: UI_GROUNDS[ground][tone] }); return text;
  };
  /** Whether a button this wide shows all of its label. */
  const fits = (label: string, width: number): boolean => measurePixelText(label, 1, 'bold') + 12 <= width;
  /** A heading with a word at its end; without room for both the word gets a line of its own. */
  const heading = (title: string, icon: UiKitIconName, right: string, width: number, ground: keyof typeof UI_GROUNDS): UiElement[] =>
    measurePixelText(title, 1, 'bold') + measurePixelText(right) + 18 <= width ? [uiHeading(title, { icon, right })] : [uiHeading(title, { icon }), ...(right ? [quiet(right, 'muted', ground)] : [])];
  const press = (id: string, action: UiWorkAction, layout: UiStyle, width?: number): UiElement => uiButton({ id: `work.${id}`, label: action.short !== undefined && width !== undefined && !fits(action.label, width) ? action.short : action.label, ariaLabel: action.bronze === undefined ? action.label : `${action.label} for ${uiCurrencyLabel(action.bronze)}`, size: 'sm', tone: action.tone ?? 'primary', disabled: action.disabled === true || model.busy === true,
    layout: { height: uiFixed(room.touch ? 26 : 17), padding: 0, minWidth: uiFixed(0), shrink: 0, ...layout }, onPress: () => options.onAction(action.id) });
  /** A strip with its badge; the words wrap, so nothing is cut short. */
  const strip = (words: string, state: UiStatusState, icon: UiKitIconName, dark = false): UiElement => {
    const text = uiText(words, { role: 'header', wrap: true, layout: { width: 'grow' } }); if (dark) text.setProps({ ink: UI_STATUS_TONES[state].bright });
    return new UiElement({ kind: 'work-strip', label: words, style: { display: 'flex', direction: 'row', alignSelf: 'stretch', shrink: 0, padding: { left: 24, right: 6, top: 4, bottom: 4 } }, children: [text],
      paint(element, { context, art }) { if (art && !art.missingArt) paintUiStrip(context, art, element.rect, state, dark, icon); } });
  };
  const picture = (label: string, itemKind: string): UiElement => { const stack: ItemStack = { itemKind, quantity: 1 }, slot = uiSlot({ label, stack, ...(options.slotArt ? { art: options.slotArt } : {}) }); slot.focusable = false; slot.pointerMode = 'passthrough'; return slot; };

  const job = (entry: UiWorkJob): UiElement => {
    if (entry.aside) return uiCard({ kind: 'paper', layout: narrow() ? { gap: 4 } : { direction: 'row', align: 'center', gap: 6 }, children: [quiet(`${entry.title}: not for you`, 'muted', 'paper', narrow() ? {} : { width: 'grow', shrink: 1, alignSelf: 'center' }), ...entry.actions.map(action => press(`job.${entry.id}.${action.id}`, action, { width: uiFixed(SIDE) }))] });
    const { state, icon } = STATES[entry.status], mine = entry.status === 'yours' || entry.status === 'returning';
    const pay = (layout: UiStyle) => entry.status === 'returning' ? quiet('No pay', 'muted', 'paper', layout) : uiCurrency({ bronze: entry.bronze }), low = narrow(), buttons = (layout: UiStyle) => entry.actions.map(action => press(`job.${entry.id}.${action.id}`, action, layout));
    // On a phone the pay stands below the words and the buttons share a row of their own.
    return uiCard({ kind: 'paper', layout: { gap: 4 }, children: [
      uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'start', shrink: 0 }, [picture(entry.title, entry.itemKind),
        uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [uiText(entry.title, { role: 'header', wrap: true, layout: { alignSelf: 'stretch' } }), uiText(entry.way, { wrap: true, layout: { alignSelf: 'stretch' } }),
          quiet([entry.asks, entry.time].filter(Boolean).join(', ')), ...(low ? [pay({ alignSelf: 'start' })] : [])]),
        ...(low ? [] : [uiFlex({ direction: 'column', gap: 4, align: 'center', width: uiFixed(SIDE), shrink: 0 }, [pay({ alignSelf: 'center' }), ...(mine ? [] : buttons({ alignSelf: 'stretch' }))])])]),
      ...(entry.extra ? [quiet(entry.extra, 'good')] : []),
      ...(entry.next ? [strip(entry.next, state, icon)] : entry.status === 'taken' ? [strip('Someone else has this job.', state, icon)] : []),
      ...((mine || low) && entry.actions.length > 0 ? [low && !entry.actions.every(action => fits(action.label, Math.floor((inner() - 12 - 6 * (entry.actions.length - 1)) / entry.actions.length)))
        ? uiFlex({ direction: 'column', gap: 4, alignSelf: 'stretch', shrink: 0 }, buttons({ alignSelf: 'stretch' })) : uiFlex({ direction: 'row', gap: 6, justify: 'end', alignSelf: 'stretch', shrink: 0 }, buttons({ width: low ? 'grow' : uiFixed(SIDE) }))] : [])] });
  };
  const jobs = (): UiElement[] => {
    const mine = model.jobs.filter(entry => entry.status === 'yours' || entry.status === 'returning'), rest = model.jobs.filter(entry => !mine.includes(entry)).sort((a, b) => Number(a.aside === true || a.status === 'taken') - Number(b.aside === true || b.status === 'taken'));
    return [...(mine.length > 0 ? [...heading('Your job', 'check', model.standing, inner(), 'board'), ...mine.map(job)] : []),
      ...heading('Work to be had', 'list', mine.length > 0 ? '' : model.standing, inner(), 'board'), ...(rest.length > 0 ? rest.map(job) : [quiet('Nobody needs a hand just now.', 'muted', 'board')])];
  };

  /** A line of the menu: name and note wrap, so nothing is cut short. */
  const dish = (entry: UiWorkSupper['dishes'][number]): UiElement => uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0 }, [
    new UiElement({ kind: 'work-dish', label: `${entry.name}, ${entry.note}`, style: { width: uiFixed(16), height: uiFixed(18), shrink: 0 }, paint({ rect: r }, { context }) {
      context.save(); if (entry.out) context.globalAlpha *= .5; options.dish?.(context, { x: r.x, y: r.y + 1, width: 16, height: 16 }, entry.sprite); context.restore(); } }),
    uiFlex({ direction: 'column', gap: 0, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [entry.out ? quiet(entry.name) : uiText(entry.name, { role: 'header', wrap: true, layout: { alignSelf: 'stretch' } }), quiet(entry.note)]), uiCurrency({ bronze: entry.bronze })]);
  const seat = (entry: UiWorkSeat): UiElement => uiCard({ kind: 'paper', layout: { gap: 2 }, children: [
    uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0 }, [uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [uiText(entry.name, { role: 'header', wrap: true, layout: { alignSelf: 'stretch' } }), quiet(`${entry.guest}. ${entry.state}`)]),
      ...(entry.action && !narrow() ? [press(`seat.${entry.id}`, entry.action, { width: uiFixed(SIDE) })] : [])]),
    ...(entry.action && narrow() ? [press(`seat.${entry.id}`, entry.action, { alignSelf: 'stretch' })] : []),
    ...(entry.eaten === undefined ? [] : [new UiElement({ kind: 'meter', label: `Eaten: ${Math.round(entry.eaten * 100)} percent`, style: { height: uiFixed(8), alignSelf: 'stretch', shrink: 0 }, paint(element, { context, art }) { if (art && !art.missingArt) paintUiBar(context, art, element.rect, entry.eaten!); } })]),
    ...(entry.note ? [quiet(entry.note)] : [])] });
  const supper = (now: UiWorkSupper): UiElement[] => [strip(now.headline, now.good, now.good === 'needs' ? 'warn' : 'flame', true), ...now.lines.map(line => quiet(line, 'muted', 'board')),
    ...heading('On the menu', 'flame', now.served, inner(), 'board'), uiCard({ kind: 'paper', layout: { gap: 2 }, children: now.dishes.map(dish) }),
    ...heading('Tables', 'list', now.mood, inner(), 'board'), ...now.seats.map(seat),
    ...(now.voices.length > 0 ? [uiHeading('What they say', { icon: 'info' }), uiCard({ kind: 'paper', children: now.voices.map(voice => uiFlex({ direction: 'column', gap: 0, alignSelf: 'stretch', shrink: 0 }, [uiText(voice.name, { role: 'header' }), quiet(voice.line)])) })] : [])];
  const cart = (now: UiWorkCart): UiElement[] => [uiCard({ kind: 'paper', layout: { gap: 6 }, children: [uiText(now.text, { wrap: true, layout: { alignSelf: 'stretch' } }), uiFlex({ direction: 'row', gap: 6, wrap: true, alignSelf: 'stretch', shrink: 0 }, now.actions.map(action => press(`cart.${action.id}`, action, { width: uiFixed(Math.max(SIDE, measurePixelText(action.label, 1, 'bold') + 16)) })))] })];
  const place = (entry: UiWorkPlace): UiElement => { const width = Math.floor((inner() - 12 - 6) / 2), wide = width * 2 + 6;
    return uiCard({ kind: 'paper', layout: { gap: 4 }, children: [...heading(entry.name, entry.here ? 'check' : 'lock', entry.here ? 'You are here' : 'Go there first', inner() - 12, 'paper'),
      uiFlex({ direction: 'row', gap: 6, wrap: true, alignSelf: 'stretch', shrink: 0 }, entry.actions.map(action => {
        const id = `place.${entry.id}.${action.id}`, order = { ...action, disabled: action.disabled === true || !entry.here }, coins = action.bronze === undefined ? 0 : uiCurrencyWidth(action.bronze) + 4, room = fits(action.label, width - coins) ? width : wide;
        const button = press(id, order, { width: uiFixed(room - coins) }, room - coins); return coins === 0 ? button : uiFlex({ direction: 'row', gap: 4, align: 'center', width: uiFixed(room), shrink: 0 }, [button, uiCurrency({ bronze: action.bronze! })]);
      }))] }); };
  const places = (): UiElement[] => [...[...model.places].sort((a, b) => Number(b.here) - Number(a.here)).map(place), ...(model.stores.length + (model.news?.length ?? 0) > 0 ? [uiHeading('In store', { icon: 'box' }), uiCard({ kind: 'paper', layout: { gap: 2 }, children: [...model.stores.map(({ name, value }) => uiFact({ name, value })), ...(model.news ?? []).map(line => quiet(line))] })] : [])];

  const strips = uiTabStrip(), page = uiScrollArea({ id: 'work.page', label: 'Work', width: 'grow', grow: 1, gap: 4, padding: { right: 8 } });
  const answer = new UiElement({ kind: 'work-answer', style: { height: uiFixed(12), grow: 1 }, paint(element, { context, art }) {
    if (!art) return; const r = element.rect, text = model.busy ? 'Asking...' : model.said?.text ?? '', ground = UI_GROUNDS.board;
    drawPixelText(context, art.pixel, fitPixelText(text, r.width, 1, 'body'), r.x, r.y + 3, { color: model.busy ? ground.muted : model.said?.good === false ? ground.bad : ground.good });
  } });
  const again = uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 });
  const body = uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [strips, page, again]);
  const window = uiWindow({ id: 'work-board', title: model.title, frame: 'notice', onClose: options.onClose, layout: { direction: 'column' }, children: [body] });

  const find = (from: UiElement, id: string): UiElement | undefined => { for (const child of from.children) { if (child.id === id && !child.disabled) return child; const found = find(child, id); if (found) return found; } return undefined; };
  const fill = (): void => {
    const all = tabs(); if (!all.includes(tab)) { tab = 'jobs'; page.scroll.y = 0; }
    const now = JSON.stringify([model, tab, room, pixelTextKey()]); if (now === shown) return; shown = now;
    const focused = options.focused?.();
    window.setWindowTitle(model.title); answer.label = model.said?.text ?? '';
    for (const child of [...strips.children, ...page.children, ...again.children]) if (child !== answer) child.dispose();
    const named = (names: typeof NAMES) => all.map(name => [name, name === 'jobs' ? `${NAMES.jobs} ${model.jobs.filter(entry => entry.status !== 'taken' && !entry.aside).length}` : names[name]] as const);
    const whole = named(NAMES).reduce((sum, [, label]) => sum + uiTabWidth({ label }) + 2, 0) <= inner();
    strips.replaceChildren(named(whole ? NAMES : SHORT).map(([name, label]) => {
      return uiButton({ id: `work.tab.${name}`, label, layout: { width: uiFixed(uiTabWidth({ label })), height: uiFixed(UI_TAB_HEIGHT), shrink: 0 }, face: uiTabFace(() => tab === name), onPress: () => openTab(name) }); }));
    page.replaceChildren(tab === 'supper' && model.supper ? supper(model.supper) : tab === 'cart' && model.cart ? cart(model.cart) : tab === 'places' ? places() : jobs());
    // On a phone the answer stands above the button and wraps.
    const low = narrow(), words = model.busy ? 'Asking...' : model.said?.text ?? ''; again.setStyle(low ? { direction: 'column', align: 'end' } : { direction: 'row', align: 'center' });
    again.replaceChildren([...(low ? words ? [quiet(words, model.busy ? 'muted' : model.said?.good === false ? 'bad' : 'good', 'board')] : [] : [answer]), press('again', { id: 'check', label: 'Look again', tone: 'neutral' }, { width: uiFixed(SIDE) })]);
    if (focused?.startsWith('work.')) (find(window, focused) ?? window).requestFocus();
  };
  const show = (): void => withPixelTextZoom(room.zoom, fill);
  const openTab = (next: UiWorkTab): void => { if (next === tab || !tabs().includes(next)) return; tab = next; page.scroll.y = 0; show(); };
  const arrange = (): void => { body.setStyle({ width: uiFixed(inner() + 8), height: uiFixed(Math.max(96, Math.min(room.touch && room.height > 400 ? 420 : 252, room.height - FRAME_HEIGHT))) }); show(); };
  window.focusable = true; arrange();
  return Object.defineProperty(Object.assign(window, {
    updateBoard(next: UiWorkBoardModel) { model = next; show(); }, openTab,
    arrangeBoard(width: number, height: number, touch: boolean, zoom = 1) { if (width === room.width && height === room.height && touch === room.touch && zoom === room.zoom) { show(); return; } room = { width, height, touch, zoom }; arrange(); },
  }), 'boardTab', { get: () => tab }) as typeof window & UiWorkBoardElement;
}
