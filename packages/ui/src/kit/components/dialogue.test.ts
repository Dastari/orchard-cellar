import { expect, it, vi } from 'vitest';
import { uiDialogue } from './dialogue.js';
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
