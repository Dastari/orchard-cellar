import { mapRegionTileCount, type MapRegion, type MapRegionKind } from '@orchard/sim';
import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { MapScreen } from './map-screen.js';
import { PrivatePanel, type PrivateRule } from './private-panel.js';
import { KIND_WORDS, REGION_SHAPES } from './regions.js';
import { regionMiddle, regionTree } from './regions-edit.js';

const WIDE = 212, wide = { width: 'grow' } as const, number = (value: number) => value.toLocaleString('en-GB');
const line = (children: UiElement[]): UiElement => ui.flex({ direction: 'row', gap: 4, width: 'grow', align: 'center', shrink: 0 }, children);

const held = new Map<string, PrivateRule>(); let desk: PrivatePanel | null = null;
export const mapPrivateLine = (id: string) => held.get(id)?.line ?? 'yellow' as const;
export function mapPrivateDesk(screen: MapScreen): PrivatePanel {
  const { regions: hand, app } = screen, { studio } = ui;
  desk ??= new PrivatePanel(() => { const region = hand.region!, rule = held.get(region.id) ?? { name: region.name, line: 'yellow' as const, guests: [], never: [], owners: [], answer: 'guard' as const }, registry = app.registry, all = [...registry?.npcs.values() ?? []];
    return { rule, writable: true, tall: app.root.viewport.height - 130, needsOut: true, seen: 'A stranger sees the line and the sign.',
      place: [studio.word({ id: 'map.region.ground', label: 'On the ground', chosen: region.deck !== true, onPress: () => { hand.lift(false); } }), studio.word({ id: 'map.region.deck', label: 'Up on a deck', chosen: region.deck === true, onPress: () => { hand.lift(true); } })],
      guilds: () => [...registry?.guilds.values() ?? []].map(({ id, displayName, ranks }) => ({ id, name: displayName, ranks: ranks.map(rank => ({ id: rank.id, name: rank.name })) })), quests: () => [...registry?.quests.values() ?? []].map(({ id, title }) => ({ id, name: title })), invitations: () => [], people: () => all.map(({ id, displayName }) => ({ id, name: displayName })),
      change: (_name, next) => { held.set(region.id, next); app.refresh(); }, leave: () => hand.choose(region.id), pointOut: () => undefined, wayOut: () => { const caught = hand.lookForWaysOut(); if (caught) screen.goTo(caught); }, remove: () => hand.remove(), refresh: () => app.refresh() }; });
  return desk;
}

/** A place stands a step further in than its region. */
const step = (depth: number, row: UiElement): UiElement => depth < 2 ? row : ui.flex({ direction: 'row', width: 'grow', shrink: 0 }, [ui.flex({ width: uiFixed(10) }), row]);

/** The names of the land: a list to choose from, and what can be done with the chosen one. */
export function regionsPanel(screen: MapScreen): UiElement {
  if (screen.regions.region?.kind === 'private' && !screen.regions.merging && !screen.regions.naming) return mapPrivateDesk(screen).window();
  const { regions: hand, app } = screen, { studio } = ui, { regions, region, naming } = hand, tree = regionTree(regions), count = new Map(regions.map(entry => [entry.id, mapRegionTileCount(entry)]));
  for (const { region: { id, parentId, kind } } of tree) if (kind === 'region' && parentId !== undefined) count.set(parentId, count.get(parentId)! + count.get(id)!);
  const room = Math.max(2, Math.floor((app.root.viewport.height - (naming ? 222 : region?.kind === 'private' ? 242 : 196)) / 20)), press = (entry: MapRegion) => () => { hand.choose(entry.id); };
  const show = (entry: MapRegion) => { const at = regionMiddle(entry) ?? (entry.kind === 'island' ? regions.filter(({ parentId }) => parentId === entry.id).map(regionMiddle).find(found => found !== null) ?? null : null); if (at) screen.goTo(at); };
  const list = tree.map(({ region: entry, depth }) => step(depth, studio.row({ id: `map.region.${entry.id}`, label: entry.name || 'Island without a name', chosen: hand.chosen === entry.id, after: number(count.get(entry.id) ?? 0), onPress: press(entry),
    // The kit fills a swatch with a dark, a middle and a light ink; the map keeps one colour for each region.
    ...(depth === 0 ? { picture: { glyph: 'regions' as const } } : {}), children: entry.color ? [studio.swatch({ id: `map.region.${entry.id}.show`, label: `Show ${entry.name}`, inks: [entry.color, entry.color, entry.color], chosen: hand.chosen === entry.id, onPress: () => show(entry) })] : [] })));
  const bare = hand.bare(), kinds: readonly MapRegionKind[] = region?.kind === 'region' || region?.kind === 'place' ? ['region', 'place', 'private'] : ['region', 'island', 'private'];
  return ui.window({ id: 'map.regions', title: 'Regions', frame: 'glass', onClose: () => screen.job('look'), layout: { width: uiFixed(WIDE), gap: 4 }, children: [
    list.length > 0 ? ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(room, list.length) * 20) }, list) : ui.text('No land has a name yet. Make the first one.', { wrap: true, layout: wide }),
    ...(region?.kind === 'private' && !naming && !hand.merging ? [line([studio.word({ id: 'map.region.ground', label: 'On the ground', chosen: region.deck !== true, onPress: () => { hand.lift(false); } }), studio.word({ id: 'map.region.deck', label: 'Up on a deck', chosen: region.deck === true, onPress: () => { hand.lift(true); } })]),
      ...(region.rows.length === 0 ? [] : [ui.button({ id: 'map.region.way', label: 'Does one get out?', size: 'md', layout: wide, onPress: () => { const caught = hand.lookForWaysOut(); if (caught) screen.goTo(caught); } })])] : []),
    ...(naming ? [
      ...(naming.own === null ? [line(kinds.map(kind => studio.word({ id: `map.region.kind.${kind}`, label: KIND_WORDS[kind], chosen: naming.kind === kind, onPress: () => { naming.kind = kind; naming.fault = null; app.refresh(); } })))] : []),
      ui.input({ id: 'map.region.name', label: 'Its name', placeholder: 'What people call it', editor: naming.editor, onSubmit: () => { hand.finishNaming(); }, layout: wide }), ...(naming.fault ? [studio.quiet(naming.fault, { layout: wide })] : []),
      line([ui.button({ id: 'map.region.name.ok', label: naming.own === null ? 'Make it' : 'Save', icon: 'check', tone: 'success', size: 'md', layout: wide, onPress: () => { hand.finishNaming(); } }), ui.button({ id: 'map.region.name.no', label: 'Never mind', size: 'md', layout: wide, onPress: () => { hand.rest(); app.refresh(); } })]),
    ] : hand.merging ? [ui.text(`Press what goes into ${region?.name || 'this island'}, here or on the map.`, { wrap: true, layout: wide }), ui.button({ id: 'map.region.merge.no', label: 'Never mind', size: 'md', layout: wide, onPress: () => { hand.rest(); app.refresh(); } })] : [
      line([ui.button({ id: 'map.region.new', label: 'New', icon: 'plus', tone: 'success', size: 'md', layout: wide, onPress: () => hand.startNaming('region') }), ui.button({ id: 'map.region.rename', label: 'Rename', size: 'md', layout: wide, disabled: !region, onPress: () => hand.startNaming(null) })]),
      line([ui.button({ id: 'map.region.merge', label: 'Merge', size: 'md', layout: wide, disabled: !region, onPress: () => { hand.merging = true; hand.sure = false; app.refresh(); } }), ui.button({ id: 'map.region.away', label: hand.sure ? 'Yes, delete' : 'Delete', tone: hand.sure ? 'danger' : 'neutral', size: 'md', layout: wide, disabled: !region, onPress: () => hand.remove() })]),
    ]),
    ...(bare && regions.length > 0 ? [line([studio.quiet(`${number(bare.tiles)} ${bare.tiles === 1 ? 'tile' : 'tiles'} of land without a name`, { layout: wide }), ui.button({ id: 'map.region.bare', label: 'Show', size: 'sm', onPress: () => screen.goTo(bare.at) })])] : []),
  ] });
}
/** What stands on the shelf while the land gets its names. */
export function regionShelf(screen: MapScreen): readonly { readonly id: string; readonly name: string }[] { return screen.regions.merging ? [] : REGION_SHAPES; }
