import { expect, it, vi } from 'vitest';
import { ui, UiRoot } from '@orchard/ui/studio';
import { StudioCommandPalette } from './kernels.js';
import { studioCommandDialog } from './command-dialog.js';

it('keeps every command searchable and returns focus after choosing a result', () => {
  const palette = new StudioCommandPalette();
  const commands = Array.from({ length: 18 }, (_, i) => ({ id: 'tool.open:' + i, label: 'Tool ' + i }));
  palette.setCommands([...commands, commands[0]!]);
  const root = new UiRoot({ scale: 2 });
  root.resize(720, 540);
  const trigger = ui.button({ label: 'Commands' });
  const run = vi.fn();
  const { dialog, query } = studioCommandDialog(palette, run);
  root.mount(trigger); root.mount(dialog); root.arrange();
  root.focus.set(trigger); dialog.open(trigger); root.arrange(); query.requestFocus();
  const buttons = () => root.entries().filter(({ element }) => element.id?.startsWith('studio-command-tool'));
  expect(buttons()).toHaveLength(18);
  expect(root.entries().some(({ element }) => element.kind === 'scroll-area' && element.scroll.maxY > 0)).toBe(true);
  root.key({ key: 'z' }); root.arrange(); root.key({ key: 'Enter' });
  expect(run).not.toHaveBeenCalled();
  expect(buttons()).toHaveLength(0);
  root.key({ key: 'Backspace' }); root.key({ key: '1' }); root.key({ key: '7' }); root.arrange();
  expect(buttons()).toHaveLength(1);
  expect(buttons()[0]!.element.clip).toEqual(buttons()[0]!.element.rect);
  root.key({ key: 'Enter' }); root.arrange();
  expect(run).toHaveBeenCalledWith('tool.open:17');
  expect(root.focus.current).toBe(trigger);
  root.dispose();
});

it.each([[320, 568], [844, 390], [740, 320]])('scrolls to the final command and closes by touch at %ix%i', (width, height) => {
  const palette = new StudioCommandPalette();
  palette.setCommands(Array.from({ length: 30 }, (_, i) => ({ id: 'tool.open:' + i, label: 'Open Example tool number ' + i })));
  const root = new UiRoot({ scale: 2 });
  root.resize(width!, height!);
  root.tree.setProps({ touchScroll: true });
  const run = vi.fn();
  const { dialog } = studioCommandDialog(palette, run, width);
  root.mount(dialog);
  dialog.open();
  root.arrange();
  const buttons = root.entries().map(entry => entry.element).filter(element => element.kind === 'button');
  const first = buttons.find(element => element.id.startsWith('studio-command-tool'))!;
  const close = buttons.find(element => !element.id.startsWith('studio-command-tool'))!;
  const touch = (type: 'down' | 'move' | 'up', x: number, y: number) => root.pointer({
    type, point: { x, y }, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
  });
  const x = first.rect.x + 8;
  const last = buttons.filter(element => element.id.startsWith('studio-command-tool')).at(-1)!;
  const top = first.rect.y + 8;
  const bottom = height! / 2 - 36;
  for (let swipe = 0; swipe < 36 && last.clip.height < last.rect.height; swipe++) {
    touch('down', x, bottom);
    touch('move', x, top);
    touch('up', x, top);
    root.arrange();
  }
  expect(last.clip).toEqual(last.rect);
  expect(close.clip).toEqual(close.rect);
  touch('down', close.rect.x + 4, close.rect.y + 4);
  touch('up', close.rect.x + 4, close.rect.y + 4);
  expect(dialog.visible).toBe(false);
  expect(run).not.toHaveBeenCalled();
  dialog.open();
  root.arrange();
  expect(last.clip).toEqual(last.rect);
  touch('down', last.rect.x + 8, last.rect.y + 8);
  touch('up', last.rect.x + 8, last.rect.y + 8);
  expect(run).toHaveBeenCalledExactlyOnceWith('tool.open:29');
  expect(dialog.visible).toBe(false);
  root.dispose();
});

it('retains a filtered search and reflows its results across keyboard and rotation resizes', () => {
  const palette = new StudioCommandPalette();
  palette.setCommands([
    { id: 'tool.open:residents', label: 'Open Resident appearance' },
    { id: 'tool.open:items', label: 'Open Items' },
  ]);
  const run = vi.fn();
  const root = new UiRoot({ scale: 2 });
  root.resize(375, 667);
  const { dialog, query, resize } = studioCommandDialog(palette, run, 375);
  root.mount(dialog);
  dialog.open();
  root.arrange();
  query.requestFocus();
  root.arrange();
  for (const key of 'res') root.key({ key });
  for (const [width, height] of [[375, 350], [667, 375], [375, 667]] as const) {
    root.resize(width, height);
    resize(width);
    root.arrange();
    expect(root.focus.current).toBe(query);
    expect(query.props['value']).toBe('res');
    const results = root.entries().filter(({ element }) => element.id.startsWith('studio-command-tool'));
    expect(results).toHaveLength(1);
    expect(results[0]!.element.children.length > 0).toBe(width === 375);
  }
  const result = root.entries().find(({ element }) => element.id === 'studio-command-tool.open:residents')!.element;
  root.focus.set(result);
  root.resize(667, 375);
  resize(667, root.focus.current?.id);
  root.arrange();
  expect(root.focus.current?.id).toBe(result.id);
  root.key({ key: 'Enter' });
  expect(run).toHaveBeenCalledExactlyOnceWith('tool.open:residents');
  root.dispose();
});

it('keeps a filtered command tappable alongside search above a landscape keyboard', () => {
  const palette = new StudioCommandPalette();
  palette.setCommands([{ id: 'tool.open:character', label: 'Open Character Studio' }]);
  const run = vi.fn();
  const root = new UiRoot({ scale: 2 });
  root.resize(667, 375);
  const { dialog, query, resize } = studioCommandDialog(palette, run, 667);
  root.mount(dialog);
  dialog.open();
  root.arrange();
  query.requestFocus();
  for (const key of 'character') root.key({ key });
  root.resize(667, 205);
  resize(667, query.id, 205);
  root.arrange();
  expect(root.focus.current).toBe(query);
  expect(query.props['value']).toBe('character');
  const action = root.entries().find(({ element }) => element.id === 'studio-command-tool.open:character')!.element;
  expect(action.rect.x).toBeGreaterThan(query.rect.x + query.rect.width);
  expect(action.clip).toEqual(action.rect);
  for (const type of ['down', 'up'] as const) root.pointer({
    type, point: { x: action.rect.x + 8, y: action.rect.y + 8 }, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
  });
  expect(run).toHaveBeenCalledExactlyOnceWith('tool.open:character');
  root.dispose();
});

it('uses a warm parchment surface and side-by-side layout at 568x320 landscape', () => {
  const palette = new StudioCommandPalette();
  palette.setCommands([
    { id: 'tool.open:map', label: 'Open Map Editor' },
    { id: 'tool.open:items', label: 'Open Items & Recipes' },
  ]);
  const root = new UiRoot({ scale: 2 });
  root.resize(568, 320);
  const { dialog, query, resize } = studioCommandDialog(palette, vi.fn(), 568);
  root.mount(dialog);
  dialog.open();
  resize(568, undefined, 320);
  root.arrange();
  expect(dialog.children[0]?.props['surface']).toBe('parchment_plain');
  const first = root.entries().find(({ element }) => element.id === 'studio-command-tool.open:map')!.element;
  expect(first.rect.x).toBeGreaterThan(query.rect.x + query.rect.width);
  expect(first.clip).toEqual(first.rect);
  root.dispose();
});
