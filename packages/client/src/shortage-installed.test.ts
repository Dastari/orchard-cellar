import { TILE_SIZE_FIXED } from '@orchard/sim';
import { it, expect, vi } from 'vitest';
import { contractMarker, type Offer } from '../../sim/src/living/shortage-contracts.js';
import { installInnOrders } from './inn-orders.js';
import { readWorkNotice } from './shortage-contracts.js';
import type { OverworldConnection } from './net/overworld-connection.js';

class ElementStub {
  children: ElementStub[] = [];
  textContent = '';
  open = false;
  hidden = false;
  onclick?: () => Promise<void>;
  append(...nodes: ElementStub[]) {
    this.children.push(...nodes);
  }
  insertBefore(node: ElementStub, before: ElementStub) {
    this.children.splice(this.children.indexOf(before), 0, node);
  }
  replaceChildren() {
    this.children = [];
  }
  setAttribute() {}
  querySelectorAll() {
    return this.children.filter((n) => n.onclick);
  }
  all(): ElementStub[] {
    return [this, ...this.children.flatMap((n) => n.all())];
  }
}
it('opens issuer replies alongside dialogue and rebinds only the current board after reconnect', async () => {
  const body = new ElementStub();
  let refresh = () => {};
  vi.stubGlobal('document', { body, createElement: () => new ElementStub() });
  vi.stubGlobal('window', {
    setInterval: (fn: () => void) => {
      refresh = fn;
    },
  });
  try {
    const offer: Offer = {
      shortageId: 'fish1',
      town: 'willowharbour',
      revision: 3,
      issuer: 'npc:willow_cook',
      business: 'inn',
      item: 'raw_fish',
      quantity: 3,
      deadlineTick: 200,
      budgetBronze: 30,
      kind: 'delivery',
      destination: 'kitchen',
      pickupSite: 'landing',
      status: 'open',
      actions: ['accept'],
      unlock: null,
    };
    const offers = [
      offer,
      {
        ...offer,
        shortageId: 'supply1',
        issuer: 'npc:willow_storekeeper',
        business: 'merchant',
        pickupSite: undefined,
      },
    ];
    const board = {
      revision: 3,
      notice: 'Legacy' + contractMarker + JSON.stringify({ offers, reputation: 2 }),
    };
    const data = { board, position: { spaceId: 0, x: 0, y: 0 } };
    const network = {
      innBoard: data as typeof data | null,
      innOrder: vi.fn(),
      view: () => ({
        activeDialogue: { npcId: 1n },
        content: {
          registry: {
            npcs: new Map([[offer.issuer, { id: offer.issuer, runtimeId: '1', displayName: 'Nell' }]]),
            items: new Map(), definitions: new Map(),
          },
        },
      }),
    };
    installInnOrders(network as unknown as OverworldConnection, () => true);
    const find = (name: string) => body.all().filter((n) => n.textContent === name);
    refresh();
    expect(body.children[0]?.open).toBe(true);
    body.children[0]!.open = false;
    refresh();
    expect(body.children[0]?.open).toBe(false);
    body.children[0]!.open = true;
    expect(find('Accept job')).toHaveLength(1);
    await find('Decline')[0]?.onclick?.();
    expect(network.innOrder).not.toHaveBeenCalled();
    await find('Reconsider')[0]?.onclick?.();
    await find('Accept job')[0]?.onclick?.();
    expect(network.innOrder).toHaveBeenCalledWith('accept', 3);
    network.innBoard = null;
    refresh();
    expect(find('Accept job')).toHaveLength(0);
    network.innBoard = data;
    board.revision = 4;
    board.notice =
      'Legacy' +
      contractMarker +
      JSON.stringify({
        offers: [{ ...offer, revision: 4, status: 'yours', actions: ['pickup'] }],
        reputation: 2,
      });
    refresh();
    await find('Collect cargo')[0]?.onclick?.();
    expect(network.innOrder).toHaveBeenLastCalledWith('dispatch', 4);
    expect(find('Accept fish')).toHaveLength(1);
    expect(readWorkNotice('Legacy', 3).notice).toBe('Legacy');
    expect(readWorkNotice(board.notice, 3).offers).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('limits shipping controls to the stable or an active shipment and clears them on disconnect', async () => {
  const body = new ElementStub();
  let refresh = () => {};
  vi.stubGlobal('document', { body, createElement: () => new ElementStub() });
  vi.stubGlobal('window', {
    setInterval: (fn: () => void) => {
      refresh = fn;
    },
  });
  try {
    const data = {
      board: { revision: 1, notice: 'Check orders' },
      position: { spaceId: 0, x: 109.5 * TILE_SIZE_FIXED, y: 445.5 * TILE_SIZE_FIXED },
    };
    const network = {
      innBoard: data as typeof data | null,
      shipment: null as null | { lotId: string; status: string; destination: string },
      shipFreight: vi.fn(),
      view: () => ({ content: { registry: { npcs: new Map(), definitions: new Map() } } }),
    };
    installInnOrders(network as unknown as OverworldConnection, () => true);
    const find = (name: string) => body.all().find((n) => n.textContent === name);
    refresh();
    await find('Cinderwake')?.onclick?.();
    expect(network.shipFreight).toHaveBeenCalledWith('cinderwake', '');
    data.position.x = 0;
    refresh();
    expect(find('Cinderwake')).toBeUndefined();
    network.shipment = { status: 'staged_at_quay', lotId: 'shipment/100', destination: 'cinderwake' };
    refresh();
    await find('Load two apples')?.onclick?.();
    expect(network.shipFreight).toHaveBeenLastCalledWith('load', 'shipment/100');
    network.innBoard = null;
    refresh();
    expect(find('Load two apples')).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
