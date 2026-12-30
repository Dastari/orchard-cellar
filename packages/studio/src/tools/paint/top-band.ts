import { DEVELOPER_MAP_PUBLISHING } from '../../../../sim/src/developer-mode.js';
import { gameTools, toolsFold } from './embedded-tools.js';
import { ui, uiFixed, UI_STUDIO_TOP, uiStudioLook, type UiElement } from '@orchard/ui/studio';
import type { StudioFrameApp, StudioScreen } from './app.js';
import { studioTools } from './tools.js';

/** What the strip says of the work on this page: the last step, what waits and what is live. */
interface Work { readonly undoName: string | null; readonly redoName: string | null; readonly undo: () => void; readonly redo: () => void; readonly many: number; readonly sending: boolean; readonly overtaken: boolean; readonly live: string; readonly short: string; readonly before: boolean; readonly wrong: number; readonly showWrong: () => void; readonly open: (panel: 'publish' | 'before') => void }
/** While the island is on its way there is nothing to take back and nothing to publish. */
const noWork: Work = { undoName: null, redoName: null, undo: () => undefined, redo: () => undefined, many: 0, sending: false, overtaken: false, live: 'Fetching the map', short: 'Map', before: false, wrong: 0, showWrong: () => undefined, open: () => undefined };
function mapWork(app: StudioFrameApp): Work {
  if (app.map === null) return noWork;
  const { map } = app, { session, goLive } = map, marks = map.thingPage?.footprints, revision = session.model.publishedDocument()?.revision ?? 0;
  return { ...(marks ? { undoName: marks.undoName, redoName: marks.redoName, undo: () => marks.undo(), redo: () => marks.redo() } : { undoName: session.undoName, redoName: session.redoName, undo: () => session.undo(), redo: () => session.redo() }),
    many: session.changes.length, sending: goLive.sending !== null, overtaken: goLive.overtaken, live: `Live: map ${revision}`, short: `Map ${revision}`, before: app.screen === 'map' && map.panel === 'before', wrong: map.wrong, showWrong: () => { app.go('map'); map.showWrong(); },
    open: panel => { if (app.screen !== 'map') { app.go('map'); map.panel = null; } if (map.thingPage) map.closeThing(); map.togglePanel(panel); } };
}
function contentWork(app: StudioFrameApp): Work | null {
  const page = app.content ?? (app.screen === 'map' && app.map?.privacy.open ? app.roomEditor : null), session = page?.session; if (!page || !session) return null; const { headRevision, conflict, validation } = session.model.snapshot(), many = session.changes.length, stuck = many > 0 && validation.errors.length === 0 ? page.unready?.().length ?? 0 : 0;
  return { undoName: session.undoName, redoName: session.redoName, undo: () => { page.settle(); session.undo(); }, redo: () => session.redo(), many, sending: page.goLive.sending, overtaken: conflict !== null, live: `Live: change ${headRevision}`, short: `Live ${headRevision}`, before: page.panel === 'before', wrong: many > 0 ? validation.errors.length + stuck : 0, showWrong: () => { page.panel = null; page.toggle('publish'); }, open: panel => page.toggle(panel) };
}
const TOOLS: readonly { readonly id: StudioScreen; readonly name: string }[] = [{ id: 'map', name: 'Map' }, { id: 'rooms', name: 'Rooms' }, { id: 'items', name: 'Items' }, { id: 'talk', name: 'Talk' }, { id: 'people', name: 'People' }, { id: 'quests', name: 'Quests' }, { id: 'names', name: 'Names' }, { id: 'rules', name: 'Rules' }];
const RIGHTS: Readonly<Partial<Record<StudioScreen, string>>> = { rooms: '/author/rooms', items: '/author/items', talk: '/author/dialogue', people: '/author/npcs', quests: '/author/quests', names: '/author/names', rules: '/author/rules' };
/** Where you are, what you want, what you did last and what waits to go live: the same strip over every tool. */
export function studioTopBand(app: StudioFrameApp): UiElement {
  const { studio } = ui, width = app.root.viewport.width, small = width < 700, work = contentWork(app) ?? mapWork(app), { undoName: undo, wrong, many } = work;
  const mayOpen = new Set(studioTools(app).map(({ path }) => path)), tools = TOOLS.filter(({ id }) => id === 'map' || mayOpen.has(RIGHTS[id]!));
  const place = app.screen === 'map' ? 'Main island' : TOOLS.find(({ id }) => id === app.screen)?.name ?? 'Vespertine Studio';
  // When nothing waits it says what is live, and the way back to what was before is behind it.
  const draftOnly = app.game && app.screen === 'map' && !DEVELOPER_MAP_PUBLISHING;
  const publish = draftOnly && many > 0
    ? studio.word({ id: 'studio.game.compare', label: small ? 'Draft only' : 'Compare draft', picture: { icon: 'lock' }, onPress: () => {
      const map = app.map!;
      if (map.thingPage) map.closeThing();
      map.panel = null; map.job('compare'); app.refresh();
    } })
    : many === 0 && !work.sending ? studio.word({ id: 'studio.live', label: small ? work.short : work.live, picture: { icon: 'check' }, chosen: work.before, onPress: () => work.open('before') })
    : ui.button({ id: 'studio.publish', label: work.sending ? 'Going live' : work.overtaken ? 'Somebody was first' : small ? `Publish ${many}` : `Publish ${many} ${many === 1 ? 'change' : 'changes'}`, tone: work.overtaken ? 'primary' : work.sending ? 'neutral' : 'success', size: 'md', ...(work.sending ? { icon: 'hourglass' as const } : {}), onPress: () => work.open('publish') });
  if (app.game && uiStudioLook() !== 'now' && width >= toolsFold()) {
    // The way out, the tools as tabs that open towards their page, and at the end what was done and what goes live.
    const tight = width < 900;
    return studio.band({ id: 'studio.top', edge: 'top', layout: { width: 'grow', height: uiFixed(UI_STUDIO_TOP), padding: { left: 4, right: 4 }, gap: tight ? 0 : 2 }, children: [
      studio.word({ id: 'studio.game', label: tight ? 'Game' : 'Back to game', after: 'F4', picture: { glyph: 'home' }, disabled: work.sending, onPress: app.game.back }), studio.gap({ tall: 14 }),
      ui.flex({ direction: 'row', height: 'grow', shrink: 0 }, gameTools(app)), ui.spacer(),
      studio.word({ id: 'studio.undo', label: undo === null || width < 1200 ? 'Undo' : `Undo ${undo}`, bare: tight, picture: { glyph: 'undo' }, disabled: undo === null, onPress: work.undo, layout: tight ? {} : { width: uiFixed(undo === null || width < 1200 ? 48 : 150) } }),
      studio.word({ id: 'studio.redo', label: 'Redo', bare: tight, picture: { glyph: 'redo' }, disabled: work.redoName === null, onPress: work.redo }), studio.gap({ tall: 14 }),
      ...(wrong > 0 ? [studio.word({ id: 'studio.faults', label: wrong === 1 ? '1 to mend' : `${wrong} to mend`, picture: { icon: 'warn' }, bold: true, onPress: work.showWrong })] : []), publish] });
  }
  return studio.band({ id: 'studio.top', edge: 'top', layout: { width: 'grow', height: uiFixed(UI_STUDIO_TOP), padding: { left: 4, right: 4, bottom: 4 }, gap: 2 }, children: [
    app.game ? studio.word({ id: 'studio.game', label: 'Back to game   F4', picture: { glyph: 'home' }, disabled: work.sending, onPress: app.game.back })
      : studio.word({ id: 'studio.home', label: 'Start', picture: { glyph: 'home' }, chosen: app.screen === 'start', onPress: () => app.go('start') }), studio.gap({ tall: 14 }),
    ...(app.game || app.screen === 'start' ? [] : width < 900 ? [studio.word({ id: 'studio.place', label: place, bold: true, after: 'v', onPress: () => app.finder.show('', true) })]
      : [...tools.map(tool => studio.word({ id: `studio.tool.${tool.id}`, label: tool.id === 'map' ? 'Main island' : tool.name, chosen: app.screen === tool.id, onPress: () => app.go(tool.id) })), studio.word({ id: 'studio.more', label: 'More', after: 'v', onPress: () => app.finder.show('', true) })]),
    ui.spacer(),
    ...(app.game ? gameTools(app) : [studio.find({ id: 'studio.find', label: 'Find or do anything', keys: 'Ctrl K', onPress: () => app.finder.show(''), layout: { width: uiFixed(width < 700 ? 124 : width < 1000 ? 150 : 220) } })]), ui.spacer(),
    ...(app.screen === 'start' ? [] : [
      studio.word({ id: 'studio.undo', label: undo === null ? 'Undo' : `Undo ${undo}`, picture: { glyph: 'undo' }, disabled: undo === null, onPress: work.undo, layout: { width: uiFixed(undo === null ? 48 : width < 700 ? 96 : 150) } }),
      studio.word({ id: 'studio.redo', label: 'Redo', picture: { glyph: 'redo' }, disabled: work.redoName === null, onPress: work.redo })]),
    ...(wrong > 0 ? [studio.word({ id: 'studio.faults', label: wrong === 1 ? '1 to mend' : `${wrong} to mend`, picture: { icon: 'warn' }, bold: true, onPress: work.showWrong })] : []), publish,
  ] });
}
