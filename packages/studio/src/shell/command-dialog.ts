import { ui } from '@orchard/ui/studio';
import type { StudioCommandPalette } from './kernels.js';

export function studioCommandDialog(palette: StudioCommandPalette, run: (id: string) => void) {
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
    results.replaceChildren(commands.size ? [...commands.values()].map(command => ui.button({
      id: 'studio-command-' + command.id, label: command.label, size: 'sm',
      tone: command.id.startsWith('tool.open:') ? 'neutral' : 'primary',
      layout: { width: 'grow', shrink: 0 }, onPress: () => execute(command.id),
    })) : [ui.text('No matches. Try a tool name or clear the search.', { wrap: true, layout: { width: 'grow' } })]);
  };
  const query = ui.input({ id: 'studio-command-query', label: 'Command search', placeholder: 'Find a tool or action',
    layout: { width: 'grow', shrink: 0 }, onChange: search, onSubmit: value => {
      const first = palette.search(value)[0];
      if (first) execute(first.id);
    } });
  const dialog = ui.dialog({ id: 'studio-commands', title: 'Command palette', children: [
    query, list,
  ] });
  search('');
  return { dialog, query };
}
