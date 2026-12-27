import type { ItemStack } from '@orchard/sim';
import { ALCHEMY_STEPS, type AlchemyProperty, type AlchemyStep } from '@orchard/sim/alchemy';
import { drawArt } from '../../art-density.js';
import type { LoadedAsset } from '../../assets.js';
import type { UiRect } from '../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiAlchemyPicture } from '../skin/alchemy-pictures.js';
import { UI_GROUNDS, UI_STATUS_TONES, type UiStatusState } from '../skin/grounds.js';
import { paintUiSkin, uiSkinFrame, type UiKitArt } from './art.js';
import { uiButton } from './button.js';
import { uiList, uiTabFace } from './collections.js';
import { paintUiItemPicture, uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { paintUiKitIcon, paintUiRowWash, paintUiStrip, uiCard, uiHeading, UI_TAB_HEIGHT, type UiKitIconName } from './parts.js';
import { uiSlotArt } from './slot-art.js';
import { uiText } from './text.js';
import { uiWindow, type UiWindowElement } from './window.js';

/** The Alchemy Bench as plain data (wiki: Roadmap/Chemistry). The host works all of it out, from the player's own notes;
 * the window only shows it. */
export interface UiAlchemyGoods {
  readonly itemKind: string; readonly name: string; readonly count: number; readonly carried?: number;
  /** What it brings into the work, null while it is not known. */ readonly property: AlchemyProperty | null;
  /** How it is treated: ground, heated or distilled. */ readonly how: string; readonly state: string; readonly done: boolean;
}
export interface UiAlchemyChoice { readonly id: string; readonly name: string; readonly output: ItemStack | null; readonly able: boolean }
export interface UiAlchemyJar { readonly name: string; readonly itemKind: string; readonly text: string; readonly clear: boolean }
export interface UiAlchemyOption { readonly id: string; readonly label: string; readonly disabled?: boolean }
/** What to make: the mixtures one knows, or two goods to try, and the bag beside it. */
export interface UiAlchemyChoosing {
  readonly choices: readonly UiAlchemyChoice[]; readonly chosen: string;
  readonly name: string; readonly line: string; readonly output: ItemStack | null;
  readonly goods: readonly [UiAlchemyGoods | null, UiAlchemyGoods | null];
  /** The ways for each of the two goods. Empty when the mixture says it. */ readonly ways: readonly [readonly UiAlchemyOption[], readonly UiAlchemyOption[]]; readonly way: readonly [string, string];
  readonly bases: readonly UiAlchemyOption[]; readonly base: string; readonly sizes: readonly UiAlchemyOption[]; readonly size: string;
  readonly more: string;
  readonly bag: readonly ItemStack[]; readonly jars: readonly UiAlchemyJar[];
  readonly status: { readonly state: UiStatusState; readonly text: string }; readonly begin: boolean;
  /** Makes it as last time: shown once a batch by hand was clean. */ readonly again: { readonly label: string; readonly able: boolean; readonly ready: boolean } | null;
}
export interface UiAlchemyMark { readonly from: number; readonly to: number }
export interface UiAlchemyAction { readonly id: string; readonly label: string; readonly icon?: UiKitIconName; readonly disabled?: boolean }
/** The work in hand. */
export interface UiAlchemyWorking {
  readonly name: string; readonly line: string; readonly output: ItemStack | null;
  readonly step: AlchemyStep; readonly steps: readonly { readonly step: AlchemyStep; readonly clean: boolean | null }[];
  readonly caption: string; readonly words: readonly { readonly word: string; readonly to: number }[]; readonly mark: UiAlchemyMark | null;
  readonly goods: readonly [UiAlchemyGoods, UiAlchemyGoods]; readonly put: readonly [boolean, boolean];
  readonly promise: string; readonly promised: string; readonly away: string;
  readonly aside: UiAlchemyAction | null; readonly primary: UiAlchemyAction;
}
export interface UiAlchemyModel { readonly id: string; readonly title: string; readonly choosing: UiAlchemyChoosing | null; readonly working: UiAlchemyWorking | null }
/** What moves between two changes of the model. Asked for on every picture. `needle` runs from 0 to 1000. */
export interface UiAlchemyMotion {
  readonly needle: number; readonly note: string; readonly picture: UiAlchemyPicture; readonly frame: number;
  readonly status: { readonly state: UiStatusState; readonly text: string };
}
export interface UiAlchemyOptions {
  readonly model: UiAlchemyModel; readonly motion: () => UiAlchemyMotion;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>; readonly iconAnimation?: (item: ItemStack) => string;
  readonly onChoose: (id: string) => void; readonly onPick: (itemKind: string) => void; readonly onGoods: (at: 0 | 1) => void; readonly onWay: (at: 0 | 1, way: string) => void;
  readonly onBase: (id: string) => void; readonly onSize: (id: string) => void; readonly onBegin: () => void; readonly onAgain: () => void; readonly onJar: (at: number) => void;
  readonly onNotebook?: () => void;
  readonly onAct: (id: string) => void; readonly onPut: (at: 0 | 1) => void; readonly onAway: () => void; readonly onClose?: () => void;
}
export interface UiAlchemyElement extends UiWindowElement { updateAlchemy(model: UiAlchemyModel): void; arrangeAlchemy(width: number, height: number, touch: boolean): void }

export const UI_ALCHEMY_STEPS: Readonly<Record<AlchemyStep, string>> = { grind: 'Grind', heat: 'Heat', distil: 'Distil', settle: 'Settle', mix: 'Mix' };
/** Little woodcuts in a dark key line. Their silhouettes work in a single ink too. */
const INKS: Readonly<Record<AlchemyProperty, readonly [string, string, string]>> = {
  warm: ['#7c2430', '#c9644f', '#f9cfac'], cool: ['#1b2650', '#3d8fc6', '#b4eafb'], rousing: ['#84471f', '#e0862c', '#fbe8a0'], calming: ['#443484', '#8a78d0', '#dcd0f8'],
  mending: ['#8c1c50', '#e0607c', '#fcc4b0'], cleansing: ['#5f6f98', '#c4d4e4', '#ffffff'], bright: ['#535968', '#a9b0b6', '#ffffff'], feeding: ['#3c2526', '#92603c', '#d9a878'],
  lively: ['#6b3d1c', '#e4b838', '#fff0ac'], binding: ['#174536', '#478a42', '#aed070'], biting: ['#34480f', '#96b428', '#ecf08a'], numbing: ['#3a1a48', '#924a8c', '#e0a0c8'],
};
export const ALCHEMY_SIGNS = {
  warm: ['.....#','....#o#','....#oo#','..#.#oo#','.#o#ooo#.#','.#oooooo#o#','#ooo#ooooo#','#oo#*#ooo#','.#o#**#oo#','..##**###','....##'],
  cool: ['.....#','.#.#.#.#.#','..#.###.#','.##..#..##','...#.#.#','##oo#*#oo##','...#.#.#','.##..#..##','..#.###.#','.#.#.#.#.#','.....#'],
  rousing: ['.....#####','....#**o#','...#**o#','..#**o#','.#**o#####','.#oooooo#','.####oo#','...#oo#','..#oo#','..#o#','..##'],
  calming: ['....###','..##o#','.#*o#...#','.#*o#..###','#*oo#...#','#*oo#','#*ooo#...#','.#oooo###o#','.#ooooooo#','..##ooo##','....###'],
  mending: ['..##...##','.#**#.#oo#','#*ooo#oooo#','#*oooooooo#','#ooo***ooo#','.#oo***oo#','..#oo*oo#','...#ooo#','....#o#','.....#'],
  cleansing: ['.....#','....#*#','...#**o#','..#**ooo#','..#*oooo#','.#*ooo#oo#','.#ooo#*#o#','.#oo#***##','..#oo#*##','...##o##','.....#'],
  bright: ['.....#','.#...#...#','..#.###.#','...#**o#','..#*oooo#','##**ooooo##','..#ooooo#','...#ooo#','..#.###.#','.#...#...#','.....#'],
  feeding: ['.....#','....#*#','.##.#o#.##','.#o##o##o#','..#oo#oo#','.####o####','.#*oo#oo*#','..##ooo##','....#o#','.....#','.....#'],
  lively: ['.......###','.....##**o#','....#**oo#','....#*oo#','.##.#o##','#**###','#ooo##','.####.###','....##**o#','.....#oo#','.....###'],
  binding: ['.###...###','#**o#.#**o#','#o.#o#o#.o#','#o..#o#..o#','.###o#o###','...#o#o#','.###o#o###','#o..#o#..o#','#o.#o#o#.o#','#ooo#.#ooo#','.###...###'],
  biting: ['.........##','....#...#o#','....##.#o#','.#..#o#o#','..###oo#','...#oo####','..#oo#','.#oo#..#','.#o####','#o#','##'],
  numbing: ['...#.#.#','..#o#*#o#.#','..#o#*#o##o','..#o#*#o#o#','#.#ooooooo#','#o#ooooooo#','.#oo***oo#','.#ooooooo#','..#ooooo#','...#ooo#','...#####'],
} as const satisfies Record<AlchemyProperty, readonly string[]>;

export const ALCHEMY_METHODS = {
  mortar: ['.........##','........#*#','.......#o#','......#o#','###########','#*********#','.#ooooooo#','..#ooooo#','...#####','..#ooooo#','..#######'],
  burner: ['.#########','.#******o#','..#ooooo#','...#####','###########','.#...#...#','.#..#o#..#','.#.#*oo#.#','.#.#*oo#.#','.#..###..#','###.....###'],
  still: ['..####','..#*o#####','..#o#...#o#','..#o#....#o','..#*#.....#','.#*oo#','#*oooo#...#','#*oooo#..#o#','#ooooo#..#o#','.#####....#'],
  leaf: ['........###','.....###*o#','...##**oo#','..#**oo#o#','.#*ooo#oo#','.#ooo#oo#','.#oo#oo#','.#o#o##','..###','.#','#'],
} as const;

export function paintAlchemySign(context: CanvasRenderingContext2D, x: number, y: number, kind: AlchemyProperty | keyof typeof ALCHEMY_METHODS | null): void {
  if (kind === null) {
    context.fillStyle = '#b48a66';
    context.fillRect(x + 2, y + 5, 7, 1);
    return;
  }
  const method = kind === 'mortar' || kind === 'burner' || kind === 'still' || kind === 'leaf';
  const rows = method ? ALCHEMY_METHODS[kind] : ALCHEMY_SIGNS[kind];
  const [edge, fill, glint] = method ? INKS[kind === 'leaf' ? 'binding' : 'feeding'] : INKS[kind];
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const dot = row[i];
      if (dot === '.') continue;
      context.fillStyle = dot === '#' ? edge : dot === '*' ? glint : fill;
      context.fillRect(x + i, y + j, 1, 1);
    }
  });
}
export const uiPropertyName = (property: AlchemyProperty): string => property.charAt(0).toUpperCase() + property.slice(1);

const LEFT = 196, RIGHT = 172, LIST = 148, CHOICE = 220, GAP = 8, FRAME_WIDTH = 34, FRAME_HEIGHT = 48, BODY = 226, STAGE = 146, ROW = 17, TOUCH_ROW = 21;
const smoked = UI_GROUNDS.smoked;
type Ink = CanvasRenderingContext2D;
type Font = 'body' | 'bold';
const print = (context: Ink, art: UiKitArt, value: string, x: number, y: number, color: string, font: Font = 'body'): void => { drawPixelText(context, art.pixel, value, x, y, { color, font }); };
const atEnd = (context: Ink, art: UiKitArt, value: string, x: number, y: number, color: string, font: Font = 'body'): number => { const width = measurePixelText(value, 1, font); print(context, art, value, x - width, y, color, font); return width; };
const own = (kind: string, height: number, paint: (context: Ink, r: UiRect, art: UiKitArt) => void, more: { readonly animated?: boolean; readonly label?: string; readonly grow?: boolean } = {}): UiElement => new UiElement({
  kind, ...(more.animated ? { animated: true } : {}), ...(more.label === undefined ? {} : { label: more.label }), style: { height: uiFixed(height), shrink: 0, ...(more.grow ? { width: 'grow', grow: 1 } : { alignSelf: 'stretch' }) },
  paint(element, { context, art }) { if (art && !art.missingArt) paint(context, element.rect, art); },
});
/** The colours along the bar of a step: from too little to too much, and for the fire from cold to hot. */
const BAR = ['#4c3a3c', '#6a5044', '#7a6a50', '#6a5044', '#4c3a3c'], FIRE = ['#3c4a68', '#8a5a48', '#c9643a', '#8c2a24', '#6d1c22'];

/** One line of goods: the picture, what it brings and how far it is. */
function paintGoods(context: Ink, r: UiRect, art: UiKitArt, goods: UiAlchemyGoods): void {
  const end = r.x + r.width; print(context, art, fitPixelText(goods.name, r.width - 12, 1, 'bold'), r.x, r.y + 1, smoked.text, 'bold');
  if (goods.done) paintUiKitIcon(context, art, 'check', end - 10, r.y, smoked.good);
  paintAlchemySign(context, r.x, r.y + 10, goods.property);
  const how = atEnd(context, art, goods.how, end, r.y + 12, smoked.muted);
  print(context, art, fitPixelText(goods.property === null ? 'Not known yet' : uiPropertyName(goods.property), r.width - 16 - how), r.x + 13, r.y + 12, goods.property === null ? smoked.muted : smoked.accent);
  print(context, art, fitPixelText(goods.state, r.width), r.x, r.y + 23, goods.done ? smoked.good : goods.carried !== undefined && goods.carried < goods.count ? smoked.warn : smoked.muted);
}

export function uiAlchemyBench(options: UiAlchemyOptions): UiAlchemyElement {
  let model = options.model, room = { width: 420, height: 280, touch: false }, key = '';
  const items = uiSlotArt({ artwork: options.artwork, iconAnimation: options.iconAnimation });
  const compact = (): UiStyle => ({ padding: 0, minWidth: uiFixed(0), shrink: 0, height: uiFixed(room.touch ? 22 : 18) });
  const quiet = (value: string): UiElement => { const text = uiText(value, { wrap: true, layout: { alignSelf: 'stretch' } }); text.setProps({ ink: smoked.muted }); return text; };
  const slotOf = (label: string, stack: ItemStack | null, press?: () => void): UiElement => {
    const slot = uiSlot({ label, stack, art: items, ...(press === undefined ? {} : { onPress: press }) }); if (press === undefined) { slot.focusable = false; slot.pointerMode = 'passthrough'; } return slot;
  };
  const header = (name: string, line: string, output: ItemStack | null): UiElement => uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 },
    [slotOf(name, output), uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1 }, [uiText(name, { role: 'header', layout: { alignSelf: 'stretch' } }), quiet(line)])]);
  const statusOf = (read: () => { readonly state: UiStatusState; readonly text: string }, animated = false): UiElement => own('alchemy-status', 18, (context, r, art) => {
    const { state, text } = read(); paintUiStrip(context, art, r, state, true); print(context, art, fitPixelText(text, r.width - 26, 1, 'bold'), r.x + 21, r.y + 6, UI_STATUS_TONES[state].bright, 'bold');
  }, { animated });

  // ---- choosing ----
  const tabs = (name: string, choices: readonly UiAlchemyOption[], chosen: string, press: (id: string) => void): UiElement => uiFlex({ direction: 'row', gap: 4, alignSelf: 'stretch', shrink: 0 },
    choices.map((one) => uiButton({ id: `${model.id}.${name}.${one.id}`, label: one.label, disabled: one.disabled === true, face: uiTabFace(() => one.id === chosen), layout: { height: uiFixed(UI_TAB_HEIGHT), width: 'grow', grow: 1, padding: 0, minWidth: uiFixed(0), shrink: 1 }, onPress: () => press(one.id) })));
  const row = (choice: UiAlchemyChoice, chosen: string): UiElement => new UiElement({ kind: 'alchemy-row', label: choice.name, style: { width: 'grow', height: 'grow' },
    paint(element, { context, art, hovered }) {
      if (!art || art.missingArt) return; const r = element.rect, selected = choice.id === chosen, middle = r.y + Math.floor(r.height / 2);
      paintUiRowWash(context, r, { selected, hovered }, smoked);
      if (choice.output) paintUiItemPicture(context, items, choice.output.itemKind, r.x + 3, middle - 8, 16, choice.able || selected ? {} : { dim: .55 }); else paintUiKitIcon(context, art, 'search', r.x + 6, middle - 5, smoked.accent);
      if (choice.able && choice.output) paintUiKitIcon(context, art, 'check', r.x + r.width - 12, middle - 5, smoked.good);
      print(context, art, fitPixelText(choice.name, r.width - 36, 1, selected ? 'bold' : 'body'), r.x + 22, middle - 3, choice.able || selected ? smoked.text : smoked.muted, selected ? 'bold' : 'body');
    } });
  const goodsRow = (choosing: UiAlchemyChoosing, at: 0 | 1): UiElement => {
    const goods = choosing.goods[at], ways = choosing.ways[at];
    const slot = slotOf(goods?.name ?? 'Take something from the bag', goods === null ? null : { itemKind: goods.itemKind, quantity: goods.count }, () => options.onGoods(at));
    const words = goods === null ? own('alchemy-goods', 31, (context, r, art) => { print(context, art, at === 0 ? 'The first of the goods' : 'The second of the goods', r.x, r.y + 6, smoked.muted); print(context, art, 'Take it from the bag', r.x, r.y + 18, smoked.muted); }, { grow: true })
      : own('alchemy-goods', 31, (context, r, art) => paintGoods(context, r, art, goods), { grow: true, label: `${goods.count} ${goods.name}, ${goods.how}. ${goods.state}` });
    return uiFlex({ direction: 'column', gap: 2, alignSelf: 'stretch', shrink: 0 }, [uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 }, [slot, words]), ...(ways.length === 0 ? [] : [tabs(`way.${at}`, ways, choosing.way[at], (way) => options.onWay(at, way))])]);
  };
  const choosingView = (choosing: UiAlchemyChoosing, scrolled: number): UiElement => {
    const wide = room.width >= LIST + CHOICE + GAP + FRAME_WIDTH, height = Math.max(96, Math.min(BODY, room.height - FRAME_HEIGHT)), width = wide ? LIST + CHOICE + GAP : Math.min(CHOICE, Math.max(120, room.width - FRAME_WIDTH)), bagHeight = 74;
    const list = uiList<UiAlchemyChoice>({ id: `${model.id}.mixtures`, label: 'Mixtures', items: choosing.choices, key: ({ id }) => id, rowHeight: uiFixed(room.touch ? TOUCH_ROW : ROW), rowPadding: 0, selectionChrome: false, selected: [choosing.chosen],
      initialActive: Math.max(0, choosing.choices.findIndex(({ id }) => id === choosing.chosen)), initialScrollY: scrolled, render: (choice) => row(choice, choosing.chosen), onSelect: (_ids, choice) => options.onChoose(choice.id) });
    listed = list;
    const columns = Math.max(3, Math.floor(((wide ? LIST : width) - 14 + 4) / 32)), rows = Array.from({ length: Math.ceil(choosing.bag.length / columns) }, (_, at) => choosing.bag.slice(at * columns, (at + 1) * columns));
    const bag = uiScrollArea({ id: `${model.id}.bag`, label: 'Goods in the bag', gap: 4, padding: { right: 6 }, width: 'grow', height: 'grow' }, rows.length === 0 ? [quiet('Nothing in the bag works here. Herbs, bones, honeycomb and pomace do.')]
      : rows.map((line) => uiFlex({ direction: 'row', gap: 4, shrink: 0 }, line.map((stack) => uiSlot({ label: stack.itemKind, stack, art: items, onPress: () => options.onPick(stack.itemKind) })))));
    const side = uiFlex({ direction: 'column', gap: 4, shrink: 0, width: uiFixed(wide ? LIST : width), height: uiFixed(wide ? height : 176) }, [
      uiCard({ kind: 'sunk', layout: { padding: 2, gap: 0, grow: 1, shrink: 1, alignSelf: 'stretch' }, children: [list] }),
      options.onNotebook === undefined ? uiHeading('Your bag', { icon: 'bag' }) : uiFlex({ direction: 'row', align: 'center', justify: 'space_between', alignSelf: 'stretch', shrink: 0 }, [
        uiHeading('Your bag'), uiButton({ id: 'alchemy.notebook', label: 'Notebook', size: 'sm', layout: compact(), onPress: options.onNotebook }),
      ]), uiCard({ kind: 'sunk', layout: { padding: 4, gap: 0, shrink: 0, height: uiFixed(bagHeight), alignSelf: 'stretch' }, children: [bag] })]);
    const jars = choosing.jars.length === 0 ? [] : [uiHeading('Jars that settle', { icon: 'clock' }), ...choosing.jars.map((jar, at) => uiButton({ id: `${model.id}.jar.${at}`, label: `${jar.name}, ${jar.text}`, layout: { ...compact(), width: 'grow', alignSelf: 'stretch' }, onPress: () => options.onJar(at),
      face: (element, { context, art, hovered, focused, pressed }) => { const r = element.rect; paintUiSkin(context, jar.clear ? art.skin.frame : art.skin.kit, jar.clear ? hovered || focused || pressed ? 'warning.idle' : 'primary.idle' : 'card.sunk.smoked', r);
        const ground = jar.clear ? UI_GROUNDS.paper : smoked, y = r.y + Math.floor(r.height / 2) - 3; const wideText = atEnd(context, art, jar.text, r.x + r.width - 6, y, jar.clear ? ground.good : ground.muted, 'bold');
        print(context, art, fitPixelText(jar.name, r.width - 18 - wideText, 1, 'bold'), r.x + 6, y, ground.text, 'bold'); } }))];
    const about = uiScrollArea({ id: `${model.id}.about`, label: 'What goes in', gap: 4, padding: { right: 8 }, width: 'grow', grow: 1 }, [header(choosing.name, choosing.line, choosing.output), goodsRow(choosing, 0), goodsRow(choosing, 1),
      ...(choosing.bases.length > 1 ? [tabs('base', choosing.bases, choosing.base, options.onBase)] : []), ...(choosing.sizes.length > 1 ? [tabs('size', choosing.sizes, choosing.size, options.onSize)] : []), ...(choosing.more === '' ? [] : [quiet(choosing.more)]), ...jars]);
    const again = choosing.again, begin = uiButton({ id: `${model.id}.begin`, label: 'Begin', icon: 'tools', size: 'sm', tone: 'success', disabled: !choosing.begin, layout: { ...compact(), width: 'grow', grow: 1 }, onPress: options.onBegin });
    const controls = uiFlex({ direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0 }, [...(again === null ? [] : [uiButton({ id: `${model.id}.again`, label: again.label, size: 'sm', tone: again.ready ? 'success' : 'primary', disabled: !again.able, layout: compact(), onPress: options.onAgain })]), begin]);
    const right = uiFlex({ direction: 'column', gap: 4, shrink: 0, width: uiFixed(wide ? CHOICE : width), height: uiFixed(wide ? height : 226) }, [about, statusOf(() => model.choosing?.status ?? choosing.status), controls]);
    const both = uiFlex({ direction: wide ? 'row' : 'column', gap: GAP, shrink: 0 }, wide ? [side, right] : [right, side]);
    return wide ? both : uiScrollArea({ id: `${model.id}.all`, label: model.title, gap: 0, padding: { right: 8 }, width: uiFixed(width + 8), height: uiFixed(Math.max(120, room.height - FRAME_HEIGHT)) }, [both]);
  };

  // ---- working ----
  const strip = (): UiElement => own('alchemy-steps', 20, (context, r, art) => {
    const working = model.working; if (!working) return; const wide = r.width / ALCHEMY_STEPS.length;
    ALCHEMY_STEPS.forEach((step, at) => {
      const x = Math.round(r.x + at * wide), w = Math.round(r.x + (at + 1) * wide) - x - 2, here = working.step === step, entry = working.steps.find((one) => one.step === step), font: Font = here ? 'bold' : 'body', name = fitPixelText(UI_ALCHEMY_STEPS[step], w - 4, 1, font);
      if (here) paintUiSkin(context, art.skin.frame, 'warning.idle', { x, y: r.y, width: w, height: 20 }); else paintUiSkin(context, art.skin.kit, 'card.sunk.smoked', { x, y: r.y, width: w, height: 20 });
      // A step that this work skips stays dark; a slip is a broken line, clean work a whole one.
      print(context, art, name, x + Math.floor((w - measurePixelText(name, 1, font)) / 2), r.y + 7, here ? UI_GROUNDS.paper.text : entry === undefined ? '#5d463c' : entry.clean === null ? smoked.muted : entry.clean ? smoked.good : smoked.warn, font);
      if (entry?.clean !== undefined && entry.clean !== null) { context.fillStyle = entry.clean ? smoked.good : smoked.warn; for (let k = x + 4; k < x + w - 4; k += entry.clean ? 1 : 4) context.fillRect(k, r.y + 16, entry.clean ? 1 : 2, 1); }
    });
  });
  const stage = (height: number): UiElement => own('alchemy-stage', height, (context, r, art) => {
    const { picture, frame } = options.motion(), wall = art.skin.kit['hero.alchemy_room.base.0'], tool = art.skin.kit[`hero.alchemy.${picture}.${frame}`];
    context.save(); context.beginPath(); context.rect(r.x + 3, r.y + 3, r.width - 6, r.height - 7); context.clip();
    // Both pictures end at the edge of the table, so a low window loses wall and not the tool.
    // A very low one shows them half as large, with the wall twice side by side.
    const half = r.height < 100, by = half ? 1 : 2, middle = r.x + r.width / 2;
    for (const [entry, wide, x] of [[wall, 98, middle - 98], ...(half ? [[wall, 98, middle] as const] : []), [tool, 60, middle - 30 * by]] as const) { const source = entry && uiSkinFrame(entry); if (entry && source) drawArt(context, entry.asset.image, source.x, source.y, source.width, source.height, Math.round(x), r.y + r.height - 3 - 72 * by, wide * by, 72 * by); }
    context.restore(); paintUiSkin(context, art.skin.kit, 'well.iron', r);
  }, { animated: true, label: 'The bench' });
  /** The one bar of every step: words along it, the mark of a property one knows, and the needle. */
  const bar = (): UiElement => own('alchemy-bar', 46, (context, r, art) => {
    const working = model.working; if (!working) return; const { needle, note } = options.motion(), inner = r.width - 4, at = (value: number) => r.x + 2 + Math.round(inner * Math.max(0, Math.min(1_000, value)) / 1_000), y = r.y + 13, h = 14, { mark } = working;
    print(context, art, working.caption, r.x + 1, r.y, smoked.text, 'bold'); atEnd(context, art, note, r.x + r.width - 1, r.y, smoked.muted);
    context.fillStyle = '#0d080b'; context.fillRect(r.x + 1, y, r.width - 2, h); context.fillRect(r.x, y + 1, r.width, h - 2);
    let from = 0;
    working.words.forEach(({ word, to }, k) => {
      const x0 = at(from), x1 = at(to); context.fillStyle = (working.step === 'heat' ? FIRE : BAR)[k]!; context.fillRect(x0, y + 2, x1 - x0, h - 4); context.fillStyle = 'rgba(255,255,255,.14)'; context.fillRect(x0, y + 2, x1 - x0, 2);
      if (k > 0) { context.fillStyle = '#0d080b'; context.fillRect(x0 - 1, y + 2, 1, h - 4); }
      const middle = (from + to) / 2, inside = mark !== null && middle > mark.from && middle < mark.to, font: Font = inside ? 'bold' : 'body'; print(context, art, word, Math.round((x0 + x1 - measurePixelText(word, 1, font)) / 2), y + h + 7, inside ? smoked.good : smoked.muted, font); from = to;
    });
    if (mark !== null) {
      const x0 = at(mark.from), x1 = at(mark.to); context.fillStyle = 'rgba(155,224,92,.38)'; context.fillRect(x0, y + 2, x1 - x0, h - 4); context.fillStyle = smoked.good;
      for (const x of [x0 - 1, x1 - 1]) context.fillRect(x, y - 2, 2, h + 4); for (const line of [y - 2, y + h]) { context.fillRect(x0, line, 5, 2); context.fillRect(x1 - 5, line, 5, 2); }
    }
    const x = at(needle); context.fillStyle = '#0d080b'; context.fillRect(x - 2, y - 3, 5, h + 6); context.fillStyle = '#fff2d0'; context.fillRect(x - 1, y - 2, 3, h + 4);
  }, { animated: true });
  const workRow = (working: UiAlchemyWorking, at: 0 | 1): UiElement => {
    const goods = working.goods[at], words = own('alchemy-goods', 31, (context, r, art) => { const live = model.working?.goods[at] ?? goods; paintGoods(context, r, art, live); }, { grow: true, label: `${goods.name}. ${goods.state}` });
    return uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 }, [slotOf(goods.name, { itemKind: goods.itemKind, quantity: goods.count }), working.put[at] ? uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1 }, [
      uiText(goods.name, { layout: { alignSelf: 'stretch' } }), uiButton({ id: `${model.id}.put.${at}`, label: 'Put it in', size: 'sm', tone: 'primary', layout: { ...compact(), width: 'grow', alignSelf: 'stretch' }, onPress: () => options.onPut(at) })]) : words]);
  };
  const clean = (): UiElement => own('alchemy-clean', 24, (context, r, art) => {
    const working = model.working; if (!working) return; const { steps } = working; print(context, art, 'Clean steps', r.x, r.y + 2, smoked.muted);
    steps.forEach(({ clean: ok }, at) => { const x = r.x + r.width - (steps.length - at) * 11; context.fillStyle = '#140a12'; context.fillRect(x, r.y + 1, 9, 9); context.fillStyle = ok === null ? '#4a2f2a' : ok ? smoked.good : smoked.warn; context.fillRect(x + 1, r.y + 2, 7, 7);
      // A slip is struck through, so it is not told by its colour alone.
      if (ok === false) { context.fillStyle = '#140a12'; for (let k = 0; k < 7; k++) context.fillRect(x + 1 + k, r.y + 8 - k, 1, 1); } });
    const width = atEnd(context, art, working.promised, r.x + r.width, r.y + 14, smoked.text, 'bold'); print(context, art, fitPixelText(working.promise, r.width - width - 6), r.x, r.y + 14, smoked.muted);
  });
  const workingView = (working: UiAlchemyWorking): UiElement => {
    const wide = room.width >= LEFT + RIGHT + GAP + FRAME_WIDTH, height = Math.max(wide ? 150 : 250, Math.min(wide ? BODY : 420, room.height - FRAME_HEIGHT)), width = wide ? LEFT + RIGHT + GAP : Math.min(LEFT, Math.max(120, room.width - FRAME_WIDTH)), low = wide && height < 210;
    const action = ({ id, label, icon, disabled }: UiAlchemyAction, primary: boolean): UiElement => uiButton({ id: `${model.id}.act.${primary ? 'first' : 'aside'}`, label, ...(icon === undefined ? {} : { icon }), size: 'sm', tone: primary ? 'success' : 'primary', disabled: disabled === true, activateOn: 'down',
      layout: { ...compact(), ...(primary ? { width: 'grow' as const, grow: 1 } : {}) }, onPress: () => options.onAct(id) });
    away = uiButton({ id: `${model.id}.away`, label: working.away, size: 'sm', tone: 'primary', layout: compact(), onPress: options.onAway });
    const controls = uiFlex({ direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0 }, [away, ...(working.aside === null ? [] : [action(working.aside, false)]), action(working.primary, true)]);
    const lower = 31 * 2 + 24 + 18 + 22 + 4 * 5, upper = wide ? height : height - lower - GAP;
    const left = uiFlex({ direction: 'column', gap: 4, shrink: 0, width: uiFixed(wide ? LEFT : width), height: uiFixed(upper) }, [strip(), stage(Math.max(40, Math.min(STAGE, upper - 20 - 46 - 8))), bar()]);
    const right = uiFlex({ direction: 'column', gap: 4, justify: 'space_between', shrink: 0, width: uiFixed(wide ? RIGHT : width), height: uiFixed(wide ? height : lower) }, [...(wide && !low ? [header(working.name, working.line, working.output), uiHeading('In the work', { icon: 'list' })] : []), workRow(working, 0), workRow(working, 1), clean(), statusOf(() => options.motion().status, true), controls]);
    return uiFlex({ direction: wide ? 'row' : 'column', gap: GAP, shrink: 0 }, [left, right]);
  };

  let listed: UiElement | null = null, away: UiElement | null = null;
  const body = uiFlex({ direction: 'column', gap: 0, shrink: 0 }, []);
  const window = uiWindow({ id: model.id, title: model.title, frame: 'workshop', onClose: options.onClose, children: [body] });
  const show = (): void => {
    const { choosing, working } = model;
    // What only counts up while the hands work does not build the window anew: a held button must stay under the finger.
    const next = JSON.stringify([room, working === null ? choosing : { ...working, away: undefined, goods: working.goods.map(({ itemKind, count, property }) => [itemKind, count, property]) }]);
    if (next === key) {
      if (working && away && away.label !== working.away) {
        away.label = working.away;
        away.setProps({ label: working.away });
      }
      return;
    }
    away = null;
    const focused = key !== '' && choosing !== null ? listed?.scroll.y ?? 0 : 0; key = next;
    const old = [...body.children], view = working !== null ? workingView(working) : choosing !== null ? choosingView(choosing, focused) : quiet('');
    body.replaceChildren([view]); for (const child of old) child.dispose();
  };
  show();
  return Object.assign(window, {
    updateAlchemy(next: UiAlchemyModel) { model = next; window.setWindowTitle(next.title); show(); },
    arrangeAlchemy(width: number, height: number, touch: boolean) { if (width === room.width && height === room.height && touch === room.touch) return; room = { width, height, touch }; show(); },
  });
}
