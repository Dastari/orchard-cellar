import { accepts, loads, type Machine, type Site, type Works } from '../automation/index.js';
import { add, offset, rotate, siteError, take, total } from '../automation/model.js';
import { maxStackFor } from '../item-containers.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from '../state.js';
import { cartFeet, type CartLink } from './horse-cart.js';

/**
 * A standing horse cart at a workshop, as a freight car at its stop: a loader that faces the cart fills it, and a hopper that
 * turns its back to the cart empties it onto the belt. Boxes that take goods from every side leave a cart alone, or it would be
 * empty wherever somebody parks it. The caller saves the works and the cart in one go.
 */
export const CART_LOAD_TICKS = 40;
/** What one loader or hopper moves each time. */
export const CART_LOAD_GOODS = 8;
/** So far the cart must reach into the tile before the machine. */
const TOUCH = 3 * FIXED_UNITS_PER_PIXEL;

export interface CartCell { readonly index: number; readonly itemKind: string; readonly quantity: number }
export interface StandingCart<Cell extends CartCell> {
  readonly at: Pick<CartLink, 'x' | 'y' | 'heading'>; readonly spaceId: number; readonly places: number; readonly cells: readonly Cell[];
  /** Whether these are goods like any others of their kind: no stars, no wear, nothing inside. Only those go through machines. */
  readonly plain: (cell: Cell) => boolean;
  readonly cell: (index: number, itemKind: string, quantity: number) => Cell;
}

/** The side of a machine at which a cart is filled or emptied, or null. */
function cartSide(m: Machine, site: Site): 'load' | 'unload' | null {
  const engine = site.machines.machines.get(m.kind)?.engine;
  return loads(m, site.machines) ? 'load' : engine?.type === 'store' && engine.freight === 'unload' && engine.passesOn ? 'unload' : null;
}
/** Whether the cart stands in the tile before the loader, or behind the hopper. */
export function cartStandsAt(m: Machine, at: Pick<CartLink, 'x' | 'y' | 'heading'>, side: 'load' | 'unload'): boolean {
  const { tileX, tileY } = offset(m, side === 'load' ? m.direction : rotate(m.direction, 2)), feet = cartFeet(at), left = tileX * TILE_SIZE_FIXED, top = tileY * TILE_SIZE_FIXED;
  return Math.min(feet.right, left + TILE_SIZE_FIXED) - Math.max(feet.left, left) >= TOUCH && Math.min(feet.bottom, top + TILE_SIZE_FIXED) - Math.max(feet.top, top) >= TOUCH;
}

/** One turn of all loaders and hoppers at this cart, or null when nothing moved. */
export function serviceCart<Cell extends CartCell>(works: Works, site: Site, cart: StandingCart<Cell>): { readonly works: Works; readonly cells: readonly Cell[] } | null {
  if (!site.automated || site.actor !== works.owner || !site.loaded(cart.spaceId)) return null;
  let cells = [...cart.cells], moved = false;
  const machines = works.machines.map((m) => {
    const side = m.enabled && m.spaceId === cart.spaceId ? cartSide(m, site) : null;
    if (side === null || !cartStandsAt(m, cart.at, side) || siteError(works.owner, m, site)) return m;
    const next: Machine = { ...m, input: m.input.map((stack) => ({ ...stack })) };
    let left = CART_LOAD_GOODS;
    if (side === 'load') for (const stack of [...next.input]) {
      const limit = stack.medium === undefined && stack.filled === undefined ? maxStackFor(stack.kind) ?? 0 : 0;
      while (left > 0 && stack.count > 0 && limit > 1) {
        const open = cells.find((cell) => cell.itemKind === stack.kind && cart.plain(cell) && cell.quantity < limit), index = open?.index ?? free(cells, cart.places);
        if (index === null) break;
        const count = Math.min(left, stack.count, limit - (open?.quantity ?? 0));
        cells = [...cells.filter((cell) => cell !== open), cart.cell(index, stack.kind, (open?.quantity ?? 0) + count)];
        take(next.input, stack, count); left -= count;
      }
    } else for (const cell of [...cells].sort((a, b) => a.index - b.index)) {
      const room = (site.machines.machines.get(m.kind)?.room.input ?? 0) - total(next.input), count = Math.min(left, cell.quantity, room);
      if (count <= 0 || !cart.plain(cell) || (maxStackFor(cell.itemKind) ?? 0) <= 1 || !accepts(next, { kind: cell.itemKind, count }, site.machines)) continue;
      add(next.input, cell.itemKind, count); left -= count;
      cells = [...cells.filter((one) => one !== cell), ...(count < cell.quantity ? [cart.cell(cell.index, cell.itemKind, cell.quantity - count)] : [])];
    }
    if (left === CART_LOAD_GOODS) return m;
    moved = true;
    return next;
  });
  return moved ? { works: { ...works, machines }, cells: cells.sort((a, b) => a.index - b.index) } : null;
}
function free(cells: readonly CartCell[], places: number): number | null {
  const used = new Set(cells.map(({ index }) => index));
  for (let index = 0; index < places; index += 1) if (!used.has(index)) return index;
  return null;
}
