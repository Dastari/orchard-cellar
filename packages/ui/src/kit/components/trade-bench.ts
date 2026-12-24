import type { ItemStack } from '@orchard/sim';
import type { LoadedAsset } from '../../assets.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { UI_STATUS_TONES, type UiStatusState } from '../skin/grounds.js';
import { uiElementGround } from './art.js';
import { uiButton } from './button.js';
import { uiList, uiTabFace, uiTabStrip } from './collections.js';
import { paintUiItemPicture, uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { paintUiKitIcon, paintUiRowWash, paintUiStrip, uiCard, uiFact, uiHeading, uiSunkFace, uiTabWidth, UI_TAB_HEIGHT } from './parts.js';
import { uiCountOf } from './machine/stations.js';
import { uiScrollFade } from './scroll-fade.js';
import { uiSlotArt } from './slot-art.js';
import { uiText } from './text.js';
import { uiWindow, type UiWindowElement } from './window.js';

/** One thing a bench makes, as plain data. The host works all of it out; the window only shows it. */
export interface UiTradeBenchPiece {
  readonly id: string; readonly name: string; readonly output: ItemStack;
  /** The tab it stands under. */ readonly group: string;
  /** The line under its name, for example "Smithing, level 10". */ readonly line: string;
  /** What the finished piece does, one short line each. */ readonly gives: readonly string[];
  /** The quality it comes out in. Always shown, so a later step that raises it has its place. */
  readonly quality: string;
  readonly needs: readonly { readonly itemKind: string; readonly name: string; readonly needed: number; readonly carried: number }[];
  /** How often the carried goods are enough. */ readonly pieces: number;
  /** Journeyman experience for one piece, and the part of it that comes from it being the first of its kind. */
  readonly experience: number; readonly firstBonus: number;
  /** How many times a first piece counts, from balance content. */ readonly firstPieceFactor?: number;
  /** Trade book record for this piece's trade: distinct pieces made so far out of the trade's total. */
  readonly tradeBook?: { readonly name: string; readonly made: number; readonly total: number };
  /** For a piece that can be forged hot: whether a hearth stands near enough, and the experience for clean work. */
  readonly forge?: { readonly near: boolean; readonly experience: number };
  /** Why it cannot be made here, whatever is carried. */ readonly locked?: string;
}
export interface UiTradeBenchModel {
  readonly id: string; readonly title: string;
  readonly pieces: readonly UiTradeBenchPiece[]; readonly selected: string | null;
  /** A making that the server has not answered yet. */ readonly pending?: boolean;
  /** Shown at the Bookbinder's Bench when spell pages & grimoires are enabled. */ readonly showBinding?: boolean;
}
export interface UiTradeBenchOptions {
  readonly model: UiTradeBenchModel;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>; readonly iconAnimation?: (item: ItemStack) => string;
  readonly onSelect: (id: string) => void; readonly onMake: (id: string, pieces: number) => void;
  /** Lays the piece on the anvil to forge it hot. */ readonly onForge?: (id: string) => void;
  /** Opens the page mending & chapter binding view on the Bookbinder's Bench. */ readonly onOpenBinding?: () => void;
  readonly onClose?: () => void;
}
export interface UiTradeBenchElement extends UiWindowElement {
  updateBench(model: UiTradeBenchModel): void;
  /** The room there is, in logical pixels. Beside each other when it is wide enough, else the list above the piece. */
  arrangeBench(width: number, height: number, touch: boolean): void;
}
const ALL = 'All', READY = 'Ready';
/** Widths of the list and of the piece beside each other, and what the frame takes around them. */
const LIST = 148, PIECE = 166, GAP = 6, FRAME_WIDTH = 34, FRAME_HEIGHT = 48, BODY = 226;
/** A finger needs more room than a pointer. */
const ROW = 17, TOUCH_ROW = 21;

const FACTOR_WORDS: Readonly<Record<number, string>> = { 2: 'twice', 3: 'three times', 4: 'four times', 5: 'five times' };
const firstPieceNote = (factor = 5) => `Your first one counts ${FACTOR_WORDS[factor] ?? `${factor} times`}.`;

const shortOf = (piece: UiTradeBenchPiece) => piece.needs.find(need => need.carried < need.needed);
function stateOf(piece: UiTradeBenchPiece): { readonly state: UiStatusState; readonly text: string } {
  if (piece.locked) return { state: 'locked', text: piece.locked };
  const short = shortOf(piece);
  if (short) return { state: 'needs', text: `Missing ${uiCountOf(short.needed - short.carried, short.name)}` };
  return { state: 'ready', text: piece.pieces > 1 ? `Enough for ${piece.pieces}` : 'You have all it needs' };
}

/** The one window of every trade bench: what can be made here, and for the chosen piece what it needs and what comes
 * out. Making takes the goods from the bag and the belt, so there is no pattern to lay out. */
export function uiTradeBench(options: UiTradeBenchOptions): UiTradeBenchElement {
  let model = options.model, tab = ALL, tabsKey = '', listKey = '', pieceKey = '', room = { width: LIST + PIECE + GAP + FRAME_WIDTH, height: BODY + FRAME_HEIGHT, touch: false }, wide = true;
  const items = uiSlotArt({ artwork: options.artwork, iconAnimation: options.iconAnimation });
  const low = () => room.height < 240;
  const chosen = () => model.pieces.find(piece => piece.id === model.selected) ?? null;
  const shown = () => model.pieces.filter(piece => tab === ALL || (tab === READY ? piece.pieces > 0 && !piece.locked : piece.group === tab));

  const strip = uiTabStrip();
  const refreshTabs = () => {
    const ready = model.pieces.some(piece => piece.pieces > 0 && !piece.locked), groups = [...new Set(model.pieces.map(piece => piece.group))];
    if (tab !== ALL && tab !== READY && !groups.includes(tab)) tab = ALL;
    const names = [ALL, READY, ...(groups.length > 1 ? groups : [])], key = names.join('|');
    if (key !== tabsKey) {
      tabsKey = key; for (const child of [...strip.children]) child.dispose();
      for (const name of names) strip.append(uiButton({ id: `${model.id}.tab.${name}`, label: name, layout: { width: uiFixed(uiTabWidth({ label: name })), height: uiFixed(UI_TAB_HEIGHT), shrink: 0 },
        face: uiTabFace(() => tab === name), onPress: () => { if (tab === name) return; tab = name; const rows = shown(); if (rows[0] && !rows.some(piece => piece.id === model.selected)) choose(rows[0].id); refresh(true); } }));
    }
    for (const child of strip.children) if (child.id === `${model.id}.tab.${READY}`) child.setDisabled(!ready && tab !== READY);
  };

  /** A line of the list: the picture, the name, and a tick when everything for it is there. */
  const row = (piece: UiTradeBenchPiece): UiElement => new UiElement({ kind: 'bench-row', label: `${piece.name}. ${stateOf(piece).text}`, style: { width: 'grow', height: 'grow' },
    paint(element, { context, art, hovered }) {
      if (!art || art.missingArt) return; const r = element.rect, ground = uiElementGround(element) ?? UI_GROUNDS.smoked, selected = piece.id === model.selected, able = piece.pieces > 0 && !piece.locked;
      paintUiRowWash(context, r, { selected, hovered }, ground);
      const middle = r.y + Math.floor(r.height / 2), end = r.x + r.width - 3;
      paintUiItemPicture(context, items, piece.output.itemKind, r.x + 3, middle - 8, 16, able || selected ? {} : { dim: .55 });
      if (able) paintUiKitIcon(context, art, 'check', end - 9, middle - 5, ground.good);
      else if (piece.locked) paintUiKitIcon(context, art, 'lock', end - 9, middle - 5, ground.muted);
      drawPixelText(context, art.pixel, fitPixelText(piece.name, Math.max(0, r.width - 36), 1, selected ? 'bold' : 'body'), r.x + 22, middle - 3, { font: selected ? 'bold' : 'body', color: able || selected ? ground.text : ground.muted });
    } });
  let list: UiElement;
  const rowsHeight = () => uiFixed(room.touch ? TOUCH_ROW : ROW);
  const makeList = (scroll: number) => uiList<UiTradeBenchPiece>({ id: `${model.id}.pieces`, label: 'What you can make here', items: shown(), key: piece => piece.id, rowHeight: rowsHeight(), rowPadding: 0, selectionChrome: false,
    selected: model.selected ? [model.selected] : [], initialActive: Math.max(0, shown().findIndex(piece => piece.id === model.selected)), initialScrollY: scroll, render: row,
    onSelect: (_ids, piece) => choose(piece.id), onActivate: piece => make(piece, 1),
    onActiveChange: index => { const piece = shown()[index]; if (piece && piece.id !== model.selected) choose(piece.id); } });
  const listHost = uiScrollFade({ area: () => list, face: uiSunkFace(UI_GROUNDS.smoked) }, []);
  const empty = uiText('', { wrap: true, align: 'center', layout: { alignSelf: 'stretch' } });
  const listSide = uiCard({ kind: 'sunk', layout: { padding: { left: 2, right: 2, top: 2, bottom: 2 }, gap: 0, shrink: 0 }, children: [listHost] });

  const need = (part: UiTradeBenchPiece['needs'][number]): UiElement => new UiElement({ kind: 'bench-need', label: `${uiCountOf(part.needed, part.name)}, you have ${part.carried}`, style: { height: uiFixed(17), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, ground = uiElementGround(element) ?? UI_GROUNDS.smoked, enough = part.carried >= part.needed;
      paintUiItemPicture(context, items, part.itemKind, r.x, r.y, 16, enough ? {} : { dim: .6 });
      // What it takes stands in front; what you carry is a quiet note at the end of the line.
      const have = `have ${part.carried}`, width = measurePixelText(have), end = r.x + r.width;
      paintUiKitIcon(context, art, enough ? 'check' : 'warn', end - 10, r.y + 3, enough ? ground.good : ground.warn);
      drawPixelText(context, art.pixel, have, end - 13 - width, r.y + 5, { color: enough ? ground.muted : ground.warn });
      drawPixelText(context, art.pixel, fitPixelText(uiCountOf(part.needed, part.name), Math.max(0, end - 17 - width - r.x - 19), 1, 'body'), r.x + 19, r.y + 5, { color: ground.text });
    } });
  const quiet = (value: string, tone: 'muted' | 'good' | 'accent' = 'muted', layout?: UiStyle): UiElement => {
    const text = uiText(value, { wrap: true, layout: { alignSelf: 'stretch', ...layout } }); text.setProps({ ink: UI_GROUNDS.smoked[tone] }); return text;
  };
  const about = uiScrollArea({ id: `${model.id}.piece`, label: 'The chosen piece', gap: 4, padding: { right: 8 }, width: 'grow', grow: 1 });
  const status = new UiElement({ kind: 'bench-status', style: { height: uiFixed(18), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      const piece = chosen(); if (!piece || !art || art.missingArt) return; const r = element.rect, { state, text } = stateOf(piece);
      paintUiStrip(context, art, r, state, true);
      // On a low screen the experience would be scrolled away, so it stands here too.
      const gain = low() && piece.experience > 0 ? `+${piece.experience}` : '', width = gain ? measurePixelText(gain, 1, 'bold') + 6 : 0;
      if (gain) drawPixelText(context, art.pixel, gain, r.x + r.width - width, r.y + 6, { font: 'bold', color: UI_GROUNDS.smoked.good });
      drawPixelText(context, art.pixel, fitPixelText(text, r.width - 26 - width, 1, 'bold'), r.x + 21, r.y + 6, { font: 'bold', color: UI_STATUS_TONES[state].bright });
    } });
  const make = (piece: UiTradeBenchPiece | null, pieces: number) => { if (piece && !piece.locked && !model.pending && piece.pieces >= pieces && pieces > 0) options.onMake(piece.id, pieces); };
  const compact: UiStyle = { padding: 0, minWidth: uiFixed(0), shrink: 0 };
  const makeAll = uiButton({ id: `${model.id}.make-all`, label: 'Make all', size: 'sm', tone: 'primary', layout: compact, onPress: () => { const piece = chosen(); make(piece, piece?.pieces ?? 0); } });
  const makeOne = uiButton({ id: `${model.id}.make`, label: 'Make', icon: 'tools', size: 'sm', tone: 'primary', layout: compact, onPress: () => make(chosen(), 1) });
  const forge = uiButton({ id: `${model.id}.forge`, label: 'Forge', icon: 'flame', size: 'sm', tone: 'success', layout: compact, onPress: () => { const piece = chosen(); if (piece?.forge?.near && !piece.locked && !model.pending && piece.pieces > 0) options.onForge?.(piece.id); } });
  const binding = uiButton({ id: `${model.id}.binding`, label: 'Binding', size: 'sm', tone: 'neutral', layout: compact, onPress: () => options.onOpenBinding?.() });
  const controls = uiFlex({ direction: 'row', gap: 4, justify: 'end', align: 'center', alignSelf: 'stretch', shrink: 0 }, [binding, makeAll, makeOne, forge]);
  const aboutHost = uiScrollFade({ area: () => about, face: UI_GROUNDS.smoked.face }, [about]);
  const right = uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [aboutHost, status, controls]);
  const columns = uiFlex({ direction: 'row', gap: GAP, shrink: 0 }, [listSide, right]);
  const body = uiFlex({ direction: 'column', gap: 0, shrink: 0 }, [strip, columns]);

  /** The piece itself: its picture and name, what it does, what it needs, and what making it gives. */
  const details = (piece: UiTradeBenchPiece): UiElement[] => {
    const picture = uiSlot({ label: piece.name, stack: piece.output, artwork: options.artwork, iconAnimation: options.iconAnimation }); picture.focusable = false; picture.pointerMode = 'passthrough';
    return [
      uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 }, [picture, uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1 }, [
        uiText(piece.name, { role: 'header', wrap: true, maxLines: 2, layout: { alignSelf: 'stretch' } }), quiet(piece.line)])]),
      // A low screen has room for two needs only without the heading, and the lines speak for themselves.
      ...(low() ? [] : [uiHeading('It needs', { icon: 'list' })]), ...piece.needs.map(need),
      uiHeading('You get', { icon: 'collect' }),
      uiFact({ name: 'Quality', value: piece.quality }),
      ...(piece.output.quantity > 1 ? [uiFact({ name: 'At once', value: String(piece.output.quantity) })] : []),
      ...(piece.experience > 0 ? [uiFact({ name: 'Journeyman experience', value: `+${piece.experience}`, tone: 'good' })] : []),
      ...(piece.forge ? [uiFact({ name: 'Forged hot, up to', value: `+${piece.forge.experience}`, tone: 'good' }), ...(piece.forge.near ? [] : [quiet('Needs a Forge Hearth near the anvil.')])] : []),
      ...(piece.firstBonus > 0 ? [quiet(firstPieceNote(piece.firstPieceFactor), 'accent')] : []),
      ...(piece.tradeBook ? [uiFact({ name: `${piece.tradeBook.name} book`, value: `${piece.tradeBook.made} of ${piece.tradeBook.total}` })] : []),
      ...(piece.gives.length > 0 ? [quiet(piece.gives.join('\n'))] : []),
    ];
  };
  const refreshPiece = () => {
    const piece = chosen(), key = JSON.stringify(piece);
    if (key !== pieceKey) {
      const before = pieceKey ? (JSON.parse(pieceKey) as UiTradeBenchPiece | null)?.id : undefined;
      if (before !== piece?.id) about.scroll.y = 0;
      pieceKey = key; const old = [...about.children]; about.replaceChildren(piece ? details(piece) : [quiet('Choose a piece to see what it needs.')]); for (const child of old) child.dispose();
      status.label = piece ? stateOf(piece).text : '';
    }
    const able = !!piece && !piece.locked && !model.pending && piece.pieces > 0;
    // Beside a hearth the hot work is what the smith came for; making it cold stays one press away.
    const hot = piece?.forge?.near === true;
    forge.setStyle({ visible: hot, display: hot ? 'stack' : 'none' }).setDisabled(!able);
    const showBind = model.showBinding === true && options.onOpenBinding !== undefined;
    binding.setStyle({ visible: showBind, display: showBind ? 'stack' : 'none' });
    status.setStyle({ visible: !!piece }); makeOne.setDisabled(!able).setProps({ tone: able && !hot ? 'success' : 'primary', icon: hot ? undefined : 'tools' });
    makeAll.setStyle({ visible: (piece?.pieces ?? 0) > 1 }).setDisabled(!able); makeAll.setProps({ label: `Make all ${piece?.pieces ?? 0}` });
  };
  const refreshList = (fresh: boolean) => {
    const rows = shown(), key = JSON.stringify(rows.map(piece => [piece.id, piece.name, piece.pieces > 0, piece.locked]));
    if (!fresh && key === listKey) { list.setProps({ selected: model.selected ? [model.selected] : [] }, false); return; }
    const height = listSide.style.height, visible = typeof height === 'object' && height.mode === 'fixed' ? height.size : 0;
    // The chosen line stands near the middle, and the list opens on whole lines.
    const line = rowsHeight().size, before = Math.round((visible / line - 1) / 2);
    const scroll = fresh ? Math.max(0, rows.findIndex(piece => piece.id === model.selected) - before) * line : list.scroll.y; listKey = key; for (const child of [...listHost.children]) if (child !== empty) child.dispose();
    list = makeList(scroll); empty.setProps({ text: tab === READY ? 'You carry too little for any of these yet.' : 'Nothing is made here yet.', ink: UI_GROUNDS.smoked.muted });
    listHost.replaceChildren(rows.length ? [list] : [empty]);
  };
  const choose = (id: string) => { if (model.selected === id) return; model = { ...model, selected: id }; options.onSelect(id); list.setProps({ selected: [id] }, false); refreshPiece(); };
  const refresh = (fresh = false) => { refreshTabs(); refreshList(fresh); refreshPiece(); };
  const place = () => {
    wide = room.width >= LIST + PIECE + GAP + FRAME_WIDTH;
    const height = Math.max(96, Math.min(BODY, room.height - FRAME_HEIGHT)), width = Math.min(LIST + PIECE + GAP, Math.max(120, room.width - FRAME_WIDTH));
    const button = uiFixed(room.touch ? 22 : 16); makeOne.setStyle({ height: button }); makeAll.setStyle({ height: button }); forge.setStyle({ height: button }); binding.setStyle({ height: button });
    // Held upright: the list keeps a third, the piece has the rest.
    const tall = wide ? height : Math.max(180, Math.min(330, room.height - FRAME_HEIGHT)), page = tall - UI_TAB_HEIGHT - 4, upper = wide ? page : Math.round(page * .34);
    body.setStyle({ width: uiFixed(width), height: uiFixed(tall), gap: 4 });
    columns.setStyle({ direction: wide ? 'row' : 'column', width: uiFixed(width), height: uiFixed(page) });
    listSide.setStyle({ width: uiFixed(wide ? LIST : width), height: uiFixed(upper) });
    right.setStyle({ width: uiFixed(wide ? width - LIST - GAP : width), height: uiFixed(wide ? page : page - upper - GAP) });
  };
  list = makeList(0);
  const window = uiWindow({ id: model.id, title: model.title, frame: 'workshop', onClose: options.onClose, children: [body] });
  place(); refresh(true);
  return Object.assign(window, {
    updateBench(next: UiTradeBenchModel) { model = next; window.setWindowTitle(next.title); refresh(); },
    arrangeBench(width: number, height: number, touch: boolean) {
      if (width === room.width && height === room.height && touch === room.touch) return;
      const fresh = touch !== room.touch, wasLow = low(); room = { width, height, touch }; place();
      if (low() !== wasLow) pieceKey = '';
      if (fresh || !pieceKey) refresh(fresh);
    },
  });
}
