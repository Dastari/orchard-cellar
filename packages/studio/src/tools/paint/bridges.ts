import { BRIDGE_WIDEST, bridgeStroke, bridgeUnder, clearWildGrowth, withBridge, withoutBridge, type BridgeChoice, type BridgeStroke, type MapDocumentV3, type MapPoint } from '@orchard/sim';
import { BRIDGE_KINDS, BRIDGE_PLACES, type BridgeKind, type BridgePlace } from '@orchard/sim/bridge-set';
import { loadGeneratedAssetRegistry, ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { MapScreen } from './map-screen.js';
import type { MapPaintSession } from './session.js';
import { worldThingName } from './things.js';

const KIND_NAMES: Readonly<Record<BridgeKind, string>> = { stone: 'Stone', oak: 'Oak' };
const PLACE_NAMES: Readonly<Record<BridgePlace, string>> = { village: 'Village', quay: 'Quay', tower: 'Tower', old: 'Old wall', farm: 'Farm', desert: 'Desert', cinder: 'Volcano', fell: 'High lands', fortress: 'Fortress', palace: 'Palace' };
/** The pictures by name: their numbers, and which list they are from. */
export interface BridgePictures { readonly revision: string; readonly assetsById: Readonly<Record<string, string>> }

/** The hand that builds bridges: pressed on one bank and let go on the other, or pressed once on the water. The map screen lends it the session, and
 * with it undo, compare and publish. */
export class BridgeHand {
  kind: BridgeKind = 'stone'; place: BridgePlace = 'village'; lanterns = true; /** Null is as wide as the road. */ width: number | null = null; /** Takes a bridge away instead. */ erase = false;
  #from: MapPoint | null = null; #pictures: { readonly revision: string; readonly ids: ReadonlyMap<string, number> } | null = null; #asked = false;
  #known: { readonly document: MapDocumentV3; readonly key: string; readonly stroke: BridgeStroke; readonly ghost: MapDocumentV3 | null } | null = null;
  constructor(readonly session: MapPaintSession, readonly refresh: () => void, readonly pictures: () => Promise<BridgePictures> = loadGeneratedAssetRegistry) {}

  get busy(): boolean { return this.#from !== null; }
  get ready(): boolean { return this.#pictures !== null; }
  get choice(): BridgeChoice { const { kind, place, lanterns, width } = this; return { kind, place, lanterns, width }; }
  /** Fetches the numbers of the pictures, once. */
  async open(): Promise<void> {
    if (this.#asked) return; this.#asked = true;
    try { const { revision, assetsById } = await this.pictures(); this.#pictures = { revision, ids: new Map(Object.entries(assetsById).map(([id, name]) => [name, Number(id)])) }; } catch { this.#asked = false; }
    this.refresh();
  }
  change(by: number): void { const width = (this.width ?? 0) + by; this.width = width < 1 ? null : Math.min(BRIDGE_WIDEST, width); this.refresh(); }
  press(tile: MapPoint): void { this.session.news = null; if (this.erase) this.#takeAway(tile); else { this.#from = tile; this.session.hover = tile; } this.refresh(); }
  cancel(): void { this.#from = null; }

  /** What letting go here would do, or null where nothing is meant: over dry land, before a stroke. */
  meant(): BridgeStroke | null { return this.#look()?.stroke ?? null; }
  /** The map with the bridge that hangs in the hand. The same one as long as nothing moves. */
  ghost(): MapDocumentV3 | null { return this.#look()?.ghost ?? null; }
  /** The bridge that a press would take away, by its tiles. */
  doomed(): readonly MapPoint[] {
    const { session: { hover, document }, erase } = this; if (!erase || hover === null) return []; const names = new Set(bridgeUnder(document, hover) ?? []); return document.objects.filter(({ id }) => names.has(id));
  }
  #look(): { readonly stroke: BridgeStroke; readonly ghost: MapDocumentV3 | null } | null {
    const { session: { hover, document }, erase } = this, pictures = this.#pictures; if (erase || hover === null || pictures === null) return null;
    const from = this.#from ?? hover, key = JSON.stringify([from.tileX, from.tileY, hover.tileX, hover.tileY, this.choice]);
    if (this.#known?.document !== document || this.#known.key !== key) {
      const stroke = bridgeStroke(document, from, hover, this.choice, name => { const assetId = pictures.ids.get(name); if (assetId === undefined) throw new Error(`there is no picture ${name}`); return { assetId, revision: pictures.revision }; }, 'hand');
      this.#known = { document, key, stroke, ghost: stroke.ok ? withBridge(document, stroke.change) : null };
    }
    const { stroke, ghost } = this.#known; return !stroke.ok && this.#from === null ? null : { stroke, ghost };
  }
  release(): void {
    const { session } = this, stroke = this.meant(), before = session.document; this.#from = null;
    if (stroke === null) { session.news = { state: 'working', title: 'One moment', words: 'The pictures of the bridges are on their way.' }; void this.open(); this.refresh(); return; }
    if (!stroke.ok) { session.news = { state: 'refused', title: 'No bridge fits here', words: stroke.why }; this.refresh(); return; }
    const { change } = stroke, stamp = Date.now().toString(36), added = change.added.map(object => ({ ...object, id: object.id.replace('bridge-hand-', `bridge-${stamp}-`) })), deck = { ...change.deck, id: `bridge-${stamp}` };
    const { document, moved, cleared, left } = clearWildGrowth(withBridge(before, { ...change, added, deck }), { before, closed: change.closed, rows: session.rows(), grown: session.renderer.grownPlants() });
    const first = left[0]; if (first) { session.news = { state: 'refused', title: 'No bridge fits here', words: `${worldThingName(first.kind)} stands in the way.` }; this.refresh(); return; }
    const { along, tileX, tileY, span, width } = change.plan, half = span >> 1; session.change({ ...document, revision: before.revision + 1 }, { name: `${KIND_NAMES[this.kind].toLowerCase()} bridge`, tiles: (span + 2) * width, at: along ? { tileX, tileY: tileY + half } : { tileX: tileX + half, tileY } }, true);
    const wild = moved.length + cleared; session.news = { state: 'ready', title: `A bridge over ${span} ${span === 1 ? 'tile' : 'tiles'} of ${change.plan.high ? 'low land' : 'water'}`, words: `${width} wide.${wild > 0 ? ' What grew there made room.' : ''}` }; this.refresh();
  }
  #takeAway(tile: MapPoint): void {
    const { session } = this, from = session.document, to = withoutBridge(from, tile); if (to === null) { session.news = { state: 'needs', title: 'There is no bridge of the set here', words: 'Older bridges are taken away piece by piece, with Look.' }; return; }
    session.change({ ...to, revision: from.revision + 1 }, { name: 'taking away a bridge', tiles: from.objects.length - to.objects.length, at: tile }, true); session.news = { state: 'ready', title: 'The river is free again' };
  }
}

/** The shelf: which bridge, in the stone of which place, how wide, with or without lanterns. On a narrow screen the places take turns. */
export function bridgeShelf(screen: Pick<MapScreen, 'app'>, hand: BridgeHand, size: (value: string, less: () => void, more: () => void) => UiElement, room: number): UiElement[] {
  const { app } = screen, { studio } = ui, front = (kind: BridgeKind, place: BridgePlace) => () => app.pictures.frame(`prop_bridge_${kind}_${place}_front_end`, 'base', 0), pick = (change: () => void) => () => { change(); hand.erase = false; app.refresh(); };
  const place = (id: BridgePlace, name = PLACE_NAMES[id], next = id) => studio.choice({ id: `map.bridge.place.${id}`, label: name, picture: front(hand.kind, id), fit: 'contain', chosen: hand.place === id && !hand.erase, onPress: pick(() => { hand.place = next; }) });
  return [
    ...BRIDGE_KINDS.map(kind => studio.choice({ id: `map.bridge.kind.${kind}`, label: KIND_NAMES[kind], picture: () => app.pictures.frame(`prop_bridge_deck_${kind === 'oak' ? 'oak' : 'brick'}`, 'base', 5), chosen: hand.kind === kind && !hand.erase, onPress: pick(() => { hand.kind = kind; }) })), studio.gap(),
    ...(room > 760 ? BRIDGE_PLACES.map(id => place(id)) : [place(hand.place, PLACE_NAMES[hand.place], BRIDGE_PLACES[(BRIDGE_PLACES.indexOf(hand.place) + 1) % BRIDGE_PLACES.length]!)]), studio.gap(),
    size(hand.width === null ? 'Road' : String(hand.width), () => hand.change(-1), () => hand.change(1)),
    studio.choice({ id: 'map.bridge.lanterns', label: hand.lanterns ? 'Lanterns' : 'No lanterns', picture: () => app.pictures.frame('prop_bridge_lantern_near', hand.lanterns ? 'on' : 'base', 0), fit: 'contain', chosen: hand.lanterns, onPress: () => { hand.lanterns = !hand.lanterns; app.refresh(); } }),
    studio.hand({ id: 'map.bridge.away', label: 'Take away', picture: { icon: 'cross' }, chosen: hand.erase, onPress: () => { hand.erase = !hand.erase; app.refresh(); } }),
    ...(room > 1100 ? [studio.gap(), ui.flex({ width: uiFixed(190), shrink: 0, gap: 2, justify: 'center' }, [ui.text('Draw from bank to bank.', { role: 'header' }), studio.quiet('Or from hill to hill.')])] : []),
  ];
}
/** For the picture of the tool. */
export const BRIDGE_PICTURE = { asset: 'prop_bridge_stone_village_front', frame: 0 } as const;
