import { ui, uiFixed, UI_STUDIO_TOP, type UiElement } from '@orchard/ui/studio';
import type { StudioFrameApp, StudioScreen } from './app.js';
import { studioTools } from './tools.js';

const TOOLS: readonly { readonly id: StudioScreen; readonly name: string }[] = [{ id: 'map', name: 'Map' }, { id: 'items', name: 'Items' }, { id: 'talk', name: 'Talk' }];
/** Where you are, what you want, what you did last and what waits to go live: the same strip over every tool. */
export function studioTopBand(app: StudioFrameApp): UiElement {
  const { studio } = ui, map = app.map!, { session } = map, width = app.root.viewport.width, undo = session.undoName, wrong = map.wrong, { goLive } = map, many = session.changes.length, small = width < 700;
  const mayOpen = new Set(studioTools(app).map(({ path }) => path)), tools = TOOLS.filter(({ id }) => id === 'map' || app.trial || mayOpen.has(id === 'items' ? '/author/items' : '/author/dialogue'));
  const place = app.screen === 'map' ? 'Main island' : app.screen === 'items' ? 'Items' : app.screen === 'talk' ? 'Talk' : 'Cellar Studio';
  const open = (panel: 'publish' | 'before') => () => { if (app.screen !== 'map') { app.go('map'); map.panel = null; } map.togglePanel(panel); }, revision = session.model.publishedDocument()?.revision ?? 0;
  // When nothing waits it says what is live, and the way back to the maps before is behind it.
  const publish = many === 0 && !goLive.sending ? studio.word({ id: 'studio.live', label: small ? `Map ${revision}` : `Live: map ${revision}`, picture: { icon: 'check' }, chosen: app.screen === 'map' && map.panel === 'before', onPress: open('before') })
    : ui.button({ id: 'studio.publish', label: goLive.sending ? 'Going live' : goLive.overtaken ? 'Somebody was first' : small ? `Publish ${many}` : `Publish ${many} ${many === 1 ? 'change' : 'changes'}`, tone: goLive.overtaken ? 'primary' : goLive.sending ? 'neutral' : 'success', size: 'md', ...(goLive.sending ? { icon: 'hourglass' as const } : {}), onPress: open('publish') });
  return studio.band({ id: 'studio.top', edge: 'top', layout: { width: 'grow', height: uiFixed(UI_STUDIO_TOP), padding: { left: 4, right: 4, bottom: 4 }, gap: 2 }, children: [
    studio.word({ id: 'studio.home', label: 'Start', picture: { glyph: 'home' }, chosen: app.screen === 'start', onPress: () => app.go('start') }), studio.gap({ tall: 14 }),
    ...(app.screen === 'start' ? [] : width < 900 ? [studio.word({ id: 'studio.place', label: place, bold: true, after: 'v', onPress: () => app.finder.show('', true) })]
      : [...tools.map(tool => studio.word({ id: `studio.tool.${tool.id}`, label: tool.id === 'map' ? 'Main island' : tool.name, chosen: app.screen === tool.id, onPress: () => app.go(tool.id) })), studio.word({ id: 'studio.more', label: 'More', after: 'v', onPress: () => app.finder.show('', true) })]),
    ui.spacer(),
    studio.find({ id: 'studio.find', label: 'Find or do anything', keys: 'Ctrl K', onPress: () => app.finder.show(''), layout: { width: uiFixed(width < 700 ? 124 : width < 1000 ? 150 : 220) } }), ui.spacer(),
    ...(app.screen === 'start' ? [] : [
      studio.word({ id: 'studio.undo', label: undo === null ? 'Undo' : `Undo ${undo}`, picture: { glyph: 'undo' }, disabled: undo === null, onPress: () => session.undo(), layout: { width: uiFixed(undo === null ? 42 : width < 700 ? 96 : 150) } }),
      studio.word({ id: 'studio.redo', label: 'Redo', picture: { glyph: 'redo' }, disabled: session.redoName === null, onPress: () => session.redo() })]),
    ...(wrong > 0 ? [studio.word({ id: 'studio.faults', label: wrong === 1 ? '1 to mend' : `${wrong} to mend`, picture: { icon: 'warn' }, bold: true, onPress: () => { app.go('map'); map.showWrong(); } })] : []), publish,
  ] });
}
