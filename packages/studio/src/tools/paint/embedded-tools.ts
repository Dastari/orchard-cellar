import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { StudioFrameApp } from './app.js';

const jobs = [
  { id: 'map', label: 'Map', path: '/build/map' },
  { id: 'things', label: 'Things', path: '/build/map' },
  { id: 'people', label: 'People', path: '/author/npcs' },
  { id: 'talk', label: 'Talk', path: '/author/dialogue' },
  { id: 'quests', label: 'Quests', path: '/author/quests' },
  { id: 'items', label: 'Items', path: '/author/items' },
] as const;

export function gameCanOpen(app: StudioFrameApp, path: string): boolean {
  if (!app.game) return true;
  if (!jobs.some(entry => entry.path === path)) return false;
  const { controller } = app;
  return controller.tools.resolve(path, controller.session.snapshot().role)?.access === 'write';
}

/** The Things shortcut opens the same map job, preserving one draft and one undo stack. */
export function gameTools(app: StudioFrameApp): UiElement[] {
  const map = app.map!, current = app.screen === 'map' && (map.thingPage || map.session.job === 'things') ? 'things' : app.screen;
  const allowed = jobs.filter(job => gameCanOpen(app, job.path));
  function choose(id: string) {
    const job = allowed.find(item => item.id === id);
    if (!job || app.content?.goLive.sending || map.goLive.sending) return;
    app.goTo(job.path);
    if (id === 'things') { map.job('things'); map.panel = 'things'; app.refresh(); }
    else if (id === 'map' && current === 'things') { map.job('look'); app.refresh(); }
  }
  if (app.root.viewport.width < 860) return [ui.select({
    id: 'studio.game.tools', label: 'Tool', value: current, layout: { width: uiFixed(88) },
    options: allowed.map(({ id, label }) => ({ value: id, label })), onChange: choose,
  })];
  return allowed.map(({ id, label }) => ui.studio.word({
    id: 'studio.game.' + id, label, chosen: id === current, onPress: () => choose(id),
  }));
}
