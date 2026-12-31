import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { StudioFrameApp } from './app.js';

/** `right`: the page of before whose right this one needs. */
const jobs = [
  { id: 'map', label: 'Map', path: '/build/map' },
  { id: 'things', label: 'Things', path: '/build/map' },
  { id: 'people', label: 'People', path: '/author/npcs' },
  { id: 'talk', label: 'Talk', path: '/author/dialogue' },
  { id: 'quests', label: 'Quests', path: '/author/quests' },
  { id: 'items', label: 'Items', path: '/author/items' },
  { id: 'rooms', label: 'Rooms', path: '/author/rooms', right: '/author/npcs' },
  { id: 'names', label: 'Names', path: '/author/names', right: '/author/npcs' },
  { id: 'rules', label: 'Rules', path: '/author/rules', right: '/author/world-tables' },
] as const;
const rightOf = (job: (typeof jobs)[number]): string => 'right' in job ? job.right : job.path;

export function gameCanOpen(app: StudioFrameApp, path: string): boolean {
  if (!app.game) return true;
  const job = jobs.find(entry => entry.path === path), { controller } = app;
  return job !== undefined && controller.tools.resolve(rightOf(job), controller.session.snapshot().role)?.access === 'write';
}

/** People, talks, quests and rooms are written in one draft. The tab of the page that shows a thing counts it. */
const SHARED: Readonly<Record<string, string>> = { dialogue: 'talk', quest: 'quests', space: 'rooms' };
export function waitingOn(id: string, changes: readonly { readonly before?: { readonly kind: string } | undefined; readonly after?: { readonly kind: string } | undefined }[]): number {
  return changes.filter(({ before, after }) => (SHARED[(after ?? before)?.kind ?? ''] ?? 'people') === id).length;
}
/** How many changes wait on a page, so that nothing is forgotten on another one. */
function waiting(app: StudioFrameApp, id: (typeof jobs)[number]['id']): number {
  if (id === 'items') return app.items.session?.changes.length ?? 0;
  if (id === 'rules') return app.rules.rules?.changes.length ?? 0;
  return id === 'people' || id === 'talk' || id === 'quests' || id === 'rooms' ? waitingOn(id, app.people.session?.changes ?? []) : 0;
}

/** The tools this admin may use, the one that is open, and the way to each. The Things shortcut opens the same map job, preserving one draft and one undo stack. */
function toolsOf(app: StudioFrameApp) {
  const { map } = app, current: string = app.screen === 'map' && (map?.thingPage || map?.session.job === 'things') ? 'things' : app.screen;
  // Things waits for the island in its own place: the others may not move under a finger when it arrives.
  return jobs.filter(job => gameCanOpen(app, job.path)).map(job => {
    const many = waiting(app, job.id);
    return { id: job.id, name: job.label, label: many > 0 ? `${job.label} ${many}` : job.label, chosen: job.id === current, waits: map === null && job.id === 'things', open: () => {
      if (app.content?.goLive.sending || map?.goLive.sending) return;
      app.tools = false; app.goTo(job.path);
      if (job.id === 'things') { map!.job('things'); map!.panel = 'things'; app.refresh(); }
      else if (job.id === 'map' && current === 'things') { map!.job('look'); app.refresh(); }
    } };
  });
}
/** Below this width the tools stand behind one word. There is room for all nine down to a window of 1280. */
export const TOOLS_FOLD = 600;
export function gameTools(app: StudioFrameApp): UiElement[] {
  const tools = toolsOf(app);
  if (app.root.viewport.width < TOOLS_FOLD) return [ui.studio.word({ id: 'studio.game.tools', label: tools.find(({ chosen }) => chosen)?.label ?? 'Tools', bold: true, after: 'v', chosen: app.tools, onPress: () => { app.tools = !app.tools; app.refresh(); } })];
  return tools.map(({ id, label, chosen, waits, open }) => ui.studio.tab({ id: 'studio.game.' + id, label, chosen, disabled: waits, onPress: open }));
}
/** On a small screen all of them stand in one window, three beside each other, large enough for a finger. */
export function gameToolsWindow(app: StudioFrameApp): UiElement {
  const tools = toolsOf(app), rows = Array.from({ length: Math.ceil(tools.length / 3) }, (_, at) => tools.slice(at * 3, at * 3 + 3));
  return ui.studio.pane({ id: 'studio.game.all', title: 'What to change', width: 268, onClose: () => { app.tools = false; app.refresh(); }, children: rows.map(row => ui.flex({ direction: 'row', gap: 4, width: 'grow', shrink: 0 }, row.map(({ id, label, chosen, waits, open }) => ui.button({ id: 'studio.game.' + id, label, size: 'lg', disabled: waits, layout: { width: uiFixed(80) }, onPress: open }).setProps({ selected: chosen }, false)))) });
}
