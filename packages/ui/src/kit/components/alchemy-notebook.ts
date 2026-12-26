import type { AlchemyProperty } from '@orchard/sim/alchemy';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { paintUiPropertyDrop, uiPropertyName } from './alchemy-bench.js';
import { uiBookWindow } from './book-window.js';
import { BOOK_GOOD, BOOK_PAPER, bookText } from './book/paint.js';
import { uiButton } from './button.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiHeading } from './parts.js';
import { uiText } from './text.js';

export interface NotebookModel {
  readonly plants: readonly { readonly name: string; readonly properties: readonly (AlchemyProperty | null)[] }[];
  readonly mixtures: readonly { readonly name: string; readonly pair: readonly AlchemyProperty[]; readonly bases: string; readonly clean: boolean }[];
  readonly trials: readonly string[];
  readonly studies: readonly { readonly itemKind: string; readonly label: string; readonly disabled?: boolean }[];
  readonly numb: boolean; readonly coating?: string;
}
interface NotebookOptions {
  readonly model: NotebookModel;
  readonly width: number;
  readonly height: number;
  readonly touch: boolean;
  readonly trials: boolean;
  readonly onChapter: (trials: boolean) => void;
  readonly onStudy: (itemKind: string) => void;
  readonly onClose: () => void;
}

/** This book only gets discoveries from the owner's view. Unknown properties stay blank. */
export function uiAlchemyNotebook(options: NotebookOptions): UiElement {
  const { model, touch, onClose, onStudy } = options;
  const single = options.width < 390;
  const page = {
    width: Math.min(218, Math.floor((options.width - (single ? 34 : 58)) / (single ? 1 : 2))),
    height: Math.min(single ? 520 : 260, options.height - 60), single,
  };
  const leaf = (id: string, title: string, contents: UiElement[]) => uiFlex({ direction: 'column', gap: 5, width: 'grow', height: 'grow' }, [
    uiHeading(title),
    uiScrollArea({ id: `alchemy.notes.${id}`, label: title, width: 'grow', height: 'grow', grow: 1, padding: { right: 7 }, gap: 5 }, contents),
  ]);
  const words = (line: string): UiElement => uiText(line, { layout: { alignSelf: 'stretch' } });
  const record = (name: string, properties: readonly (AlchemyProperty | null)[], bases?: string, clean = false) =>
    new UiElement({ kind: 'alchemy-note', label: [name, ...properties.map((p) => p ? uiPropertyName(p) : '?'), bases].join(' '),
      style: { height: uiFixed(31), alignSelf: 'stretch', shrink: 0 },
      paint(element, { context, art }) {
        if (!art) return;
        const { x, y, width } = element.rect;
        const room = bases === undefined ? 0 : bookText(context, art, bases, x + width, y + 1, { align: 'right', color: BOOK_PAPER.muted }) + 4;
        bookText(context, art, name, x, y + 1, { font: 'bold', room: width - room, color: clean ? BOOK_GOOD : BOOK_PAPER.text });
        const step = Math.floor(width / properties.length);
        properties.forEach((property, index) => {
          const at = x + index * step;
          paintUiPropertyDrop(context, at, y + 14, property);
          bookText(context, art, property === null ? '?' : uiPropertyName(property), at + 10, y + 14, { room: step - 11 });
        });
        context.fillStyle = '#c8a675'; context.fillRect(x, y + 27, width, 1);
      } });
  return uiBookWindow({
    id: 'alchemy.notes', page, active: options.trials ? 'study' : 'notes', onChapter: (id) => options.onChapter(id === 'study'), onClose,
    chapters: [
      { id: 'notes', label: 'Notebook', icon: 'chapter.quests',
        left: () => leaf('plants', 'Ingredients', [
          words('Ground, heated, distilled'),
          ...model.plants.map(({ name, properties }) => record(name, properties)),
          ...(model.plants.length ? [] : [words('Taste an ingredient or try it at the bench. Your discoveries will appear here.')]),
          uiButton({ id: 'alchemy.study', label: 'Study the goods', onPress: () => options.onChapter(true) }),
        ]),
        right: () => leaf('mixtures', 'Mixtures', [
          ...(model.coating ? [words(model.coating)] : []),
          ...model.mixtures.map(({ name, pair, bases, clean }) => record(name, pair, bases, clean)),
          words('Green names mark clean batches. Choose “As last time” at the bench to repeat one.'),
          uiButton({ label: 'Back to the bench', onPress: onClose }),
        ]),
      },
      { id: 'study', label: 'Study', icon: 'chapter.skills',
        left: () => leaf('study', 'Study the goods', [
          words('Use one piece to learn its ground property, or take a vial apart to learn its mixture.'),
          ...(model.numb ? [words('Your tongue is numb for a moment.')] : []),
          ...model.studies.map(({ itemKind, label, disabled }) => uiButton({ id: `alchemy.study.${itemKind}`, label, disabled: disabled === true,
            layout: { alignSelf: 'stretch', height: uiFixed(touch ? 24 : 18), shrink: 0 }, onPress: () => onStudy(itemKind) })),
          ...(model.studies.length ? [] : [words('Nothing new to study in your bag.')]),
          uiButton({ label: 'Read your notes', onPress: () => options.onChapter(false) }),
        ]),
        right: () => leaf('trials', 'Unsuccessful pairs', [
          ...model.trials.map(words),
          ...(model.trials.length ? [] : [words('When a batch leaves only Dregs, the notebook remembers what you tried.')]),
          uiButton({ label: 'Back to the bench', onPress: onClose }),
        ]),
      },
    ],
  });
}
