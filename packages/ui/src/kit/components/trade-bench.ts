import type { ItemStack } from '@orchard/sim';
import type { LoadedAsset } from '../../assets.js';
import { drawPixelText, fitPixelText, measurePixelText, wrapPixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import type { CanvasTextEditor } from '../runtime/text-editor.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { UI_STATUS_TONES, type UiStatusState } from '../skin/grounds.js';
import { measureUiElement } from '../layout/measure.js';
import { uiElementGround } from './art.js';
import { uiButton } from './button.js';
import { paintUiItemPicture, uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { paintUiKitIcon, paintUiStrip, uiFact, uiHeading, UI_HEADING_HEIGHT } from './parts.js';
import { uiRecipeList, type UiRecipeGroup, type UiRecipeState } from './recipe-list.js';
import { uiCountOf } from './machine/stations.js';
import { uiScrollFade } from './scroll-fade.js';
import { uiSlotArt } from './slot-art.js';
import { uiText } from './text.js';
import { uiWindow } from './window.js';

/** One thing a bench makes, as plain data. The host works all of it out; the window only shows it. */
export interface UiTradeBenchPiece {
  readonly id: string; readonly name: string; readonly output: ItemStack;
  /** The tab it stands under. */ readonly group: string;
  /** The line under its name, for example "Smithing, level 10". */ readonly line: string;
  /** What the finished piece does, one short line each. */ readonly gives: readonly string[];
  /** The quality it comes out in. */ readonly quality?: string;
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
  /** Nobody has shown it to this character yet. Then `name` says only what kind of thing it is, and these lines say where
   * one can learn it. */
  readonly unknown?: readonly string[];
}
export interface UiTradeBenchModel {
  /** What the player has laid out makes this, whatever is chosen in the list. */ readonly laid?: UiTradeBenchPiece | null;
  readonly id: string; readonly title: string;
  readonly pieces: readonly UiTradeBenchPiece[]; readonly selected: string | null;
  /** The kinds of goods the list can be narrowed to, in their order. A piece names one in `group`. Without them the groups of
   * the pieces are used, each with its first piece as the picture. */
  readonly groups?: readonly UiRecipeGroup[];
  /** What the bench says while no piece is chosen. */ readonly notice?: { readonly state: UiStatusState; readonly text: string };
  /** A making that the server has not answered yet. */ readonly pending?: boolean;
  /** Shown at the Bookbinder's Bench when spell pages & grimoires are enabled. */ readonly showBinding?: boolean;
}
export interface UiTradeBenchOptions {
  readonly model: UiTradeBenchModel;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>; readonly iconAnimation?: (item: ItemStack) => string;
  /** The nine places of a bench on which things are laid out, and what lies in the way of the chosen pattern. */
  readonly pattern?: { readonly slots: UiElement; readonly blocked: () => boolean; readonly place: (id: string) => void; readonly clear: () => void; readonly any: () => boolean;
    /** What lies there fits nothing one knows, and one may see whether something comes of it. */ readonly loose?: () => boolean; readonly attempt?: () => void };
  /** The place of the finished piece, where the bench has one that can be pressed in its own way. */ readonly result?: UiElement;
  /** The player's backpack, which stands beside the bench or, without room for that, over it. */
  readonly bag?: (room: UiBenchBagRoom) => UiElement; /** How many slots the open bag has. */ readonly bagCapacity?: () => number;
  /** What the bag shows again each time it is built anew, such as the buttons for what a tap does. */ readonly bagActions?: UiElement;
  readonly query?: string; readonly onQuery?: (query: string) => void;
  readonly onSelect: (id: string) => void; readonly onMake: (id: string, pieces: number) => void;
  /** Lays the piece on the anvil to forge it hot. */ readonly onForge?: (id: string) => void;
  /** Opens the page mending & chapter binding view on the Bookbinder's Bench. */ readonly onOpenBinding?: () => void;
  readonly onClose?: () => void;
}
export interface UiBenchBagRoom { readonly rows: number; readonly columns: number; readonly touch: boolean; readonly onClose?: () => void }
export interface UiTradeBenchElement extends UiElement {
  updateBench(model: UiTradeBenchModel): void;
  /** Whether the chosen piece can use this kind of thing, for the marks in the backpack. */ benchUses(itemKind: string): boolean;
  /** The room there is, in logical pixels. The list and the piece stand side by side; a narrow screen turns the page. */
  arrangeBench(width: number, height: number, touch: boolean): void;
}
/** Widths of the list and of the piece beside each other, and what the frame takes around them. */
const LIST = 156, PIECE = 208, GAP = 8, FRAME_WIDTH = 34, FRAME_HEIGHT = 48, BODY = 244, BAG = 195, BAG_GAP = 6;
/** Below this the two halves are too narrow for their words, and the bench has two pages. */
const LEAST = 320, PAGE = 260, PAGE_HEIGHT = 330;

const shortOf = (piece: UiTradeBenchPiece) => piece.needs.find(need => need.carried < need.needed);
/** The name of a need in the room beside its count: on two lines where one would cut it. */
export function uiNeedNameLines(name: string, width: number): readonly string[] {
  const lines = wrapPixelText(name, width, 1, 'body');
  return lines.length <= 2 ? lines : [lines[0]!, fitPixelText(lines.slice(1).join(' '), width, 1, 'body')];
}
export function uiBenchPieceState(piece: UiTradeBenchPiece): UiRecipeState { return piece.unknown ? 'unknown' : piece.locked ? 'locked' : piece.pieces > 0 ? 'ready' : 'missing'; }
function stateOf(piece: UiTradeBenchPiece): { readonly state: UiStatusState; readonly text: string } {
  if (piece.unknown) return { state: 'locked', text: 'You do not know this yet' };
  if (piece.locked) return { state: 'locked', text: piece.locked };
  const short = shortOf(piece);
  if (short) return { state: 'needs', text: `Missing ${uiCountOf(short.needed - short.carried, short.name)}` };
  return { state: 'ready', text: piece.pieces > 1 ? `Enough for ${piece.pieces}` : 'You have all it needs' };
}

/** The one window of every bench where things are made by hand: on the left what can be made here, on the right the chosen
 * piece with what it needs and the place where it comes out, and the backpack beside it (wiki: Decisions/Craft-D7). Making
 * takes the goods from the bag and the belt. A workbench also has its nine places to lay things out. */
export function uiTradeBench(options: UiTradeBenchOptions): UiTradeBenchElement {
  const { pattern } = options, { id } = options.model;
  let model = options.model, listed: UiTradeBenchModel | null = options.model, pieceKey = '', room = { width: LIST + PIECE + GAP + FRAME_WIDTH, height: BODY + FRAME_HEIGHT, touch: false }, shape: 'wide' | 'low' | 'page' = 'wide', tight = false;
  const items = uiSlotArt({ artwork: options.artwork, iconAnimation: options.iconAnimation });
  const chosen = () => model.laid ?? model.pieces.find(piece => piece.id === model.selected) ?? null;
  const able = (piece: UiTradeBenchPiece | null) => !!piece && !piece.locked && !piece.unknown && !model.pending && piece.pieces > 0;

  // ---------- the left side ----------
  const rows = () => model.pieces.map(piece => ({ id: piece.id, name: piece.name, itemKind: piece.output.itemKind, state: uiBenchPieceState(piece), group: piece.group }));
  const groups = (): readonly UiRecipeGroup[] => model.groups ?? [...new Set(model.pieces.map(({ group }) => group))].map(group => ({ id: group, label: group, itemKind: model.pieces.find(piece => piece.group === group)!.output.itemKind }));
  const list = uiRecipeList({ id, label: 'What you can make here', rows: rows(), groups: groups(), selected: model.selected, artwork: options.artwork, iconAnimation: options.iconAnimation, query: options.query, onQuery: options.onQuery,
    onChoose: piece => choose(piece), onPick: () => { if (shape === 'page') turn('piece'); },
    // Enter lays the pattern out where there is one, and Shift with it makes the piece. Elsewhere Enter makes it.
    onActivate: (piece, shift) => { if (pattern && !shift) lay(); else make(model.pieces.find(each => each.id === piece) ?? null, 1); } });

  // ---------- the right side ----------
  /** One thing it takes: the picture, the name, and how many of them are there. */
  const need = (part: UiTradeBenchPiece['needs'][number]): UiElement => new UiElement({ kind: 'bench-need', label: `${uiCountOf(part.needed, part.name)}, you have ${part.carried}`, style: { height: uiFixed(18), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, ground = uiElementGround(element) ?? UI_GROUNDS.smoked, enough = part.carried >= part.needed;
      paintUiItemPicture(context, items, part.itemKind, r.x, r.y + 1, 16, enough ? {} : { dim: .65 });
      const count = `${part.carried} / ${part.needed}`, width = measurePixelText(count, 1, 'bold'), end = r.x + r.width;
      paintUiKitIcon(context, art, enough ? 'check' : 'warn', end - 10, r.y + 4, enough ? ground.good : ground.warn);
      drawPixelText(context, art.pixel, count, end - 13, r.y + 6, { font: 'bold', color: enough ? ground.good : ground.warn, align: 'right' });
      // Beside the pattern there is little room, and a name must not be cut.
      const lines = uiNeedNameLines(part.name, Math.max(0, r.width - 37 - width));
      lines.forEach((line, index) => drawPixelText(context, art.pixel, line, r.x + 20, r.y + (lines.length === 1 ? 6 : 1 + index * 10), { color: ground.text }));
    } });
  const quiet = (value: string, tone: 'muted' | 'text' = 'muted', layout?: UiStyle): UiElement => {
    const text = uiText(value, { wrap: true, layout: { alignSelf: 'stretch', ...layout } }); text.setProps({ ink: UI_GROUNDS.smoked[tone] }); return text;
  };
  const picture = (piece: UiTradeBenchPiece) => { const slot = uiSlot({ label: piece.name, ...(piece.unknown ? { placeholder: { item: piece.output.itemKind } } : { stack: piece.output }), artwork: options.artwork, iconAnimation: options.iconAnimation }); slot.focusable = false; slot.pointerMode = 'passthrough'; return slot; };
  const head = uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 });
  const status = new UiElement({ kind: 'bench-status', style: { height: uiFixed(18), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      const piece = chosen(), said = piece && !model.laid ? stateOf(piece) : model.notice; if (!said || !art || art.missingArt) return; const r = element.rect;
      paintUiStrip(context, art, r, said.state, true);
      // Where the low screen has no place for the experience, it stands here.
      const gain = shape === 'low' && piece && !piece.unknown && piece.experience > 0 ? `+${piece.experience}` : '', width = gain ? measurePixelText(gain, 1, 'bold') + 6 : 0;
      if (gain) drawPixelText(context, art.pixel, gain, r.x + r.width - width, r.y + 6, { font: 'bold', color: UI_GROUNDS.smoked.good });
      const text = said.state === 'ready' && measurePixelText(said.text, 1, 'bold') > r.width - 26 - width ? 'All there' : said.text;
      drawPixelText(context, art.pixel, fitPixelText(text, r.width - 26 - width, 1, 'bold'), r.x + 21, r.y + 6, { font: 'bold', color: UI_STATUS_TONES[said.state].bright });
    } });
  const about = uiScrollArea({ id: `${id}.piece`, label: 'The chosen piece', gap: 4, padding: { right: 8 }, width: 'grow', grow: 1 });
  const aboutHost = uiScrollFade({ area: () => about, face: UI_GROUNDS.smoked.face }, [about]);
  const facts = uiFlex({ direction: 'column', gap: 4, grow: 1, shrink: 1, justify: 'end', alignSelf: 'stretch' });
  // The place of the finished piece: what comes out, in full colour as soon as it can be made. A press makes one.
  const result = options.result ?? uiSlot({ id: `${id}.result`, label: 'Finished piece', activateOn: 'up', artwork: options.artwork, iconAnimation: options.iconAnimation,
    stack: () => { const piece = chosen(); return able(piece) ? piece!.output : null; }, ghost: () => { const piece = chosen(); return piece && !piece.unknown ? piece.output : null; },
    onPress: event => { const piece = chosen(); make(piece, event.shiftKey ? piece?.pieces ?? 0 : 1); } });

  const make = (piece: UiTradeBenchPiece | null, pieces: number) => { if (able(piece) && piece!.pieces >= pieces && pieces > 0) options.onMake(piece!.id, pieces); };
  const lay = () => { const piece = chosen(); if (!pattern) return; if (model.laid || pattern.blocked()) pattern.clear(); else if (piece && !piece.locked && !piece.unknown) pattern.place(piece.id); };
  const loose = () => pattern?.attempt !== undefined && pattern.loose?.() === true;
  const compact: UiStyle = { padding: 0, minWidth: uiFixed(0), shrink: 0 };
  const makeAll = uiButton({ id: `${id}.make-all`, label: 'Make all', size: 'sm', tone: 'primary', layout: compact, onPress: () => { const piece = chosen(); make(piece, piece?.pieces ?? 0); } });
  const makeOne = uiButton({ id: `${id}.make`, label: 'Make', icon: 'tools', size: 'sm', tone: 'primary', layout: compact, onPress: () => { if (loose()) pattern!.attempt!(); else make(chosen(), 1); } });
  const forge = uiButton({ id: `${id}.forge`, label: 'Forge', icon: 'flame', size: 'sm', tone: 'success', layout: compact, onPress: () => { const piece = chosen(); if (piece?.forge?.near && able(piece)) options.onForge?.(piece.id); } });
  const binding = uiButton({ id: `${id}.binding`, label: 'Binding', size: 'sm', tone: 'neutral', layout: compact, onPress: () => options.onOpenBinding?.() });
  const place = uiButton({ id: `${id}.place`, label: 'Place', icon: 'load', size: 'sm', tone: 'primary', layout: compact, onPress: lay });
  const back = uiButton({ id: `${id}.back`, label: 'Recipes', icon: 'left', size: 'sm', tone: 'primary', layout: compact, onPress: () => turn('list') });
  const bagButton = uiButton({ id: `${id}.bag`, label: 'Bag', ariaLabel: 'Backpack', icon: 'bag', size: 'sm', tone: 'primary', layout: compact, onPress: () => { bagOpen = !bagOpen; arrange(); } });
  // On a phone the nine places are on the other page; this leads there without a recipe.
  const byHand = uiButton({ id: `${id}.by-hand`, label: 'Lay out by hand', icon: 'load', size: 'sm', tone: 'primary', layout: { ...compact, grow: 1 }, onPress: () => turn('piece') });
  const listFoot = uiFlex({ direction: 'row', gap: 4, alignSelf: 'stretch', shrink: 0 });
  const buttons = [binding, bagButton, place, makeAll, makeOne, forge, back, byHand];
  const show = (element: UiElement, visible: boolean) => element.setStyle({ visible, display: visible ? 'stack' : 'none' });
  // Only a bench with a pattern has places to lay things on.
  if (!pattern) show(place, false);
  const row = (children: readonly UiElement[], justify: 'end' | 'start' = 'end') => uiFlex({ direction: 'row', gap: 4, justify, align: 'center', alignSelf: 'stretch', shrink: 0 }, children);
  const patternTitle = uiHeading('Pattern');
  const patternSide = pattern ? uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [patternTitle, pattern.slots]) : null;
  const right = uiFlex({ direction: 'column', gap: 6, shrink: 0 });
  const left = uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [list, listFoot]);
  const columns = uiFlex({ direction: 'row', gap: GAP, shrink: 0 }, [left, right]);
  const window = uiWindow({ id, title: model.title, frame: 'workshop', onClose: options.onClose, children: [columns] });
  const host = new UiElement({ id: `${id}.host`, kind: 'crafting-bench', label: model.title, style: { display: 'flex', direction: 'row', gap: BAG_GAP, align: 'stretch', shrink: 0, alignSelf: 'center' }, children: [window] });

  /** The head of the page: the piece as one thing, with its name. */
  const nameOf = (piece: UiTradeBenchPiece | null): UiElement[] => {
    const name = uiText(piece?.name ?? 'What will you make?', { role: 'header', wrap: true, maxLines: shape === 'low' && pattern ? 1 : 2, layout: { alignSelf: 'stretch' } });
    if (shape === 'low' && pattern) return [name];
    return [...(piece ? [picture(piece)] : []), uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1 }, [name, ...(piece?.line ? [quiet(piece.line)] : [])])];
  };
  /** What it needs, what it does, and for an unknown one where to look. */
  const details = (piece: UiTradeBenchPiece | null): UiElement[] => {
    if (!piece) return [quiet('Pick a recipe from the list, or lay things out yourself.')];
    if (piece.unknown) return [uiHeading('Where to look', { icon: 'search' }), ...piece.unknown.map(line => quiet(line, 'text'))];
    const gives = [...(piece.quality ? [uiFact({ name: 'Quality', value: piece.quality })] : []), ...(piece.output.quantity > 1 ? [uiFact({ name: 'At once', value: String(piece.output.quantity) })] : []),
      ...(piece.forge ? [uiFact({ name: 'Forged hot, up to', value: `+${piece.forge.experience}`, tone: 'good' }), ...(piece.forge.near ? [] : [quiet('Needs a Forge Hearth near the anvil.')])] : []),
      ...(piece.gives.length > 0 ? [quiet(piece.gives.join('\n'))] : [])];
    // A low screen has room for two needs only without the heading, and the lines speak for themselves.
    return [...(shape === 'low' ? [] : [uiHeading('It needs', { icon: 'list' })]), ...piece.needs.map(need), ...(gives.length ? [uiHeading('You get', { icon: 'collect' }), ...gives] : []),
      // A long reason does not fit on the strip. Under goods laid out by hand a short one would only stand there twice.
      ...(piece.locked && (!model.laid || shape !== 'wide' || measurePixelText(piece.locked, 1, 'bold') > PIECE - 32) ? [quiet(piece.locked)] : [])];
  };
  const factsOf = (piece: UiTradeBenchPiece | null): UiElement[] => !piece || piece.unknown ? [] : [
    ...(piece.tradeBook ? [uiFact({ name: `${piece.tradeBook.name} book`, value: `${piece.tradeBook.made} of ${piece.tradeBook.total}` })] : []),
    ...(piece.experience > 0 ? [piece.firstBonus > 0 ? uiFact({ name: 'First of its kind', value: `+${piece.experience} (×${piece.firstPieceFactor ?? 5})`, tone: 'good' }) : uiFact({ name: 'Experience', value: `+${piece.experience}`, tone: 'good' })] : [])];
  const refill = (parent: UiElement, children: readonly UiElement[]) => { const old = [...parent.children]; parent.replaceChildren(children); for (const child of old) child.dispose(); };
  let shownId: string | undefined;
  const refreshPiece = () => {
    const piece = chosen(), key = JSON.stringify([piece, shape, model.notice, !!model.laid]);
    if (key !== pieceKey) {
      if (shownId !== piece?.id) about.scroll.y = 0;
      shownId = piece?.id; pieceKey = key; refill(head, nameOf(piece)); refill(about, details(piece)); refill(facts, factsOf(piece));
      status.label = piece && !model.laid ? stateOf(piece).text : model.notice?.text ?? ''; status.setStyle({ visible: !!piece || !!model.notice }); status.invalidate();
    }
    const can = able(piece), known = !!piece && !piece.unknown;
    // Beside a hearth the hot work is what the smith came for; making it cold stays one press away.
    const hot = piece?.forge?.near === true;
    show(forge, hot); forge.setDisabled(!can);
    show(binding, model.showBinding === true && options.onOpenBinding !== undefined);
    show(makeOne, known || !piece); makeOne.setDisabled(!can && !loose()).setProps({ label: loose() ? 'Try it' : 'Make', tone: can && !hot ? 'success' : 'primary', icon: hot || shape === 'low' ? undefined : loose() ? 'search' : 'tools' });
    show(makeAll, known && (piece?.pieces ?? 0) > 1); makeAll.setDisabled(!can); makeAll.setProps({ label: `${tight ? 'All' : 'Make all'} ${piece?.pieces ?? 0}` });
    if (pattern) {
      const blocked = !!model.laid || pattern.blocked(), any = pattern.any();
      show(place, known || any); place.setDisabled(!blocked && !any && (!known || !!piece?.locked)); place.setProps({ label: blocked || !known ? 'Clear' : 'Place', icon: blocked || !known ? 'collect' : 'load' });
      patternSide!.setStyle({ visible: !piece?.unknown, display: piece?.unknown ? 'none' : 'flex' });
    }
    result.setStyle({ visible: !piece?.unknown }); result.invalidate();
  };
  const choose = (next: string) => { if (model.selected === next) return; model = { ...model, selected: next, laid: null }; listed = null; options.onSelect(next); list.updateRecipeList({ rows: rows(), groups: groups(), selected: next }); refreshPiece(); };

  // ---------- where things stand ----------
  const parts: readonly UiElement[] = [head, status, facts, aboutHost, result, ...(patternSide ? [patternSide] : []), ...buttons];
  let page: 'list' | 'piece' = able(chosen()) || pattern?.any() ? 'piece' : 'list', bagOpen = false, bagKey = '';
  const turn = (next: 'list' | 'piece') => { if (page === next) return; page = next; arrange(); };
  const typing = (node: UiElement): boolean => (node.props['editor'] as CanvasTextEditor | undefined)?.snapshot().focused === true || node.children.some(typing);
  const arrange = () => {
    const inner = Math.min(LIST + GAP + PIECE, room.width - FRAME_WIDTH), before = shape;
    shape = inner < LEAST ? 'page' : room.height < (pattern ? BODY + FRAME_HEIGHT - 8 : 240) ? 'low' : 'wide';
    // A bench that became narrow while somebody types in its search shows the page of the search.
    if (shape === 'page' && before !== 'page' && typing(list)) page = 'list';
    const width = shape === 'page' ? Math.max(120, Math.min(PAGE, inner)) : inner, height = Math.max(96, Math.min(shape === 'page' ? PAGE_HEIGHT : BODY, room.height - FRAME_HEIGHT));
    const listWidth = shape === 'page' ? width : Math.min(LIST, Math.round((width - GAP) * .43)), rest = shape === 'page' ? width : width - listWidth - GAP;
    const tall = room.touch ? 22 : 17, button = uiFixed(tall), hands = !!pattern && shape === 'page' && page === 'list'; show(byHand, hands);
    listFoot.replaceChildren(hands ? [byHand, bagButton] : [byHand]);
    list.arrangeRecipeList(listWidth, hands ? height - tall - 4 : height, room.touch); for (const each of buttons) each.setStyle({ height: button });
    show(back, shape === 'page');
    columns.setStyle({ width: uiFixed(width), height: uiFixed(height) }); right.setStyle({ width: uiFixed(rest), height: uiFixed(height), gap: shape === 'wide' ? 6 : 4 });
    left.setStyle({ visible: shape !== 'page' || page === 'list' }); right.setStyle({ visible: shape !== 'page' || page === 'piece' });
    patternTitle.setStyle({ visible: shape === 'wide', height: uiFixed(UI_HEADING_HEIGHT) });
    const controls = [binding, bagButton, place, makeAll, makeOne, forge], old = [...right.children];
    const mid = (children: readonly UiElement[], grow: 0 | 1 = 1) => uiFlex({ direction: 'row', gap: GAP, grow, shrink: grow, alignSelf: 'stretch' }, children);
    const scroll = uiFlex({ direction: 'column', grow: 1, shrink: 1, alignSelf: 'stretch' }, [aboutHost]);
    if (shape === 'low' && patternSide) right.replaceChildren([mid([uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [patternSide, row([result, uiFlex({ direction: 'column', gap: room.touch ? 0 : 4 }, [place, bagButton])], 'start')]),
      uiFlex({ direction: 'column', gap: 4, grow: 1, shrink: 1, alignSelf: 'stretch' }, [head, status, scroll, row([makeAll, makeOne])])])]);
    else if (shape === 'low') right.replaceChildren([head, status, scroll, row(controls)]);
    else if (shape === 'page') right.replaceChildren([head, status, ...(patternSide ? [mid([patternSide, uiFlex({ direction: 'column', gap: 4, align: 'end', justify: 'end', grow: 1 }, [result])], 0)] : []), scroll,
      ...(patternSide ? [] : [mid([facts, result], 0)]), row(hands ? [back, place] : [back, bagButton, place]), row([binding, makeAll, makeOne, forge])]);
    else right.replaceChildren([head, status, mid([...(patternSide ? [patternSide] : []), scroll]), mid([facts, result], 0), row(controls)]);
    // The rows and columns of the page before go; the parts themselves have moved.
    for (const child of old) if (child.parent === null) { for (const part of parts) if (part.isDescendantOf(child)) part.parent?.remove(part); if (!parts.includes(child)) child.dispose(); }
    placeBag(width + FRAME_WIDTH, height + FRAME_HEIGHT); refreshPiece();
  };
  /** The backpack stands beside the bench where the screen has room for it, and else lies over it. */
  const placeBag = (width: number, height: number) => {
    const beside = !!options.bag && room.width >= width + BAG_GAP + BAG && room.height >= 230, open = !!options.bag && (beside || bagOpen);
    show(bagButton, !!options.bag && !beside);
    // Beside the button of the bag the full words have no room.
    tight = !!pattern && (shape === 'low' || shape === 'wide' && !beside);
    const low = !beside && room.height < 300 && room.width >= 344, capacity = options.bagCapacity?.() ?? 20, fits = Math.floor((room.height - (low ? 111 + (room.touch ? 7 : 0) : 160 + (room.touch ? 22 : 0))) / 33);
    const rowsOf = Math.max(1, Math.min(low ? 3 : 4, fits, Math.ceil(capacity / (low ? 10 : 5)))), key = `${beside}:${open}:${rowsOf}:${low}:${room.touch}:${height}`;
    if (key === bagKey) return; bagKey = key;
    const kept = options.bagActions; if (kept?.parent) kept.parent.remove(kept);
    for (const child of [...host.children]) if (child !== window) child.dispose();
    host.setStyle({ minHeight: uiFixed(0) }); if (!open) return;
    const bag = options.bag!({ rows: rowsOf, columns: low ? 10 : 5, touch: room.touch, ...(beside ? {} : { onClose: () => { bagOpen = false; arrange(); } }) });
    host.append(new UiElement({ kind: 'station-bag', pointerMode: 'passthrough', style: beside ? { display: 'flex', shrink: 0 } : { display: 'flex', position: 'absolute', inset: { right: uiFixed(0), bottom: uiFixed(0) } }, children: [bag] }));
    // The sheet lies at the bottom of the bench; where it is the taller of the two, the bench grows to hold it.
    if (!beside) host.setStyle({ minHeight: uiFixed(measureUiElement(bag, room).preferred.height) });
  };
  arrange();
  return Object.assign(host, {
    updateBench(next: UiTradeBenchModel) {
      model = next; window.setWindowTitle(next.title); refreshPiece();
      // A workbench has hundreds of lines, and they stay the same for as long as the host gives the same pieces.
      if (listed && listed.pieces === next.pieces && listed.groups === next.groups && listed.selected === next.selected) return;
      listed = next; list.updateRecipeList({ rows: rows(), groups: groups(), selected: next.selected });
    },
    benchUses(itemKind: string) { const piece = chosen(); return !piece || !!piece.unknown || piece.needs.some(part => part.itemKind === itemKind); },
    arrangeBench(width: number, height: number, touch: boolean) { if (width === room.width && height === room.height && touch === room.touch) return; room = { width, height, touch }; arrange(); },
  });
}
