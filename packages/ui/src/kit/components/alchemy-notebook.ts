import type { AlchemyProperty } from '@orchard/sim/alchemy';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { paintAlchemySign, uiPropertyName } from './alchemy-bench.js';
import { uiBookWindow, type UiBookMark } from './book-window.js';
import { BOOK_GOOD, BOOK_PAPER, bookText } from './book/paint.js';
import { uiButton } from './button.js';
import { paintUiItemPicture, uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiHeading } from './parts.js';
import { uiSlotArt, type UiSlotArtwork } from './slot-art.js';
import { uiText } from './text.js';

interface Good { readonly itemKind: string; readonly name: string }
type Gifts = readonly (AlchemyProperty | null)[];
interface Study extends Good {
  readonly kind: 'book' | 'taste' | 'vial'; readonly gifts: Gifts; readonly done: boolean; readonly quantity: number;
}
export interface NotebookModel {
  readonly plants: readonly (Good & { readonly properties: Gifts })[];
  readonly mixtures: readonly (Good & { readonly pair: Gifts; readonly bases: string; readonly clean: boolean })[];
  readonly trials: readonly { readonly pair: Gifts; readonly base: string; readonly wrongBase: boolean }[];
  readonly stirs: readonly AlchemyProperty[];
  readonly studies: readonly Study[];
  readonly numb: boolean; readonly coating?: string;
}
interface NotebookOptions {
  readonly model: NotebookModel; readonly artwork?: UiSlotArtwork | undefined;
  readonly width: number; readonly height: number; readonly selected: string | undefined;
  readonly study: boolean; readonly onPick: (kind: string) => void;
  readonly onChapter: (study: boolean) => void; readonly onStudy: (itemKind: string) => void; readonly onClose: () => void;
}

const mark = (kind: 'leaf' | 'mortar'): UiBookMark => (context, r) => {
  paintAlchemySign(context, r.x + Math.floor((r.width - 11) / 2), r.y + Math.floor((r.height - 11) / 2), kind);
  return true;
};
const words = (line: string) => uiText(line, { wrap: true, layout: { alignSelf: 'stretch', shrink: 0 } });
const row = (children: UiElement[]) => uiFlex({ direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0 }, children);
const ink = (label: string, height: number, paint: NonNullable<ConstructorParameters<typeof UiElement>[0]['paint']>) =>
  new UiElement({ kind: 'alchemy-note', label, style: { height: uiFixed(height), alignSelf: 'stretch', shrink: 0, grow: 1 }, paint });
const methods = [['mortar', 'Ground'], ['burner', 'Heated'], ['still', 'Distilled']] as const;
const names = (gifts: Gifts) => gifts.map((gift) => gift ? uiPropertyName(gift) : 'Unknown').join(', ');

/** Each property has a distinct silhouette and a written name. Blank entries never infer a hidden property. */
function ruled(gifts: Gifts, name: string, right = '', clean = false, faded = false, narrow = false): UiElement {
  const baseLine = narrow && !!right;
  const top = !name ? 0 : baseLine ? 26 : 13;
  const signsOnly = narrow && gifts.length === 3;
  return ink([name, names(gifts), right].join(' '), top + 18, (element, { context, art }) => {
    if (!art) return;
    const { x, y, width } = element.rect;
    if (baseLine) bookText(context, art, right, x, y + 13, { color: BOOK_PAPER.muted, room: width });
    const room = right && !baseLine ? bookText(context, art, right, x + width, y + 1, { align: 'right', color: BOOK_PAPER.muted }) + 4 : 0;
    if (name) bookText(context, art, name, x, y + 1, { font: 'bold', room: width - room, color: clean ? BOOK_GOOD : BOOK_PAPER.text });
    const step = Math.floor(width / gifts.length);
    context.save();
    if (faded) context.globalAlpha *= .65;
    gifts.forEach((gift, index) => {
      const at = x + index * step;
      paintAlchemySign(context, signsOnly ? at + Math.floor((step - 11) / 2) : at, y + top, gift);
      if (gift && !signsOnly) bookText(context, art, uiPropertyName(gift), at + 13, y + top + 1, { room: step - 14 });
    });
    context.restore();
    context.fillStyle = '#c8a675';
    context.fillRect(x, y + top + 15, width, 1);
  });
}

function pressedLeaf(): UiElement {
  return ink('Pressed leaf', 32, (element, { context }) => {
    const { x, y, width } = element.rect;
    context.save();
    context.globalAlpha *= .55;
    const at = x + width - 47;
    context.fillStyle = '#725333';
    for (let i = 0; i < 29; i++) context.fillRect(at + i, y + 29 - i, 2, 1);
    for (const [dx, dy] of [[6, 10], [17, 11], [19, 0]] as const) paintAlchemySign(context, at + dx, y + dy, 'leaf');
    context.restore();
  });
}

/** Both leaves use the same slots and item art as the bench. The only source of discoveries is the character's own view. */
export function uiAlchemyNotebook(options: NotebookOptions): UiElement {
  const { model, onClose } = options, single = options.width < 474;
  const page = {
    width: Math.min(254, Math.floor((options.width - (single ? 34 : 58)) / (single ? 1 : 2))),
    height: Math.min(single ? 528 : 286, options.height - 60), single,
  };
  const narrow = page.width < 222;
  const art = uiSlotArt({ artwork: options.artwork });
  const back = () => uiButton({ id: 'alchemy.back', label: 'Back to the bench', size: 'sm', onPress: onClose });
  const leaf = (id: string, title: string, contents: UiElement[], right = false) =>
    uiFlex({ direction: 'column', gap: 4, width: 'grow', height: 'grow' }, [
      uiHeading(title),
      uiScrollArea({ id: `alchemy.notes.${id}`, label: title, width: 'grow', height: 'grow', grow: 1, padding: { right: 8 }, gap: 4 }, contents),
      ...(right ? [back()] : []),
    ]);
  const picture = (good: Good, large = false) => {
    const slot = uiSlot({ label: good.name, art, stack: { itemKind: good.itemKind, quantity: 1 },
      ...(large ? { layout: { width: uiFixed(56), height: uiFixed(62), shrink: 0 } } : {}) });
    slot.focusable = false; slot.pointerMode = 'passthrough';
    return slot;
  };
  const heads = (study = false) => ink('Ground, heated and distilled', narrow && !study ? 27 : 15, (element, { context, art: kit }) => {
    if (!kit) return;
    const { x, y, width } = element.rect, offset = study ? 0 : 32, step = Math.floor((width - offset) / 3);
    methods.forEach(([sign, word], index) => {
      const at = x + offset + step * index;
      if (narrow) {
        const centre = at + Math.floor(step / 2);
        paintAlchemySign(context, centre - 5, y + 1, sign);
        if (!study) bookText(context, kit, ['Grind', 'Heat', 'Still'][index]!, centre, y + 14, { align: 'center', color: BOOK_PAPER.muted });
        return;
      }
      paintAlchemySign(context, at, y + 1, sign);
      bookText(context, kit, word, at + 13, y + 2, { room: step - 13, color: BOOK_PAPER.muted });
    });
  });
  const chosen = model.studies.find((one) => one.itemKind === options.selected) ?? model.studies[0];
  const grid = (items: Study[]) => {
    const lines: UiElement[] = [], across = Math.max(1, Math.floor((page.width - 12) / 32));
    for (let i = 0; i < items.length; i += across) {
      lines.push(row(items.slice(i, i + across).map((item) => {
        const { itemKind, quantity } = item;
        return uiSlot({ art, id: `alchemy.study.${itemKind}`, label: item.name,
          stack: { itemKind, quantity }, selected: chosen === item,
          ...(item.done ? { renderContent: (context, bounds) => paintUiItemPicture(context, art, itemKind, bounds.x, bounds.y, bounds.width, { dim: .46 }) } : {}),
          onPress: () => options.onPick(itemKind) });
      })));
    }
    return lines;
  };
  const vials = model.studies.filter((one) => one.kind === 'vial');
  function detail(item: Study): UiElement[] {
    const taste = item.kind === 'taste', book = item.kind === 'book', numb = taste && model.numb;
    const action = taste ? 'Taste one' : book ? 'Read Herbal' : 'Take it apart';
    return [
      row([picture(item, true), uiFlex({ direction: 'column', gap: 4, grow: 1, shrink: 1 }, [
        uiText(item.name, { role: 'header', wrap: true }), words(`In your bag  ${item.quantity}`),
      ])]),
      ...(taste ? [uiText('Your discoveries', { role: 'header' }), heads(true)] : []),
      ...(item.gifts.length ? [ruled(item.gifts, taste ? '' : 'Known pair', '', false, false, narrow)] : []),
      words(item.done ? 'Nothing left to learn from this one.' : numb ? 'Your tongue is still numb.'
        : taste ? 'See what grinding brings out.' : book ? 'Study the gifts of three plants.' : 'Learn the mixture inside this vial.'),
      ...(!item.done ? [words(`Uses 1 of your ${item.quantity}.`)] : []),
      uiButton({ id: 'alchemy.confirm', label: action, disabled: item.done || numb, onPress: () => options.onStudy(item.itemKind) }),
    ];
  }
  return uiBookWindow({
    id: 'alchemy.notes', page,
    first: (height) => Math.round((height - 12) / 2) - (options.study ? 44 : 0),
    active: options.study ? 'study' : 'notes', onChapter: (id) => options.onChapter(id === 'study'), onClose,
    chapters: [
      { id: 'notes', label: 'Notebook', icon: 'leaf', mark: mark('leaf'),
        left: () => leaf('plants', 'Ingredients', [
          heads(),
          ...model.plants.map((good) => row([picture(good), ruled(good.properties, good.name, '', false, false, narrow)])),
          ...(!model.plants.length ? [words('Taste an ingredient or try it at the bench. Your discoveries will appear here.')] : []),
          pressedLeaf(),
        ]),
        right: () => leaf('mixtures', 'Mixtures', [
          ...(model.coating ? [words(model.coating)] : []),
          ...model.mixtures.map((good) => row([picture(good), ruled(good.pair, good.name, good.bases, good.clean, false, narrow)])),
          ...(model.trials.length ? [uiHeading('Unsuccessful pairs')] : []),
          ...model.trials.map((trial) => ruled(trial.pair, trial.wrongBase ? 'Try another base' : 'Dregs', trial.base, false, true, narrow)),
          ...model.stirs.map((one) => words(`${uiPropertyName(one)} stirs with something else.`)),
        ], true),
      },
      { id: 'study', label: 'Study', icon: 'mortar', mark: mark('mortar'),
        left: () => leaf('bag', 'Goods in your bag', [
          ...grid(model.studies.filter((one) => one.kind !== 'vial')),
          ...(vials.length ? [uiHeading('Vials'), ...grid(vials)] : []),
          ...(!chosen ? [words('Bring an ingredient, a Herbal or a vial to study.')] : []),
          pressedLeaf(),
        ]),
        right: () => leaf('selected', 'Study', chosen ? detail(chosen) : [words('Choose something from your bag.')], true),
      },
    ],
  });
}
