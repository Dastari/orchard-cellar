import { expect, it, vi } from 'vitest';
import { uiDialogue } from './dialogue.js';
import { uiChoiceFits } from './social.js';
import type { UiElement } from '../runtime/element.js';
import { UiRoot } from '../runtime/root.js';
it('uses current choices for numbered and focused activation and preserves close behavior', () => {
    const choose = vi.fn(), close = vi.fn(), root = new UiRoot({ scale: 1 });
    root.resize(600, 400);
    const model = { id: 'greeting', speaker: 'Marlow', body: 'Welcome to the orchard.', choices: [{ id: 'shop', label: 'Show me your shop' }, { id: 'leave', label: 'Goodbye' }] };
    const frame = uiDialogue({ model, choose, onClose: close });
    root.mount(frame);
    root.arrange();
    frame.handleDialogueKey('Digit1');
    expect(choose).toHaveBeenCalledWith('shop');
    frame.updateDialogue({ ...model, id: 'quest', choices: [{ id: 'accept', label: 'Accept quest' }] });
    root.arrange();
    frame.handleDialogueKey('Numpad2');
    expect(choose).toHaveBeenCalledTimes(1);
    const button = root.entries().find(e => e.element.id === 'dialogue:accept')!.element;
    root.focus.set(button, 'keyboard');
    root.key({ key: 'Enter' });
    expect(choose).toHaveBeenLastCalledWith('accept');
    frame.handleDialogueKey('Escape');
    expect(close).toHaveBeenCalledOnce();
    root.dispose();
});
it('retains ordinary snapshot focus and scroll, but retires changed choice captures', () => {
    const choose = vi.fn(), root = new UiRoot({ scale: 1 });
    root.resize(320, 180);
    const model = { id: 'greeting', speaker: 'An ordinary title', body: 'A long dialogue. '.repeat(25), choices: Array.from({ length: 15 }, (_, i) => ({ id: String(i), label: 'A long offered choice ' + i })) };
    const frame = uiDialogue({ model, choose, onClose: vi.fn() });
    root.mount(frame);
    root.arrange();
    const button = root.entries().find(e => e.element.id === 'dialogue:10')!.element;
    root.focus.set(button, 'keyboard');
    root.arrange();
    const scroll = frame.children[0]!, offset = scroll.scroll.y;
    frame.updateDialogue({ ...model, speaker: 'Updated ordinary title' });
    root.arrange();
    expect(root.focus.current).toBe(button);
    expect(scroll.scroll.y).toBe(offset);
    const point = { x: button.rect.x + 5, y: button.rect.y + 5 };
    root.pointer({ type: 'down', point, pointerId: 1, button: 0 });
    frame.updateDialogue({ ...model, choices: model.choices.filter(c => c.id !== '10') });
    root.pointer({ type: 'up', point, pointerId: 1, button: 0 });
    expect(choose).not.toHaveBeenCalled();
    root.dispose();
});

it('requires separate presses to reveal and dismiss a line without replies', () => {
    const choose = vi.fn(), onClose = vi.fn();
    const model = { id: 'farewell', speaker: 'Mara', body: 'Safe travels.', choices: [] };
    const frame = uiDialogue({ model, typewriter: true, choose, onClose });
    frame.handleDialogueKey('Enter');
    expect(onClose).not.toHaveBeenCalled();
    frame.updateDialogue(model);
    frame.handleDialogueKey('Enter');
    expect(onClose).toHaveBeenCalledOnce();
    expect(choose).not.toHaveBeenCalled();
    frame.dispose();
});

it('wraps long touch replies to their measured width and reflows on rotation', () => {
    const root = new UiRoot({ scale: 1 });
    const choose = vi.fn();
    const label = 'Show me what you have for sale today in the little northern shop beside the old stone bridge.';
    const frame = uiDialogue({ touch: true, choose, onClose: vi.fn(), model: {
        id: 'store', speaker: 'Orrin', body: 'Welcome.', choices: [
            { id: 'shop', label }, { id: 'exit', label: 'Leave' },
        ],
    } });
    root.resize(139, 312);
    root.mount(frame);
    root.arrange();
    const reply = root.entries().find(e => e.element.id === 'dialogue:shop')!.element;
    const leave = root.entries().find(e => e.element.id === 'dialogue:exit')!.element;
    expect(reply.label).toBe(label);
    const narrowHeight = reply.rect.height;
    expect(narrowHeight).toBeGreaterThan(50);
    expect(leave.rect.y).toBeGreaterThanOrEqual(reply.rect.y + narrowHeight);
    root.resize(500, 190);
    root.arrange();
    expect(reply.rect.height).toBeLessThan(narrowHeight);
    expect(reply.rect.height).toBeGreaterThanOrEqual(32);
    const point = { x: reply.rect.x + 12, y: reply.rect.y + 15 };
    for (const type of ['down', 'up'] as const) {
        root.pointer({ type, point, pointerType: 'touch', pointerId: 12, button: 0 });
    }
    expect(choose).toHaveBeenCalledExactlyOnceWith('shop');
    root.dispose();
});

it('shows the time to answer as a line that gets shorter, without moving the answers', () => {
    const root = new UiRoot({ scale: 1 }); root.resize(600, 400);
    const model = { id: 'asks', speaker: 'Mara', body: 'Well?', choices: [{ id: 'yes', label: 'Yes' }] }, frame = uiDialogue({ model, choose: vi.fn(), onClose: vi.fn() });
    root.mount(frame); root.arrange();
    const find = (id: string) => { const look = (element: UiElement): UiElement | undefined => element.id === id ? element : element.children.map(look).find(Boolean); return look(frame)!; };
    const line = find('dialogue.time'), answer = find('dialogue:yes').rect, context = { fillStyle: '', fillRect: vi.fn() };
    const drawn = (time?: { left: number; hurry: boolean }) => { frame.updateDialogue({ ...model, ...(time === undefined ? {} : { time }) }); root.arrange(); context.fillRect.mockClear(); const colours: string[] = []; context.fillRect.mockImplementation(() => { colours.push(context.fillStyle); });
        line.hooks.paint!(line, { context } as never); return { widths: context.fillRect.mock.calls.map((call: number[]) => call[2]), colours, label: line.label }; };
    const { width } = line.rect;
    expect(drawn()).toEqual({ widths: [], colours: [], label: '' });
    expect(drawn({ left: 1, hurry: false })).toMatchObject({ widths: [width, width, width, width - 2, width - 2], label: 'Time to answer' });
    const half = drawn({ left: .5, hurry: false }), late = drawn({ left: .25, hurry: true }); expect(half.widths[2]).toBe(Math.round(width / 2)); expect(late.widths[2]).toBe(Math.round(width / 4)); expect(late.colours[4]).not.toBe(half.colours[4]);
    expect(drawn({ left: 0, hurry: true }).widths).toEqual([width, width]); expect(find('dialogue:yes').rect).toEqual(answer);
    // Less than a pixel is not painted again.
    drawn({ left: .5, hurry: false }); const set = vi.spyOn(line, 'setProps'); drawn({ left: .5 + .2 / width, hurry: false }); expect(set).not.toHaveBeenCalled(); root.dispose();
});
it('gives a chosen row no hint that only says the same again, because it would lie over the next answer', () => {
    const root = new UiRoot({ scale: 1 });
    root.resize(420, 300);
    const hint = (label: string, tooltip?: string): string | null => {
        const frame = uiDialogue({ model: { id: label, speaker: 'Marlow', body: '', choices: [{ id: 'yes', label, ...(tooltip === undefined ? {} : { tooltip }) }, { id: 'no', label: 'No' }] }, choose: vi.fn(), onClose: vi.fn() });
        root.mount(frame); root.arrange();
        root.focus.set(root.entries().find(entry => entry.element.id === 'dialogue:yes')!.element, 'keyboard'); root.arrange();
        const popup = root.entries().find(({ element }) => element.kind === 'tooltip-popup' && element.visible)?.element, words: string[] = [];
        const read = (element: UiElement): void => { if (element.kind === 'text') words.push(element.label ?? ''); element.children.forEach(read); };
        if (popup) read(popup);
        frame.dispose();
        return popup ? words.join(' ') : null;
    };
    expect(hint('Where is the book?')).toBeNull();
    expect(hint('Hand it in', '1 gold')).toBe('1 gold');
    const long = 'A very long answer that does not have the room it needs in one line of this small window, however hard it tries';
    expect(hint(long)).toBe(long);
});
it('keeps an answer with a mark as high as the others, and leaves the mark its room', () => {
    const root = new UiRoot({ scale: 1 }); root.resize(600, 400);
    const model = { id: 'talk', speaker: 'Marlow', body: 'Good morning.', choices: [{ id: 'ask', label: 'What needs doing?', completed: true }, { id: 'leave', label: 'Goodbye' }] };
    root.mount(uiDialogue({ model, choose: vi.fn(), onClose: vi.fn() })); root.arrange();
    const answer = (id: string) => root.entries().find(row => row.element.id === `dialogue:${id}`)!.element;
    expect(answer('ask').rect).toMatchObject({ x: answer('leave').rect.x, width: answer('leave').rect.width, height: answer('leave').rect.height });
    const label = 'What needs doing?', width = Array.from({ length: 400 }, (_, at) => at).find(at => uiChoiceFits(label, at))!;
    expect(uiChoiceFits(label, width, true)).toBe(false); expect(uiChoiceFits(label, width + 13, true)).toBe(true);
    root.dispose();
});
