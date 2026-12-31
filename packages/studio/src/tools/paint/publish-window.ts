import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { StudioPreviousMap } from '../../shell/studio-connection.js';
import { FATE_WORDS } from '../../world-chunks/refusal-words.js';
import { publishRegion } from './publish-region.js';
import { changesInWords } from './drafts.js';
import type { MapScreen } from './map-screen.js';
import { worldThingName } from './things.js';

const WIDE = 256;
const when = (at: number): string => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const count = (many: number, one: string, more: string): string => `${many} ${many === 1 ? one : more}`;
const row = (children: UiElement[]): UiElement => ui.flex({ direction: 'row', gap: 4, width: 'grow', align: 'center', shrink: 0 }, children);
const wide = { width: 'grow' } as const;
const bad = (error: string): UiElement => ui.studio.note({ id: 'map.publish.error', state: 'refused', width: WIDE, title: 'Not live', words: error.replace(/^Not published: /u, '').replace(/^./u, letter => letter.toUpperCase()) });

/** What waits to go live, whether it may, and the button that does it. */
export function publishWindow(screen: MapScreen): UiElement {
  const { session, app, goLive } = screen, { studio } = ui, { changes } = session, many = changes.length, revision = session.model.publishedDocument()?.revision ?? 0;
  const window = (children: UiElement[]) => ui.studio.pane({ id: 'map.publish', title: 'Publish', width: WIDE, onClose: () => screen.togglePanel('publish'), layout: { gap: 6 }, children });
  if (goLive.sending) return window([ui.heading('Going live'), ui.text(goLive.sending.words, { wrap: true, layout: wide }), ui.progressBar({ id: 'map.publish.way', label: 'How far it is', value: () => goLive.way.share, tone: 'success', layout: wide }), studio.quiet(goLive.way.words, { layout: wide }),
    ui.text('It takes about a minute. Go on painting: what you do now waits for the next time.', { wrap: true, layout: wide })]);
  if (goLive.overtaken) return window([ui.heading('Somebody else went live first'), ui.text(`Map ${revision} is live now. Your ${count(many, 'change is', 'changes are')} safe here. Put ${many === 1 ? 'it' : 'them'} on top of the new map, look, and go live.`, { wrap: true, layout: wide }), ...(goLive.error ? [bad(goLive.error)] : []),
    ui.button({ id: 'map.publish.top', label: goLive.working ?? 'Put mine on top', tone: 'success', size: 'lg', layout: wide, disabled: goLive.working !== null, onPress: () => { void goLive.putOnTop(); } }), throwAway(screen)]);
  const island = goLive.island;
  if (island) {
    const comparing = session.job === 'compare' && screen.curtain !== null && !goLive.beside;
    return window([
      ui.heading(island.name),
      ui.text('The whole island will be painted, even where the brush did not touch. Compare both sides before agreeing.', { wrap: true, layout: wide }),
      ui.button({ id: 'map.look.compare', label: 'Compare the island', size: 'md', layout: wide, onPress: () => {
        goLive.beside = null; screen.job('compare'); screen.goTo(island.at, 1); app.refresh();
      } }),
      ui.button({ id: 'map.look.no', label: 'Keep editing', size: 'md', layout: wide, onPress: () => screen.togglePanel('publish') }),
      ...(comparing ? [ui.button({ id: 'map.look.yes', label: 'Use the new look', size: 'md', layout: wide, onPress: () => goLive.approveIsland(island) })] : []),
    ]);
  }
  goLive.look(); const gate = goLive.words(), { harmed } = goLive, wrong = goLive.wrong?.length ?? 0, shown = harmed.length > 0 ? 3 : 4, waits = goLive.sure && gate.open;
  return window([
    ui.heading(many === 0 ? 'Nothing has changed' : `${count(many, 'change', 'changes')} on Main island`),
    ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(shown, Math.max(1, many)) * 26) }, many === 0 ? [ui.text('Paint something first.')] : [...changes].reverse().map((step, index) => studio.row({ id: `map.publish.${index}`, label: screen.stepName(step), words: `${count(step.tiles, step.prefab ? 'thing' : 'tile', step.prefab ? 'things' : 'tiles')}${publishRegion(session.document.regions, step.at)}`, picture: screen.stepPicture(step), after: 'Show', onPress: () => screen.goTo(step.at) }))),
    ...(many === 0 ? [] : [ui.fact({ icon: gate.open ? 'check' : 'warn', name: gate.name, value: gate.value, tone: gate.tone }),
      ...(harmed.length > 0 ? [ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(2, harmed.length) * 26) }, harmed.map((entry, index) => studio.row({ id: `map.gate.${index}`, label: worldThingName(entry.what && entry.table !== 'player_position' ? entry.what : entry.label), words: entry.fate === 'stays' ? '' : FATE_WORDS[entry.fate], picture: { icon: 'warn' }, after: 'Show', onPress: () => screen.goTo(entry) })))] : []),
      studio.quiet(gate.words, { layout: wide }),
      ui.fact({ icon: wrong === 0 ? 'check' : 'warn', name: wrong === 0 ? 'All places are right' : `${count(wrong, 'place is', 'places are')} not right yet`, value: wrong === 0 ? 'Good' : 'Look', tone: wrong === 0 ? 'good' : 'warn' })]),
    ...(goLive.error ? [bad(goLive.error)] : []),
    ...(waits ? [ui.text(`${wrong === 1 ? 'This place only looks' : 'These places only look'} wrong. Players will see ${wrong === 1 ? 'it as it is' : 'them as they are'}.`, { wrap: true, layout: wide }),
      row([ui.button({ id: 'map.publish.look', label: 'Show me', size: 'lg', layout: wide, onPress: () => screen.showWrong() }), ui.button({ id: 'map.publish.anyway', label: 'Go live anyway', size: 'lg', tone: 'primary', layout: wide, disabled: !goLive.ready, onPress: () => { void goLive.go(screen.note.snapshot().value); } })])]
      : [...(many > 0 && goLive.allowed ? [...(app.root.viewport.height > 400 ? [studio.quiet('Its name in the list of maps', { layout: wide })] : []), ui.input({ id: 'map.publish.note', label: 'Its name in the list of maps', placeholder: changesInWords(changes), editor: screen.note, layout: wide })] : []),
        ...(goLive.allowed ? [] : [ui.text('You may look and try everything. To go live you need the right to publish maps.', { wrap: true, layout: wide })]),
        row([ui.button({ id: 'map.publish.compare', label: 'Compare', size: 'lg', layout: wide, disabled: many === 0, onPress: () => { screen.panel = null; screen.job('compare'); } }),
          many > 0 && gate.value === 'No answer' ? ui.button({ id: 'map.publish.ask', label: 'Ask again', icon: 'turn', size: 'lg', layout: wide, onPress: () => goLive.askAgain() })
            : ui.button({ id: 'map.publish.go', label: 'Go live', icon: goLive.ready ? 'check' : 'lock', size: 'lg', tone: 'success', layout: wide, disabled: !goLive.ready, onPress: () => { void goLive.go(screen.note.snapshot().value); } })])]),
    ui.flex({ direction: 'row', gap: 4, width: 'grow', justify: 'end', shrink: 0 }, [...(many > 0 ? [throwAway(screen)] : []), ui.button({ id: 'map.publish.before', label: 'Maps before', icon: 'turn', size: 'sm', disabled: revision < 2, onPress: () => { app.root.invalidate(); screen.togglePanel('before'); } })]),
  ]);
}
/** Asks once more by itself: the second press does it. */
function throwAway(screen: MapScreen): UiElement {
  const sure = screen.sureToThrow; return ui.button({ id: 'map.publish.away', label: sure ? 'Yes, throw away' : 'Throw away', icon: 'cross', tone: sure ? 'danger' : 'neutral', size: 'sm', onPress: () => { if (!sure) { screen.sureToThrow = true; screen.app.refresh(); return; } screen.sureToThrow = false; screen.panel = null; screen.goLive.throwAway(); } });
}

/** The maps that were live before this one: what they changed, when and by whom, a look at them, and the way back. */
export function beforeWindow(screen: MapScreen): UiElement {
  const { goLive, session, app } = screen, { studio } = ui, { before, beside } = goLive, waiting = session.changes.length, chosen = beside?.map ?? null;
  const name = (map: StudioPreviousMap) => map.words || `Map ${map.revision}`, facts = (map: StudioPreviousMap) => `${map.words ? `Map ${map.revision}, ` : ''}${when(map.at)}${map.by ? `, ${map.by}` : ''}`;
  const look = (map: StudioPreviousMap) => { void goLive.lookAt(map).then(done => { if (done && screen.panel === 'before') { session.chooseJob('compare'); screen.curtain = .5; app.refresh(); } }); };
  return ui.studio.pane({ id: 'map.before', title: 'Maps before', width: WIDE, onClose: () => { screen.job('look'); screen.panel = null; app.refresh(); }, layout: { gap: 6 }, children: [
    before.state === 'known' && before.maps.length > 0 ? ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(app.root.viewport.height < 400 ? 4 : 6, before.maps.length) * 26) }, before.maps.map(map => studio.row({ id: `map.before.${map.id}`, label: name(map), words: facts(map), picture: { icon: map.state === 'gone' ? 'cross' : 'turn' }, chosen: chosen?.id === map.id, disabled: map.state === 'gone', ...(map.state === 'gone' ? { after: 'Not kept' } : {}), onPress: () => look(map) })))
      : ui.text(before.state === 'known' ? 'There is no map before this one.' : before.state === 'asking' ? 'Asking the world.' : 'The world did not answer.', { wrap: true, layout: wide }),
    ...(goLive.error ? [bad(goLive.error)] : []),
    studio.quiet(goLive.working ?? (chosen ? `Left: map ${chosen.revision}. Right: now.` : 'Press one to lay it beside the map of now.'), { layout: wide }),
    ...(chosen && chosen.state === 'rebuild' ? [ui.text('The pictures of the game have changed since. It is laid out here first, then you go live with it.', { wrap: true, layout: wide })] : []),
    ...(waiting > 0 ? [ui.text(`Your own ${count(waiting, 'change waits', 'changes wait')}. Go live with ${waiting === 1 ? 'it' : 'them'} or throw ${waiting === 1 ? 'it' : 'them'} away first.`, { wrap: true, layout: wide })] : !goLive.allowed ? [ui.text('To bring a map back you need the right to publish maps.', { wrap: true, layout: wide })] : []),
    row([ui.button({ id: 'map.before.publish', label: waiting > 0 ? 'Publish' : 'Close', ...(waiting > 0 ? { icon: 'left' as const } : {}), size: 'lg', layout: wide, onPress: () => { screen.job('look'); if (waiting > 0) screen.togglePanel('publish'); else { screen.panel = null; app.refresh(); } } }),
      ui.button({ id: 'map.before.back', label: screen.sureToBring === chosen?.id && chosen ? 'Yes, bring it back' : 'Bring it back', icon: 'turn', size: 'lg', tone: 'success', layout: wide, disabled: chosen === null || waiting > 0 || !goLive.allowed || goLive.working !== null || goLive.sending !== null, onPress: () => {
        if (!chosen || before.state !== 'known') return; if (screen.sureToBring !== chosen.id) { screen.sureToBring = chosen.id; app.refresh(); return; }
        screen.sureToBring = null; void goLive.bringBack(chosen, before.live).then(done => { if (done === 'failed') return; const { news } = session; screen.job('look'); session.news = news; screen.panel = done === 'waiting' ? 'publish' : null; app.refresh(); }); } })]),
  ] });
}
