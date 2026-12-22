import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import type { CarriedContainers, ItemStack } from '@orchard/sim';
import { tradeBenchPieces } from '../../game-host/trade-bench.js';
import { uiTradeBench, type UiTradeBenchElement } from '../components/trade-bench.js';
import { itemDefinition } from '@orchard/sim/item-containers';
import { uiLabItemArtwork } from './inventory-mock.js';
import type { UiLabMocks } from './registry.js';

const registry = bootstrapContentRegistry();
const carried = (stacks: readonly ItemStack[]): CarriedContainers => ({
  hotbar: { id: 'hotbar', capacity: 10, slots: Array.from({ length: 10 }, () => null) },
  backpack: { id: 'backpack', capacity: 24, slots: Array.from({ length: 24 }, (_, index) => stacks[index] ?? null) },
});
const GOODS: readonly ItemStack[] = [['iron_bar', 23], ['copper_ingot', 9], ['leather', 7], ['stick', 12], ['iron_piece', 14], ['coal', 6], ['string', 5]].map(([itemKind, quantity]) => ({ itemKind: itemKind as string, quantity: quantity as number }));
/** Every item the anvil sheets show, so the renderer can load their pictures. */
export const UI_LAB_BENCH_ITEMS: readonly string[] = [...new Set(tradeBenchPieces({ registry, station: 'anvil', title: '', carried: carried([]), made: new Set(), known: new Set(), ranks: {} })
  .flatMap(piece => [piece.output.itemKind, ...piece.needs.map(({ itemKind }) => itemKind)]))];
/** The Iron Anvil with goods in the bag (`stocked`) or an empty one, at the room of a screen. */
export function uiLabTradeBench(mocks: UiLabMocks, state: 'stocked' | 'empty', selected: string, screen: { readonly width: number; readonly height: number; readonly touch: boolean }): UiTradeBenchElement {
  const pieces = tradeBenchPieces({ registry, station: 'anvil', title: 'Anvil', carried: carried(state === 'stocked' ? GOODS : []), made: new Set(['dirk', 'nails']), known: new Set(), ranks: {} });
  const bench = uiTradeBench({ model: { id: 'trade-bench', title: 'Anvil', pieces, selected }, artwork: uiLabItemArtwork(mocks, UI_LAB_BENCH_ITEMS), iconAnimation: ({ itemKind }) => itemDefinition(itemKind)?.iconAnimation ?? 'idle',
    onSelect: () => {}, onMake: (id, count) => mocks.activate(`Made ${count} ${id}`), onClose: () => {} });
  bench.arrangeBench(screen.width, screen.height, screen.touch); return bench;
}
