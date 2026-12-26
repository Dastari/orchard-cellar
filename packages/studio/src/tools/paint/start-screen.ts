import { liveMapObjectAssetsReady } from '@orchard/engine';
import { ui, uiFixed, type UiElement, type UiStudioImage } from '@orchard/ui/studio';
import type { StudioFrameApp } from './app.js';
import { changesInWords } from './drafts.js';
import { studioTools, type StudioToolEntry } from './tools.js';

interface Kept { image: UiStudioImage; at: number; left: number }
const pictures = new WeakMap<object, Map<string, Kept>>();
/** Studio opens on the work, not on a tool: go on where you were, a place, or a thing to make. */
export function startScreen(app: StudioFrameApp): UiElement {
  const { studio } = ui, map = app.map!, { session } = map, { width, height } = app.root.viewport, wide = Math.min(width - 24, 720), { changes } = session, last = changes.at(-1), many = changes.length, places = map.places(), here = map.lastPlace(), { goLive } = map;
  // A still is taken a few times over, because the art of a far place arrives piece by piece.
  const still = (key: string, at: { tileX: number; tileY: number }, w: number, h: number, zoom = 1, density = 2) => () => {
    const kept = pictures.get(map) ?? new Map<string, Kept>(), name = `${key}.${session.document.revision}`, known = kept.get(name), now = performance.now(); pictures.set(map, kept);
    if (known?.left === 0) return known.image; again(); if (known && now - known.at < 600) return known.image;
    const canvas = map.thumbnail(at, w, h, zoom); if (!canvas) return undefined;
    const image: UiStudioImage = { image: canvas, frame: { x: 0, y: 0, width: w, height: h }, density }; kept.set(name, { image, at: now, left: liveMapObjectAssetsReady(session.document) ? Math.max(0, (known?.left ?? 12) - 1) : 12 }); return image;
  };
  let asked = false; const again = () => { if (asked) return; asked = true; setTimeout(() => { if (app.screen === 'start') app.refresh(); }, 700); };
  const tall = height > 420, first = Math.round((wide - 8) * .58), second = wide - first - 8;
  const wrong = map.wrong, tools = studioTools(app), tool = (path: string) => tools.find(entry => entry.path === path);
  const go = (entry: StudioToolEntry) => () => { if (entry.path === '/author/items') app.go('items'); else if (entry.path === '/author/dialogue') app.go('talk'); else if (entry.path === '/author/npcs') app.go('people'); else if (entry.path === '/author/quests') app.go('quests'); else if (entry.path === '/author/names') app.go('names'); else if (entry.path === '/author/rooms') app.go('rooms'); else if (entry.path === '/author/rules') app.go('rules'); else app.goTo(entry.path); };
  const cards = ['/author/items', '/author/dialogue'].flatMap(path => tool(path) ?? []), rows = [...['/author/npcs', '/author/quests', '/author/world-tables', '/operate/players'].flatMap(path => tool(path) ?? []), ...tools.filter(({ path }) => path.startsWith('/operate/') || path.startsWith('/observe/'))].filter((entry, index, all) => all.indexOf(entry) === index).slice(0, tall ? 3 : 2);
  const note = goLive.overtaken ? { state: 'needs' as const, title: 'Somebody else went live first', words: 'Your changes are safe. Open the map and press Publish to put them on top.' }
    : wrong > 0 ? { state: 'needs' as const, title: `${wrong} ${wrong === 1 ? 'place is' : 'places are'} not right yet`, words: 'Open the map: each place says what is missing and offers a way out.' }
      : many > 0 ? { state: 'ready' as const, title: 'All places are right', words: 'What you did can go live: open the map and press Publish.' } : { state: 'ready' as const, title: 'Everything is in order', words: 'What you see on the map is what everybody plays on.' };
  return ui.stack({ width: 'grow', height: 'grow' }, [map.backdrop(places[0]!.at, .62),
    ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center', gap: 8, padding: 8 }, [
      ui.flex({ direction: 'row', gap: 8, width: uiFixed(wide) }, [
        ui.window({ id: 'start.on', title: 'Go on where you were', frame: 'hearth', layout: { width: uiFixed(first - 40), gap: 4 }, children: [
          studio.card({ id: 'start.map', label: 'Main island', words: goLive.sending ? 'Your map is on its way to everybody' : last ? `${changesInWords(changes)}. ${many} ${many === 1 ? 'change waits' : 'changes wait'} to go live` : 'Nothing waits to go live', fit: 'cover', picture: still(`here.${here.tileX}.${here.tileY}`, here, 780, 300), layout: { width: 'grow', height: uiFixed(tall ? 132 : 98) }, onPress: () => { app.go('map'); map.goTo(here); } }),
          ui.flex({ direction: 'row', gap: 4, width: 'grow' }, places.slice(1, 4).map(place => studio.card({ id: `start.place.${place.name}`, label: place.name, words: place.words, fit: 'cover', picture: still(place.name, place.at, 480, 240, 1, 4), layout: { width: 'grow', height: uiFixed(64) }, onPress: () => { app.go('map'); map.goTo(place.at, 2); } }))),
        ] }),
        ui.flex({ width: uiFixed(second), gap: 8 }, [
          ui.window({ id: 'start.make', title: 'Make something', frame: 'crate', layout: { width: uiFixed(second - 40), gap: 4 }, children: [
            ui.flex({ direction: 'row', gap: 4, width: 'grow' }, cards.map(entry => studio.card({ id: `start.card.${entry.name}`, label: entry.name, picture: entry.picture(app), layout: { width: 'grow', height: uiFixed(56) }, onPress: go(entry) }))),
            ...rows.map(entry => studio.row({ id: `start.tool.${entry.name}`, label: entry.name, words: entry.words, picture: entry.picture(app), onPress: go(entry) })), studio.row({ id: 'start.all', label: 'All tools', words: 'Sounds, tile sets, the world, who may do what', picture: { icon: 'tools' }, onPress: () => app.finder.show('', true) }),
          ] }),
        ]),
      ]),
      studio.note({ id: 'start.news', width: wide, ...note }),
    ]) ]);
}

/** In the game: the world of a moment ago stays in view, and a small window says how far the island is. */
export function comingMap(app: StudioFrameApp, words: string): UiElement {
  const view = app.controller.liveAdapter()?.view(), load = () => app.controller.liveAdapter()?.view().mapLoadProgress, error = view?.mapError ?? null;
  return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'end', padding: 12 }, [ui.window({ id: 'coming', title: 'The map', frame: 'notice', layout: { width: uiFixed(220), gap: 6 }, children: [
    ui.progressBar({ id: 'coming.way', label: 'How far it is', value: () => { const now = load(); return now && now.totalChunks > 0 ? now.verifiedChunks / now.totalChunks : 0; }, layout: { width: 'grow' } }),
    ui.text(error ?? (view?.mapDocument ? words : 'The whole island comes in once. The other pages are ready.'), { wrap: true, layout: { width: 'grow' } }),
  ] })]);
}

/** While the island comes in, which takes a moment: how far it is, and the tools that need no map. */
export function loadingScreen(app: StudioFrameApp, words: string): UiElement {
  const view = app.controller.liveAdapter()?.view(), load = () => app.controller.liveAdapter()?.view().mapLoadProgress, error = view?.mapError ?? null, wide = Math.min(app.root.viewport.width - 64, 300), tools = app.game ? [] : studioTools(app).filter(({ path }) => path.startsWith('/author/') || path.startsWith('/operate/')).slice(0, app.root.viewport.height > 420 ? 6 : 4);
  return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [ui.window({ id: 'loading', title: 'Vespertine Studio', frame: 'hearth', layout: { width: uiFixed(wide), gap: 6 }, children: [
    ui.heading('Fetching the island'), ui.progressBar({ id: 'loading.way', label: 'How far it is', value: () => { const now = load(); return now && now.totalChunks > 0 ? now.verifiedChunks / now.totalChunks : 0; }, layout: { width: 'grow' } }),
    ui.text(error ?? (view?.mapDocument ? words : 'It is read once, then everything is quick.'), { wrap: true, layout: { width: 'grow' } }),
    ...(error || view?.mapDocument ? [ui.button({ id: 'loading.again', label: 'Try again', icon: 'turn', size: 'md', onPress: () => { void app.controller.connectExplicit().catch(() => undefined); } })] : []),
    ...(tools.length > 0 ? [ui.heading('Or go straight to'), ui.scrollArea({ width: 'grow', height: uiFixed(tools.length * 26) }, tools.map(entry => ui.studio.row({ id: `loading.${entry.name}`, label: entry.name, words: entry.words, picture: entry.picture(app), onPress: () => app.goTo(entry.path) })))] : []),
  ] })]);
}
