import { describe, expect, it } from 'vitest';
import { bootstrapMachineCatalogue, createWorks, type Machine, type Site, type Works } from '../automation/index.js';
import { TILE_SIZE_FIXED } from '../state.js';
import { CART_LOAD_GOODS, cartStandsAt, serviceCart, type CartCell } from './cart-loading.js';

const machines = bootstrapMachineCatalogue(), T = TILE_SIZE_FIXED;
const site: Site = { machines, actor: 'a', automated: true, loaded: () => true, reachable: () => true, claim: () => ({ owner: 'a', type: 'plot', id: '1' }), terrain: () => 'floor' };
const machine = (kind: string, tileX: number, tileY: number, direction: Machine['direction'], input: Machine['input'] = []): Machine => ({
  id: 1, kind, spaceId: 1, tileX, tileY, direction, enabled: true, recipe: null, input, output: [], fuel: [], burning: null, progress: 0, cursor: 0, making: null, state: 'idle',
} as unknown as Machine);
const works = (...list: Machine[]): Works => ({ ...createWorks('a'), machines: list });
type Cell = CartCell & { readonly label?: string };
/** A cart that points right, with its axle in the middle of tile 5, 5. */
const cart = (cells: Cell[], places = 12) => ({
  at: { x: 5.5 * T, y: 5.5 * T - 72, heading: 0 }, spaceId: 1, places, cells, plain: (cell: Cell) => cell.label === undefined, cell: (index: number, itemKind: string, quantity: number): Cell => ({ index, itemKind, quantity }),
});
const goods = (kind: string, count: number) => [{ kind, count }];

describe('a cart at a workshop', () => {
  it('is filled by a loader that faces it, beside the goods of the same kind', () => {
    const loader = machine('loader', 5, 4, 'south', goods('flour', 20)), first = serviceCart(works(loader), site, cart([{ index: 3, itemKind: 'flour', quantity: 30 }]))!;
    expect(first.cells.reduce((sum, { quantity }) => sum + quantity, 0)).toBe(30 + CART_LOAD_GOODS);
    expect(first.cells.find(({ index }) => index === 3)!.quantity).toBeGreaterThan(30);
    expect(first.works.machines[0]!.input).toEqual(goods('flour', 20 - CART_LOAD_GOODS));
    expect(loader.input).toEqual(goods('flour', 20));
  });
  it('is emptied by a hopper that turns its back to it', () => {
    const next = serviceCart(works(machine('hopper', 5, 6, 'south')), site, cart([{ index: 0, itemKind: 'wheat', quantity: 10 }]))!;
    expect(next.works.machines[0]!.input).toEqual(goods('wheat', CART_LOAD_GOODS));
    expect(next.cells).toEqual([{ index: 0, itemKind: 'wheat', quantity: 10 - CART_LOAD_GOODS }]);
    expect(serviceCart(next.works, site, cart([...next.cells]))!.cells).toEqual([]);
  });
  it('is left alone by whatever looks another way, by a bin, by a machine that is off and by the works of somebody else', () => {
    const load = [{ index: 0, itemKind: 'wheat', quantity: 10 }];
    for (const one of [machine('hopper', 5, 6, 'north'), machine('hopper', 5, 6, 'east'), machine('bin', 5, 6, 'south'), machine('loader', 5, 4, 'north', goods('flour', 4)), { ...machine('hopper', 5, 6, 'south'), enabled: false }, machine('hopper', 5, 8, 'south')]) {
      expect(serviceCart(works(one), site, cart(load)), `${one.kind} ${one.direction}`).toBeNull();
    }
    expect(serviceCart(works(machine('hopper', 5, 6, 'south')), { ...site, actor: 'b' }, cart(load))).toBeNull();
    expect(serviceCart(works(machine('hopper', 5, 6, 'south')), { ...site, automated: false }, cart(load))).toBeNull();
  });
  it('keeps goods with stars, and takes no more than it has places for', () => {
    expect(serviceCart(works(machine('hopper', 5, 6, 'south')), site, cart([{ index: 0, itemKind: 'wheat', quantity: 10, label: '3' }]))).toBeNull();
    const full = serviceCart(works(machine('loader', 5, 4, 'south', goods('flour', 8))), site, cart([{ index: 0, itemKind: 'wheat', quantity: 1 }], 1));
    expect(full).toBeNull();
  });
  it('fills a hopper only as far as it has room', () => {
    const next = serviceCart(works(machine('hopper', 5, 6, 'south', goods('wheat', 29))), site, cart([{ index: 0, itemKind: 'wheat', quantity: 10 }]))!;
    expect([next.works.machines[0]!.input, next.cells[0]!.quantity]).toEqual([goods('wheat', 32), 7]);
  });
  it('stands before the machines on either side of it, and not before those further on', () => {
    const at = cart([]).at, seen = (tileX: number, tileY: number, direction: Machine['direction']) => cartStandsAt(machine('loader', tileX, tileY, direction), at, 'load');
    expect([seen(5, 4, 'south'), seen(5, 6, 'north'), seen(4, 5, 'east'), seen(3, 5, 'east'), seen(5, 3, 'south'), seen(8, 5, 'west')]).toEqual([true, true, true, true, false, false]);
  });
});
