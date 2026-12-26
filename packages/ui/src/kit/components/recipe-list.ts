import type { ItemStack } from '@orchard/sim';
import type { LoadedAsset } from '../../assets.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { uiFixed } from '../layout/box.js';
import { UiElement, type UiElementKey } from '../runtime/element.js';
import { UI_GROUNDS, uiMixInk } from '../skin/grounds.js';
import { uiElementGround } from './art.js';
import { uiButton, type UiButtonFace } from './button.js';
import { uiList } from './collections.js';
import { uiInput } from './input.js';
import { paintUiItemPicture } from './inventory.js';
import { uiFlex } from './layout.js';
import { paintUiCheck, paintUiKitIcon, paintUiRowWash, uiCard, uiSunkFace } from './parts.js';
import { uiScrollFade } from './scroll-fade.js';
import { uiSlotArt } from './slot-art.js';
import { uiText } from './text.js';
import { uiTooltip } from './tooltip.js';

/** `unknown` is a thing nobody has shown this character yet: only its shape stands in the list. */
export type UiRecipeState = 'ready' | 'missing' | 'locked' | 'unknown';
export interface UiRecipeRow { readonly id: string; readonly name: string; readonly itemKind: string; readonly state: UiRecipeState; readonly group: string }
/** A trade or another kind of goods, shown by one picture. */
export interface UiRecipeGroup { readonly id: string; readonly label: string; readonly itemKind: string }
export interface UiRecipeListModel { readonly rows: readonly UiRecipeRow[]; readonly groups: readonly UiRecipeGroup[]; readonly selected: string | null }
export interface UiRecipeListOptions extends UiRecipeListModel {
  readonly id: string; readonly label: string; readonly query?: string; /** What to say when nothing at all is made here. */ readonly empty?: string;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>; readonly iconAnimation?: (item: ItemStack) => string;
  /** The line the player rests on. */ readonly onChoose: (id: string) => void;
  /** A press on a line, not only a move to it. */ readonly onPick?: (id: string) => void;
  /** Enter on a line; Shift for the second meaning. */ readonly onActivate: (id: string, shift: boolean) => void;
  readonly onQuery?: (query: string) => void;
}
export interface UiRecipeListElement extends UiElement {
  updateRecipeList(model: UiRecipeListModel): void;
  arrangeRecipeList(width: number, height: number, touch: boolean): void;
}
const ALL = 'all', ROW = 19, TOUCH_ROW = 22, SEARCH = 18, TABS = 21, FOOT = 13, GAP = 4;
const ORDER: Readonly<Record<UiRecipeState, number>> = { ready: 0, missing: 1, locked: 2, unknown: 3 };
const G = UI_GROUNDS.smoked, SHAPE = uiMixInk(G.muted, G.face, .55), LIT_SHAPE = uiMixInk(G.muted, G.face, .25);

/** The recipes of a bench: a search, the trades as pictures, the lines, and how many of them can be made now. Every
 * bench of the game has this list on its left side (wiki: Decisions/Craft-D7). */
export function uiRecipeList(options: UiRecipeListOptions): UiRecipeListElement {
  let model: UiRecipeListModel = options, group = ALL, readyOnly = false, query = options.query ?? '', size = { width: 156, height: 244, touch: false }, rowsKey = '', groupsKey = '';
  /** Where each line stands. Worked out when the list opens or is narrowed, so no line moves away under the pointer. */
  let places = new Map<string, number>();
  const art = uiSlotArt({ artwork: options.artwork, iconAnimation: options.iconAnimation });
  const sortAll = () => {
    const at = new Map(model.groups.map(({ id }, index) => [id, index]));
    places = new Map(model.rows.map((row, index) => ({ row, index })).sort((a, b) => (at.get(a.row.group) ?? 99) - (at.get(b.row.group) ?? 99)
      || ORDER[a.row.state] - ORDER[b.row.state] || a.index - b.index).map(({ row }, index) => [row.id, index]));
  };
  const shown = () => { const words = query.trim().toLowerCase(); return model.rows.filter(row => (group === ALL || row.group === group) && (!readyOnly || row.state === 'ready') && (!words || row.name.toLowerCase().includes(words)))
    .sort((a, b) => (places.get(a.id) ?? Infinity) - (places.get(b.id) ?? Infinity) || 0); };

  const search = uiInput({ id: `${options.id}.search`, label: 'Search recipes', placeholder: 'Find a recipe', value: query, search: true, clearable: true, maxLength: 32,
    onChange: value => { if (value === query) return; query = value; options.onQuery?.(value); refresh(true); } });

  // A window that opens gives its keys to the list, never to the search, which would swallow them.
  search.setProps({ skipAutoFocus: true });
  const groupFace = (id: string, itemKind: string | null): UiButtonFace => (element, { context, art: kit, hovered, focused }) => {
    const r = element.rect, on = group === id, x = r.x + Math.floor((r.width - 16) / 2), edge = on ? '#d49c36' : hovered || focused ? '#8a5a48' : '#4b2c30';
    context.fillStyle = edge; context.fillRect(r.x, r.y, r.width - 1, r.height); context.fillStyle = on ? '#6b3f2b' : '#1e0f16'; context.fillRect(r.x + .5, r.y + .5, r.width - 2, r.height - 1);
    if (on) { context.fillStyle = '#ffd77e'; context.fillRect(r.x + 2, r.y + r.height - 2, r.width - 5, 1); }
    if (focused) { context.fillStyle = '#fff6e0'; context.fillRect(r.x + 2, r.y + 1, r.width - 5, .5); }
    if (kit.missingArt) return;
    if (itemKind === null) paintUiKitIcon(context, kit, 'list', r.x + Math.floor((r.width - 10) / 2), r.y + 5, on ? '#ffd77e' : G.muted);
    else paintUiItemPicture(context, art, itemKind, x, r.y + 2, 16, on ? {} : { dim: .75 });
  };
  const tabs = uiFlex({ direction: 'row', gap: 0, shrink: 0 }); tabs.setProps({ skipAutoFocus: true });
  const refreshGroups = () => {
    const used = model.groups.filter(({ id }) => model.rows.some(row => row.group === id)), key = JSON.stringify([used, size.width]);
    if (key === groupsKey) return; groupsKey = key; if (!used.some(({ id }) => id === group)) group = ALL;
    for (const child of [...tabs.children]) child.dispose();
    const all = [{ id: ALL, label: 'Everything', itemKind: null }, ...used], each = Math.floor(size.width / all.length);
    tabs.replaceChildren(used.length < 2 ? [] : all.map(({ id, label, itemKind }) => uiTooltip(label, uiButton({ id: `${options.id}.group.${id}`, label, layout: { width: uiFixed(Math.min(34, each)), height: uiFixed(TABS - 1), padding: 0, minWidth: uiFixed(0), shrink: 0 },
      face: groupFace(id, itemKind), onPress: () => choose(id) }))));
    tabs.setStyle({ width: uiFixed(size.width), height: uiFixed(TABS), visible: used.length >= 2, display: used.length >= 2 ? 'flex' : 'none' });
  };
  const choose = (id: string) => { if (group === id) return; group = id; tabs.invalidate(); refresh(true); };
  const step = (by: 1 | -1) => { const ids = [ALL, ...model.groups.filter(({ id }) => model.rows.some(row => row.group === id)).map(({ id }) => id)]; if (ids.length < 3) return false; choose(ids[(ids.indexOf(group) + by + ids.length) % ids.length]!); list.requestFocus(); return true; };

  /** A line: the picture, the name, and a sign for what stands ready or is not known. */
  const line = (row: UiRecipeRow): UiElement => new UiElement({ kind: 'recipe-row', label: row.state === 'ready' ? `${row.name}. You have all it needs` : row.name, style: { width: 'grow', height: 'grow' },
    paint(element, { context, art: kit, hovered }) {
      if (!kit || kit.missingArt) return; const r = element.rect, ground = uiElementGround(element) ?? G, on = row.id === model.selected, middle = r.y + Math.floor(r.height / 2), end = r.x + r.width - 3, { state } = row;
      paintUiRowWash(context, r, { selected: on, hovered }, ground);
      paintUiItemPicture(context, art, row.itemKind, r.x + 4, middle - 8, 16, state === 'unknown' ? { ink: on ? LIT_SHAPE : SHAPE } : state === 'ready' || on ? {} : { dim: .6 });
      const sign = state === 'ready' ? 'check' : state === 'locked' ? 'lock' : state === 'unknown' ? 'search' : null;
      if (sign) paintUiKitIcon(context, kit, sign, end - 10, middle - 5, state === 'ready' ? ground.good : on ? ground.accent : ground.muted);
      drawPixelText(context, kit.pixel, fitPixelText(row.name, Math.max(0, r.width - 24 - (sign ? 16 : 4)), 1, on ? 'bold' : 'body'), r.x + 24, middle - 3, { font: on ? 'bold' : 'body', color: state === 'ready' || on ? ground.text : ground.muted });
    } });
  const rowHeight = () => size.touch ? TOUCH_ROW : ROW;
  const makeList = (scroll: number) => { const rows = shown(); return uiList<UiRecipeRow>({ id: `${options.id}.pieces`, label: options.label, items: rows, key: row => row.id, rowHeight: uiFixed(rowHeight()), rowPadding: 0, selectionChrome: false,
    selected: model.selected ? [model.selected] : [], initialActive: Math.max(0, rows.findIndex(row => row.id === model.selected)), initialScrollY: scroll, render: line,
    onSelect: (_ids, row) => { look(row.id); options.onPick?.(row.id); }, onActiveChange: index => { const row = rows[index]; if (row) look(row.id); },
    onKey: keys }); };
  const keys = (event: UiElementKey): boolean => {
    if (event.key === 'PageDown' || event.key === 'PageUp') return step(event.key === 'PageDown' ? 1 : -1);
    if (event.key !== 'Enter' || model.selected === null) return false;
    options.onActivate(model.selected, event.shiftKey === true); return true;
  };
  const look = (id: string) => { if (id !== model.selected) { model = { ...model, selected: id }; options.onChoose(id); } };
  let list: UiElement;
  const host = uiScrollFade({ area: () => list, face: uiSunkFace(G) }, []);
  const empty = uiText('', { wrap: true, align: 'center', layout: { alignSelf: 'stretch' } }); empty.setProps({ ink: G.muted });
  const card = uiCard({ kind: 'sunk', layout: { padding: 2, gap: 0, shrink: 0 }, children: [host] });
  const counts = () => { const known = model.rows.filter(({ state }) => state !== 'unknown'); return { ready: known.filter(({ state }) => state === 'ready').length, known: known.length }; };
  const foot = uiButton({ id: `${options.id}.ready`, label: 'Can make now', layout: { height: uiFixed(FOOT), padding: 0, minWidth: uiFixed(0), shrink: 0 }, onPress: () => { readyOnly = !readyOnly; refresh(true); },
    face: (element, { context, art: kit, hovered, focused }) => {
      const r = element.rect, { ready, known } = counts(), y = r.y + Math.floor((r.height - FOOT) / 2); if (!kit.missingArt) paintUiCheck(context, kit, r.x, y, readyOnly);
      drawPixelText(context, kit.pixel, 'Can make now', r.x + 16, y + 3, { color: readyOnly || hovered || focused ? G.text : G.muted });
      const all = `${ready} of ${known}`; if (r.width >= 100 + measurePixelText(all, 1, 'bold')) drawPixelText(context, kit.pixel, all, r.x + r.width, y + 3, { font: 'bold', color: ready ? G.good : G.muted, align: 'right' });
    } });

  const cardHeight = () => { const tabbed = tabs.style.visible !== false, taller = size.touch ? 9 : 0; return Math.max(rowHeight() + 4, size.height - SEARCH - FOOT - taller - (tabbed ? TABS + GAP : 0) - GAP * 2); };
  const refresh = (fresh = false) => {
    refreshGroups();
    if (fresh) sortAll();
    const rows = shown(), key = JSON.stringify([rows, size]); foot.setProps({ ready: readyOnly }, false); foot.invalidate();
    if (!fresh && key === rowsKey) { list.setProps({ selected: model.selected ? [model.selected] : [] }, false); return; }
    rowsKey = key; const height = cardHeight(), line = rowHeight(), at = rows.findIndex(row => row.id === model.selected), before = Math.round(((height - 4) / line - 1) / 2), focused = list.props['focused'] === true;
    const scroll = fresh ? Math.max(0, at - before) * line : list.scroll.y;
    card.setStyle({ width: uiFixed(size.width), height: uiFixed(height) });
    for (const child of [...host.children]) if (child !== empty) child.dispose();
    list = makeList(scroll);
    empty.setProps({ text: !model.rows.length ? options.empty ?? 'Nothing is made here yet.' : query.trim() ? 'Nothing like that. Clear the search or pick another trade.' : 'You carry too little for any of these yet.' });
    host.replaceChildren(rows.length ? [list] : [empty]); if (focused && rows.length) list.requestFocus();
  };
  sortAll(); list = makeList(0);
  const element = uiFlex({ id: `${options.id}.list`, direction: 'column', gap: GAP, shrink: 0 }, [search, tabs, card, foot]);
  const arrange = () => { search.setStyle({ width: uiFixed(size.width), height: uiFixed(SEARCH) }); foot.setStyle({ width: uiFixed(size.width), height: uiFixed(size.touch ? FOOT + 9 : FOOT) }); element.setStyle({ width: uiFixed(size.width), height: uiFixed(size.height) }); };
  arrange(); refresh(true);
  return Object.assign(element, {
    updateRecipeList(next: UiRecipeListModel) { model = { rows: next.rows, groups: next.groups, selected: next.selected }; refresh(); },
    arrangeRecipeList(width: number, height: number, touch: boolean) { if (width === size.width && height === size.height && touch === size.touch) return; size = { width, height, touch }; arrange(); refresh(true); },
  });
}
