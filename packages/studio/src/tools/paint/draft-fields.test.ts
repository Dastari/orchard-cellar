import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DraftFields } from './draft-fields.js';

beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
const type = (editor: ReturnType<DraftFields['field']>, text: string) => { for (const data of text) editor.handleBeforeInput({ inputType: 'insertText', data }); };
describe('fields over a draft', () => {
  it('tells the draft once, when the hand rests', () => {
    const fields = new DraftFields(), take = vi.fn(), editor = fields.field('a', '', take); editor.focus(); type(editor, 'snow'); expect(take).not.toHaveBeenCalled(); vi.advanceTimersByTime(300); expect(take.mock.calls).toEqual([['snow']]);
  });
  it('keeps what was typed when the page is built anew before the draft has heard of it', () => {
    const fields = new DraftFields(), first = vi.fn(), then = vi.fn(), editor = fields.field('a', 'old', first); editor.focus(); editor.setSelection(0, 3); type(editor, 'new'); editor.blur();
    expect(fields.field('a', 'old', then)).toBe(editor); expect(editor.snapshot().value).toBe('new'); fields.settle(); expect(first).not.toHaveBeenCalled(); expect(then.mock.calls).toEqual([['new']]); vi.advanceTimersByTime(1000); expect(then).toHaveBeenCalledOnce();
  });
  it('says what the draft says when nobody types', () => { const fields = new DraftFields(), take = vi.fn(), editor = fields.field('a', 'old', take); fields.field('a', 'undone', take); expect(editor.snapshot().value).toBe('undone'); vi.advanceTimersByTime(1000); expect(take).not.toHaveBeenCalled(); });
});
