import { describe, expect, it } from 'vitest';
import { measurePixelText } from './pixel-ui.js';
import { canvasTextInputPresentation } from './canvas-text-input.js';

describe('canvas text input presentation', () => {
  it('scrolls so that the native caret and selection stay visible in a clipped field', () => {
    const shown = canvasTextInputPresentation('abcdefghij', '> ', '', 30, 3, 8);
    expect('> abcdefghij').toContain(shown.text); expect(measurePixelText(shown.text)).toBeLessThanOrEqual(30);
    expect(shown.visibleStart).toBeGreaterThan(0);
    // The caret stands after "h", the tenth letter with the prefix.
    expect(shown.visibleStart + shown.caret).toBe(10); expect(shown.caret).toBeLessThanOrEqual(shown.text.length);
    expect(shown.selectionEnd).toBe(shown.caret);
  });

  it('places the caret after a fixed prefix while showing a placeholder', () => {
    expect(canvasTextInputPresentation('', 'SAY: ', 'MESSAGE', 200, 0, 0)).toEqual({
      text: 'SAY: MESSAGE',
      visibleStart: 0,
      caret: 5,
      selectionStart: 5,
      selectionEnd: 5,
      placeholder: true,
    });
  });
});
