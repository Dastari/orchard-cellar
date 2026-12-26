import { bridgeAsDeck, deckTiles, paintDeck, turnDeckEnd, type DeckStroke, type MapDocumentV3, type MapPoint } from '@orchard/sim';
import { BRIDGE_DECKS, type BridgeDeck } from '@orchard/sim/bridge-set';
import { loadGeneratedAssetRegistry, ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { BridgePictures } from './bridges.js';
import type { MapScreen } from './map-screen.js';
import { paintBox, type MapPaintSession } from './session.js';

const LOOK_NAMES: Readonly<Record<BridgeDeck, string>> = { brick: 'Brick', setts: 'Setts', yard: 'Yard', worn: 'Worn', tower: 'Ash stone', old: 'Old stone', desert: 'Mud brick', cinder: 'Basalt', oak: 'Oak', palm: 'Palm', burnt: 'Burnt oak', fell: 'Granite', fortress: 'Fortress', palace: 'Palace' };
/** What a stroke does: a field of floor or of wall, a way over an edge, a field that goes, or a whole bridge that becomes a deck. */
export const DECK_HANDS = [{ id: 'floor', name: 'Floor' }, { id: 'wall', name: 'Wall' }, { id: 'way', name: 'Way up' }, { id: 'bridge', name: 'Old bridge' }, { id: 'gone', name: 'Take away' }] as const;
export type DeckHandMode = typeof DECK_HANDS[number]['id'];
const CARRIES = [{ bears: undefined, name: 'Carts' }, { bears: 'horse', name: 'Riders' }, { bears: 'foot', name: 'On foot' }] as const;
/** The highest a deck is drawn here, in steps of the land. */
const HIGHEST = 12;

/** The hand that builds decks: a second floor over the ground, with parapets and ways up. The map screen lends it the session, and with it undo, compare
 * and publish. */
export class DeckHand {
  mode: DeckHandMode = 'floor'; look: BridgeDeck | null = 'brick'; carries = 0;
  /** Null follows what is there where the stroke begins: a deck, one right beside, or the land. */
  height: number | null = null;
  #from: MapPoint | null = null; #level = 0; #pictures: { readonly revision: string; readonly ids: ReadonlyMap<string, number> } | null = null; #asked = false;
  #known: { readonly document: MapDocumentV3; readonly key: string; readonly stroke: DeckStroke } | null = null;
  constructor(readonly session: MapPaintSession, readonly refresh: () => void, readonly pictures: () => Promise<BridgePictures> = loadGeneratedAssetRegistry) {}

  get busy(): boolean { return this.#from !== null; }
  /** Fetches the numbers of the pictures, once. */
  async open(): Promise<void> {
    if (this.#asked) return; this.#asked = true;
    try { const { revision, assetsById } = await this.pictures(); this.#pictures = { revision, ids: new Map(Object.entries(assetsById).map(([id, name]) => [name, Number(id)])) }; } catch { this.#asked = false; }
    this.refresh();
  }
  cancel(): void { this.#from = null; }
  raise(by: number): void { const next = (this.height ?? 0) + by; this.height = next < 1 ? null : Math.min(HIGHEST, next); this.refresh(); }
  /** The deck whose picture lies under the pointer, or the height that is being painted: the pointer means the tile up there. */
  plane(at: (plane?: number) => MapPoint | null, editing = true): MapPoint | null {
    if (this.busy) return at(this.#level); if (editing && this.height !== null && this.mode !== 'bridge') return at(this.height);
    for (const height of [...new Set((this.session.document.decks ?? []).map(deck => deck.height))].sort((a, b) => b - a)) { const tile = at(height); if (tile !== null && this.#heightAt(tile) === height) return tile; }
    return at();
  }
  #heightAt({ tileX, tileY }: MapPoint): number | null { return (this.session.document.decks ?? []).find(deck => (deck.rows[tileY - deck.tileY]?.[tileX - deck.tileX] ?? ' ') !== ' ')?.height ?? null; }
  /** The height of a deck right beside this tile, when it is higher than the land here. */
  #beside(tile: MapPoint): number | null { const land = this.session.elevationAt(tile); return ([[0, -1], [0, 1], [-1, 0], [1, 0]] as const).map(([dx, dy]) => this.#heightAt({ tileX: tile.tileX + dx, tileY: tile.tileY + dy })).find(height => height !== null && height > land) ?? null; }
  press(tile: MapPoint): void {
    const { session } = this; session.news = null; this.#level = this.height ?? this.#heightAt(tile) ?? this.#beside(tile) ?? session.elevationAt(tile); session.hover = tile;
    if (this.mode === 'bridge') { this.#fromBridge(tile); return; }
    this.#from = tile; this.refresh();
  }
  /** What letting go here would do, or null where nothing is meant yet. */
  meant(): DeckStroke | null {
    const { session: { hover, document }, mode } = this, from = this.#from, pictures = this.#pictures; if (hover === null || from === null || pictures === null) return null;
    const key = JSON.stringify([mode, this.look, this.carries, this.#level, from.tileX, from.tileY, hover.tileX, hover.tileY]);
    if (this.#known?.document !== document || this.#known.key !== key) {
      const { bears } = CARRIES[this.carries]!, picture = (name: string) => { const assetId = pictures.ids.get(name); if (assetId === undefined) throw new Error(`there is no picture ${name}`); return { assetId, revision: pictures.revision }; };
      const tiles = mode === 'way' ? [from, hover] : paintBox(from, hover);
      const different = this.height !== null && tiles.some(tile => {
        const height = this.#heightAt(tile);
        return height !== null && height !== this.#level;
      });
      this.#known = { document, key, stroke: different ? { ok: false, why: 'A deck at another height is here. Choose its height first.' }
        : mode === 'way' ? turnDeckEnd(document, from, hover) : paintDeck(document, tiles, { ink: mode as 'floor' | 'wall' | 'gone', height: this.#level, look: this.look, ...(bears === undefined ? {} : { bears }) }, picture) };
    }
    return this.#known.stroke;
  }
  /** The map with the deck that hangs in the hand. The same one as long as nothing moves. */
  ghost(): MapDocumentV3 | null { const stroke = this.meant(); return stroke?.ok ? stroke.document : null; }
  release(): void {
    if (this.#from === null) return;
    const { session, mode } = this, stroke = this.meant(), before = session.document; this.#from = null;
    if (stroke === null) { session.news = { state: 'working', title: 'One moment', words: 'The pictures of the floors are on their way.' }; void this.open(); this.refresh(); return; }
    if (!stroke.ok) { session.news = { state: 'refused', title: mode === 'way' ? 'No way up fits here' : mode === 'gone' ? 'Nothing to take away' : 'No deck fits here', words: stroke.why }; this.refresh(); return; }
    this.#keep(before, stroke.document, { floor: 'deck', wall: 'parapet', way: 'way onto a deck', gone: 'taking away a deck', bridge: '' }[mode], stroke.tiles.length, stroke.tiles[0]!);
    session.news = mode === 'way' ? { state: 'ready', title: this.#wayWords(stroke.document, stroke.tiles[0]!) } : { state: 'ready', title: `${stroke.tiles.length} ${stroke.tiles.length === 1 ? 'tile' : 'tiles'} ${mode === 'gone' ? 'gone' : `at height ${this.#level}`}` }; this.refresh();
  }
  #wayWords({ decks }: MapDocumentV3, { tileX, tileY }: MapPoint): string { const ways = (decks ?? []).flatMap(({ ends }) => ends).filter(end => end.tileX === tileX && end.tileY === tileY).map(({ way }) => way); return ways.includes('ladder') ? 'A ladder leads up here' : ways.includes('stairs') ? 'Stairs lead up here' : ways.includes('level') ? 'People walk over here' : 'This edge is closed'; }
  #fromBridge(tile: MapPoint): void {
    const { session } = this, before = session.document, next = bridgeAsDeck(before, tile, `bridge-${tile.tileX}-${tile.tileY}`);
    if (next === null) session.news = { state: 'needs', title: 'There is no old bridge here', words: 'Bridges that the bridge tool lays now are decks already.' };
    else { this.#keep(before, next, 'bridge into a deck', next.decks!.at(-1)!.rows.join('').replaceAll(' ', '').length, tile, true); session.news = { state: 'ready', title: 'Boats pass below now', words: 'The river runs through under this bridge.' }; }
    this.refresh();
  }
  #keep(before: MapDocumentV3, document: MapDocumentV3, name: string, tiles: number, at: MapPoint, terrain = false): void { this.session.change({ ...document, revision: before.revision + 1 }, { name, tiles, at }, terrain); }

  /** The tiles to mark over the picture, each at its height: every deck of the map, its walls, and the ways onto it. */
  marks(document: MapDocumentV3 = this.session.document): { readonly floor: readonly MapPoint[]; readonly wall: readonly MapPoint[]; readonly ways: readonly MapPoint[] } {
    const floor: MapPoint[] = [], wall: MapPoint[] = [], ways: MapPoint[] = [];
    for (const deck of document.decks ?? []) { for (const tile of deckTiles(deck)) (tile.floor ? floor : wall).push(tile); ways.push(...deck.ends); }
    return { floor, wall, ways };
  }
  /** What is at the tile under the hand. */
  words(tile: MapPoint): readonly string[] { const height = this.#heightAt(tile); return height === null ? [] : [`Deck at height ${height}`]; }
}

/** The shelf: what a stroke does, how high, what the floor looks like and what it carries. On a narrow screen the floors take turns. */
export function deckShelf(screen: Pick<MapScreen, 'app'>, hand: DeckHand, size: (value: string, less: () => void, more: () => void, label?: string) => UiElement, room: number): UiElement[] {
  const { app } = screen, { studio } = ui, looks: readonly (BridgeDeck | null)[] = [...BRIDGE_DECKS, null], icons = { floor: { glyph: 'box' }, wall: { glyph: 'line' }, way: { glyph: 'steps' }, bridge: { glyph: 'change' }, gone: { icon: 'cross' } } as const;
  const look = (id: BridgeDeck | null, next = id) => studio.choice({ id: `map.deck.look.${id ?? 'none'}`, label: id === null ? 'No floor' : LOOK_NAMES[id], picture: id === null ? { glyph: 'closed' } : () => app.pictures.frame(`prop_bridge_deck_${id}`, 'base', 5), chosen: hand.look === id, onPress: () => { hand.look = next; app.refresh(); } });
  return [
    ...DECK_HANDS.map(({ id, name }) => studio.hand({ id: `map.deck.hand.${id}`, label: name, picture: icons[id], chosen: hand.mode === id, onPress: () => { hand.mode = id; hand.cancel(); app.refresh(); } })), studio.gap(),
    size(hand.height === null ? 'As the land' : String(hand.height), () => hand.raise(-1), () => hand.raise(1), hand.height === null ? '' : 'High'), studio.gap(),
    ...(room > 1100 ? looks.map(id => look(id)) : [look(hand.look, looks[(looks.indexOf(hand.look) + 1) % looks.length]!)]),
    studio.choice({ id: 'map.deck.carries', label: CARRIES[hand.carries]!.name, picture: { icon: 'bag' }, chosen: hand.carries > 0, onPress: () => { hand.carries = (hand.carries + 1) % CARRIES.length; app.refresh(); } }),
    ...(room > 1400 ? [studio.gap(), ui.flex({ width: uiFixed(200), shrink: 0, gap: 2, justify: 'center' }, [ui.text('Draw from hill to hill.', { role: 'header' }), studio.quiet('People pass over and under.')])] : []),
  ];
}
/** For the picture of the tool. */
export const DECK_PICTURE = { asset: 'prop_bridge_deck_oak', frame: 13 } as const;
