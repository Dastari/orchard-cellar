import { mapRegionTileCount, type MapRegion, type MapRegionKind } from '@orchard/sim';
import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { MapScreen } from './map-screen.js';
import { KIND_WORDS, REGION_SHAPES } from './regions.js';
import { regionMiddle, regionTree } from './regions-edit.js';

const WIDE = 212, wide = { width: 'grow' } as const, number = (value: number) => value.toLocaleString('en-GB');
const line = (children: UiElement[]): UiElement => ui.flex({ direction: 'row', gap: 4, width: 'grow', align: 'center', shrink: 0 }, children);

/** A place stands a step further in than its region. */
const step = (depth: number, row: UiElement): UiElement => depth < 2 ? row : ui.flex({ direction: 'row', width: 'grow', shrink: 0 }, [ui.flex({ width: uiFixed(10) }), row]);

/** The Regions tool has two lists: what the land is called, and where strangers should not be. */
export function regionTabs({ privacy }: Pick<MapScreen, 'privacy'>): UiElement {
  return line([ui.studio.word({ id: 'map.region.tab.names', label: 'Names', chosen: !privacy.open, onPress: () => privacy.show(false) }), ui.studio.word({ id: 'map.region.tab.private', label: 'Private', picture: { icon: 'lock' }, chosen: privacy.open, onPress: () => privacy.show(true) })]);
}
/** The names of the land: a list to choose from, and what can be done with the chosen one. */
export function regionsPanel(screen: MapScreen): UiElement {
  const { regions: hand, app } = screen, { studio } = ui, { regions, region, naming } = hand, tree = regionTree(regions), count = new Map(regions.map(entry => [entry.id, mapRegionTileCount(entry)]));
  for (const { region: { id, parentId, kind } } of tree) if (kind === 'region' && parentId !== undefined) count.set(parentId, count.get(parentId)! + count.get(id)!);
  const room = Math.max(2, Math.floor((app.root.viewport.height - 246) / 20)), press = (entry: MapRegion) => () => { hand.choose(entry.id); };
  const show = (entry: MapRegion) => { const at = regionMiddle(entry) ?? (entry.kind === 'island' ? regions.filter(({ parentId }) => parentId === entry.id).map(regionMiddle).find(found => found !== null) ?? null : null); if (at) screen.goTo(at); };
  const list = tree.map(({ region: entry, depth }) => step(depth, studio.row({ id: `map.region.${entry.id}`, label: entry.name || 'Island without a name', chosen: hand.chosen === entry.id, after: number(count.get(entry.id) ?? 0), onPress: press(entry),
    // The kit fills a swatch with a dark, a middle and a light ink; the map keeps one colour for each region.
    ...(depth === 0 ? { picture: { glyph: 'regions' as const } } : {}), children: entry.color ? [studio.swatch({ id: `map.region.${entry.id}.show`, label: `Show ${entry.name}`, inks: [entry.color, entry.color, entry.color], chosen: hand.chosen === entry.id, onPress: () => show(entry) })] : [] })));
  const bare = hand.bare(), kinds: readonly MapRegionKind[] = region?.kind === 'region' || region?.kind === 'place' ? ['region', 'place'] : ['region', 'island'];
  const tabs = regionTabs(screen); if (screen.privacy.open) return screen.privacy.window(tabs);
  return ui.studio.pane({ id: 'map.regions', title: 'Regions', frame: 'glass', onClose: () => screen.job('look'), layout: { width: uiFixed(WIDE), gap: 4 }, children: [tabs,
    list.length > 0 ? ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(room, list.length) * 20) }, list) : ui.text('No land has a name yet. Make the first one.', { wrap: true, layout: wide }),
    ...(naming ? [
      ...(naming.own === null ? [line(kinds.map(kind => studio.word({ id: `map.region.kind.${kind}`, label: KIND_WORDS[kind], chosen: naming.kind === kind, onPress: () => { naming.kind = kind; naming.fault = null; app.refresh(); } })))] : []),
      ui.input({ id: 'map.region.name', label: 'Its name', placeholder: 'What people call it', editor: naming.editor, onSubmit: () => { hand.finishNaming(); }, layout: wide }), ...(naming.fault ? [studio.quiet(naming.fault, { layout: wide })] : []),
      line([ui.button({ id: 'map.region.name.ok', label: naming.own === null ? 'Make it' : 'Save', icon: 'check', tone: 'success', size: 'md', layout: wide, onPress: () => { hand.finishNaming(); } }), ui.button({ id: 'map.region.name.no', label: 'Never mind', size: 'md', layout: wide, onPress: () => { hand.rest(); app.refresh(); } })]),
    ] : hand.merging ? [ui.text(`Press what goes into ${region?.name || 'this island'}, here or on the map.`, { wrap: true, layout: wide }), ui.button({ id: 'map.region.merge.no', label: 'Never mind', size: 'md', layout: wide, onPress: () => { hand.rest(); app.refresh(); } })] : [
      line([ui.button({ id: 'map.region.new', label: 'New', icon: 'plus', tone: 'success', size: 'md', layout: wide, onPress: () => hand.startNaming('region') }), ui.button({ id: 'map.region.rename', label: 'Rename', size: 'md', layout: wide, disabled: !region, onPress: () => hand.startNaming(null) })]),
      line([ui.button({ id: 'map.region.merge', label: 'Merge', size: 'md', layout: wide, disabled: !region, onPress: () => { hand.merging = true; hand.sure = false; app.refresh(); } }), ui.button({ id: 'map.region.away', label: hand.sure ? 'Yes, delete' : 'Delete', tone: hand.sure ? 'danger' : 'neutral', size: 'md', layout: wide, disabled: !region, onPress: () => hand.remove() })]),
      ui.button({ id: 'map.region.private', label: 'Make it private', icon: 'lock', size: 'md', layout: wide, disabled: !region || region.rows.length === 0 || !screen.privacy.writable, onPress: () => screen.privacy.create(region) }),
    ]),
    ...(bare && regions.length > 0 ? [line([studio.quiet(`${number(bare.tiles)} ${bare.tiles === 1 ? 'tile' : 'tiles'} of land without a name`, { layout: wide }), ui.button({ id: 'map.region.bare', label: 'Show', size: 'sm', onPress: () => screen.goTo(bare.at) })])] : []),
  ] });
}
/** What stands on the shelf while the land gets its names. */
export function regionShelf(screen: MapScreen): readonly { readonly id: string; readonly name: string }[] { return !screen.privacy.open && screen.regions.merging ? [] : REGION_SHAPES; }
