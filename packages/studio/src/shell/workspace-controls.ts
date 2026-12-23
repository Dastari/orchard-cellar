import { ui, uiFixed, type UiElement, type UiIconSource } from '@orchard/ui/studio';
import type { StudioCanvasToolSurface } from './canvas-tool.js';
import type { StudioWorkspaceView } from './workspace-layout.js';

/** On phones, keep the filter form and results in one vertical scroll area.
 * A floating controls drawer can consume the entire results width. */
export function studioStackOperationControls(surface: StudioCanvasToolSurface): StudioCanvasToolSurface {
  if (!surface.kit?.controls) return surface;
  if (surface.kit.workspace && surface.kit.workspace.kind !== 'scroll-area') return surface;
  const { controls, ...kit } = surface.kit;
  // Unavailable tools put their explanation in the controls alone.
  const workspace = kit.workspace ?? ui.scrollArea({ width: 'grow', height: 'grow', padding: 8 }, []);
  controls.setStyle({ shrink: 0 });
  workspace.replaceChildren([controls, ...workspace.children]);
  return { ...surface, kit: { ...kit, workspace } };
}

/** Discoverable shared controls, kept outside the tool's scrolling drawers. */
export function studioWorkspaceToolbar(options: {
  readonly compact?: boolean;
  readonly operations?: boolean;
  readonly title?: string;
  readonly readOnly?: boolean;
  readonly view: StudioWorkspaceView;
  readonly onView: (view: StudioWorkspaceView) => void;
  readonly onCommands: () => void;
  readonly splitOpen: boolean;
  readonly onSplit: () => void;
  readonly onSave: () => void;
  readonly onRestore: () => void;
  readonly onReset: () => void;
  readonly notice?: string | null;
}): UiElement {
  const commandsButton = ui.button({
    id: 'studio-workspace-commands', label: options.compact ? 'Tools' : 'Commands',
    tone: 'primary', size: options.compact ? 'md' : 'sm', onPress: options.onCommands,
  });
  // Omit the desktop keyboard-shortcut hover tooltip on compact phones so it
  // never covers the view selector or Layout menu after a touch tap.
  const commands = options.compact ? commandsButton : ui.tooltip('Command palette · Ctrl+K', commandsButton);
  // A select reserves 52 logical pixels for its chevron and label margins.
  // The longest selection, Inspector, needs another 53 pixels at 1×.
  const viewWidth = 104, layoutWidth = 48, panelGap = 2;
  const layouts = ui.button({
    id: 'studio-workspace-layouts', label: options.compact ? 'Layout' : 'Layouts', tone: 'neutral', size: options.compact ? 'md' : 'sm',
    layout: options.compact ? { width: uiFixed(layoutWidth), shrink: 0 } : undefined, onPress: () => menu.open(layouts),
  });
  const menu = ui.menu({ id: 'studio-workspace-layout-menu', anchor: layouts, width: uiFixed(options.compact ? 160 : 200), items: [
    { id: 'split', label: options.splitOpen ? 'Close split workspace' : 'Split workspace', onSelect: options.onSplit },
    { id: 'save', label: 'Save named layout', onSelect: options.onSave },
    { id: 'restore', label: 'Restore named layout', onSelect: options.onRestore },
    { id: 'reset', label: 'Reset workspace layout', onSelect: options.onReset },
  ] });
  const view = ui.select({ id: 'studio-workspace-view', label: 'Workspace panels', size: 'sm', value: options.view,
    layout: options.compact ? { width: 'grow', minWidth: uiFixed(viewWidth), height: uiFixed(24) } : { width: uiFixed(108), shrink: 0 },
    options: [
      { value: 'both', label: 'Auto' }, { value: 'controls', label: options.operations ? 'Controls' : 'Library' },
      { value: 'inspector', label: 'Inspector' }, { value: 'none', label: 'Canvas' },
    ], onChange: value => options.onView(value as StudioWorkspaceView) });
  const heading = [
    ...(options.title ? [ui.text(options.title, { id: 'studio-tool-title', role: 'header', overflow: 'ellipsis',
      layout: { minWidth: uiFixed(options.compact ? 48 : 80), width: 'grow' } })] : []),
    ...(options.readOnly ? [ui.text('Read only', { wrap: false })] : []),
  ];
  // Wrap the selector and Layout as a pair on narrow portrait phones, while keeping
  // landscape phones (568×320+) on a single compact row so the workspace keeps its height.
  const controls = options.compact
    ? [ui.flex({ width: 'grow', minWidth: uiFixed(56), padding: { left: 4 } }, heading), commands,
      ui.flex({ direction: 'row', width: 'grow', minWidth: uiFixed(viewWidth + panelGap + layoutWidth), maxWidth: uiFixed(210), gap: panelGap }, [view, layouts])]
    : [...heading, view, commands, layouts];
  return ui.frame({ id: 'studio-workspace-toolbar', style: 'parchment', padding: options.compact ? 2 : 8,
    layout: { width: 'grow', gap: 4, shrink: 0 }, children: [
      ui.flex({ direction: 'row', wrap: true, align: 'center', width: 'grow', gap: 4, shrink: 0,
        padding: options.compact ? { top: 2, bottom: 2 } : 0 }, [...controls, menu]),
      ...(options.notice ? [ui.text(options.notice, { id: 'studio-map-warning', wrap: true, layout: { width: 'grow' } })] : []),
  ] });
}

/** Keep the original action and its keyboard semantics while presenting a tool icon. */
export function studioIconAction(button: UiElement, icon: UiIconSource): UiElement {
  const label = button.label;
  button.setProps({ label: '' });
  button.label = label;
  button.replaceChildren([ui.icon(icon, { layout: { width: 'grow', height: 'grow' } })]);
  button.setStyle({ width: uiFixed(24), height: uiFixed(24), shrink: 0 });
  return ui.tooltip(button.label ?? 'Action', button, { width: uiFixed(24), height: uiFixed(24), shrink: 0 });
}

export function studioActionBar(actions: readonly UiElement[]): UiElement {
  // Prevent narrow drawers (320×568) from crushing short action labels into "..." instead of wrapping.
  for (const action of actions) if (action.style.shrink === undefined) action.setStyle({ shrink: 0 });
  return ui.flex({ direction: 'row', wrap: true, width: 'grow', gap: 4, shrink: 0 }, actions);
}

/** Libraries scroll independently; publication controls stay within reach. */
export function studioLibraryDrawer(header: readonly UiElement[], library: UiElement, footer: readonly UiElement[], minimumHeight = library.kind === 'table' ? 68 : 88): UiElement {
  // The inner list already reserves the vertical scrollbar. A second
  // gutter forces the single Name column to scroll sideways on narrow rails.
  if (library.kind === 'table') library.setStyle({ padding: { bottom: 16 } });
  library.setStyle({ width: 'grow', height: 'grow', minHeight: uiFixed(minimumHeight), shrink: 0 });
  return ui.flex({ width: 'grow', height: 'grow', gap: 4 }, [
    ui.scrollArea({ width: 'grow', height: 'fit', padding: { right: 4 }, gap: 4, shrink: 1 }, header), library,
    ui.flex({ width: 'grow', gap: 4, shrink: 0 }, footer),
  ]);
}

/** What a drawer's tool is put into. A drawer that scrolls is as tall as its content: 'grow' would end the scroll at the
 * window's height, with the last buttons below it. */
export function studioDrawerColumn(fill: boolean): UiElement {
  return ui.flex({ width: 'grow', ...(fill ? { height: 'grow' as const } : {}) });
}
/** In landscape the header, list and footer cannot all fit at once.
 * Keep a usable list and scroll the entire panel from its margins or actions. */
export function studioDrawerContent(content: UiElement, short: boolean): UiElement {
  if (!short) return content;
  content.setStyle({ height: uiFixed(276), shrink: 0 });
  return ui.scrollArea({ width: 'grow', height: 'grow', padding: { right: 4 } }, [content]);
}
