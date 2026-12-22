import type { UiElement } from '../runtime/element.js';
import { uiFixed } from '../layout/box.js';
import { uiFlex } from './layout.js';
import { uiText } from './text.js';
import { uiMeter } from './meter.js';

// The plain layout of a frame made in the Studio that has a timing pane but is none of the game's machines. Those have
// the machine window (`kit/components/machine`).
/** A labelled single slot column entry, such as ORE or FUEL. */
export function uiStationSlot(label: string, slot: UiElement): UiElement {
  return uiFlex({ direction: 'column', gap: 2, align: 'center', shrink: 0 }, [uiText(label, { role: 'label', align: 'center' }), slot]);
}

export interface UiStationLayoutOptions {
  readonly inputs: readonly UiElement[]; readonly outputs: readonly UiElement[];
  readonly machine: UiElement; readonly progress: number | (() => number);
  readonly status: string | (() => string);
  /** Station controls such as SEAL or COLLECT, kept under the status line. */
  readonly actions?: readonly UiElement[];
}
/** Inputs → machine → outputs, with progress and the timing line under the machine. */
export function uiStationLayout(options: UiStationLayoutOptions): UiElement {
  const status = uiText(typeof options.status === 'function' ? options.status() : options.status, { wrap: true, maxLines: 2, layout: { grow: 1 } });
  return uiFlex({ direction: 'column', gap: 6, align: 'center', shrink: 0 }, [
    uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch' }, [status]),
    uiFlex({ direction: 'row', gap: 8, align: 'center' }, [
      uiFlex({ direction: 'column', gap: 4, shrink: 0 }, options.inputs),
      uiFlex({ direction: 'column', gap: 4, align: 'center', shrink: 0 }, [options.machine, uiMeter({ label: 'Progress', value: options.progress, tone: 'warning', layout: { width: uiFixed(72) } })]),
      uiFlex({ direction: 'column', gap: 4, shrink: 0 }, options.outputs),
    ]),
    ...(options.actions?.length ? [uiFlex({ direction: 'row', gap: 4, justify: 'center' }, options.actions)] : []),
  ]);
}
