import { ui, uiFixed, UI_STUDIO_TOP, type UiElement } from '@orchard/ui/studio';
import type { StudioFrameApp, StudioScreen } from './app.js';

const TOOLS: readonly { readonly id: StudioScreen; readonly name: string }[] = [{ id: 'map', name: 'Map' }, { id: 'items', name: 'Items' }, { id: 'talk', name: 'Talk' }];
/** Where you are, what you want, what you did last and what waits to go live: the same strip over every tool. */
export function studioTopBand(app: StudioFrameApp): UiElement {
  const { studio } = ui, map = app.map!, { session } = map, width = app.root.viewport.width, undo = session.undoName, faults = session.places.filter(place => place.fresh).length;
  const place = app.screen === 'map' ? 'Main island' : app.screen === 'items' ? 'Items' : app.screen === 'talk' ? 'Talk' : 'Cellar Studio';
  const publish = ui.button({ id: 'studio.publish', label: session.steps.length === 0 ? 'Nothing to publish' : width < 700 ? `Publish ${session.steps.length}` : `Publish ${session.steps.length} ${session.steps.length === 1 ? 'change' : 'changes'}`, tone: session.steps.length === 0 ? 'neutral' : 'success', size: 'md', disabled: session.steps.length === 0, onPress: () => { app.go('map'); map.togglePanel('publish'); } });
  return studio.band({ id: 'studio.top', edge: 'top', layout: { width: 'grow', height: uiFixed(UI_STUDIO_TOP), padding: { left: 4, right: 4, bottom: 4 }, gap: 2 }, children: [
    studio.word({ id: 'studio.home', label: 'Start', picture: { glyph: 'home' }, chosen: app.screen === 'start', onPress: () => app.go('start') }), studio.gap({ tall: 14 }),
    ...(app.screen === 'start' ? [] : width < 900 ? [studio.word({ id: 'studio.place', label: place, bold: true, after: 'v', onPress: () => app.finder.show('') })]
      : [...TOOLS.map(tool => studio.word({ id: `studio.tool.${tool.id}`, label: tool.id === 'map' ? 'Main island' : tool.name, chosen: app.screen === tool.id, onPress: () => app.go(tool.id) })), studio.word({ id: 'studio.more', label: 'More', after: 'v', onPress: () => app.finder.show('') })]),
    ui.spacer(),
    studio.find({ id: 'studio.find', label: 'Find or do anything', keys: 'Ctrl K', onPress: () => app.finder.show(''), layout: { width: uiFixed(width < 700 ? 124 : width < 1000 ? 150 : 220) } }), ui.spacer(),
    ...(app.screen === 'start' ? [] : [
      studio.word({ id: 'studio.undo', label: undo === null ? 'Undo' : `Undo ${undo}`, picture: { glyph: 'undo' }, disabled: undo === null, onPress: () => session.undo(), layout: { width: uiFixed(undo === null ? 42 : width < 700 ? 96 : 150) } }),
      studio.word({ id: 'studio.redo', label: 'Redo', picture: { glyph: 'redo' }, disabled: session.redoName === null, onPress: () => session.redo() })]),
    ...(faults > 0 ? [studio.word({ id: 'studio.faults', label: faults === 1 ? '1 to mend' : `${faults} to mend`, picture: { icon: 'warn' }, bold: true, onPress: () => map.showPlace(0) })] : []), publish,
  ] });
}
