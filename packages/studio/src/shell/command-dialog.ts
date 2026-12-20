import { ui, uiFixed } from '@orchard/ui/studio';
import type { StudioCommandPalette } from './kernels.js';

export function studioCommandDialog(palette: StudioCommandPalette, run: (id: string) => void, viewportWidth = Infinity) {
  const queryWidth = 84, gap = 8;
  let horizontal = false;
  const results = ui.flex({ gap: 4, width: 'grow' });
  const list = ui.scrollArea({ width: 'grow', height: 'grow' }, [results]);
  const execute = (id: string) => {
    dialog.close();
    run(id);
  };
  const search = (value: string) => {
    list.scroll.y = 0;
    const commands = new Map(palette.search(value).map(command => [command.id, command]));
    for (const child of [...results.children]) child.dispose();
    results.replaceChildren(commands.size ? [...commands.values()].map(command => {
      const tool = command.id.startsWith('tool.open:');
      const label = tool ? command.label.replace(/^Open /u, '') : command.label;
      // At 2x scale, dialog chrome, list gutter and button padding take 156px.
      const wrap = label.length * 12 > viewportWidth - 156 - (horizontal ? 2 * (queryWidth + gap) : 0);
      return ui.button({
        id: 'studio-command-' + command.id, label: wrap ? '' : label, ariaLabel: command.label,
        tone: tool ? 'neutral' : 'primary', onPress: () => execute(command.id),
        layout: { width: 'grow', shrink: 0, ...(wrap ? { height: uiFixed(40), padding: 4 } : horizontal ? { height: uiFixed(22) } : {}) },
        ...(wrap ? { children: [ui.flex({ width: 'grow', height: 'grow', justify: 'center' }, [
          ui.text(label, { wrap: true, align: 'center', layout: { width: 'grow' } }),
        ])] } : {}),
      });
    }) : [ui.text('No matches. Try a tool name or clear the search.', { wrap: true, layout: { width: 'grow' } })]);
  };
  const query = ui.input({ id: 'studio-command-query', label: 'Command search', placeholder: 'Search',
    layout: { width: 'grow', shrink: 0 }, onChange: search, onSubmit: value => {
      const first = palette.search(value)[0];
      if (first) execute(first.id);
    } });
  const content = ui.flex({ width: 'grow', height: 'grow', gap }, [query, list]);
  const dialog = ui.dialog({ id: 'studio-commands', title: 'Commands', surface: 'parchment_plain', padding: 8, children: [content] });
  search('');
  const resize = (width: number, focusedId?: string, height = Infinity) => {
    // In short landscape viewports (568×320 or above a phone keyboard), put search
    // beside the results so several command rows stay visible without replacing input.
    const sideBySide = width >= 568 && height <= 320;
    if (width === viewportWidth && horizontal === sideBySide) return;
    horizontal = sideBySide;
    content.setStyle({ direction: horizontal ? 'row' : 'column' });
    query.setStyle({ width: horizontal ? uiFixed(queryWidth) : 'grow' });
    viewportWidth = width;
    const offset = list.scroll.y;
    search(String(query.props['value'] ?? ''));
    list.scroll.y = offset;
    results.children.find(child => child.id === focusedId)?.requestFocus();
  };
  return { dialog, query, resize };
}
