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

/** How many changes wait on a page, so that nothing is forgotten on another one. */
function waiting(app: StudioFrameApp, id: (typeof jobs)[number]['id']): number {
  const session = id === 'items' ? app.items.session : id === 'people' ? app.people.session : id === 'rules' ? app.rules.rules : null;
  return session?.changes.length ?? 0;
}

/** The Things shortcut opens the same map job, preserving one draft and one undo stack. */
export function gameTools(app: StudioFrameApp): UiElement[] {
  const { map } = app, current = app.screen === 'map' && (map?.thingPage || map?.session.job === 'things') ? 'things' : app.screen;
  const allowed = jobs.filter(job => gameCanOpen(app, job.path) && (map !== null || job.id !== 'things'));
  function choose(id: string) {
    const job = allowed.find(item => item.id === id);
    if (!job || app.content?.goLive.sending || map?.goLive.sending) return;
    app.goTo(job.path);
    if (id === 'things') { map!.job('things'); map!.panel = 'things'; app.refresh(); }
    else if (id === 'map' && current === 'things') { map!.job('look'); app.refresh(); }
  }
  const named = allowed.map(({ id, label }) => { const many = waiting(app, id); return { id, label: many > 0 ? `${label} ${many}` : label }; });
  if (app.root.viewport.width < 1040) return [ui.select({
    id: 'studio.game.tools', label: 'Tool', value: current, layout: { width: uiFixed(88) },
    options: named.map(({ id, label }) => ({ value: id, label })), onChange: choose,
  })];
  return named.map(({ id, label }) => ui.studio.word({
    id: 'studio.game.' + id, label, chosen: id === current, onPress: () => choose(id),
  }));
}
