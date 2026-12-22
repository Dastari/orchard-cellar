import { drawPixelText, fontMetrics, pixelTextPens, type PixelUi } from './pixel-ui.js';

export interface CanvasTextInputPresentation {
  readonly text: string;
  readonly visibleStart: number;
  readonly caret: number;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly placeholder: boolean;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

/** Maps a native input's editing state onto the clipped text drawn on the canvas: as many letters as fit in `width`,
 * and always the caret. Browser-native editing remains responsible for word movement, Home/End, Shift selection,
 * clipboard shortcuts, and IME composition. */
export function canvasTextInputPresentation(
  value: string,
  prefix: string,
  placeholder: string,
  width: number,
  selectionStart: number | null,
  selectionEnd: number | null,
): CanvasTextInputPresentation {
  const start = prefix.length + clamp(selectionStart ?? value.length, 0, value.length);
  const end = prefix.length + clamp(selectionEnd ?? value.length, 0, value.length);
  const actualText = `${prefix}${value}`;
  const shownText = value.length === 0 ? `${prefix}${placeholder}` : actualText;
  // One pen for each UTF-16 unit, so the editor's own offsets index them.
  const pens = unitPens(shownText), caret = end;
  let visibleStart = 0;
  while (visibleStart < caret && pens[caret]! - pens[visibleStart]! + 1 > width) visibleStart += 1;
  let visibleEnd = shownText.length;
  while (visibleEnd > Math.max(caret, visibleStart) && pens[visibleEnd]! - pens[visibleStart]! > width) visibleEnd -= 1;
  const shown = visibleEnd - visibleStart;
  return {
    text: shownText.slice(visibleStart, visibleEnd),
    visibleStart,
    caret: caret - visibleStart,
    selectionStart: clamp(Math.min(start, end) - visibleStart, 0, shown),
    selectionEnd: clamp(Math.max(start, end) - visibleStart, 0, shown),
    placeholder: value.length === 0,
  };
}

function unitPens(text: string): number[] {
  const pens = pixelTextPens(text), units: number[] = [];
  Array.from(text).forEach((character, index) => { for (let unit = 0; unit < character.length; unit += 1) units.push(pens[index]!); });
  units.push(pens.at(-1)!);
  return units;
}

export function drawCanvasTextInput(
  context: CanvasRenderingContext2D,
  fonts: PixelUi,
  input: HTMLInputElement,
  options: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly prefix?: string;
    readonly placeholder?: string;
    readonly color?: string;
    readonly placeholderColor?: string;
    readonly selectionColor?: string;
    readonly displayValue?: string;
    readonly now?: number;
  },
): void {
  const metrics = fontMetrics(fonts.font);
  const presentation = canvasTextInputPresentation(
    options.displayValue ?? input.value,
    options.prefix ?? '',
    options.placeholder ?? '',
    options.width,
    input.selectionStart,
    input.selectionEnd,
  );
  const pens = unitPens(presentation.text);
  const focused = document.activeElement === input;
  if (focused && presentation.selectionEnd > presentation.selectionStart) {
    context.fillStyle = options.selectionColor ?? '#8ba7b8';
    context.fillRect(
      Math.round(options.x + pens[presentation.selectionStart]!),
      Math.round(options.y - 1),
      Math.max(1, pens[presentation.selectionEnd]! - pens[presentation.selectionStart]!),
      metrics.glyphHeight + 2,
    );
  }
  drawPixelText(context, fonts, presentation.text, options.x, options.y, {
    color: presentation.placeholder ? options.placeholderColor ?? '#916f4d' : options.color ?? '#3f2d25',
  });
  if (focused && presentation.selectionStart === presentation.selectionEnd
    && Math.floor((options.now ?? performance.now()) / 530) % 2 === 0) {
    const caretX = Math.min(options.x + options.width, options.x + pens[presentation.caret]!);
    context.fillStyle = options.color ?? '#3f2d25';
    context.fillRect(Math.round(caretX), Math.round(options.y - 1), 1, metrics.glyphHeight + 2);
  }
}
