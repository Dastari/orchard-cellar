import { liveMapObjectAssetsReady } from '@orchard/engine';
import { ui, uiFixed, type UiElement, type UiStudioImage } from '@orchard/ui/studio';
import type { StudioFrameApp } from './app.js';

interface Kept { image: UiStudioImage; at: number; left: number }
const pictures = new WeakMap<object, Map<string, Kept>>();
/** Studio opens on the work, not on a tool: go on where you were, a place, or a thing to make. */
export function startScreen(app: StudioFrameApp): UiElement {
  const { studio } = ui, map = app.map!, { session } = map, { width, height } = app.root.viewport, wide = Math.min(width - 24, 720), last = session.steps.at(-1), places = map.places(), here = last?.at ?? places[0]!.at;
  // A still is taken a few times over, because the art of a far place arrives piece by piece.
  const still = (key: string, at: { tileX: number; tileY: number }, w: number, h: number, zoom = 1, density = 2) => () => {
    const kept = pictures.get(map) ?? new Map<string, Kept>(), name = `${key}.${session.document.revision}`, known = kept.get(name), now = performance.now(); pictures.set(map, kept);
    if (known?.left === 0) return known.image; again(); if (known && now - known.at < 600) return known.image;
    const canvas = map.thumbnail(at, w, h, zoom); if (!canvas) return undefined;
    const image: UiStudioImage = { image: canvas, frame: { x: 0, y: 0, width: w, height: h }, density }; kept.set(name, { image, at: now, left: liveMapObjectAssetsReady(session.document) ? Math.max(0, (known?.left ?? 12) - 1) : 12 }); return image;
  };
  let asked = false; const again = () => { if (asked) return; asked = true; setTimeout(() => { if (app.screen === 'start') app.refresh(); }, 700); };
  const tall = height > 420, first = Math.round((wide - 8) * .58), second = wide - first - 8;
  const faults = session.places.length;
  return ui.stack({ width: 'grow', height: 'grow' }, [map.backdrop(places[0]!.at, .62),
    ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center', gap: 8, padding: 8 }, [
      ui.flex({ direction: 'row', gap: 8, width: uiFixed(wide) }, [
        ui.window({ id: 'start.on', title: 'Go on where you were', frame: 'hearth', layout: { width: uiFixed(first - 40), gap: 4 }, children: [
          studio.card({ id: 'start.map', label: 'Main island', words: last ? `Last: ${last.name}. ${session.steps.length} ${session.steps.length === 1 ? 'change waits' : 'changes wait'} to go live` : 'Willowharbour. Nothing waits to go live', fit: 'cover', picture: still('here', last ? here : { tileX: 160, tileY: 399 }, 780, 300), layout: { width: 'grow', height: uiFixed(tall ? 132 : 98) }, onPress: () => { app.go('map'); map.goTo(here, 2); } }),
          ui.flex({ direction: 'row', gap: 4, width: 'grow' }, places.slice(1, 4).map(place => studio.card({ id: `start.place.${place.name}`, label: place.name, words: place.words, fit: 'cover', picture: still(place.name, place.at, 480, 240, 1, 4), layout: { width: 'grow', height: uiFixed(64) }, onPress: () => { app.go('map'); map.goTo(place.at, 2); } }))),
        ] }),
        ui.flex({ width: uiFixed(second), gap: 8 }, [
          ui.window({ id: 'start.make', title: 'Make something', frame: 'crate', layout: { width: uiFixed(second - 40), gap: 4 }, children: [
            ui.flex({ direction: 'row', gap: 4, width: 'grow' }, [studio.card({ id: 'start.items', label: 'Items', picture: () => app.pictures.frame('icon_tool_iron_pickaxe'), layout: { width: 'grow', height: uiFixed(56) }, onPress: () => app.go('items') }), studio.card({ id: 'start.talk', label: 'Talk', picture: () => app.pictures.frame('npc_cf_farmer_bob'), layout: { width: 'grow', height: uiFixed(56) }, onPress: () => app.go('talk') })]),
            studio.row({ id: 'start.creatures', label: 'Creatures', words: 'Looks, moves, what they drop', picture: () => app.pictures.frame('wildlife_cf_chicken_01'), onPress: () => app.finder.show('creature') }), studio.row({ id: 'start.quests', label: 'Quests', words: 'Who asks, for what, for what reward', picture: () => app.pictures.frame('icon_cf_quest_offer'), onPress: () => app.finder.show('quest') }), studio.row({ id: 'start.players', label: 'Players and world', words: 'Who is here, help somebody', picture: () => app.pictures.frame('npc_cf_chef_chloe'), onPress: () => app.finder.show('player') }),
          ] }),
        ]),
      ]),
      studio.note({ id: 'start.news', state: faults > 0 ? 'needs' : 'ready', width: wide, title: faults > 0 ? `${faults} ${faults === 1 ? 'place is' : 'places are'} not right yet` : 'Everything is in order', words: faults > 0 ? 'Open the map and press Check: each place says what is missing and offers a way out.' : 'No changes wait and the last check found nothing new.' }),
    ]) ]);
}
